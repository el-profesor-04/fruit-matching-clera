/**
 * Two-Sided Matchmaking Engine (Apples <-> Oranges)
 *
 * Zero-magic-number, data-driven design:
 * 1. Equal attribute weights (1.0 each): honest maximum-entropy prior when no
 *    labeled accept/reject outcomes exist yet.
 * 2. Hard dealbreaker (`hasWorm: false`): explicitly labeled "non-negotiable"
 *    in the domain templates -> violation scores 0.0 and flags dealbreakerViolated.
 * 3. Empirical Laplace decay for continuous ranges (`size`, `weight`):
 *    scale is derived from the live pool's empirical standard deviation σ:
 *    score = exp(-2 * gap / σ), so 1 full σ outside the bound ≈ 13.5%.
 * 4. Ordinal distance for `shineFactor` (`dull < neutral < shiny < extraShiny`):
 *    linearly normalized over the 3-step span: 1 - minDist / 3.
 * 5. Empirical Lower Confidence Bound (LCB) for `null` (unknown) attributes:
 *    computes the actual pass rate p of that preference across non-null fruits
 *    in the live SurrealDB pool, then takes the 1-σ Bernoulli lower bound:
 *    LCB(p) = max(0, p - sqrt(p * (1 - p))).
 * 6. Harmonic mean mutual score: 2ab / (a + b), collapsing one-sided matches.
 */

import type {
  Fruit,
  FruitAttributes,
  FruitPreferences,
  FruitType,
  NumberRange,
  ShineFactor,
} from "./generateFruit.ts";

// ============================================================================
// Types
// ============================================================================

export type AttributeKey = keyof FruitAttributes;

export type AttributeMatchStatus =
  | "exact"
  | "partial"
  | "mismatch"
  | "dealbreaker"
  | "unknown";

export interface AttributeEvaluation {
  attribute: AttributeKey;
  score: number; // 0..1
  weight: number;
  status: AttributeMatchStatus;
  preferenceSummary: string;
  actualSummary: string;
}

export interface DirectionalScore {
  score: number; // 0..1
  confidence: number; // 0..1 (fraction of preferences backed by non-null attributes)
  dealbreakerViolated: boolean;
  evaluatedCount: number;
  breakdown: AttributeEvaluation[];
}

export interface StoredFruit extends Fruit {
  id: string;
  name: string;
  source?: "seed" | "incoming";
  attributesText?: string;
  preferencesText?: string;
  createdAt?: string;
}

export interface MatchEvaluation {
  appleId: string;
  orangeId: string;
  partner: StoredFruit;
  appleToOrangeScore: number;
  orangeToAppleScore: number;
  mutualScore: number;
  confidence: number;
  dealbreakerViolated: boolean;
  appleToOrange: DirectionalScore;
  orangeToApple: DirectionalScore;
}

export interface PoolStats {
  sizeStdDev: number;
  weightStdDev: number;
  pool: FruitAttributes[];
}

export interface GlobalBenchmarkResult {
  optimalPairCount: number;
  optimalAvgMutualScore: number;
  greedyAvgMutualScore: number;
  efficiencyRatio: number; // greedy / optimal (0..1)
}

// ============================================================================
// Empirical Pool Statistics (derived from live SurrealDB records)
// ============================================================================

const SHINE_ORDER: Record<ShineFactor, number> = {
  dull: 0,
  neutral: 1,
  shiny: 2,
  extraShiny: 3,
};
const SHINE_MAX_SPAN = 3;

function empiricalStdDev(values: number[], fallback: number): number {
  if (values.length < 2) return fallback;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
  const std = Math.sqrt(variance);
  return std > 1e-6 ? std : fallback;
}

/**
 * Computes live empirical spread (σ) and attribute samples from the pool.
 * Falls back to neutral unit scale only when the pool has < 2 non-null entries.
 */
export function computePoolStats(fruits: Fruit[]): PoolStats {
  const attrs = fruits.map((f) => f.attributes);
  const sizes = attrs
    .map((a) => a.size)
    .filter((v): v is number => v !== null);
  const weights = attrs
    .map((a) => a.weight)
    .filter((v): v is number => v !== null);

  return {
    sizeStdDev: empiricalStdDev(sizes, 2.0),
    weightStdDev: empiricalStdDev(weights, 50.0),
    pool: attrs,
  };
}

/**
 * 1-sigma Bernoulli Lower Confidence Bound:
 *   LCB(p) = max(0, p - sqrt(p * (1 - p)))
 * Penalizes missingness purely from the empirical pass rate p in the pool.
 */
export function bernoulliLowerBound(passRate: number): number {
  const p = Math.max(0, Math.min(1, passRate));
  const sigma = Math.sqrt(p * (1 - p));
  return round4(Math.max(0, p - sigma));
}

function empiricalPassRate(
  pool: FruitAttributes[],
  predicate: (a: FruitAttributes) => boolean | null,
): number {
  let known = 0;
  let passed = 0;
  for (const a of pool) {
    const res = predicate(a);
    if (res !== null) {
      known++;
      if (res) passed++;
    }
  }
  // If pool has no non-null samples for this field, assume maximum entropy (0.5 -> LCB 0.0)
  return known > 0 ? passed / known : 0.5;
}

// ============================================================================
// Per-Attribute Evaluators (Equal Weight = 1.0)
// ============================================================================

function formatRange(range: NumberRange, unit = ""): string {
  if (range.min !== undefined && range.max !== undefined) {
    return `${range.min}–${range.max}${unit}`;
  }
  if (range.min !== undefined) return `≥ ${range.min}${unit}`;
  if (range.max !== undefined) return `≤ ${range.max}${unit}`;
  return "any";
}

function scoreNumericRange(
  pref: NumberRange,
  actual: number | null,
  stdDev: number,
  attribute: "size" | "weight",
  unit: string,
  pool: FruitAttributes[],
): AttributeEvaluation {
  const preferenceSummary = formatRange(pref, unit);

  if (actual === null) {
    const p = empiricalPassRate(pool, (a) => {
      const val = a[attribute];
      if (val === null) return null;
      if (pref.min !== undefined && val < pref.min) return false;
      if (pref.max !== undefined && val > pref.max) return false;
      return true;
    });
    return {
      attribute,
      score: bernoulliLowerBound(p),
      weight: 1.0,
      status: "unknown",
      preferenceSummary,
      actualSummary: "unknown",
    };
  }

  let gap = 0;
  if (pref.min !== undefined && actual < pref.min) {
    gap = pref.min - actual;
  } else if (pref.max !== undefined && actual > pref.max) {
    gap = actual - pref.max;
  }

  if (gap === 0) {
    return {
      attribute,
      score: 1.0,
      weight: 1.0,
      status: "exact",
      preferenceSummary,
      actualSummary: `${actual}${unit}`,
    };
  }

  // Empirical Laplace decay: 1 full pool σ outside the bound -> e^-2 (~13.5%)
  const score = round4(Math.exp((-2 * gap) / stdDev));

  return {
    attribute,
    score,
    weight: 1.0,
    status: score >= 0.4 ? "partial" : "mismatch",
    preferenceSummary,
    actualSummary: `${actual}${unit}`,
  };
}

function scoreShineFactor(
  pref: ShineFactor | ShineFactor[],
  actual: ShineFactor | null,
  pool: FruitAttributes[],
): AttributeEvaluation {
  const acceptable = Array.isArray(pref) ? pref : [pref];
  const preferenceSummary = acceptable.join(" | ");

  if (actual === null) {
    const p = empiricalPassRate(pool, (a) =>
      a.shineFactor === null ? null : acceptable.includes(a.shineFactor),
    );
    return {
      attribute: "shineFactor",
      score: bernoulliLowerBound(p),
      weight: 1.0,
      status: "unknown",
      preferenceSummary,
      actualSummary: "unknown",
    };
  }

  if (acceptable.includes(actual)) {
    return {
      attribute: "shineFactor",
      score: 1.0,
      weight: 1.0,
      status: "exact",
      preferenceSummary,
      actualSummary: actual,
    };
  }

  const actualIdx = SHINE_ORDER[actual];
  const minDist = Math.min(
    ...acceptable.map((s) => Math.abs(SHINE_ORDER[s] - actualIdx)),
  );
  // Linear ordinal distance over 3-step span: 1 step -> 0.6667, 2 -> 0.3333, 3 -> 0
  const score = round4(Math.max(0, 1 - minDist / SHINE_MAX_SPAN));

  return {
    attribute: "shineFactor",
    score,
    weight: 1.0,
    status: score >= 0.5 ? "partial" : "mismatch",
    preferenceSummary,
    actualSummary: actual,
  };
}

function scoreBoolean(
  attribute: "hasStem" | "hasLeaf" | "hasWorm" | "hasChemicals",
  pref: boolean,
  actual: boolean | null,
  pool: FruitAttributes[],
): AttributeEvaluation {
  const preferenceSummary = pref ? "yes" : "no";

  if (actual === null) {
    const p = empiricalPassRate(pool, (a) =>
      a[attribute] === null ? null : a[attribute] === pref,
    );
    return {
      attribute,
      score: bernoulliLowerBound(p),
      weight: 1.0,
      status: "unknown",
      preferenceSummary,
      actualSummary: "unknown",
    };
  }

  if (actual === pref) {
    return {
      attribute,
      score: 1.0,
      weight: 1.0,
      status: "exact",
      preferenceSummary,
      actualSummary: actual ? "yes" : "no",
    };
  }

  // `hasWorm: false` is explicitly a hard dealbreaker in generateFruit.ts
  const isDealbreaker = attribute === "hasWorm" && pref === false && actual === true;

  return {
    attribute,
    score: 0.0,
    weight: 1.0,
    status: isDealbreaker ? "dealbreaker" : "mismatch",
    preferenceSummary,
    actualSummary: actual ? "yes" : "no",
  };
}

// ============================================================================
// Directional & Mutual Scoring
// ============================================================================

const EMPTY_POOL_STATS: PoolStats = {
  sizeStdDev: 2.0,
  weightStdDev: 50.0,
  pool: [],
};

/**
 * Evaluates how well `candidate`'s attributes satisfy `seeker`'s preferences,
 * calibrated to the live candidate pool's empirical statistics.
 */
export function evaluateDirectionalMatch(
  seekerPrefs: FruitPreferences,
  candidateAttrs: FruitAttributes,
  candidatePoolStats: PoolStats = EMPTY_POOL_STATS,
): DirectionalScore {
  const breakdown: AttributeEvaluation[] = [];

  if (seekerPrefs.size !== undefined) {
    breakdown.push(
      scoreNumericRange(
        seekerPrefs.size,
        candidateAttrs.size,
        candidatePoolStats.sizeStdDev,
        "size",
        "",
        candidatePoolStats.pool,
      ),
    );
  }

  if (seekerPrefs.weight !== undefined) {
    breakdown.push(
      scoreNumericRange(
        seekerPrefs.weight,
        candidateAttrs.weight,
        candidatePoolStats.weightStdDev,
        "weight",
        "g",
        candidatePoolStats.pool,
      ),
    );
  }

  if (seekerPrefs.shineFactor !== undefined) {
    breakdown.push(
      scoreShineFactor(
        seekerPrefs.shineFactor,
        candidateAttrs.shineFactor,
        candidatePoolStats.pool,
      ),
    );
  }

  if (seekerPrefs.hasStem !== undefined) {
    breakdown.push(
      scoreBoolean(
        "hasStem",
        seekerPrefs.hasStem,
        candidateAttrs.hasStem,
        candidatePoolStats.pool,
      ),
    );
  }

  if (seekerPrefs.hasLeaf !== undefined) {
    breakdown.push(
      scoreBoolean(
        "hasLeaf",
        seekerPrefs.hasLeaf,
        candidateAttrs.hasLeaf,
        candidatePoolStats.pool,
      ),
    );
  }

  if (seekerPrefs.hasWorm !== undefined) {
    breakdown.push(
      scoreBoolean(
        "hasWorm",
        seekerPrefs.hasWorm,
        candidateAttrs.hasWorm,
        candidatePoolStats.pool,
      ),
    );
  }

  if (seekerPrefs.hasChemicals !== undefined) {
    breakdown.push(
      scoreBoolean(
        "hasChemicals",
        seekerPrefs.hasChemicals,
        candidateAttrs.hasChemicals,
        candidatePoolStats.pool,
      ),
    );
  }

  // Open-minded seeker (no preferences specified)
  if (breakdown.length === 0) {
    return {
      score: 1.0,
      confidence: 1.0,
      dealbreakerViolated: false,
      evaluatedCount: 0,
      breakdown: [],
    };
  }

  const dealbreakerViolated = breakdown.some((e) => e.status === "dealbreaker");
  const knownCount = breakdown.filter((e) => e.status !== "unknown").length;
  const confidence = round4(knownCount / breakdown.length);

  // A violated hard dealbreaker ("non-negotiable") yields directional score 0.0
  if (dealbreakerViolated) {
    return {
      score: 0.0,
      confidence,
      dealbreakerViolated: true,
      evaluatedCount: breakdown.length,
      breakdown,
    };
  }

  const score =
    breakdown.reduce((sum, e) => sum + e.score, 0) / breakdown.length;

  return {
    score: round4(score),
    confidence,
    dealbreakerViolated: false,
    evaluatedCount: breakdown.length,
    breakdown,
  };
}

/**
 * Harmonic mean of two directional scores in [0, 1].
 * Properly penalizes asymmetric matches (e.g. 1.0 and 0.1 -> 0.18).
 */
export function computeMutualScore(scoreA: number, scoreB: number): number {
  if (scoreA <= 0 || scoreB <= 0) return 0;
  return round4((2 * scoreA * scoreB) / (scoreA + scoreB));
}

/**
 * Evaluates a pair of fruits (one apple, one orange) in both directions.
 */
export function evaluatePair(
  incoming: StoredFruit,
  candidate: StoredFruit,
  applePoolStats: PoolStats = EMPTY_POOL_STATS,
  orangePoolStats: PoolStats = EMPTY_POOL_STATS,
): MatchEvaluation {
  const apple = incoming.type === "apple" ? incoming : candidate;
  const orange = incoming.type === "orange" ? incoming : candidate;

  const appleToOrange = evaluateDirectionalMatch(
    apple.preferences,
    orange.attributes,
    orangePoolStats,
  );
  const orangeToApple = evaluateDirectionalMatch(
    orange.preferences,
    apple.attributes,
    applePoolStats,
  );

  const mutualScore = computeMutualScore(
    appleToOrange.score,
    orangeToApple.score,
  );
  const confidence = round4(
    Math.sqrt(appleToOrange.confidence * orangeToApple.confidence),
  );
  const dealbreakerViolated =
    appleToOrange.dealbreakerViolated || orangeToApple.dealbreakerViolated;

  return {
    appleId: apple.id,
    orangeId: orange.id,
    partner: candidate,
    appleToOrangeScore: appleToOrange.score,
    orangeToAppleScore: orangeToApple.score,
    mutualScore,
    confidence,
    dealbreakerViolated,
    appleToOrange,
    orangeToApple,
  };
}

/**
 * Ranks all opposite-type candidates for an incoming fruit using empirical
 * pool statistics derived from the live SurrealDB population.
 */
export function rankMatches(
  incoming: StoredFruit,
  candidates: StoredFruit[],
  limit = 5,
  sameTypePool?: StoredFruit[],
): MatchEvaluation[] {
  const oppositeType: FruitType = incoming.type === "apple" ? "orange" : "apple";
  const eligible = candidates.filter(
    (c) => c.type === oppositeType && c.id !== incoming.id,
  );

  const oppositeStats = computePoolStats(eligible);
  const sameStats = computePoolStats(sameTypePool ?? [incoming]);

  const appleStats = incoming.type === "apple" ? sameStats : oppositeStats;
  const orangeStats = incoming.type === "orange" ? sameStats : oppositeStats;

  const evaluated = eligible.map((candidate) =>
    evaluatePair(incoming, candidate, appleStats, orangeStats),
  );

  evaluated.sort((a, b) => {
    if (a.dealbreakerViolated !== b.dealbreakerViolated) {
      return a.dealbreakerViolated ? 1 : -1;
    }
    if (b.mutualScore !== a.mutualScore) {
      return b.mutualScore - a.mutualScore;
    }
    return b.confidence - a.confidence;
  });

  return evaluated.slice(0, limit);
}

// ============================================================================
// Global Optimal Bipartite Benchmark (Hungarian / Kuhn-Munkres Algorithm)
// ============================================================================

/**
 * Computes exact maximum-weight 1-to-1 bipartite matching between apples and
 * oranges using the Hungarian algorithm, and compares it against a greedy
 * online baseline so the dashboard can quantify matching efficiency.
 */
export function computeGlobalBenchmark(
  apples: StoredFruit[],
  oranges: StoredFruit[],
): GlobalBenchmarkResult {
  const n = apples.length;
  const m = oranges.length;
  const k = Math.min(n, m);

  if (k === 0) {
    return {
      optimalPairCount: 0,
      optimalAvgMutualScore: 0,
      greedyAvgMutualScore: 0,
      efficiencyRatio: 1,
    };
  }

  const appleStats = computePoolStats(apples);
  const orangeStats = computePoolStats(oranges);

  const scores: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: m }, (_, j) =>
      evaluatePair(apples[i], oranges[j], appleStats, orangeStats).mutualScore,
    ),
  );

  // 1. Greedy online baseline
  const usedOranges = new Set<number>();
  let greedySum = 0;
  let greedyCount = 0;
  for (let i = 0; i < n; i++) {
    let bestJ = -1;
    let bestScore = -1;
    for (let j = 0; j < m; j++) {
      if (!usedOranges.has(j) && scores[i][j] > bestScore) {
        bestScore = scores[i][j];
        bestJ = j;
      }
    }
    if (bestJ !== -1) {
      usedOranges.add(bestJ);
      greedySum += bestScore;
      greedyCount++;
    }
  }
  const greedyAvg = greedyCount > 0 ? greedySum / greedyCount : 0;

  // 2. Exact Hungarian algorithm on padded square matrix
  const size = Math.max(n, m);
  const cost: number[][] = Array.from({ length: size + 1 }, (_, i) =>
    Array.from({ length: size + 1 }, (_, j) => {
      if (i === 0 || j === 0) return 0;
      const s = i <= n && j <= m ? scores[i - 1][j - 1] : 0;
      return 1 - s;
    }),
  );

  const u = new Array<number>(size + 1).fill(0);
  const v = new Array<number>(size + 1).fill(0);
  const p = new Array<number>(size + 1).fill(0);
  const way = new Array<number>(size + 1).fill(0);

  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(size + 1).fill(Infinity);
    const used = new Array<boolean>(size + 1).fill(false);

    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (!used[j]) {
          const cur = cost[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  let optimalSum = 0;
  let optimalPairs = 0;
  for (let j = 1; j <= size; j++) {
    const i = p[j];
    if (i >= 1 && i <= n && j >= 1 && j <= m) {
      optimalSum += scores[i - 1][j - 1];
      optimalPairs++;
    }
  }

  const optimalAvg = optimalPairs > 0 ? optimalSum / optimalPairs : 0;
  const efficiencyRatio =
    optimalAvg > 0 ? Math.min(1, greedyAvg / optimalAvg) : 1;

  return {
    optimalPairCount: optimalPairs,
    optimalAvgMutualScore: round4(optimalAvg),
    greedyAvgMutualScore: round4(greedyAvg),
    efficiencyRatio: round4(efficiencyRatio),
  };
}

// ============================================================================
// Helpers
// ============================================================================

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

const APPLE_VARIETIES = [
  "Honeycrisp",
  "Fuji",
  "Gala",
  "Pink Lady",
  "Granny Smith",
  "Cosmic Crisp",
  "Envy",
  "Braeburn",
  "Jazz",
  "Ambrosia",
  "McIntosh",
  "Cortland",
];

const ORANGE_VARIETIES = [
  "Valencia",
  "Navel",
  "Cara Cara",
  "Blood Orange",
  "Mandarin",
  "Clementine",
  "Tangerine",
  "Seville",
  "Hamlin",
  "Satsuma",
  "Minneola",
  "Jaffa",
];

export function generateFruitName(type: FruitType, index?: number): string {
  const pool = type === "apple" ? APPLE_VARIETIES : ORANGE_VARIETIES;
  const variety =
    index !== undefined
      ? pool[index % pool.length]
      : pool[Math.floor(Math.random() * pool.length)];
  const suffix =
    index !== undefined
      ? `#${index + 1}`
      : `#${Math.floor(100 + Math.random() * 900)}`;
  return `${variety} ${suffix}`;
}

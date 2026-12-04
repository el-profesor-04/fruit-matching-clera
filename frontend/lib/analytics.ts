/**
 * Analytics & Evaluation Engine for the Admin Dashboard
 *
 * Computes high-signal matchmaking quality metrics directly from SurrealDB:
 * - Mutual score distribution (harmonic mean)
 * - Bidirectional symmetry (Apple->Orange vs Orange->Apple)
 * - Online Greedy vs. Theoretical Global Optimum (Hungarian 1-to-1 benchmark)
 * - Per-attribute preference fulfillment & supply/demand bottleneck detection
 */

import {
  computeGlobalBenchmark,
  type AttributeKey,
  type GlobalBenchmarkResult,
  type StoredConversation,
  type StoredFruit,
  type StoredMatchEdge,
} from "./engine";

export interface ScoreBucket {
  label: string;
  min: number;
  max: number;
  count: number;
}

export interface SymmetryPoint {
  id: string;
  appleName: string;
  orangeName: string;
  appleToOrange: number;
  orangeToApple: number;
  mutualScore: number;
  confidence: number;
  dealbreakerViolated: boolean;
}

export interface AttributeFulfillmentStat {
  attribute: AttributeKey;
  label: string;
  totalEvaluations: number;
  avgScore: number;
  exactRate: number;
  unknownRate: number;
  mismatchRate: number;
}

export interface SupplyAsymmetryInsight {
  attribute: string;
  appleSupplyRate: number;
  orangeSupplyRate: number;
  appleDemandRate: number;
  orangeDemandRate: number;
  note: string;
}

export interface DashboardAnalytics {
  pool: {
    totalApples: number;
    totalOranges: number;
    seedCount: number;
    incomingCount: number;
    totalConversations: number;
    totalMatchEdges: number;
  };
  quality: {
    avgMutualScore: number;
    avgAppleToOrange: number;
    avgOrangeToApple: number;
    avgConfidence: number;
    dealbreakerFreeRate: number;
    highQualityRate: number; // rank-1 matches with mutualScore >= 0.75
    avgLatencyMs: number;
  };
  benchmark: GlobalBenchmarkResult;
  scoreDistribution: ScoreBucket[];
  symmetryPoints: SymmetryPoint[];
  attributeStats: AttributeFulfillmentStat[];
  supplyInsights: SupplyAsymmetryInsight[];
  recentMatches: StoredMatchEdge[];
  conversations: StoredConversation[];
  surrealStatus: "connected" | "error";
  errorMessage?: string;
}

const ATTRIBUTE_LABELS: Record<AttributeKey, string> = {
  size: "Size",
  weight: "Weight",
  shineFactor: "Shine",
  hasStem: "Stem",
  hasLeaf: "Leaf",
  hasWorm: "No Worm",
  hasChemicals: "Chemicals",
};

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function computeDashboardAnalytics(
  fruits: StoredFruit[],
  matches: StoredMatchEdge[],
  conversations: StoredConversation[],
): DashboardAnalytics {
  const apples = fruits.filter((f) => f.type === "apple");
  const oranges = fruits.filter((f) => f.type === "orange");
  const seedCount = fruits.filter((f) => f.source === "seed").length;
  const incomingCount = fruits.length - seedCount;

  // Focus primary quality KPIs on rank-1 (selected) matches; fall back to all matches
  const primaryMatches = matches.filter((m) => m.rank === 1);
  const evalSet = primaryMatches.length > 0 ? primaryMatches : matches;

  const avgMutualScore = round4(mean(evalSet.map((m) => m.mutualScore)));
  const avgAppleToOrange = round4(mean(evalSet.map((m) => m.appleToOrangeScore)));
  const avgOrangeToApple = round4(mean(evalSet.map((m) => m.orangeToAppleScore)));
  const avgConfidence = round4(mean(evalSet.map((m) => m.confidence)));
  const dealbreakerFreeRate =
    evalSet.length > 0
      ? round4(
          evalSet.filter((m) => !m.dealbreakerViolated).length / evalSet.length,
        )
      : 1;
  const highQualityRate =
    evalSet.length > 0
      ? round4(evalSet.filter((m) => m.mutualScore >= 0.75).length / evalSet.length)
      : 0;
  const avgLatencyMs = Math.round(
    mean(conversations.map((c) => c.latencyMs ?? 0)),
  );

  // Global optimal Hungarian benchmark on the live pool
  const benchmark = computeGlobalBenchmark(apples, oranges);

  // Score distribution histogram (5 bins)
  const buckets: ScoreBucket[] = [
    { label: "0–20%", min: 0, max: 0.2, count: 0 },
    { label: "20–40%", min: 0.2, max: 0.4, count: 0 },
    { label: "40–60%", min: 0.4, max: 0.6, count: 0 },
    { label: "60–80%", min: 0.6, max: 0.8, count: 0 },
    { label: "80–100%", min: 0.8, max: 1.01, count: 0 },
  ];
  for (const m of evalSet) {
    const b = buckets.find(
      (bucket) => m.mutualScore >= bucket.min && m.mutualScore < bucket.max,
    );
    if (b) b.count++;
  }

  // Bidirectional symmetry scatter plot points
  const symmetryPoints: SymmetryPoint[] = evalSet.slice(0, 60).map((m) => ({
    id: m.id,
    appleName: m.appleName,
    orangeName: m.orangeName,
    appleToOrange: m.appleToOrangeScore,
    orangeToApple: m.orangeToAppleScore,
    mutualScore: m.mutualScore,
    confidence: m.confidence,
    dealbreakerViolated: m.dealbreakerViolated,
  }));

  // Per-attribute preference fulfillment across all evaluated matches
  const attrAccum = new Map<
    AttributeKey,
    { total: number; scoreSum: number; exact: number; unknown: number; mismatch: number }
  >();
  for (const key of Object.keys(ATTRIBUTE_LABELS) as AttributeKey[]) {
    attrAccum.set(key, { total: 0, scoreSum: 0, exact: 0, unknown: 0, mismatch: 0 });
  }

  for (const m of matches) {
    const allBreakdowns = [
      ...(m.appleToOrange?.breakdown ?? []),
      ...(m.orangeToApple?.breakdown ?? []),
    ];
    for (const item of allBreakdowns) {
      const acc = attrAccum.get(item.attribute);
      if (!acc) continue;
      acc.total++;
      acc.scoreSum += item.score;
      if (item.status === "exact") acc.exact++;
      else if (item.status === "unknown") acc.unknown++;
      else if (item.status === "mismatch" || item.status === "dealbreaker") acc.mismatch++;
    }
  }

  const attributeStats: AttributeFulfillmentStat[] = (
    Object.keys(ATTRIBUTE_LABELS) as AttributeKey[]
  )
    .map((key) => {
      const acc = attrAccum.get(key)!;
      return {
        attribute: key,
        label: ATTRIBUTE_LABELS[key],
        totalEvaluations: acc.total,
        avgScore: acc.total > 0 ? round4(acc.scoreSum / acc.total) : 0,
        exactRate: acc.total > 0 ? round4(acc.exact / acc.total) : 0,
        unknownRate: acc.total > 0 ? round4(acc.unknown / acc.total) : 0,
        mismatchRate: acc.total > 0 ? round4(acc.mismatch / acc.total) : 0,
      };
    })
    .sort((a, b) => a.avgScore - b.avgScore);

  // Supply/Demand asymmetry insights directly from the live fruit pool
  const rate = (list: StoredFruit[], pred: (f: StoredFruit) => boolean) =>
    list.length > 0 ? round4(list.filter(pred).length / list.length) : 0;

  const supplyInsights: SupplyAsymmetryInsight[] = [
    {
      attribute: "hasStem",
      appleSupplyRate: rate(apples, (f) => f.attributes.hasStem === true),
      orangeSupplyRate: rate(oranges, (f) => f.attributes.hasStem === true),
      appleDemandRate: rate(apples, (f) => f.preferences.hasStem === true),
      orangeDemandRate: rate(oranges, (f) => f.preferences.hasStem === true),
      note: "Apples frequently have stems while oranges rarely do, creating asymmetric stem-preference scarcity for apples.",
    },
    {
      attribute: "hasChemicals (organic)",
      appleSupplyRate: rate(apples, (f) => f.attributes.hasChemicals === false),
      orangeSupplyRate: rate(oranges, (f) => f.attributes.hasChemicals === false),
      appleDemandRate: rate(apples, (f) => f.preferences.hasChemicals === false),
      orangeDemandRate: rate(oranges, (f) => f.preferences.hasChemicals === false),
      note: "Tracks organic supply vs. chemical-free preference pressure across both baskets.",
    },
    {
      attribute: "hasWorm (clean)",
      appleSupplyRate: rate(apples, (f) => f.attributes.hasWorm === false),
      orangeSupplyRate: rate(oranges, (f) => f.attributes.hasWorm === false),
      appleDemandRate: rate(apples, (f) => f.preferences.hasWorm === false),
      orangeDemandRate: rate(oranges, (f) => f.preferences.hasWorm === false),
      note: "Hard dealbreaker: worm-free supply vs. strict no-worm requirement.",
    },
  ];

  return {
    pool: {
      totalApples: apples.length,
      totalOranges: oranges.length,
      seedCount,
      incomingCount,
      totalConversations: conversations.length,
      totalMatchEdges: matches.length,
    },
    quality: {
      avgMutualScore,
      avgAppleToOrange,
      avgOrangeToApple,
      avgConfidence,
      dealbreakerFreeRate,
      highQualityRate,
      avgLatencyMs,
    },
    benchmark,
    scoreDistribution: buckets,
    symmetryPoints,
    attributeStats,
    supplyInsights,
    recentMatches: matches.slice(0, 20),
    conversations,
    surrealStatus: "connected",
  };
}

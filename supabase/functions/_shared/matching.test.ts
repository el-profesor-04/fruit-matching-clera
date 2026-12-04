/**
 * Unit tests for the Two-Sided Matchmaking Engine
 *
 * Run with:
 * deno test --config supabase/functions/_shared/deno.json supabase/functions/_shared/matching.test.ts
 */

import { assertEquals, assert } from "std/assert";
import {
  bernoulliLowerBound,
  computeGlobalBenchmark,
  computeMutualScore,
  computePoolStats,
  evaluateDirectionalMatch,
  evaluatePair,
  rankMatches,
  type StoredFruit,
} from "./matching.ts";

function makeFruit(
  id: string,
  type: "apple" | "orange",
  overrides?: Partial<StoredFruit>,
): StoredFruit {
  return {
    id,
    name: `${type}-${id}`,
    type,
    attributes: {
      size: 7.0,
      weight: 180,
      hasStem: type === "apple",
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
      ...(overrides?.attributes ?? {}),
    },
    preferences: {
      ...(overrides?.preferences ?? {}),
    },
  };
}

Deno.test("computeMutualScore - harmonic mean penalizes one-sided matches", () => {
  assertEquals(computeMutualScore(1.0, 1.0), 1.0);
  assertEquals(computeMutualScore(1.0, 0.0), 0.0);
  assertEquals(computeMutualScore(0.0, 1.0), 0.0);
  // Arithmetic mean of 1.0 and 0.2 is 0.6, harmonic mean is 0.3333
  const harmonic = computeMutualScore(1.0, 0.2);
  assert(harmonic < 0.35 && harmonic > 0.33, `Expected ~0.3333, got ${harmonic}`);
});

Deno.test("evaluateDirectionalMatch - open-minded fruit scores 1.0 with 1.0 confidence", () => {
  const res = evaluateDirectionalMatch(
    {},
    {
      size: 6,
      weight: 150,
      hasStem: true,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "dull",
      hasChemicals: true,
    },
  );
  assertEquals(res.score, 1.0);
  assertEquals(res.confidence, 1.0);
  assertEquals(res.dealbreakerViolated, false);
});

Deno.test("evaluateDirectionalMatch - hasWorm=false is a hard dealbreaker", () => {
  const res = evaluateDirectionalMatch(
    {
      size: { min: 5, max: 10 },
      weight: { min: 100, max: 250 },
      hasWorm: false,
      shineFactor: "shiny",
    },
    {
      size: 7,
      weight: 180,
      hasStem: true,
      hasLeaf: true,
      hasWorm: true, // dealbreaker!
      shineFactor: "shiny",
      hasChemicals: false,
    },
  );
  assertEquals(res.dealbreakerViolated, true);
  assertEquals(res.score, 0.0);
});

Deno.test("evaluateDirectionalMatch - Laplace decay penalizes immediately outside bounds", () => {
  const slightlyOver = evaluateDirectionalMatch(
    { size: { max: 9.2 } },
    {
      size: 9.3, // gap = 0.1 -> ~0.905
      weight: 180,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
    },
  );

  const furtherOver = evaluateDirectionalMatch(
    { size: { max: 9.2 } },
    {
      size: 9.6, // gap = 0.4 -> ~0.670
      weight: 180,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
    },
  );

  const farMiss = evaluateDirectionalMatch(
    { size: { max: 9.2 } },
    {
      size: 12.0, // gap = 2.8 -> ~0.061
      weight: 180,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
    },
  );

  assert(slightlyOver.score > 0.88 && slightlyOver.score < 0.93, `Expected ~0.905, got ${slightlyOver.score}`);
  assert(furtherOver.score > 0.64 && furtherOver.score < 0.70, `Expected ~0.670, got ${furtherOver.score}`);
  assert(farMiss.score < 0.1, `Expected < 0.1, got ${farMiss.score}`);
  assert(slightlyOver.score > furtherOver.score && furtherOver.score > farMiss.score);
});

Deno.test("evaluateDirectionalMatch - missing attributes strictly lower score (0 missing > 1 missing > 2 missing > mismatch)", () => {
  const prefs = {
    size: { min: 5, max: 9 },
    weight: { min: 150, max: 210 },
    hasWorm: false,
  };

  // Realistic pool where 80% of candidates fall in size 5..9 and weight 150..210
  const pool = Array.from({ length: 10 }, (_, i) =>
    makeFruit(`p${i}`, "orange", {
      attributes: {
        size: i < 8 ? 7.0 : 12.0,
        weight: i < 8 ? 180 : 300,
        hasStem: false,
        hasLeaf: false,
        hasWorm: false,
        shineFactor: "shiny",
        hasChemicals: false,
      },
    }),
  );
  const stats = computePoolStats(pool);

  const zeroMissing = evaluateDirectionalMatch(prefs, {
    size: 7,
    weight: 180,
    hasStem: true,
    hasLeaf: false,
    hasWorm: false,
    shineFactor: "shiny",
    hasChemicals: false,
  }, stats);

  const oneMissing = evaluateDirectionalMatch(prefs, {
    size: null,
    weight: 180,
    hasStem: true,
    hasLeaf: false,
    hasWorm: false,
    shineFactor: "shiny",
    hasChemicals: false,
  }, stats);

  const twoMissing = evaluateDirectionalMatch(prefs, {
    size: null,
    weight: null,
    hasStem: true,
    hasLeaf: false,
    hasWorm: false,
    shineFactor: "shiny",
    hasChemicals: false,
  }, stats);

  const twoMismatches = evaluateDirectionalMatch(prefs, {
    size: 2.0,
    weight: 50,
    hasStem: true,
    hasLeaf: false,
    hasWorm: false,
    shineFactor: "shiny",
    hasChemicals: false,
  }, stats);

  assertEquals(zeroMissing.score, 1.0);
  assert(oneMissing.score < 0.85, `1 missing should be clearly below 100%, got ${oneMissing.score}`);
  assert(twoMissing.score < oneMissing.score, `2 missing (${twoMissing.score}) should be worse than 1 missing (${oneMissing.score})`);
  assert(twoMissing.score > twoMismatches.score, `2 missing (${twoMissing.score}) should beat 2 confirmed mismatches (${twoMismatches.score})`);
});

Deno.test("evaluateDirectionalMatch - shineFactor ordinal distance (1 - dist/3)", () => {
  const adjacent = evaluateDirectionalMatch(
    { shineFactor: "shiny" },
    {
      size: 7,
      weight: 180,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "extraShiny",
      hasChemicals: false,
    },
  );
  const opposite = evaluateDirectionalMatch(
    { shineFactor: "extraShiny" },
    {
      size: 7,
      weight: 180,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "dull",
      hasChemicals: false,
    },
  );
  assertEquals(adjacent.score, 0.6667);
  assertEquals(opposite.score, 0.0);
});

Deno.test("bernoulliLowerBound - empirical LCB reflects pool base rates without magic numbers", () => {
  // 10% orange stem rate -> 0.10 - 0.30 = 0.0
  assertEquals(bernoulliLowerBound(0.1), 0);
  // 92% worm-free rate -> 0.92 - 0.2713 = 0.6487
  const cleanLcb = bernoulliLowerBound(0.92);
  assert(cleanLcb > 0.64 && cleanLcb < 0.66, `Expected ~0.6487, got ${cleanLcb}`);

  // Verify empirical pool stats drive null scoring
  const pool = Array.from({ length: 10 }, (_, i) =>
    makeFruit(`o${i}`, "orange", {
      attributes: {
        size: 7,
        weight: 180,
        hasStem: i === 0, // 10% have stems
        hasLeaf: false,
        hasWorm: false,   // 100% worm-free
        shineFactor: "shiny",
        hasChemicals: false,
      },
    }),
  );
  const stats = computePoolStats(pool);
  const nullStem = evaluateDirectionalMatch(
    { hasStem: true },
    { size: 7, weight: 180, hasStem: null, hasLeaf: false, hasWorm: false, shineFactor: "shiny", hasChemicals: false },
    stats,
  );
  assertEquals(nullStem.score, 0);
});

Deno.test("rankMatches - ranks mutual matches highest and sinks dealbreakers", () => {
  const apple = makeFruit("fruit:a1", "apple", {
    attributes: {
      size: 7,
      weight: 180,
      hasStem: true,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
    },
    preferences: {
      size: { min: 6, max: 9 },
      hasWorm: false,
      shineFactor: ["shiny", "extraShiny"],
    },
  });

  const perfectOrange = makeFruit("fruit:o1", "orange", {
    attributes: {
      size: 7.5,
      weight: 190,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
    },
    preferences: {
      hasStem: true,
      hasWorm: false,
    },
  });

  const wormyOrange = makeFruit("fruit:o2", "orange", {
    attributes: {
      size: 7.5,
      weight: 190,
      hasStem: false,
      hasLeaf: false,
      hasWorm: true,
      shineFactor: "shiny",
      hasChemicals: false,
    },
    preferences: {
      hasStem: true,
    },
  });

  const oneSidedOrange = makeFruit("fruit:o3", "orange", {
    attributes: {
      size: 7.5,
      weight: 190,
      hasStem: false,
      hasLeaf: false,
      hasWorm: false,
      shineFactor: "shiny",
      hasChemicals: false,
    },
    preferences: {
      hasStem: false, // apple has stem -> mismatch!
      hasLeaf: true,  // apple has no leaf -> mismatch!
      shineFactor: "dull", // apple is shiny -> low score!
    },
  });

  const ranked = rankMatches(apple, [wormyOrange, oneSidedOrange, perfectOrange]);
  assertEquals(ranked.length, 3);
  assertEquals(ranked[0].orangeId, "fruit:o1");
  assertEquals(ranked[0].mutualScore, 1.0);
  assertEquals(ranked[1].orangeId, "fruit:o3");
  assertEquals(ranked[2].orangeId, "fruit:o2");
  assertEquals(ranked[2].dealbreakerViolated, true);
});

Deno.test("computeGlobalBenchmark - Hungarian finds optimal 1-to-1 matching", () => {
  const a1 = makeFruit("a1", "apple", {
    attributes: { size: 5, weight: 150, hasStem: true, hasLeaf: false, hasWorm: false, shineFactor: "dull", hasChemicals: false },
    preferences: { shineFactor: "dull" },
  });
  const a2 = makeFruit("a2", "apple", {
    attributes: { size: 9, weight: 220, hasStem: true, hasLeaf: false, hasWorm: false, shineFactor: "extraShiny", hasChemicals: false },
    preferences: { shineFactor: "extraShiny" },
  });
  const o1 = makeFruit("o1", "orange", {
    attributes: { size: 5, weight: 150, hasStem: false, hasLeaf: false, hasWorm: false, shineFactor: "dull", hasChemicals: false },
    preferences: { shineFactor: "dull" },
  });
  const o2 = makeFruit("o2", "orange", {
    attributes: { size: 9, weight: 220, hasStem: false, hasLeaf: false, hasWorm: false, shineFactor: "extraShiny", hasChemicals: false },
    preferences: { shineFactor: "extraShiny" },
  });

  const benchmark = computeGlobalBenchmark([a1, a2], [o1, o2]);
  assertEquals(benchmark.optimalPairCount, 2);
  assertEquals(benchmark.optimalAvgMutualScore, 1.0);
  assertEquals(evaluatePair(a1, o1).mutualScore, 1.0);
});

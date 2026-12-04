import rawFruits from "../../../data/raw_apples_and_oranges.json";
import {
  communicateAttributes,
  communicatePreferences,
  ensureSchema,
  generateFruitName,
  getFruitsByType,
  getRecentConversations,
  getRecentMatches,
  insertFruit,
  insertMatchEdges,
  rankMatches,
  type Fruit,
} from "@/lib/engine";
import {
  computeDashboardAnalytics,
  type DashboardAnalytics,
} from "@/lib/analytics";

async function seedIfEmpty() {
  const existing = await getFruitsByType();
  if (existing.length > 0) return existing;

  const fruits = rawFruits as Fruit[];
  let appleIdx = 0;
  let orangeIdx = 0;
  for (const fruit of fruits) {
    const idx = fruit.type === "apple" ? appleIdx++ : orangeIdx++;
    await insertFruit({
      id: `fruit:seed_${fruit.type}_${idx + 1}`,
      name: generateFruitName(fruit.type, idx),
      type: fruit.type,
      attributes: fruit.attributes,
      preferences: fruit.preferences,
      source: "seed",
      attributesText: communicateAttributes(fruit),
      preferencesText: communicatePreferences(fruit),
      createdAt: new Date(
        Date.now() - (fruits.length - idx) * 60_000,
      ).toISOString(),
    });
  }
  const seededFruits = await getFruitsByType();
  const seedApples = seededFruits.filter((f) => f.type === "apple");
  const seedOranges = seededFruits.filter((f) => f.type === "orange");
  for (const apple of seedApples) {
    const top = rankMatches(apple, seedOranges, 1, seedApples);
    if (top.length > 0) {
      await insertMatchEdges(apple, top, `seed:${apple.id}`);
    }
  }
  return seededFruits;
}

export async function getDashboardData(): Promise<DashboardAnalytics> {
  try {
    await ensureSchema();
    const fruits = await seedIfEmpty();
    const [matches, conversations] = await Promise.all([
      getRecentMatches(200),
      getRecentConversations(30),
    ]);

    return computeDashboardAnalytics(fruits, matches, conversations);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unable to connect to SurrealDB";
    return {
      pool: {
        totalApples: 0,
        totalOranges: 0,
        seedCount: 0,
        incomingCount: 0,
        totalConversations: 0,
        totalMatchEdges: 0,
      },
      quality: {
        avgMutualScore: 0,
        avgAppleToOrange: 0,
        avgOrangeToApple: 0,
        avgConfidence: 0,
        dealbreakerFreeRate: 1,
        highQualityRate: 0,
        avgLatencyMs: 0,
      },
      benchmark: {
        optimalPairCount: 0,
        optimalAvgMutualScore: 0,
        greedyAvgMutualScore: 0,
        efficiencyRatio: 1,
      },
      scoreDistribution: [
        { label: "0–20%", min: 0, max: 0.2, count: 0 },
        { label: "20–40%", min: 0.2, max: 0.4, count: 0 },
        { label: "40–60%", min: 0.4, max: 0.6, count: 0 },
        { label: "60–80%", min: 0.6, max: 0.8, count: 0 },
        { label: "80–100%", min: 0.8, max: 1.01, count: 0 },
      ],
      symmetryPoints: [],
      attributeStats: [],
      supplyInsights: [],
      recentMatches: [],
      conversations: [],
      surrealStatus: "error",
      errorMessage: message,
    };
  }
}

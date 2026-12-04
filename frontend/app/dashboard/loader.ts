import rawFruits from "../../../data/raw_apples_and_oranges.json";
import {
  communicateAttributes,
  communicatePreferences,
  ensureSchema,
  generateFruitName,
  getFruitsByType,
  getRecentConversations,
  getRecentMatches,
  insertConversation,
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
  const pct = (n: number) => `${Math.round(n * 100)}%`;

  for (const apple of seedApples) {
    const top = rankMatches(apple, seedOranges, 3, seedApples);
    if (top.length > 0) {
      const convId = `conversation:seed_${apple.id.split(":")[1] ?? apple.id}`;
      await insertMatchEdges(apple, top.slice(0, 1), convId);
      const best = top[0];
      await insertConversation({
        id: convId,
        incomingFruitId: apple.id,
        incomingFruitType: apple.type,
        incomingFruitName: apple.name,
        incomingFruit: apple,
        attributesMessage: apple.attributesText ?? communicateAttributes(apple),
        preferencesMessage: apple.preferencesText ?? communicatePreferences(apple),
        topMatches: top,
        llmToIncoming: `Seed baseline match for ${apple.name}: your #1 partner is ${best.partner.name} at ${pct(best.mutualScore)} mutual compatibility (Apple→Orange ${pct(best.appleToOrangeScore)}, Orange→Apple ${pct(best.orangeToAppleScore)}, confidence ${pct(best.confidence)}). Click "New Conversation" above to run live LLM narration.`,
        llmToPartner: `Seed baseline notification for ${best.partner.name}: ${apple.name} matched with you at ${pct(best.mutualScore)} mutual compatibility across the initial 40-fruit basket.`,
        llmProvider: "seed-baseline",
        latencyMs: 12,
        createdAt: apple.createdAt ?? new Date().toISOString(),
      });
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

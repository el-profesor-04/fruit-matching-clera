import { NextResponse } from "next/server";
import rawFruits from "../../../../data/raw_apples_and_oranges.json";
import {
  communicateAttributes,
  communicatePreferences,
  ensureSchema,
  generateFruitName,
  getFruitsByType,
  insertConversation,
  insertFruit,
  insertMatchEdges,
  rankMatches,
  surrealQuery,
  type Fruit,
} from "@/lib/engine";

export async function POST(req: Request) {
  try {
    let reset = false;
    try {
      const body = (await req.json()) as { reset?: boolean };
      reset = Boolean(body.reset);
    } catch {
      // Optional body
    }

    await ensureSchema();

    if (reset) {
      await surrealQuery("DELETE matched_with; DELETE conversation; DELETE fruit;");
    }

    const fruits = rawFruits as Fruit[];
    let appleIdx = 0;
    let orangeIdx = 0;

    for (const fruit of fruits) {
      const idx = fruit.type === "apple" ? appleIdx++ : orangeIdx++;
      const id = `fruit:seed_${fruit.type}_${idx + 1}`;
      const name = generateFruitName(fruit.type, idx);

      await insertFruit({
        id,
        name,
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

    // Run initial two-sided matching across the 20 seed apples -> 20 seed oranges
    // and populate initial conversations so the entire UI is rich on first load.
    const [seedApples, seedOranges] = await Promise.all([
      getFruitsByType("apple"),
      getFruitsByType("orange"),
    ]);
    let seededMatches = 0;
    for (const apple of seedApples) {
      const top = rankMatches(apple, seedOranges, 3, seedApples);
      if (top.length > 0) {
        const convId = `conversation:seed_${apple.id.split(":")[1] ?? apple.id}`;
        await insertMatchEdges(apple, top.slice(0, 1), convId);
        seededMatches += 1;

        const best = top[0];
        const pct = (n: number) => `${Math.round(n * 100)}%`;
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

    return NextResponse.json({
      ok: true,
      seeded: fruits.length,
      apples: appleIdx,
      oranges: orangeIdx,
      seededMatches,
      reset,
    });
  } catch (error) {
    console.error("Seed error:", error);
    return NextResponse.json(
      {
        error: "Failed to seed SurrealDB",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}

import { NextResponse } from "next/server";
import rawFruits from "../../../../data/raw_apples_and_oranges.json";
import {
  communicateAttributes,
  communicatePreferences,
  ensureSchema,
  generateFruitName,
  getFruitsByType,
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
    // so analytics charts & graph edges are immediately populated on load.
    const [seedApples, seedOranges] = await Promise.all([
      getFruitsByType("apple"),
      getFruitsByType("orange"),
    ]);
    let seededMatches = 0;
    for (const apple of seedApples) {
      const top = rankMatches(apple, seedOranges, 1, seedApples);
      if (top.length > 0) {
        await insertMatchEdges(apple, top, `seed:${apple.id}`);
        seededMatches += top.length;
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

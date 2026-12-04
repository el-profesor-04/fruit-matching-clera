/**
 * Idempotent SurrealDB Seed Script
 *
 * Loads the 40 initial apples & oranges from `data/raw_apples_and_oranges.json`
 * into SurrealDB with deterministic IDs (`fruit:seed_apple_1` .. `fruit:seed_orange_20`)
 * so running it multiple times is safe and idempotent.
 *
 * Usage:
 *   deno run --allow-read --allow-net --allow-env scripts/seed.ts
 *   or: node scripts/seed.mjs
 */

import rawFruits from "../data/raw_apples_and_oranges.json" with { type: "json" };
import {
  communicateAttributes,
  communicatePreferences,
  type Fruit,
} from "../supabase/functions/_shared/generateFruit.ts";
import { generateFruitName } from "../supabase/functions/_shared/matching.ts";
import {
  ensureSchema,
  getSurrealConfig,
  insertFruit,
} from "../supabase/functions/_shared/surreal.ts";

async function main() {
  const config = getSurrealConfig();
  console.log(
    `Seeding SurrealDB at ${config.url} (ns=${config.namespace}, db=${config.database})...`,
  );

  await ensureSchema(config);

  const fruits = rawFruits as Fruit[];
  let appleIdx = 0;
  let orangeIdx = 0;

  for (const fruit of fruits) {
    const idx = fruit.type === "apple" ? appleIdx++ : orangeIdx++;
    const id = `fruit:seed_${fruit.type}_${idx + 1}`;
    const name = generateFruitName(fruit.type, idx);

    await insertFruit(
      {
        id,
        name,
        type: fruit.type,
        attributes: fruit.attributes,
        preferences: fruit.preferences,
        source: "seed",
        attributesText: communicateAttributes(fruit),
        preferencesText: communicatePreferences(fruit),
        createdAt: new Date(Date.now() - (fruits.length - idx) * 60_000).toISOString(),
      },
      config,
    );
  }

  console.log(
    `Seeded ${appleIdx} apples and ${orangeIdx} oranges (${fruits.length} total) into SurrealDB.`,
  );
}

main().catch((err) => {
  console.error("Failed to seed SurrealDB:", err);
  Deno.exit(1);
});

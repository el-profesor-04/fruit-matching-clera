/**
 * End-to-End Incoming Fruit Matchmaking Pipeline
 *
 * Shared by both Supabase Edge Functions (`get-incoming-apple`,
 * `get-incoming-orange`) and the Next.js API layer.
 */

import {
  communicateAttributes,
  communicatePreferences,
  generateApple,
  generateOrange,
  type Fruit,
  type FruitType,
} from "./generateFruit.ts";
import {
  generateFruitName,
  rankMatches,
  type MatchEvaluation,
  type StoredFruit,
} from "./matching.ts";
import {
  ensureSchema,
  getFruitsByType,
  insertConversation,
  insertFruit,
  insertMatchEdges,
  type StoredConversation,
  type SurrealConfig,
} from "./surreal.ts";
import { communicateMatchResults } from "./llm.ts";

export interface IncomingPipelineResult {
  conversation: StoredConversation;
  fruit: StoredFruit;
  attributesMessage: string;
  preferencesMessage: string;
  matches: MatchEvaluation[];
  llm: {
    toIncoming: string;
    toPartner: string;
    provider: string;
  };
  latencyMs: number;
}

export interface ProcessIncomingOptions {
  /** Optional custom fruit payload (defaults to randomly generated fruit) */
  customFruit?: Fruit;
  /** Optional custom display name */
  customName?: string;
  /** Number of top matches to store & return (default: 3) */
  topK?: number;
  /** Optional SurrealDB config override */
  surrealConfig?: SurrealConfig;
}

export async function processIncomingFruit(
  type: FruitType,
  options: ProcessIncomingOptions = {},
): Promise<IncomingPipelineResult> {
  const startedAt = Date.now();
  const topK = options.topK ?? 3;

  // Step 1: Generate a new fruit instance (or use provided custom fruit)
  const rawFruit =
    options.customFruit ?? (type === "apple" ? generateApple() : generateOrange());
  const name = options.customName ?? generateFruitName(type);

  // Step 2: Capture the fruit's natural-language communication
  const attributesMessage = communicateAttributes(rawFruit);
  const preferencesMessage = communicatePreferences(rawFruit);

  // Step 3: Store the new fruit in SurrealDB
  await ensureSchema(options.surrealConfig);
  const storedFruit = await insertFruit(
    {
      ...rawFruit,
      name,
      source: "incoming",
      attributesText: attributesMessage,
      preferencesText: preferencesMessage,
    },
    options.surrealConfig,
  );

  // Step 4: Query live pools from SurrealDB & compute two-sided matches
  const oppositeType: FruitType = type === "apple" ? "orange" : "apple";
  const [candidates, sameTypePool] = await Promise.all([
    getFruitsByType(oppositeType, options.surrealConfig),
    getFruitsByType(type, options.surrealConfig),
  ]);
  const topMatches = rankMatches(storedFruit, candidates, topK, sameTypePool);

  // Step 5: Communicate matching results to BOTH parties via LLM
  const llmResult = await communicateMatchResults(
    storedFruit,
    attributesMessage,
    preferencesMessage,
    topMatches,
  );

  const latencyMs = Date.now() - startedAt;
  const conversationId = `conversation:${crypto.randomUUID().replace(/-/g, "")}`;

  // Persist SurrealDB graph edges (`fruit -> matched_with -> fruit`) and conversation record
  await insertMatchEdges(
    storedFruit,
    topMatches,
    conversationId,
    options.surrealConfig,
  );

  const conversation = await insertConversation(
    {
      id: conversationId,
      incomingFruitId: storedFruit.id,
      incomingFruitType: type,
      incomingFruitName: storedFruit.name,
      incomingFruit: storedFruit,
      attributesMessage,
      preferencesMessage,
      topMatches,
      llmToIncoming: llmResult.toIncoming,
      llmToPartner: llmResult.toPartner,
      llmProvider: llmResult.provider,
      latencyMs,
      createdAt: new Date().toISOString(),
    },
    options.surrealConfig,
  );

  return {
    conversation,
    fruit: storedFruit,
    attributesMessage,
    preferencesMessage,
    matches: topMatches,
    llm: {
      toIncoming: llmResult.toIncoming,
      toPartner: llmResult.toPartner,
      provider: llmResult.provider,
    },
    latencyMs,
  };
}

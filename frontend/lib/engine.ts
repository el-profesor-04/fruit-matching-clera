/**
 * Frontend-compatible re-export / bridge to the shared matchmaking engine
 * and SurrealDB client.
 *
 * Imports directly from `../../supabase/functions/_shared/` so there is a
 * single source of truth for fruit generation, two-sided harmonic scoring,
 * Hungarian global benchmarking, and SurrealDB queries.
 */

export {
  generateFruit,
  generateApple,
  generateOrange,
  communicateAttributes,
  communicatePreferences,
  type Fruit,
  type FruitType,
  type FruitAttributes,
  type FruitPreferences,
  type NumberRange,
  type ShineFactor,
} from "../../supabase/functions/_shared/generateFruit";

export {
  evaluateDirectionalMatch,
  computeMutualScore,
  evaluatePair,
  rankMatches,
  computeGlobalBenchmark,
  generateFruitName,
  type AttributeKey,
  type AttributeMatchStatus,
  type AttributeEvaluation,
  type DirectionalScore,
  type StoredFruit,
  type MatchEvaluation,
  type GlobalBenchmarkResult,
} from "../../supabase/functions/_shared/matching";

export {
  getSurrealConfig,
  surrealQuery,
  ensureSchema,
  insertFruit,
  getFruitsByType,
  insertMatchEdges,
  getRecentMatches,
  insertConversation,
  getRecentConversations,
  type SurrealConfig,
  type StoredMatchEdge,
  type StoredConversation,
} from "../../supabase/functions/_shared/surreal";

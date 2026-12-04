/**
 * Lightweight, runtime-agnostic SurrealDB HTTP client.
 *
 * Works identically in Deno (Supabase Edge Functions) and Node.js (Next.js API
 * routes & seed scripts) via SurrealDB's native `/sql` HTTP endpoint.
 *
 * Models fruits as `fruit` records, matches as SurrealDB graph edges
 * (`RELATE fruit:a -> matched_with -> fruit:o`), and dialogues as `conversation`
 * records.
 */

import type {
  MatchEvaluation,
  StoredFruit,
} from "./matching.ts";
import type { FruitType } from "./generateFruit.ts";

// ============================================================================
// Configuration
// ============================================================================

export interface SurrealConfig {
  url: string;
  namespace: string;
  database: string;
  username: string;
  password: string;
}

function getEnv(key: string, fallback: string): string {
  // Deno runtime
  const denoEnv = (globalThis as { Deno?: { env?: { get: (k: string) => string | undefined } } })
    .Deno?.env;
  if (denoEnv) {
    return denoEnv.get(key) ?? fallback;
  }
  // Node.js runtime
  const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env;
  if (nodeEnv) {
    return nodeEnv[key] ?? fallback;
  }
  return fallback;
}

export function getSurrealConfig(): SurrealConfig {
  return {
    url: getEnv("SURREAL_URL", "http://127.0.0.1:8000").replace(/\/$/, ""),
    namespace: getEnv("SURREAL_NS", "clera"),
    database: getEnv("SURREAL_DB", "matchmaking"),
    username: getEnv("SURREAL_USER", "root"),
    password: getEnv("SURREAL_PASS", "root"),
  };
}

// ============================================================================
// Low-level SQL Execution
// ============================================================================

interface SurrealSqlResult<T = unknown> {
  status: "OK" | "ERR";
  time: string;
  result?: T;
  detail?: string;
}

export async function surrealQuery<T = unknown>(
  sql: string,
  config: SurrealConfig = getSurrealConfig(),
  options?: { omitNsDb?: boolean },
): Promise<SurrealSqlResult<T>[]> {
  const credentials = btoa(`${config.username}:${config.password}`);
  const headers: Record<string, string> = {
    "Accept": "application/json",
    "Content-Type": "text/plain",
    "Authorization": `Basic ${credentials}`,
  };
  if (!options?.omitNsDb) {
    headers["surreal-ns"] = config.namespace;
    headers["surreal-db"] = config.database;
  }

  const response = await fetch(`${config.url}/sql`, {
    method: "POST",
    headers,
    body: sql,
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `SurrealDB HTTP ${response.status}: ${body || response.statusText}`,
    );
  }

  const results = (await response.json()) as SurrealSqlResult<T>[];
  for (const res of results) {
    if (res.status === "ERR") {
      throw new Error(`SurrealQL error: ${res.detail ?? JSON.stringify(res)}`);
    }
  }
  return results;
}

// ============================================================================
// Schema Initialization
// ============================================================================

export const SURREAL_SCHEMA_SQL = `
DEFINE TABLE IF NOT EXISTS fruit SCHEMALESS;
DEFINE INDEX IF NOT EXISTS idx_fruit_type ON TABLE fruit COLUMNS type;

DEFINE TABLE IF NOT EXISTS matched_with TYPE RELATION IN fruit OUT fruit SCHEMALESS;
DEFINE INDEX IF NOT EXISTS idx_match_created ON TABLE matched_with COLUMNS createdAt;

DEFINE TABLE IF NOT EXISTS conversation SCHEMALESS;
DEFINE INDEX IF NOT EXISTS idx_conv_created ON TABLE conversation COLUMNS createdAt;
`;

export async function ensureSchema(
  config: SurrealConfig = getSurrealConfig(),
): Promise<void> {
  const bootstrapSql = `
    DEFINE NAMESPACE IF NOT EXISTS \`${config.namespace}\`;
    USE NS \`${config.namespace}\`;
    DEFINE DATABASE IF NOT EXISTS \`${config.database}\`;
    USE DB \`${config.database}\`;
    ${SURREAL_SCHEMA_SQL}
  `;
  await surrealQuery(bootstrapSql, config, { omitNsDb: true });
}

// ============================================================================
// Domain Queries
// ============================================================================

function recordId(table: string, rawId?: string): string {
  if (!rawId) {
    return `${table}:\`${crypto.randomUUID().replace(/-/g, "")}\``;
  }
  if (rawId.includes(":")) {
    const [tbl, key] = rawId.split(":", 2);
    const cleanKey = key.replace(/^`|`$/g, "");
    return `${tbl}:\`${cleanKey}\``;
  }
  return `${table}:\`${rawId}\``;
}

function normalizeId(id: unknown): string {
  if (typeof id === "string") return id;
  if (id && typeof id === "object" && "tb" in id && "id" in id) {
    const rec = id as { tb: string; id: string };
    return `${rec.tb}:${rec.id}`;
  }
  return String(id ?? "");
}

function normalizeFruit(raw: Record<string, unknown>): StoredFruit {
  return {
    id: normalizeId(raw.id),
    name: String(raw.name ?? "Unnamed Fruit"),
    type: raw.type as FruitType,
    attributes: raw.attributes as StoredFruit["attributes"],
    preferences: raw.preferences as StoredFruit["preferences"],
    source: raw.source as StoredFruit["source"],
    attributesText: raw.attributesText as string | undefined,
    preferencesText: raw.preferencesText as string | undefined,
    createdAt: raw.createdAt as string | undefined,
  };
}

export async function insertFruit(
  fruit: Omit<StoredFruit, "id"> & { id?: string },
  config: SurrealConfig = getSurrealConfig(),
): Promise<StoredFruit> {
  const idExpr = recordId("fruit", fruit.id);
  const payload = {
    name: fruit.name,
    type: fruit.type,
    attributes: fruit.attributes,
    preferences: fruit.preferences,
    source: fruit.source ?? "incoming",
    attributesText: fruit.attributesText ?? "",
    preferencesText: fruit.preferencesText ?? "",
    createdAt: fruit.createdAt ?? new Date().toISOString(),
  };

  const res = await surrealQuery<Record<string, unknown>[]>(
    `UPSERT ${idExpr} CONTENT ${JSON.stringify(payload)};`,
    config,
  );
  const created = res[0]?.result?.[0];
  if (!created) {
    throw new Error("SurrealDB did not return inserted fruit record");
  }
  return normalizeFruit(created);
}

export async function getFruitsByType(
  type?: FruitType,
  config: SurrealConfig = getSurrealConfig(),
): Promise<StoredFruit[]> {
  const sql = type
    ? `SELECT * FROM fruit WHERE type = ${JSON.stringify(type)} ORDER BY createdAt DESC;`
    : `SELECT * FROM fruit ORDER BY createdAt DESC;`;
  const res = await surrealQuery<Record<string, unknown>[]>(sql, config);
  const rows = res[0]?.result ?? [];
  return rows.map(normalizeFruit);
}

export interface StoredMatchEdge {
  id: string;
  appleId: string;
  orangeId: string;
  appleName: string;
  orangeName: string;
  appleToOrangeScore: number;
  orangeToAppleScore: number;
  mutualScore: number;
  confidence: number;
  dealbreakerViolated: boolean;
  rank: number;
  initiatedBy: FruitType;
  conversationId: string;
  appleToOrange: MatchEvaluation["appleToOrange"];
  orangeToApple: MatchEvaluation["orangeToApple"];
  createdAt: string;
}

export async function insertMatchEdges(
  incoming: StoredFruit,
  matches: MatchEvaluation[],
  conversationId: string,
  config: SurrealConfig = getSurrealConfig(),
): Promise<StoredMatchEdge[]> {
  if (matches.length === 0) return [];

  const createdAt = new Date().toISOString();
  const statements = matches.map((m, idx) => {
    const apple = incoming.type === "apple" ? incoming : m.partner;
    const orange = incoming.type === "orange" ? incoming : m.partner;
    const inExpr = recordId("fruit", apple.id);
    const outExpr = recordId("fruit", orange.id);

    const content = {
      appleId: apple.id,
      orangeId: orange.id,
      appleName: apple.name,
      orangeName: orange.name,
      appleToOrangeScore: m.appleToOrangeScore,
      orangeToAppleScore: m.orangeToAppleScore,
      mutualScore: m.mutualScore,
      confidence: m.confidence,
      dealbreakerViolated: m.dealbreakerViolated,
      rank: idx + 1,
      initiatedBy: incoming.type,
      conversationId,
      appleToOrange: m.appleToOrange,
      orangeToApple: m.orangeToApple,
      createdAt,
    };

    return `RELATE ${inExpr}->matched_with->${outExpr} CONTENT ${JSON.stringify(content)};`;
  });

  const results = await surrealQuery<Record<string, unknown>[]>(
    statements.join("\n"),
    config,
  );

  return results
    .map((r) => r.result?.[0])
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((row) => ({
      ...(row as unknown as StoredMatchEdge),
      id: normalizeId(row.id),
    }));
}

export async function getRecentMatches(
  limit = 100,
  config: SurrealConfig = getSurrealConfig(),
): Promise<StoredMatchEdge[]> {
  const res = await surrealQuery<Record<string, unknown>[]>(
    `SELECT * FROM matched_with ORDER BY createdAt DESC LIMIT ${Math.max(1, Math.min(500, limit))};`,
    config,
  );
  const rows = res[0]?.result ?? [];
  return rows.map((row) => ({
    ...(row as unknown as StoredMatchEdge),
    id: normalizeId(row.id),
  }));
}

export interface StoredConversation {
  id: string;
  incomingFruitId: string;
  incomingFruitType: FruitType;
  incomingFruitName: string;
  incomingFruit: StoredFruit;
  attributesMessage: string;
  preferencesMessage: string;
  topMatches: MatchEvaluation[];
  llmToIncoming: string;
  llmToPartner: string;
  llmProvider: string;
  latencyMs: number;
  createdAt: string;
}

export async function insertConversation(
  conversation: Omit<StoredConversation, "id"> & { id?: string },
  config: SurrealConfig = getSurrealConfig(),
): Promise<StoredConversation> {
  const idExpr = recordId("conversation", conversation.id);
  const payload = {
    ...conversation,
    createdAt: conversation.createdAt ?? new Date().toISOString(),
  };
  delete (payload as { id?: string }).id;

  const res = await surrealQuery<Record<string, unknown>[]>(
    `UPSERT ${idExpr} CONTENT ${JSON.stringify(payload)};`,
    config,
  );
  const row = res[0]?.result?.[0];
  if (!row) {
    throw new Error("SurrealDB did not return inserted conversation record");
  }
  return {
    ...(row as unknown as StoredConversation),
    id: normalizeId(row.id),
  };
}

export async function getRecentConversations(
  limit = 30,
  config: SurrealConfig = getSurrealConfig(),
): Promise<StoredConversation[]> {
  const res = await surrealQuery<Record<string, unknown>[]>(
    `SELECT * FROM conversation ORDER BY createdAt DESC LIMIT ${Math.max(1, Math.min(100, limit))};`,
    config,
  );
  const rows = res[0]?.result ?? [];
  return rows.map((row) => ({
    ...(row as unknown as StoredConversation),
    id: normalizeId(row.id),
  }));
}

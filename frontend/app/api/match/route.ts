import { NextResponse } from "next/server";
import {
  communicateAttributes,
  communicatePreferences,
  ensureSchema,
  generateApple,
  generateFruitName,
  generateOrange,
  getFruitsByType,
  insertConversation,
  insertFruit,
  insertMatchEdges,
  rankMatches,
  type FruitType,
  type StoredConversation,
} from "@/lib/engine";
import { generateMatchCommunication } from "@/lib/llm";

async function runSingleMatch(type: FruitType): Promise<StoredConversation> {
  // If user configured a running Supabase Edge Functions server, call it directly
  const edgeBase = process.env.SUPABASE_FUNCTIONS_URL?.replace(/\/$/, "");
  if (edgeBase) {
    const fnName =
      type === "apple" ? "get-incoming-apple" : "get-incoming-orange";
    const res = await fetch(`${edgeBase}/${fnName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topK: 3 }),
    });
    if (res.ok) {
      const data = (await res.json()) as { conversation: StoredConversation };
      if (data.conversation) return data.conversation;
    }
  }

  // Direct SurrealDB + Vercel AI SDK execution (same pipeline as edge functions)
  const startedAt = Date.now();
  const rawFruit = type === "apple" ? generateApple() : generateOrange();
  const name = generateFruitName(type);

  const attributesMessage = communicateAttributes(rawFruit);
  const preferencesMessage = communicatePreferences(rawFruit);

  await ensureSchema();
  const storedFruit = await insertFruit({
    ...rawFruit,
    name,
    source: "incoming",
    attributesText: attributesMessage,
    preferencesText: preferencesMessage,
  });

  const oppositeType: FruitType = type === "apple" ? "orange" : "apple";
  const [candidates, sameTypePool] = await Promise.all([
    getFruitsByType(oppositeType),
    getFruitsByType(type),
  ]);
  const topMatches = rankMatches(storedFruit, candidates, 3, sameTypePool);

  const llmResult = await generateMatchCommunication(
    storedFruit,
    attributesMessage,
    preferencesMessage,
    topMatches,
  );

  const latencyMs = Date.now() - startedAt;
  const conversationId = `conversation:${crypto.randomUUID().replace(/-/g, "")}`;

  await insertMatchEdges(storedFruit, topMatches, conversationId);

  return insertConversation({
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
  });
}

export async function POST(req: Request) {
  try {
    let requestedType: "apple" | "orange" | "random" = "random";
    let count = 1;

    try {
      const body = (await req.json()) as {
        type?: "apple" | "orange" | "random";
        count?: number;
      };
      if (body.type === "apple" || body.type === "orange" || body.type === "random") {
        requestedType = body.type;
      }
      if (typeof body.count === "number" && Number.isFinite(body.count)) {
        count = Math.max(1, Math.min(10, Math.floor(body.count)));
      }
    } catch {
      // Defaults
    }

    const conversations: StoredConversation[] = [];
    for (let i = 0; i < count; i++) {
      const fruitType: FruitType =
        requestedType === "random"
          ? Math.random() < 0.5
            ? "apple"
            : "orange"
          : requestedType;
      const conv = await runSingleMatch(fruitType);
      conversations.push(conv);
    }

    return NextResponse.json({
      ok: true,
      conversation: conversations[conversations.length - 1],
      conversations,
    });
  } catch (error) {
    console.error("Match API error:", error);
    return NextResponse.json(
      {
        error: "Failed to run matchmaking pipeline",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}

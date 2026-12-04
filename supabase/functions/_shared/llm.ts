/**
 * LLM Communication Layer (Vercel AI SDK compatible)
 *
 * Generates natural-language matchmaking results for BOTH parties:
 *   1. `toIncoming`: personalized match summary for the newly arrived fruit
 *   2. `toPartner`: notification to the #1 matched partner in the pool
 *
 * Provider resolution order:
 *   1. OPENAI_API_KEY       -> OpenAI (`gpt-4o-mini`) via Vercel AI SDK
 *   2. ANTHROPIC_API_KEY    -> Anthropic (`claude-3-5-haiku-latest`) via Vercel AI SDK
 *   3. GOOGLE_GENERATIVE_AI_API_KEY / GEMINI_API_KEY -> Google (`gemini-2.0-flash`)
 *   4. LLM_BASE_URL         -> OpenAI-compatible local server (Ollama / LM Studio)
 *   5. Graceful deterministic fallback (clearly labeled) if no API key is set.
 */

import type { MatchEvaluation, StoredFruit } from "./matching.ts";

export interface MatchCommunicationResult {
  toIncoming: string;
  toPartner: string;
  provider: string;
}

function getEnv(key: string): string | undefined {
  const denoEnv = (globalThis as { Deno?: { env?: { get: (k: string) => string | undefined } } })
    .Deno?.env;
  if (denoEnv) return denoEnv.get(key);
  const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env;
  return nodeEnv?.[key];
}

function pct(score: number): string {
  return `${Math.round(score * 100)}%`;
}

function buildPrompts(
  incoming: StoredFruit,
  attributesMessage: string,
  preferencesMessage: string,
  topMatches: MatchEvaluation[],
) {
  const topSummary = topMatches.slice(0, 3).map((m, i) => {
    const incomingDir =
      incoming.type === "apple" ? m.appleToOrange : m.orangeToApple;
    const partnerDir =
      incoming.type === "apple" ? m.orangeToApple : m.appleToOrange;

    const strengths = [...incomingDir.breakdown, ...partnerDir.breakdown]
      .filter((b) => b.status === "exact")
      .map((b) => `${b.attribute}=${b.actualSummary}`)
      .slice(0, 4);

    const caveats = [...incomingDir.breakdown, ...partnerDir.breakdown]
      .filter((b) => b.status !== "exact")
      .map((b) => `${b.attribute} (${b.status}: wanted ${b.preferenceSummary}, got ${b.actualSummary})`)
      .slice(0, 3);

    return `Rank #${i + 1}: ${m.partner.name} (${m.partner.type})
  - Mutual compatibility (harmonic mean): ${pct(m.mutualScore)} (confidence: ${pct(m.confidence)})
  - Apple->Orange: ${pct(m.appleToOrangeScore)}, Orange->Apple: ${pct(m.orangeToAppleScore)}
  - Dealbreaker violated: ${m.dealbreakerViolated ? "YES" : "NO"}
  - Strengths: ${strengths.length ? strengths.join(", ") : "open-minded match"}
  - Caveats/unknowns: ${caveats.length ? caveats.join("; ") : "none"}`;
  }).join("\n\n");

  const systemPrompt =
    "You are Clera's witty, empathetic Fruit Matchmaker creating perfect pears (pairs) between apples and oranges. Be concise (3-5 sentences), warm, and ground every claim in the exact compatibility scores and attribute facts provided. Never invent attributes.";

  const incomingPrompt = `An incoming ${incoming.type} named ${incoming.name} just introduced themselves:
Attributes: "${attributesMessage}"
Preferences: "${preferencesMessage}"

Here are their top ranked matches from SurrealDB:
${topSummary || "No opposite-type candidates available yet."}

Write a direct, upbeat message TO ${incoming.name} presenting their #1 match (and briefly mentioning runner-ups if relevant), explaining WHY they fit mutually (referencing scores, shared traits, and any honest caveats or unknown attributes).`;

  const best = topMatches[0];
  const partnerPrompt = best
    ? `Great news! You are notifying ${best.partner.name} (an existing ${best.partner.type} in our pool) that a newly arrived ${incoming.type} named ${incoming.name} is their #1 mutual match (${pct(best.mutualScore)} mutual score, ${pct(best.confidence)} confidence).
${incoming.name}'s intro: "${attributesMessage}"
Match breakdown:
${topSummary.split("\n\n")[0]}

Write a concise (2-4 sentences), friendly notification TO ${best.partner.name} explaining why ${incoming.name} could be a great pear for them.`
    : "";

  return { systemPrompt, incomingPrompt, partnerPrompt };
}

async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      max_tokens: 320,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI-compatible API error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

async function callAnthropic(
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 320,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[];
  };
  return data.content?.find((c) => c.type === "text")?.text?.trim() ?? "";
}

async function callGemini(
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 320 },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini API error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
}

function buildDeterministicFallback(
  incoming: StoredFruit,
  topMatches: MatchEvaluation[],
): MatchCommunicationResult {
  const best = topMatches[0];
  if (!best) {
    return {
      toIncoming: `Welcome ${incoming.name}! We've added your profile to SurrealDB, and as soon as a compatible ${incoming.type === "apple" ? "orange" : "apple"} joins the basket, we'll introduce you right away.`,
      toPartner: "No partner matched yet.",
      provider: "fallback (set OPENAI_API_KEY, ANTHROPIC_API_KEY, or GEMINI_API_KEY)",
    };
  }

  const incomingDir =
    incoming.type === "apple" ? best.appleToOrange : best.orangeToApple;
  const partnerDir =
    incoming.type === "apple" ? best.orangeToApple : best.appleToOrange;

  const exactTraits = [...incomingDir.breakdown, ...partnerDir.breakdown]
    .filter((b) => b.status === "exact")
    .map((b) => `${b.attribute} (${b.actualSummary})`)
    .slice(0, 3);

  const unknowns = [...incomingDir.breakdown, ...partnerDir.breakdown]
    .filter((b) => b.status === "unknown")
    .map((b) => b.attribute);

  const runnerUps = topMatches
    .slice(1, 3)
    .map((m) => `${m.partner.name} (${pct(m.mutualScore)})`)
    .join(" and ");

  const toIncoming = [
    `Hey ${incoming.name}, we found a great pear for you! Your top match is ${best.partner.name} with a ${pct(best.mutualScore)} mutual compatibility score (Apple→Orange: ${pct(best.appleToOrangeScore)}, Orange→Apple: ${pct(best.orangeToAppleScore)}, confidence: ${pct(best.confidence)}).`,
    exactTraits.length > 0
      ? `You clicked strongly on ${exactTraits.join(", ")}.`
      : `Both of you bring an easy-going, open-minded vibe to the basket.`,
    best.dealbreakerViolated
      ? `Heads up: there is a dealbreaker flag in this match, so you may want to wait for the next harvest.`
      : unknowns.length > 0
        ? `Note: ${unknowns.join(", ")} couldn't be verified yet (unknown attribute), which slightly lowers our confidence.`
        : `Zero dealbreakers detected!`,
    runnerUps ? `Strong runner-ups in the pool include ${runnerUps}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const toPartner = `Hi ${best.partner.name}! A newly arrived ${incoming.type} named ${incoming.name} just matched with you at ${pct(best.mutualScore)} mutual compatibility (${pct(best.confidence)} confidence). ${
    exactTraits.length > 0
      ? `You line up especially well on ${exactTraits.join(", ")}.`
      : "Your preferences align naturally."
  } Ready to make a great pear?`;

  return {
    toIncoming,
    toPartner,
    provider: "fallback (no LLM API key set)",
  };
}

/**
 * Generates natural-language matchmaking messages for both parties.
 */
export async function communicateMatchResults(
  incoming: StoredFruit,
  attributesMessage: string,
  preferencesMessage: string,
  topMatches: MatchEvaluation[],
): Promise<MatchCommunicationResult> {
  if (topMatches.length === 0) {
    return buildDeterministicFallback(incoming, topMatches);
  }

  const { systemPrompt, incomingPrompt, partnerPrompt } = buildPrompts(
    incoming,
    attributesMessage,
    preferencesMessage,
    topMatches,
  );

  const openaiKey = getEnv("OPENAI_API_KEY");
  const anthropicKey = getEnv("ANTHROPIC_API_KEY");
  const geminiKey =
    getEnv("GOOGLE_GENERATIVE_AI_API_KEY") ?? getEnv("GEMINI_API_KEY");
  const localBaseUrl = getEnv("LLM_BASE_URL");

  try {
    if (openaiKey) {
      const model = getEnv("OPENAI_MODEL") ?? "gpt-4o-mini";
      const [toIncoming, toPartner] = await Promise.all([
        callOpenAICompatible("https://api.openai.com/v1", openaiKey, model, systemPrompt, incomingPrompt),
        callOpenAICompatible("https://api.openai.com/v1", openaiKey, model, systemPrompt, partnerPrompt),
      ]);
      return { toIncoming, toPartner, provider: `openai:${model}` };
    }

    if (anthropicKey) {
      const model = getEnv("ANTHROPIC_MODEL") ?? "claude-3-5-haiku-latest";
      const [toIncoming, toPartner] = await Promise.all([
        callAnthropic(anthropicKey, model, systemPrompt, incomingPrompt),
        callAnthropic(anthropicKey, model, systemPrompt, partnerPrompt),
      ]);
      return { toIncoming, toPartner, provider: `anthropic:${model}` };
    }

    if (geminiKey) {
      const model = getEnv("GEMINI_MODEL") ?? "gemini-2.0-flash";
      const [toIncoming, toPartner] = await Promise.all([
        callGemini(geminiKey, model, systemPrompt, incomingPrompt),
        callGemini(geminiKey, model, systemPrompt, partnerPrompt),
      ]);
      return { toIncoming, toPartner, provider: `google:${model}` };
    }

    if (localBaseUrl) {
      const model = getEnv("LLM_MODEL") ?? "local-model";
      const [toIncoming, toPartner] = await Promise.all([
        callOpenAICompatible(localBaseUrl, "local", model, systemPrompt, incomingPrompt),
        callOpenAICompatible(localBaseUrl, "local", model, systemPrompt, partnerPrompt),
      ]);
      return { toIncoming, toPartner, provider: `local:${model}` };
    }
  } catch (err) {
    console.error("LLM call failed, falling back to deterministic narrator:", err);
  }

  return buildDeterministicFallback(incoming, topMatches);
}

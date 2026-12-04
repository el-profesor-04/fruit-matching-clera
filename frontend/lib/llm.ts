/**
 * Vercel AI SDK Matchmaking Narrator
 *
 * Uses `generateText` from `ai` with OpenAI, Anthropic, Google Gemini, or
 * a local OpenAI-compatible server (e.g. LM Studio running Gemma 4 E4B).
 *
 * Generates BOTH party messages (`toIncoming` and `toPartner`) in a SINGLE
 * LLM call for ~2x faster local inference, and sanitizes output to guarantee
 * clean plain text (no stray LaTeX like `$\le$`).
 */

import { generateText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { MatchEvaluation, StoredFruit } from "./engine";

export interface MatchCommunicationResult {
  toIncoming: string;
  toPartner: string;
  provider: string;
}

function pct(score: number): string {
  return `${Math.round(score * 100)}%`;
}

function plainRange(summary: string): string {
  return summary
    .replace(/≤\s*/g, "at most ")
    .replace(/≥\s*/g, "at least ")
    .replace(/–/g, " to ");
}

function sanitizeLlmText(text: string): string {
  return text
    .replace(/\$\\le\s*([^$]+)\$/g, "at most $1")
    .replace(/\$\\ge\s*([^$]+)\$/g, "at least $1")
    .replace(/\\le\b/g, "at most")
    .replace(/\\ge\b/g, "at least")
    .replace(/\$([^$]+)\$/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function buildSinglePrompt(
  incoming: StoredFruit,
  topMatches: MatchEvaluation[],
) {
  const best = topMatches[0];
  const topSummary = topMatches
    .slice(0, 3)
    .map((m, i) => {
      const incomingDir =
        incoming.type === "apple" ? m.appleToOrange : m.orangeToApple;
      const partnerDir =
        incoming.type === "apple" ? m.orangeToApple : m.appleToOrange;

      const strengths = [...incomingDir.breakdown, ...partnerDir.breakdown]
        .filter((b) => b.status === "exact")
        .map((b) => `${b.attribute}=${b.actualSummary}`)
        .slice(0, 3);

      const caveats = [...incomingDir.breakdown, ...partnerDir.breakdown]
        .filter((b) => b.status !== "exact")
        .map(
          (b) =>
            `${b.attribute} (${b.status}: wanted ${plainRange(b.preferenceSummary)}, actual ${b.actualSummary})`,
        )
        .slice(0, 2);

      return `#${i + 1} ${m.partner.name} (${m.partner.type}): mutual=${pct(m.mutualScore)}, A->O=${pct(m.appleToOrangeScore)}, O->A=${pct(m.orangeToAppleScore)}, conf=${pct(m.confidence)}, dealbreaker=${m.dealbreakerViolated ? "yes" : "no"}, strengths=[${strengths.join(", ") || "open-minded"}], caveats=[${caveats.join("; ") || "none"}]`;
    })
    .join("\n");

  const systemPrompt =
    "You are Clera's friendly Fruit Matchmaker. Write plain English ONLY. NEVER use LaTeX, dollar-sign math (no $\\le$ or $\\ge$), or markdown bolding. Keep each message to 2-3 crisp sentences grounded in the exact numbers given.";

  const userPrompt = `Incoming ${incoming.type}: ${incoming.name}
Top matches:
${topSummary}

Return ONLY valid JSON with two string fields:
{
  "toIncoming": "2-3 warm sentences TO ${incoming.name} introducing #1 match ${best.partner.name} (${pct(best.mutualScore)} mutual), key strengths, any caveat, and briefly naming runner-ups.",
  "toPartner": "2 concise sentences TO ${best.partner.name} notifying them that ${incoming.name} just arrived as a ${pct(best.mutualScore)} mutual match and why they fit."
}`;

  return { systemPrompt, userPrompt };
}

function buildFallback(
  incoming: StoredFruit,
  topMatches: MatchEvaluation[],
): MatchCommunicationResult {
  const best = topMatches[0];
  if (!best) {
    return {
      toIncoming: `Welcome ${incoming.name}! You're stored in SurrealDB and waiting for your first compatible ${incoming.type === "apple" ? "orange" : "apple"}.`,
      toPartner: "No partner available in the basket yet.",
      provider: "fallback (no LLM configured)",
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
    `Hey ${incoming.name}, we found a great pear for you! Your #1 match is ${best.partner.name} at ${pct(best.mutualScore)} mutual compatibility (Apple→Orange: ${pct(best.appleToOrangeScore)}, Orange→Apple: ${pct(best.orangeToAppleScore)}, confidence: ${pct(best.confidence)}).`,
    exactTraits.length > 0
      ? `You aligned directly on ${exactTraits.join(", ")}.`
      : `Both of you bring an easy-going, flexible profile to the match.`,
    best.dealbreakerViolated
      ? `Heads up: a dealbreaker flag was triggered, so consider waiting for the next harvest.`
      : unknowns.length > 0
        ? `Note: ${unknowns.join(", ")} is currently unknown, slightly reducing our confidence score.`
        : `Zero dealbreakers detected!`,
    runnerUps ? `Runner-ups in the pool: ${runnerUps}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const toPartner = `Hi ${best.partner.name}! A newly arrived ${incoming.type} named ${incoming.name} just matched with you at ${pct(best.mutualScore)} mutual compatibility (${pct(best.confidence)} confidence). ${
    exactTraits.length > 0
      ? `You line up especially well on ${exactTraits.join(", ")}.`
      : "Your preferences align smoothly."
  } Ready to make a perfect pear?`;

  return {
    toIncoming,
    toPartner,
    provider: "fallback (no LLM configured)",
  };
}

function parseDualJson(raw: string): { toIncoming?: string; toPartner?: string } | null {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as {
      toIncoming?: string;
      toPartner?: string;
    };
  } catch {
    return null;
  }
}

function resolveModel() {
  if (process.env.OPENAI_API_KEY) {
    const modelName = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
    const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
    return { model: openai(modelName), label: `openai:${modelName}` };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    const modelName = process.env.ANTHROPIC_MODEL ?? "claude-3-5-haiku-latest";
    const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    return { model: anthropic(modelName), label: `anthropic:${modelName}` };
  }
  const geminiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GEMINI_API_KEY;
  if (geminiKey) {
    const modelName = process.env.GEMINI_MODEL ?? "gemini-2.0-flash";
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    return { model: google(modelName), label: `google:${modelName}` };
  }
  if (process.env.LLM_BASE_URL) {
    const modelName = process.env.LLM_MODEL ?? "local-model";
    const local = createOpenAI({
      baseURL: process.env.LLM_BASE_URL,
      apiKey: process.env.LLM_API_KEY ?? "local",
    });
    return { model: local.chat(modelName), label: `local:${modelName}` };
  }
  return null;
}

export async function generateMatchCommunication(
  incoming: StoredFruit,
  _attributesMessage: string,
  _preferencesMessage: string,
  topMatches: MatchEvaluation[],
): Promise<MatchCommunicationResult> {
  if (topMatches.length === 0) {
    return buildFallback(incoming, topMatches);
  }

  const resolved = resolveModel();
  if (!resolved) {
    return buildFallback(incoming, topMatches);
  }

  const { systemPrompt, userPrompt } = buildSinglePrompt(incoming, topMatches);

  try {
    const res = await generateText({
      model: resolved.model,
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.6,
      maxOutputTokens: 1024,
    });

    const parsed = parseDualJson(res.text);
    const fallback = buildFallback(incoming, topMatches);

    return {
      toIncoming: parsed?.toIncoming
        ? sanitizeLlmText(parsed.toIncoming)
        : sanitizeLlmText(res.text) || fallback.toIncoming,
      toPartner: parsed?.toPartner
        ? sanitizeLlmText(parsed.toPartner)
        : fallback.toPartner,
      provider: resolved.label,
    };
  } catch (err) {
    console.error("Vercel AI SDK call failed, using fallback narrator:", err);
    return buildFallback(incoming, topMatches);
  }
}

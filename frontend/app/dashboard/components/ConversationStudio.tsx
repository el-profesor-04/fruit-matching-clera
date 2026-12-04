"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  CheckCircle2,
  Clock,
  HelpCircle,
  MessageSquare,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  AttributeEvaluation,
  MatchEvaluation,
  StoredConversation,
} from "@/lib/engine";

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function statusPillClasses(status: AttributeEvaluation["status"]): string {
  switch (status) {
    case "exact":
      return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
    case "partial":
      return "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30";
    case "unknown":
      return "bg-zinc-500/12 text-zinc-600 dark:text-zinc-300 border-zinc-500/30";
    case "dealbreaker":
      return "bg-rose-600/20 text-rose-700 dark:text-rose-300 border-rose-500/50 font-semibold";
    case "mismatch":
      return "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30";
  }
}

function StatusIcon({ status }: { status: AttributeEvaluation["status"] }) {
  switch (status) {
    case "exact":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    case "partial":
      return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
    case "unknown":
      return <HelpCircle className="h-3.5 w-3.5 shrink-0" />;
    case "dealbreaker":
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
    case "mismatch":
      return <XCircle className="h-3.5 w-3.5 shrink-0" />;
  }
}

function BreakdownList({
  title,
  items,
  score,
  confidence,
}: {
  title: string;
  items: AttributeEvaluation[];
  score: number;
  confidence: number;
}) {
  return (
    <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-zinc-700 dark:text-zinc-200">
          {title}
        </span>
        <span className="font-mono text-zinc-500">
          score {pct(score)} · conf {pct(confidence)}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="text-xs italic text-muted">
          Open-minded (no strict preferences specified)
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <span
              key={item.attribute}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${statusPillClasses(item.status)}`}
              title={`Wanted: ${item.preferenceSummary} | Actual: ${item.actualSummary} | Score: ${pct(item.score)}`}
            >
              <StatusIcon status={item.status} />
              <span className="font-medium">{item.attribute}:</span>
              <span>{item.actualSummary}</span>
              <span className="opacity-70">({item.preferenceSummary})</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function CandidateCard({
  match,
  rank,
  expanded,
  onToggle,
}: {
  match: MatchEvaluation;
  rank: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const badgeColor =
    match.dealbreakerViolated
      ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30"
      : match.mutualScore >= 0.8
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
        : match.mutualScore >= 0.55
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
          : "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30";

  return (
    <div
      className={`rounded-xl border transition-all ${
        rank === 1
          ? "border-lime-500/40 bg-lime-500/[0.04] dark:border-lime-400/30"
          : "border-zinc-200 dark:border-zinc-800"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-100 font-mono text-xs font-bold dark:bg-zinc-800">
            #{rank}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base">
                {match.partner.type === "apple" ? "🍎" : "🍊"}
              </span>
              <span className="truncate font-semibold">{match.partner.name}</span>
              {rank === 1 && !match.dealbreakerViolated && (
                <span className="rounded-full bg-lime-500/15 px-2 py-0.5 text-[11px] font-medium text-lime-700 dark:text-lime-300">
                  🍐 Top Pear
                </span>
              )}
              {match.dealbreakerViolated && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  Dealbreaker
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-muted">
              <span>🍎→🍊 {pct(match.appleToOrangeScore)}</span>
              <span>🍊→🍎 {pct(match.orangeToAppleScore)}</span>
              <span>conf {pct(match.confidence)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`rounded-lg border px-2.5 py-1 font-mono text-sm font-bold ${badgeColor}`}
          >
            {pct(match.mutualScore)}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="grid grid-cols-1 gap-3 border-t border-zinc-200/70 px-4 py-3 md:grid-cols-2 dark:border-zinc-800/80">
          <BreakdownList
            title="🍎 Apple → 🍊 Orange Preferences"
            items={match.appleToOrange.breakdown}
            score={match.appleToOrangeScore}
            confidence={match.appleToOrange.confidence}
          />
          <BreakdownList
            title="🍊 Orange → 🍎 Apple Preferences"
            items={match.orangeToApple.breakdown}
            score={match.orangeToAppleScore}
            confidence={match.orangeToApple.confidence}
          />
        </div>
      )}
    </div>
  );
}

interface ConversationStudioProps {
  conversations: StoredConversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onStartConversation: (type: "apple" | "orange" | "random", count?: number) => void;
  isRunning: boolean;
  runningLabel: string | null;
}

export function ConversationStudio({
  conversations,
  activeConversationId,
  onSelectConversation,
  onStartConversation,
  isRunning,
  runningLabel,
}: ConversationStudioProps) {
  const [expandedRank, setExpandedRank] = useState<number>(1);
  const active =
    conversations.find((c) => c.id === activeConversationId) ??
    conversations[0] ??
    null;

  return (
    <div className="card p-0 overflow-hidden">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold">
              Live Matchmaking Conversation Visualizer
            </h2>
            <p className="text-xs text-muted">
              Incoming fruit intro → SurrealDB two-sided harmonic scoring → Dual-party LLM narration
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onStartConversation("apple")}
            className="btn-secondary flex items-center gap-1.5 text-xs disabled:opacity-50"
          >
            <span>🍎</span> New Apple
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onStartConversation("orange")}
            className="btn-secondary flex items-center gap-1.5 text-xs disabled:opacity-50"
          >
            <span>🍊</span> New Orange
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onStartConversation("random")}
            className="btn-primary flex items-center gap-1.5 text-xs disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isRunning ? runningLabel ?? "Matching..." : "New Conversation"}
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onStartConversation("random", 5)}
            className="btn-secondary flex items-center gap-1.5 text-xs disabled:opacity-50"
            title="Run 5 random incoming fruits to quickly populate analytics"
          >
            ⚡ Simulate +5
          </button>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left History Rail */}
        <aside className="border-b border-zinc-200 lg:col-span-3 lg:border-b-0 lg:border-r dark:border-zinc-800">
          <div className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted">
            Conversations ({conversations.length})
          </div>
          <div className="max-h-[560px] divide-y divide-zinc-200/70 overflow-y-auto dark:divide-zinc-800/70">
            {conversations.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted">
                No conversations yet. Click <strong>New Conversation</strong> to match your first fruit!
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = active?.id === conv.id;
                const best = conv.topMatches[0];
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      setExpandedRank(1);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? "bg-blue-500/10 border-l-2 border-l-blue-500"
                        : "hover:bg-zinc-100/70 dark:hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        <span>{conv.incomingFruitType === "apple" ? "🍎" : "🍊"}</span>
                        <span className="truncate">{conv.incomingFruitName}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-muted">
                        {best
                          ? `🍐 ${best.partner.name}`
                          : "No partner matched"}
                      </div>
                    </div>
                    {best && (
                      <span className="shrink-0 rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-xs font-semibold dark:bg-zinc-800">
                        {pct(best.mutualScore)}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Conversation Flow */}
        <div className="p-5 lg:col-span-9">
          {!active ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center text-center">
              <div className="text-5xl">🍎 🍐 🍊</div>
              <h3 className="mt-4 text-lg font-semibold">
                Ready to create your first pear
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-muted">
                Start a conversation to generate an incoming fruit, store it in
                SurrealDB, score bidirectional compatibility across the basket,
                and narrate the match via LLM.
              </p>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onStartConversation("random")}
                className="btn-primary mt-5 flex items-center gap-2"
              >
                <Sparkles className="h-4 w-4" />
                Start First Conversation
              </button>
            </div>
          ) : (
            <div className="space-y-5 animate-fade-in">
              {/* Stage 1: Incoming Fruit Intro */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">
                      {active.incomingFruitType === "apple" ? "🍎" : "🍊"}
                    </span>
                    <span className="font-semibold">
                      {active.incomingFruitName}
                    </span>
                    <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {active.incomingFruitId}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{active.latencyMs}ms</span>
                  </div>
                </div>

                <div className="mt-3 space-y-2 text-sm leading-relaxed">
                  <p className="rounded-lg bg-white p-3 shadow-xs dark:bg-zinc-950/60">
                    <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-muted">
                      About me:
                    </span>
                    {active.attributesMessage}
                  </p>
                  <p className="rounded-lg bg-white p-3 shadow-xs dark:bg-zinc-950/60">
                    <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-muted">
                      Looking for:
                    </span>
                    {active.preferencesMessage}
                  </p>
                </div>

                {/* Structured Attributes Strip */}
                {active.incomingFruit?.attributes && (
                  <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
                    {Object.entries(active.incomingFruit.attributes).map(
                      ([k, v]) => (
                        <span
                          key={k}
                          className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                        >
                          {k}:{" "}
                          <strong className="text-zinc-900 dark:text-zinc-100">
                            {v === null ? "null" : String(v)}
                          </strong>
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>

              {/* Stage 2: Ranked Two-Sided Matches */}
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <ArrowLeftRight className="h-4 w-4 text-lime-600 dark:text-lime-400" />
                    <span>
                      Top Ranked Matches (Harmonic Mutual Score · Click to inspect)
                    </span>
                  </div>
                </div>
                <div className="space-y-2.5">
                  {active.topMatches.map((match, idx) => (
                    <CandidateCard
                      key={`${match.appleId}-${match.orangeId}`}
                      match={match}
                      rank={idx + 1}
                      expanded={expandedRank === idx + 1}
                      onToggle={() =>
                        setExpandedRank(expandedRank === idx + 1 ? 0 : idx + 1)
                      }
                    />
                  ))}
                </div>
              </div>

              {/* Stage 3: Dual-Party LLM Communication */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/[0.04] p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                      <Bot className="h-4 w-4" />
                      <span>LLM → {active.incomingFruitName}</span>
                    </div>
                    <span className="truncate rounded-md bg-blue-500/10 px-2 py-0.5 font-mono text-[10px] text-blue-700 dark:text-blue-300">
                      {active.llmProvider}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed">
                    {active.llmToIncoming}
                  </p>
                </div>

                <div className="rounded-xl border border-lime-500/30 bg-lime-500/[0.04] p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-lime-700 dark:text-lime-300">
                      <Bot className="h-4 w-4" />
                      <span>
                        LLM →{" "}
                        {active.topMatches[0]?.partner.name ?? "Matched Partner"}
                      </span>
                    </div>
                    <span className="rounded-md bg-lime-500/15 px-2 py-0.5 font-mono text-[10px] text-lime-700 dark:text-lime-300">
                      Partner Notified
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed">
                    {active.llmToPartner}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

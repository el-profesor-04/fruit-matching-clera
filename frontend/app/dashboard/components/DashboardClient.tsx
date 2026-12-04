"use client";

import { useEffect } from "react";
import {
  Activity,
  Database,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type { DashboardAnalytics } from "@/lib/analytics";
import { useMatchmakingStore } from "@/lib/store";
import { ConversationStudio } from "./ConversationStudio";
import { AnalyticsCharts } from "./AnalyticsCharts";

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export function DashboardClient({
  initialData,
}: {
  initialData: DashboardAnalytics;
}) {
  const {
    data,
    activeConversationId,
    isRunningMatch,
    runningLabel,
    error,
    hydrate,
    setActiveConversationId,
    triggerMatch,
    resetAndReseed,
  } = useMatchmakingStore();

  useEffect(() => {
    hydrate(initialData);
  }, [initialData, hydrate]);

  const current = data ?? initialData;

  return (
    <div className="min-h-screen pb-16">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/85 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/85">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🍐</span>
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                Clera Fruit Matchmaking
              </h1>
              <p className="text-xs text-muted">
                Two-sided harmonic matching · SurrealDB graph · Vercel AI SDK
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs ${
                current.surrealStatus === "connected"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              {current.surrealStatus === "connected"
                ? `SurrealDB Live (${current.pool.totalApples + current.pool.totalOranges} fruits)`
                : "SurrealDB Offline"}
            </span>

            <button
              type="button"
              disabled={isRunningMatch}
              onClick={() => resetAndReseed()}
              className="btn-secondary flex items-center gap-1.5 text-xs disabled:opacity-50"
              title="Reset database to the original 40 seed fruits"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reset Seed
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-6 pt-8">
        {/* Error Banner */}
        {(error || current.surrealStatus === "error") && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            <strong>Connection / Pipeline Notice:</strong>{" "}
            {error ?? current.errorMessage}
          </div>
        )}

        {/* KPI Row */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="metric-card">
            <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted">
              <span>Fruit Pool</span>
              <span>🍎 / 🍊</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold">
              {current.pool.totalApples} / {current.pool.totalOranges}
            </p>
            <p className="mt-1 text-xs text-muted">
              {current.pool.seedCount} seed · {current.pool.incomingCount} incoming
            </p>
          </div>

          <div className="metric-card">
            <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted">
              <span>Avg Mutual Score</span>
              <Sparkles className="h-4 w-4 text-lime-500" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold">
              {current.pool.totalMatchEdges > 0
                ? pct(current.quality.avgMutualScore)
                : "—"}
            </p>
            <p className="mt-1 text-xs text-muted">
              Harmonic mean (conf {pct(current.quality.avgConfidence)})
            </p>
          </div>

          <div className="metric-card">
            <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted">
              <span>Dealbreaker-Free</span>
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold">
              {pct(current.quality.dealbreakerFreeRate)}
            </p>
            <p className="mt-1 text-xs text-muted">
              Rank-#1 matches respecting hard constraints
            </p>
          </div>

          <div className="metric-card">
            <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted">
              <span>Hungarian Optimum</span>
              <TrendingUp className="h-4 w-4 text-blue-500" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold">
              {pct(current.benchmark.efficiencyRatio)}
            </p>
            <p className="mt-1 text-xs text-muted">
              Online {pct(current.benchmark.greedyAvgMutualScore)} vs Opt{" "}
              {pct(current.benchmark.optimalAvgMutualScore)}
            </p>
          </div>

          <div className="metric-card">
            <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted">
              <span>Conversations</span>
              <Activity className="h-4 w-4 text-orange-500" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold">
              {current.pool.totalConversations}
            </p>
            <p className="mt-1 text-xs text-muted">
              {current.pool.totalMatchEdges} graph edges · avg{" "}
              {current.quality.avgLatencyMs}ms
            </p>
          </div>
        </section>

        {/* Live Conversation Visualizer */}
        <section>
          <ConversationStudio
            conversations={current.conversations}
            activeConversationId={activeConversationId}
            onSelectConversation={setActiveConversationId}
            onStartConversation={triggerMatch}
            isRunning={isRunningMatch}
            runningLabel={runningLabel}
          />
        </section>

        {/* Admin Analytics & Evaluation */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">
              Matchmaking Quality &amp; Market Analytics
            </h2>
            <p className="text-xs text-muted">
              Live metrics computed from SurrealDB graph edges (
              <code>fruit → matched_with → fruit</code>) and pool distributions.
            </p>
          </div>
          <AnalyticsCharts data={current} />
        </section>

        {/* Recent SurrealDB Graph Edges */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Recent Pear-ings (Graph Edges)</h2>
              <p className="text-xs text-muted">
                Latest <code>matched_with</code> relations persisted in SurrealDB.
              </p>
            </div>
          </div>

          {current.recentMatches.length === 0 ? (
            <div className="card py-10 text-center text-sm text-muted">
              No matches persisted yet. Start a conversation above to create your first pear! 🍐
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {current.recentMatches.slice(0, 12).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveConversationId(m.conversationId)}
                  className="card p-4 text-left hover:border-blue-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-muted">
                      Rank #{m.rank} · {m.initiatedBy === "apple" ? "🍎→" : "🍊→"}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                        m.dealbreakerViolated
                          ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                          : m.mutualScore >= 0.75
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {pct(m.mutualScore)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-sm font-semibold">
                    <span className="truncate">🍎 {m.appleName}</span>
                    <span className="px-1.5 text-muted">🍐</span>
                    <span className="truncate">🍊 {m.orangeName}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-muted">
                    <span>🍎→🍊 {pct(m.appleToOrangeScore)}</span>
                    <span>🍊→🍎 {pct(m.orangeToAppleScore)}</span>
                    <span>conf {pct(m.confidence)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

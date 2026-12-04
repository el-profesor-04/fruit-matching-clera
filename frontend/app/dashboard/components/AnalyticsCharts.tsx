"use client";

import type { DashboardAnalytics } from "@/lib/analytics";

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export function AnalyticsCharts({ data }: { data: DashboardAnalytics }) {
  const maxBucketCount = Math.max(
    1,
    ...data.scoreDistribution.map((b) => b.count),
  );

  return (
    <div className="space-y-6">
      {/* Row 1: Symmetry Scatter + Score Distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Bidirectional Symmetry Scatter Plot */}
        <div className="card">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">
                Bidirectional Symmetry (🍎→🍊 vs 🍊→🍎)
              </h3>
              <p className="text-xs text-muted">
                Points near the diagonal indicate balanced mutual matches; harmonic mean prevents one-sided pairings.
              </p>
            </div>
            <span className="rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-xs dark:bg-zinc-800">
              n = {data.symmetryPoints.length}
            </span>
          </div>

          <div className="relative flex items-center justify-center">
            <svg
              viewBox="0 0 320 220"
              className="h-[220px] w-full max-w-[420px]"
              role="img"
              aria-label="Bidirectional compatibility scatter plot"
            >
              {/* Grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const x = 40 + t * 250;
                const y = 185 - t * 165;
                return (
                  <g key={t}>
                    <line
                      x1={x}
                      y1={20}
                      x2={x}
                      y2={185}
                      stroke="currentColor"
                      className="text-zinc-200 dark:text-zinc-800"
                      strokeDasharray="2 2"
                    />
                    <line
                      x1={40}
                      y1={y}
                      x2={290}
                      y2={y}
                      stroke="currentColor"
                      className="text-zinc-200 dark:text-zinc-800"
                      strokeDasharray="2 2"
                    />
                    <text
                      x={x}
                      y={202}
                      textAnchor="middle"
                      className="fill-zinc-400 font-mono text-[9px]"
                    >
                      {Math.round(t * 100)}%
                    </text>
                    <text
                      x={34}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-zinc-400 font-mono text-[9px]"
                    >
                      {Math.round(t * 100)}%
                    </text>
                  </g>
                );
              })}

              {/* Ideal mutual diagonal y = x */}
              <line
                x1={40}
                y1={185}
                x2={290}
                y2={20}
                stroke="#84cc16"
                strokeWidth="1.5"
                strokeDasharray="5 4"
                opacity={0.7}
              />

              {/* Axis labels */}
              <text
                x={165}
                y={216}
                textAnchor="middle"
                className="fill-zinc-500 text-[10px] font-medium"
              >
                Apple → Orange Score
              </text>
              <text
                x={12}
                y={105}
                textAnchor="middle"
                transform="rotate(-90 12 105)"
                className="fill-zinc-500 text-[10px] font-medium"
              >
                Orange → Apple
              </text>

              {/* Data points */}
              {data.symmetryPoints.map((pt) => {
                const cx = 40 + pt.appleToOrange * 250;
                const cy = 185 - pt.orangeToApple * 165;
                const fill = pt.dealbreakerViolated
                  ? "#f43f5e"
                  : pt.mutualScore >= 0.75
                    ? "#84cc16"
                    : "#f59e0b";
                return (
                  <circle
                    key={pt.id}
                    cx={cx}
                    cy={cy}
                    r={5}
                    fill={fill}
                    fillOpacity={0.85}
                    stroke="#ffffff"
                    strokeWidth={1}
                  >
                    <title>
                      {`${pt.appleName} 🍐 ${pt.orangeName}\nMutual: ${pct(pt.mutualScore)} | A→O: ${pct(pt.appleToOrange)} | O→A: ${pct(pt.orangeToApple)}`}
                    </title>
                  </circle>
                );
              })}
            </svg>
          </div>
          {data.symmetryPoints.length === 0 && (
            <p className="text-center text-xs text-muted">
              Run a few conversations to plot bidirectional symmetry.
            </p>
          )}
        </div>

        {/* Mutual Score Distribution Histogram */}
        <div className="card">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">Mutual Score Distribution</h3>
              <p className="text-xs text-muted">
                Harmonic mean quality distribution across rank-#1 matches.
              </p>
            </div>
            <span className="rounded-md bg-lime-500/15 px-2 py-0.5 font-mono text-xs text-lime-700 dark:text-lime-300">
              ≥75%: {pct(data.quality.highQualityRate)}
            </span>
          </div>

          <div className="mt-6 flex h-[170px] items-end gap-3 px-2">
            {data.scoreDistribution.map((bucket, idx) => {
              const heightPct =
                bucket.count > 0
                  ? Math.max(10, Math.round((bucket.count / maxBucketCount) * 100))
                  : 3;
              const barColor =
                idx >= 4
                  ? "bg-emerald-500"
                  : idx === 3
                    ? "bg-lime-500"
                    : idx === 2
                      ? "bg-amber-500"
                      : "bg-rose-500";
              return (
                <div
                  key={bucket.label}
                  className="flex flex-1 flex-col items-center gap-2"
                >
                  <span className="font-mono text-xs font-semibold">
                    {bucket.count}
                  </span>
                  <div className="flex h-[120px] w-full items-end">
                    <div
                      className={`w-full rounded-t-md transition-all duration-300 ${
                        bucket.count > 0
                          ? barColor
                          : "bg-zinc-200 dark:bg-zinc-800"
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[11px] text-muted">
                    {bucket.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: Global Optimal Benchmark + Attribute Bottlenecks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Global Optimal Hungarian Benchmark & Supply Asymmetry */}
        <div className="card space-y-5">
          <div>
            <h3 className="font-semibold">
              Online Matching vs. Global Optimum (Hungarian 1-to-1)
            </h3>
            <p className="text-xs text-muted">
              Exact Kuhn-Munkres maximum-weight bipartite matching over the live SurrealDB pool ({data.benchmark.optimalPairCount} pairs).
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium">
                  Theoretical Global Optimum (Hungarian)
                </span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {pct(data.benchmark.optimalAvgMutualScore)}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{
                    width: `${Math.round(data.benchmark.optimalAvgMutualScore * 100)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium">Online Greedy Arrival Baseline</span>
                <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                  {pct(data.benchmark.greedyAvgMutualScore)}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-blue-500"
                  style={{
                    width: `${Math.round(data.benchmark.greedyAvgMutualScore * 100)}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              Online efficiency ratio:{" "}
              <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                {pct(data.benchmark.efficiencyRatio)}
              </strong>{" "}
              of theoretical global optimum.
            </div>
          </div>

          {/* Market Supply/Demand Asymmetry */}
          <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">
              Pool Supply vs. Demand Asymmetry
            </h4>
            <div className="space-y-2.5">
              {data.supplyInsights.map((insight) => (
                <div
                  key={insight.attribute}
                  className="rounded-lg border border-zinc-200/80 p-2.5 text-xs dark:border-zinc-800"
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>{insight.attribute}</span>
                    <span className="font-mono text-[11px] text-muted">
                      🍎 supply {pct(insight.appleSupplyRate)} vs 🍊 supply{" "}
                      {pct(insight.orangeSupplyRate)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">{insight.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Per-Attribute Preference Fulfillment */}
        <div className="card">
          <div className="mb-4">
            <h3 className="font-semibold">
              Per-Attribute Preference Fulfillment
            </h3>
            <p className="text-xs text-muted">
              Sorted from hardest bottleneck to easiest across all evaluated SurrealDB match edges.
            </p>
          </div>

          {data.attributeStats.every((s) => s.totalEvaluations === 0) ? (
            <div className="flex h-[240px] items-center justify-center text-xs text-muted">
              Run a conversation to inspect attribute-level fulfillment rates.
            </div>
          ) : (
            <div className="space-y-3.5">
              {data.attributeStats.map((stat) => (
                <div key={stat.attribute}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {stat.label}{" "}
                      <span className="font-mono text-[11px] text-muted">
                        (n={stat.totalEvaluations})
                      </span>
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      {stat.unknownRate > 0 && (
                        <span className="text-zinc-500">
                          {pct(stat.unknownRate)} null
                        </span>
                      )}
                      <span className="font-bold">
                        {pct(stat.avgScore)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${
                        stat.avgScore >= 0.8
                          ? "bg-emerald-500"
                          : stat.avgScore >= 0.55
                            ? "bg-amber-500"
                            : "bg-rose-500"
                      }`}
                      style={{ width: `${Math.round(stat.avgScore * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

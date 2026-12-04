# Solution Architecture & Design Decisions

This document explains the matchmaking algorithm, SurrealDB graph schema, LLM communication layer, and evaluation metrics implemented for the Clera Matchmaking Challenge.

---

## 1. Architecture Overview

```
Incoming Fruit (Apple / Orange)
   │
   ▼
[1] Generate Fruit & Natural Language Intro (`_shared/generateFruit.ts`)
   │
   ▼
[2] Persist to SurrealDB (`fruit:<id>`) (`_shared/surreal.ts`)
   │
   ▼
[3] Query Opposite-Type Pool & Rank (`_shared/matching.ts`)
    • Two-sided directional scoring (Apple→Orange & Orange→Apple)
    • Harmonic mean mutual score + confidence + dealbreaker gating
   │
   ▼
[4] Persist Graph Edges (`RELATE fruit:apple -> matched_with -> fruit:orange`)
   │
   ▼
[5] Dual-Party LLM Communication (Vercel AI SDK — OpenAI / Anthropic / Gemini)
    • Personalized match summary TO the incoming fruit
    • Match notification TO the #1 matched partner
   │
   ▼
[6] Next.js Dashboard (`/dashboard`)
    • Interactive Live Conversation Visualizer
    • Real-time Quality & Market Bottleneck Analytics + Hungarian Benchmark
```

---

## 2. Key ML / Matchmaking Design Decisions

### A. Harmonic Mean for Two-Sided Compatibility
In two-sided matchmaking, arithmetic mean hides asymmetry: if Apple rates Orange `1.0` and Orange rates Apple `0.0`, arithmetic mean is `0.50` (looks mediocre), whereas **harmonic mean** is:

$$\text{mutualScore} = \frac{2 \cdot s_{A \to O} \cdot s_{O \to A}}{s_{A \to O} + s_{O \to A}} = 0.0$$

This ensures top-ranked pairs satisfy **both** sides.

### B. Zero-Magic-Number Scoring Rules
- **Equal Attribute Weights (`1.0`)**: Without historical accept/reject labels, equal weights are the honest maximum-entropy prior rather than arbitrary hand-tuned constants.
- **Hard dealbreaker (`hasWorm: false`)**: Explicitly labeled *"non-negotiable / a dealbreaker"* in `generateFruit.ts`. Violating it yields directional score `0.0` (and thus `mutualScore = 0.0`) and flags `dealbreakerViolated: true`.
- **Continuous ranges (`size`, `weight`)**: Inside `[min, max]` scores `1.0`. Outside the range uses **empirical Laplace decay** calibrated to the live SurrealDB pool's standard deviation $\sigma$:
  $$s = \exp\!\left(-\frac{2 \cdot \text{gap}}{\sigma_{\text{pool}}}\right)$$
  At 1 full $\sigma$ outside the bound, score drops to $e^{-2} \approx 13.5\%$. For `max: 9.2` ($\sigma \approx 2.0$), `9.3` scores `90.5%` and `9.6` scores `67.0%`.
- **Ordinal shine (`shineFactor`)**: Ordered `dull (0) < neutral (1) < shiny (2) < extraShiny (3)` with linear normalized distance $1 - \text{dist}/3$.

### C. Missing (`null`) Attributes — Empirical 1-$\sigma$ Lower Confidence Bound
Instead of inventing a magic penalty (like `0.2` or `0.5`) or peeking at the synthetic data generator (which wouldn't exist in production), we compute the **empirical pass rate $p$** of that preference across the live non-null fruits in SurrealDB, and apply the **1-$\sigma$ Bernoulli Lower Confidence Bound**:
$$\text{LCB}(p) = \max\!\big(0,\; p - \sqrt{p(1 - p)}\big)$$
- Example: Oranges only have stems 10% of the time ($p = 0.10$) → unknown stem scores `0.0`.
- Example: Oranges are worm-free 92% of the time ($p = 0.92$) → unknown worm scores `0.65` (clearly below a confirmed `1.0`).
- Strictly guarantees **0 missing > 1 missing > 2 missing** with zero hand-picked constants, while adapting automatically as the live DB distribution shifts.

### Why a Principled Empirical Engine Instead of a Trained ML Model?
The dataset contains 40 fruits and **zero labeled match outcomes** (no historical accepts/rejects). Training a supervised model on 0 labels or using text embeddings on explicit numeric inequalities (`min: 5, max: 10`) is an ML anti-pattern. In production matchmaking systems, **Stage 0 (cold start)** uses a calibrated, auditable scoring engine + exact bipartite evaluation (Hungarian benchmark) to collect clean preference/outcome telemetry; **Stage 1** then trains learned preference weights / pairwise rankers (e.g. LambdaRank on $P(\text{mutual accept})$) once interaction labels exist.

### D. Online Matching vs. Global Optimal Benchmark (Hungarian Algorithm)
Because fruits arrive online one at a time, we evaluate how close online matching is to the theoretical global optimum by running the exact **Kuhn–Munkres (Hungarian) maximum-weight 1-to-1 bipartite matching algorithm** over the live SurrealDB pool (`computeGlobalBenchmark`) and displaying the online-vs-optimal efficiency ratio in the admin dashboard.

### E. Market Supply/Demand Asymmetry Detection
In `generateFruit.ts`, apples have `hasStem: true` 70% of the time vs. oranges only **10%** of the time, yet both types request `hasStem: true` with 60% probability when they care. The dashboard's **Per-Attribute Preference Fulfillment** and **Pool Supply vs. Demand Asymmetry** panels automatically surface this bottleneck.

---

## 3. SurrealDB Schema (Multi-Model Document + Graph)

- `fruit` — stores both seeded (`fruit:seed_apple_1..20`, `fruit:seed_orange_1..20`) and incoming fruits.
- `matched_with` — SurrealDB **graph relation** (`RELATE fruit:apple -> matched_with -> fruit:orange`) storing `appleToOrangeScore`, `orangeToAppleScore`, `mutualScore`, `confidence`, `dealbreakerViolated`, `rank`, and per-attribute breakdowns.
- `conversation` — stores the incoming fruit's natural-language intro, top-3 ranked evaluations, dual-party LLM messages, provider metadata, and latency.

---

## 4. Running Locally

### 1. Start SurrealDB
```bash
surreal db start --user root --pass root --bind 127.0.0.1:8000 rocksdb:.surreal-data
```

### 2. Seed the 40 initial fruits (idempotent)
```bash
deno run --allow-read --allow-net --allow-env scripts/seed.ts
```

### 3. Configure an LLM API Key (optional — works with fallback if unset)
Copy `frontend/.env.example` to `frontend/.env.local` and set **any one** of:
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GOOGLE_GENERATIVE_AI_API_KEY` (or `GEMINI_API_KEY`)
- `LLM_BASE_URL` (for Ollama / LM Studio)

### 4. Start the Frontend Dashboard
```bash
cd frontend
pnpm install
pnpm dev
```
Open `http://localhost:3000/dashboard`.

### 5. (Optional) Serve Supabase Edge Functions locally
```bash
npx supabase start
npx supabase functions serve --no-verify-jwt
```
Set `SUPABASE_FUNCTIONS_URL=http://127.0.0.1:54321/functions/v1` in `frontend/.env.local` to route `/api/match` through the live Deno edge functions.

### 6. Run Unit Tests
```bash
deno test --config supabase/functions/_shared/deno.json \
  supabase/functions/_shared/generateFruit.test.ts \
  supabase/functions/_shared/matching.test.ts
```

---

## 5. Template Issues Identified & Fixed

- Fixed stray typo `attributes: FruitAttributes;r` in `data/README.md`.
- Replaced `Record<string, unknown>` and unrevived `Date` persistence in `frontend/lib/store.ts` with strongly typed shared schemas.
- Extended LLM communication to notify **both** the incoming fruit and the matched partner (matching Problem Statement requirement #2).

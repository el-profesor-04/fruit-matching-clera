import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type { DashboardAnalytics } from "./analytics";

interface MatchmakingStoreState {
  data: DashboardAnalytics | null;
  activeConversationId: string | null;
  isRunningMatch: boolean;
  runningLabel: string | null;
  error: string | null;

  hydrate: (data: DashboardAnalytics) => void;
  setActiveConversationId: (id: string | null) => void;
  refreshDashboard: () => Promise<void>;
  triggerMatch: (type: "apple" | "orange" | "random", count?: number) => Promise<void>;
  resetAndReseed: () => Promise<void>;
}

export const useMatchmakingStore = create<MatchmakingStoreState>()(
  devtools(
    (set, get) => ({
      data: null,
      activeConversationId: null,
      isRunningMatch: false,
      runningLabel: null,
      error: null,

      hydrate: (data) =>
        set((state) => ({
          data,
          activeConversationId:
            state.activeConversationId ?? data.conversations[0]?.id ?? null,
        })),

      setActiveConversationId: (id) => set({ activeConversationId: id }),

      refreshDashboard: async () => {
        const res = await fetch("/api/dashboard", { cache: "no-store" });
        if (!res.ok) throw new Error("Failed to fetch dashboard data");
        const data = (await res.json()) as DashboardAnalytics;
        set((state) => ({
          data,
          activeConversationId:
            state.activeConversationId &&
            data.conversations.some((c) => c.id === state.activeConversationId)
              ? state.activeConversationId
              : data.conversations[0]?.id ?? null,
        }));
      },

      triggerMatch: async (type, count = 1) => {
        set({
          isRunningMatch: true,
          runningLabel:
            count > 1
              ? `Simulating ${count} incoming fruits...`
              : `Matching incoming ${type === "random" ? "fruit" : type}...`,
          error: null,
        });
        try {
          const res = await fetch("/api/match", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type, count }),
          });
          const payload = (await res.json()) as {
            conversation?: { id: string };
            error?: string;
            details?: string;
          };
          if (!res.ok) {
            throw new Error(payload.details ?? payload.error ?? "Match failed");
          }
          await get().refreshDashboard();
          if (payload.conversation?.id) {
            set({ activeConversationId: payload.conversation.id });
          }
        } catch (err) {
          set({
            error: err instanceof Error ? err.message : "Matchmaking failed",
          });
        } finally {
          set({ isRunningMatch: false, runningLabel: null });
        }
      },

      resetAndReseed: async () => {
        set({
          isRunningMatch: true,
          runningLabel: "Resetting & re-seeding SurrealDB...",
          error: null,
        });
        try {
          const res = await fetch("/api/seed", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reset: true }),
          });
          if (!res.ok) {
            const payload = (await res.json()) as { details?: string };
            throw new Error(payload.details ?? "Reset failed");
          }
          set({ activeConversationId: null });
          await get().refreshDashboard();
        } catch (err) {
          set({
            error: err instanceof Error ? err.message : "Reset failed",
          });
        } finally {
          set({ isRunningMatch: false, runningLabel: null });
        }
      },
    }),
    { name: "CleraMatchmakingStore" },
  ),
);

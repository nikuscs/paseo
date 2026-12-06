import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

interface CommandPick {
  // The pick weight as of `at` (epoch milliseconds).
  score: number;
  at: number;
}

interface CommandPickCountStoreState {
  picks: Record<string, CommandPick>;
  recordPick: (commandName: string, now: number) => void;
}

const CommandPickCountPersistedStateSchema = z.strictObject({
  picks: z.record(z.string(), z.strictObject({ score: z.number().positive(), at: z.number() })),
});

function decayedScore(pick: CommandPick, now: number): number {
  return pick.score * 0.5 ** (Math.max(0, now - pick.at) / HALF_LIFE_MS);
}

export function decayedPickScores(
  picks: Readonly<Record<string, CommandPick>>,
  now: number,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(picks).map(([commandName, pick]) => [commandName, decayedScore(pick, now)]),
  );
}

// Device-wide: a skill has the same name on every host, provider and agent.
export const useCommandPickCountStore = create<CommandPickCountStoreState>()(
  persist(
    (set) => ({
      picks: {},
      recordPick: (commandName, now) => {
        set((state) => ({
          picks: {
            ...state.picks,
            [commandName]: {
              score:
                (Object.hasOwn(state.picks, commandName)
                  ? decayedScore(state.picks[commandName], now)
                  : 0) + 1,
              at: now,
            },
          },
        }));
      },
    }),
    {
      name: "command-pick-counts",
      storage: createValidatedPersistStorage(AsyncStorage, CommandPickCountPersistedStateSchema),
      partialize: (state) => ({ picks: state.picks }),
      version: 1,
    },
  ),
);

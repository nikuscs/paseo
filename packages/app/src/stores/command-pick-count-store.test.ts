import AsyncStorage from "@react-native-async-storage/async-storage";
import { beforeEach, describe, expect, it } from "vitest";
import { decayedPickScores, useCommandPickCountStore } from "./command-pick-count-store";

const STORAGE_KEY = "command-pick-counts";
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7);

function scoresAt(now: number) {
  return decayedPickScores(useCommandPickCountStore.getState().picks, now);
}

describe("command pick count store", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useCommandPickCountStore.setState({ picks: {} });
  });

  it("scores two picks today as 2", () => {
    const { recordPick } = useCommandPickCountStore.getState();

    recordPick("commit", NOW);
    recordPick("commit", NOW);
    recordPick("review", NOW);

    expect(scoresAt(NOW)).toEqual({ commit: 2, review: 1 });
  });

  it("halves a pick's weight every 14 days", () => {
    useCommandPickCountStore.getState().recordPick("commit", NOW - 14 * DAY_MS);

    expect(scoresAt(NOW)).toEqual({ commit: 0.5 });
  });

  it("decays the stored score to now before adding a pick", () => {
    const { recordPick } = useCommandPickCountStore.getState();

    recordPick("commit", NOW - 14 * DAY_MS);
    recordPick("commit", NOW);

    expect(scoresAt(NOW)).toEqual({ commit: 1.5 });
  });

  it("scores five picks 8 weeks ago below two picks today", () => {
    const { recordPick } = useCommandPickCountStore.getState();

    for (let pick = 0; pick < 5; pick += 1) recordPick("old", NOW - 56 * DAY_MS);
    recordPick("fresh", NOW);
    recordPick("fresh", NOW);

    const scores = scoresAt(NOW);
    expect(scores.old).toBeCloseTo(5 / 16);
    expect(scores.old).toBeLessThan(scores.fresh);
  });

  it.each(["constructor", "toString"])("counts a command named %s like any other", async (name) => {
    const { recordPick } = useCommandPickCountStore.getState();

    recordPick(name, NOW);
    recordPick(name, NOW);

    expect(scoresAt(NOW)).toEqual({ [name]: 2 });
    const stored = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? "null");
    expect(stored.state).toEqual({ picks: { [name]: { score: 2, at: NOW } } });
  });

  it("persists only the picks", async () => {
    useCommandPickCountStore.getState().recordPick("commit", NOW);

    const stored = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? "null");
    expect(stored.state).toEqual({ picks: { commit: { score: 1, at: NOW } } });
  });

  it.each([
    ["corrupt", { picks: { commit: "many" } }],
    ["old-shape", { counts: { commit: 3 } }],
  ])("falls back to empty picks when the stored value is %s", async (_label, state) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ state, version: 1 }));

    await useCommandPickCountStore.persist.rehydrate();

    expect(useCommandPickCountStore.getState().picks).toEqual({});
  });
});

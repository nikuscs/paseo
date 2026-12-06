import { describe, expect, it } from "vitest";
import { resolveRecentlyDoneTickMs } from "./recently-done";

describe("resolveRecentlyDoneTickMs", () => {
  it("schedules no timer while the window is off", () => {
    expect(resolveRecentlyDoneTickMs(0)).toBeNull();
  });

  it("clamps a short window up to the 5s floor rather than ticking every 15s", () => {
    // A quarter of one minute is 15s, but the floor is what stops a 1-minute window from
    // overstaying by a noticeable slice of itself.
    expect(resolveRecentlyDoneTickMs(60_000)).toBe(15_000);
    expect(resolveRecentlyDoneTickMs(1_000)).toBe(5_000);
  });

  it("clamps a long window down to the 60s ceiling", () => {
    expect(resolveRecentlyDoneTickMs(900_000)).toBe(60_000);
    expect(resolveRecentlyDoneTickMs(3_600_000)).toBe(60_000);
  });
});

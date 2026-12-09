import { describe, expect, it } from "vitest";

import { jaroWinkler } from "./jaro-winkler.js";

describe("jaroWinkler", () => {
  it("is 1 for identical strings and 0 when nothing is shared", () => {
    expect(jaroWinkler("igerslike", "igerslike")).toBe(1);
    expect(jaroWinkler("abc", "xyz")).toBe(0);
    expect(jaroWinkler("", "abc")).toBe(0);
    expect(jaroWinkler("abc", "")).toBe(0);
  });

  it("matches the reference values", () => {
    expect(jaroWinkler("martha", "marhta")).toBeCloseTo(0.961, 3);
    expect(jaroWinkler("dwayne", "duane")).toBeCloseTo(0.84, 3);
    expect(jaroWinkler("dixon", "dicksonx")).toBeCloseTo(0.813, 3);
  });

  it("scores scrambled names with the right start above the 0.92 bar", () => {
    expect(jaroWinkler("igerkile", "igerslike")).toBeGreaterThan(0.95);
    expect(jaroWinkler("bookmrkjr", "bookmarkjar")).toBeGreaterThan(0.96);
  });

  it("keeps close but different short words under it", () => {
    expect(jaroWinkler("main", "mail")).toBeLessThan(0.92);
    expect(jaroWinkler("paseo", "pause")).toBeLessThan(0.92);
    expect(jaroWinkler("igerkile", "iger")).toBeLessThan(0.92);
  });

  it("is symmetric", () => {
    expect(jaroWinkler("igerkile", "igerslike")).toBeCloseTo(
      jaroWinkler("igerslike", "igerkile"),
      10,
    );
  });
});

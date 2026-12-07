import { describe, expect, it } from "vitest";
import { observeTurnSignature } from "./use-turns-query";

describe("observeTurnSignature", () => {
  it("refetches when a turn starts or ends in the same checkout", () => {
    const first = observeTurnSignature(null, { scope: "a", signature: "x=idle" });
    expect(first.changed).toBe(false);
    expect(observeTurnSignature(first.next, { scope: "a", signature: "x=open:t1" }).changed).toBe(
      true,
    );
  });

  it("only records the first signature after switching checkouts", () => {
    const seen = { scope: "a", signature: "x=idle" };
    const switched = observeTurnSignature(seen, { scope: "b", signature: "y=open:t2" });
    expect(switched).toEqual({ next: { scope: "b", signature: "y=open:t2" }, changed: false });
  });

  it("forgets the signature while disabled, so re-enabling does not refetch twice", () => {
    const disabled = observeTurnSignature(
      { scope: "a", signature: "x=idle" },
      { scope: "a", signature: null },
    );
    expect(disabled).toEqual({ next: null, changed: false });
    expect(
      observeTurnSignature(disabled.next, { scope: "a", signature: "x=open:t3" }).changed,
    ).toBe(false);
  });
});

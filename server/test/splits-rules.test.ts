import { describe, expect, it } from "vitest";
import { isBalanced, parseSplit, resolveSplit, sameSplit, splitEqually } from "../src/shared/splits";

describe("split rules", () => {
  it("leftover goes to the first in sheet order", () => {
    expect(splitEqually(100000, ["o", "a", "h"]).map((s) => s.amount)).toEqual([33334, 33333, 33333]);
    expect(splitEqually(2, ["o", "a", "h"]).map((s) => s.amount)).toEqual([1, 1, 0]);
    const r = resolveSplit({ method: "equal", participants: ["h", "o"] }, 101, ["o", "a", "h"], new Set(["o", "a", "h"]));
    expect(r).toEqual({ ok: true, shares: [{ participantId: "o", amount: 51 }, { participantId: "h", amount: 50 }] });
  });
  it("parseSplit refuses bad shapes", () => {
    expect(parseSplit({ method: "equal", participants: [] })).toEqual({ ok: false, error: "Chọn ít nhất một người." });
    for (const bad of [
      { method: "equal", participants: ["a", "a"] },
      { method: "exact", shares: [{ participantId: "a", amount: -1 }] },
      { method: "exact", shares: [{ participantId: "a", amount: 1.5 }] },
      { method: "exact", shares: [{ participantId: "a", amount: "5" }] },
      { method: "thirds", participants: ["a"] },
      "equal",
    ]) expect(parseSplit(bad).ok).toBe(false);
    expect(parseSplit(undefined)).toEqual({ ok: true, value: null });
  });
  it("resolveSplit refuses people outside the allowed set", () => {
    expect(resolveSplit({ method: "equal", participants: ["x"] }, 10, ["o"], new Set(["o"]))).toEqual({ ok: false, error: "Chọn người trong sổ." });
  });
  it("exact drops zero parts and checks balance", () => {
    const r = resolveSplit({ method: "exact", shares: [{ participantId: "a", amount: 0 }, { participantId: "o", amount: 90 }] }, 100, ["o", "a"], new Set(["o", "a"]));
    expect(r).toEqual({ ok: true, shares: [{ participantId: "o", amount: 90 }] });
    expect(isBalanced(100, [{ participantId: "o", amount: 90 }])).toBe(false);
    expect(isBalanced(null, [])).toBe(false);
  });
  it("sameSplit ignores re-divided equal amounts", () => {
    const a = { method: "equal" as const, shares: [{ participantId: "o", amount: 50 }, { participantId: "a", amount: 50 }] };
    expect(sameSplit(a, { method: "equal", shares: [{ participantId: "o", amount: 60 }, { participantId: "a", amount: 60 }] })).toBe(true);
    expect(sameSplit(a, { method: "exact", shares: a.shares })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { chipLabel, recentMonths, statsMonth } from "../src/shared/dates";
import { chartLabel, donutSegments, draftHint, share, sortCategories, wholePercent } from "../src/shared/stats";
import type { StatsCategory } from "../src/shared/types";

describe("statistics rules", () => {
  it("recent months cross the year", () => {
    expect(recentMonths("2026-11")).toHaveLength(12);
    expect(recentMonths("2026-11")[0]).toBe("2025-12");
    expect(recentMonths("2026-01").slice(0, 2)).toEqual(["2025-02", "2025-03"]);
    expect(recentMonths("2026-01").at(-1)).toBe("2026-01");
    expect(chipLabel("2026-07")).toBe("Th7");
  });
  it("statsMonth falls back to current", () => {
    expect(statsMonth("2026-03", "2026-11")).toBe("2026-03");
    expect(statsMonth("2025-12", "2026-11")).toBe("2025-12");
    expect(statsMonth("2026-11", "2026-11")).toBe("2026-11");
    for (const bad of [null, "", "abc", "2030-01", "2024-01", "2025-11", "2026-13"]) expect(statsMonth(bad, "2026-11")).toBe("2026-11");
  });
  it("sort order", () => {
    const rows = [
      { category: "home", amount: 500, count: 1 },
      { category: "food", amount: 500, count: 2 },
      { category: "fun", amount: 900, count: 1 },
    ] as StatsCategory[];
    expect(sortCategories(rows).map((r) => r.category)).toEqual(["fun", "food", "home"]);
  });
  it("shares and percent", () => {
    expect(share(1323000, 3150000)).toBeCloseTo(0.42);
    expect(share(5, 0)).toBe(0);
    expect(wholePercent(1323000, 3150000)).toBe("42%");
    expect(wholePercent(10_000_000, 10_000_001)).toBe("100%");
  });
  it("donut segments", () => {
    const segs = donutSegments([{ category: "food", amount: 10_000_000, count: 1 }, { category: "other", amount: 1, count: 1 }], 10_000_001);
    expect(segs[0]!.category).toBe("food");
    expect(segs[0]!.offset).toBeCloseTo(0, 6);
    expect(segs[0]!.length).toBeCloseTo(100 - 1.5, 3);
    expect(segs[1]!.length).toBe(0.5);
    expect(segs[1]!.offset).toBeCloseTo(-100, 3);
    const one = donutSegments([{ category: "food", amount: 7, count: 1 }], 7);
    expect(one).toHaveLength(1);
    expect(one[0]!.length).toBe(100);
    expect(one[0]!.offset).toBeCloseTo(0, 6);
  });
  it("draft hint copy", () => {
    expect(draftHint({ count: 1, amount: 180000 })).toBe("1 khoản nháp (180.000 ₫) đang chờ. Hãy chốt để xem ở đây.");
    expect(draftHint({ count: 2, amount: 0 })).toBe("2 khoản nháp đang chờ. Hãy chốt để xem ở đây.");
  });
  it("chart label", () => {
    expect(chartLabel("2026-11", 3150000, { category: "food", amount: 1323000, count: 12 }))
      .toBe("Chi tiêu tháng 11: 3.150.000 ₫, nhiều nhất là Ăn uống (42%)");
  });
});

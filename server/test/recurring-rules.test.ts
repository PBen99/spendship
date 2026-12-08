import { describe, expect, it } from "vitest";
import {
  datesDue,
  dueFrom,
  nextLabel,
  occurrence,
  scheduleLabel,
  shortMonthLine,
  validateRuleBody,
} from "../src/shared/recurring";

describe("due dates (spec 020)", () => {
  it("monthly on the 31st falls back to the month's last day", () => {
    const dates = [0, 1, 2, 3, 4].map((k) => occurrence("monthly", "2027-01-31", k));
    expect(dates).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
    expect(occurrence("monthly", "2027-12-31", 2)).toBe("2028-02-29");
  });

  it("yearly on 29/2 uses 28/2 in other years", () => {
    expect([0, 1, 4].map((k) => occurrence("yearly", "2028-02-29", k))).toEqual(["2028-02-29", "2029-02-28", "2032-02-29"]);
  });

  it("daily counts across month and year ends", () => {
    expect(occurrence("daily", "2026-12-30", 3)).toBe("2027-01-02");
  });

  it("finds the first date on or after a day", () => {
    expect(dueFrom("monthly", "2027-01-31", "2027-02-01")).toBe("2027-02-28");
    expect(dueFrom("monthly", "2027-01-31", "2027-03-01")).toBe("2027-03-31");
    expect(dueFrom("monthly", "2027-01-15", "2027-01-15")).toBe("2027-01-15");
    expect(dueFrom("yearly", "2026-03-15", "2026-03-16")).toBe("2027-03-15");
    expect(dueFrom("daily", "2026-12-01", "2026-12-09")).toBe("2026-12-09");
    expect(dueFrom("daily", "2026-12-20", "2026-12-09")).toBe("2026-12-20");
  });

  it("lists the dates due up to today and stops at the end date", () => {
    expect(datesDue({ frequency: "daily", startOn: "2026-12-01", endOn: null, nextOn: "2026-12-07" }, "2026-12-09")).toEqual({
      dates: ["2026-12-07", "2026-12-08", "2026-12-09"],
      next: "2026-12-10",
    });
    expect(datesDue({ frequency: "daily", startOn: "2026-12-01", endOn: "2026-12-08", nextOn: "2026-12-07" }, "2026-12-09")).toEqual({
      dates: ["2026-12-07", "2026-12-08"],
      next: "2026-12-09",
    });
    expect(datesDue({ frequency: "monthly", startOn: "2026-12-05", endOn: null, nextOn: "2027-01-05" }, "2026-12-09").dates).toEqual([]);
  });

  it("labels schedules and next dates", () => {
    expect(scheduleLabel("daily", "2026-12-05")).toBe("Hàng ngày");
    expect(scheduleLabel("monthly", "2026-12-05")).toBe("Hàng tháng · ngày 5");
    expect(scheduleLabel("yearly", "2027-03-15")).toBe("Hàng năm · 15/3");
    expect(nextLabel("2026-12-11", "2026-12-09")).toBe("Lần tới: T6 · 11/12");
    expect(shortMonthLine("monthly", "2026-12-31")).toBe("Tháng nào không có ngày 31 sẽ dùng ngày cuối tháng.");
    expect(shortMonthLine("yearly", "2028-02-29")).toBe("Năm không nhuận sẽ dùng ngày 28/2.");
    expect(shortMonthLine("monthly", "2026-12-28")).toBeNull();
  });
});

describe("rule checks (spec 020)", () => {
  const ok = { item: "Tiền nhà", category: "home", frequency: "monthly", startOn: "2026-12-10" };

  it("accepts a rule without amount and trims the item", () => {
    const r = validateRuleBody({ ...ok, item: "  Tiền điện " }, "2026-12-09");
    expect(r).toEqual({ ok: true, value: { item: "Tiền điện", category: "home", amount: null, note: null, frequency: "monthly", startOn: "2026-12-10", endOn: null } });
  });

  it("needs item, category, schedule and a start from today", () => {
    const r = validateRuleBody({ startOn: "2026-12-08" }, "2026-12-09");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["category", "frequency", "item", "startOn"]);
    expect(r.errors.startOn).toBe("Ngày bắt đầu không được trước hôm nay.");
  });

  it("keeps a past start that an edit does not change, and wants the end after the start", () => {
    expect(validateRuleBody({ ...ok, startOn: "2026-11-01" }, "2026-12-09", "2026-11-01").ok).toBe(true);
    const r = validateRuleBody({ ...ok, endOn: "2026-12-10" }, "2026-12-09");
    expect(r).toEqual({ ok: false, errors: { endOn: "Ngày kết thúc phải sau ngày bắt đầu." } });
  });
});

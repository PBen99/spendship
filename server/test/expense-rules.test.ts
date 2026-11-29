import { describe, expect, it } from "vitest";
import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  TRANSITIONS,
  changedFields,
  checkSheetName,
  historyText,
  isCategory,
  missingForReady,
  transitionKind,
  validateExpenseBody,
  type ExpenseFields,
} from "../src/shared/expense";
import {
  dayLabel,
  eventTime,
  isDate,
  isMonth,
  localToday,
  longDate,
  monthName,
  monthOf,
  monthStart,
  nextMonth,
  prevMonth,
} from "../src/shared/dates";

const base = { currency: "VND", spentOn: "2026-11-29" };

describe("dates", () => {
  it("month arithmetic crosses years", () => {
    expect(prevMonth("2026-01")).toBe("2025-12");
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(nextMonth("2026-03")).toBe("2026-04");
    expect(monthStart("2026-11")).toBe("2026-11-01");
    expect(monthOf("2026-11-29")).toBe("2026-11");
    expect(monthName("2026-11")).toBe("November");
  });
  it("validates dates and months", () => {
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2028-02-29")).toBe(true);
    expect(isDate("2027-02-29")).toBe(false);
    expect(isDate("1999-12-31")).toBe(false);
    expect(isDate("2101-01-01")).toBe(false);
    expect(isDate("2026-1-1")).toBe(false);
    expect(isDate(20261129)).toBe(false);
    expect(isMonth("2026-11")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-00")).toBe(false);
    expect(isMonth(null)).toBe(false);
  });
  it("labels days", () => {
    expect(dayLabel("2026-11-04", "2026-11-04")).toBe("Today · 4 Nov");
    expect(dayLabel("2026-11-03", "2026-11-04")).toBe("Tue · 3 Nov");
    expect(dayLabel("2025-11-03", "2026-11-04")).toBe("Mon · 3 Nov 2025");
    expect(longDate("2026-11-03")).toBe("Tue, 3 Nov 2026");
  });
  it("formats local times", () => {
    const now = new Date(2026, 10, 4, 12, 0);
    expect(localToday(now)).toBe("2026-11-04");
    expect(eventTime(new Date(2026, 10, 4, 9, 41).getTime(), now)).toBe("Today · 9:41");
    expect(eventTime(new Date(2026, 10, 3, 18, 20).getTime(), now)).toBe("3 Nov · 18:20");
  });
});

describe("expense rules", () => {
  it("validates a ready expense", () => {
    const r = validateExpenseBody({ currency: "VND", spentOn: "2026-11-29" }, "ready");
    expect(r).toEqual({
      ok: false,
      errors: {
        amount: "Enter an amount above 0.",
        item: 'Add a short name, for example "Lunch".',
        category: "Pick a category so it shows up in statistics.",
      },
    });
  });
  it("accepts a complete ready expense and trims", () => {
    const r = validateExpenseBody(
      { amount: 3650, currency: "EUR", item: "  Lunch ", category: "food", spentOn: "2026-11-29", note: "  " },
      "ready",
    );
    expect(r).toEqual({
      ok: true,
      value: { amount: 3650, currency: "EUR", item: "Lunch", category: "food", spentOn: "2026-11-29", note: null },
    });
  });
  it("lets a draft miss fields but not everything", () => {
    expect(validateExpenseBody({ ...base, item: "Taxi" }, "draft").ok).toBe(true);
    expect(validateExpenseBody({ ...base, amount: 5 }, "draft").ok).toBe(true);
    expect(validateExpenseBody(base, "draft")).toEqual({
      ok: false,
      errors: { form: "Add an amount or an item to save a draft." },
    });
  });
  it("rejects wrong types", () => {
    for (const amount of ["100", 36.5, -1, 0, 1e13]) {
      const r = validateExpenseBody(
        { amount, currency: "EUR", spentOn: "2026-11-29", item: "x", category: "food" },
        "ready",
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.amount).toBe("Enter an amount above 0.");
    }
  });
  it("checks field formats", () => {
    const r = validateExpenseBody(
      { amount: 1, currency: "XXX", item: "x".repeat(81), category: "nope", spentOn: "2026-02-30", note: "n".repeat(501) },
      "draft",
    );
    expect(r).toEqual({
      ok: false,
      errors: {
        currency: "Pick a currency.",
        item: "Use at most 80 characters.",
        category: "Pick a category so it shows up in statistics.",
        spentOn: "Enter a valid date.",
        note: "Use at most 500 characters.",
      },
    });
  });
  it("knows the transitions and history text", () => {
    expect(TRANSITIONS.void).toEqual(["draft", "ready"]);
    expect(TRANSITIONS.draft).toEqual(["ready", "void"]);
    expect(TRANSITIONS.ready).toEqual(["draft", "void"]);
    expect(transitionKind("void", "ready")).toBe("restored_ready");
    expect(transitionKind("void", "draft")).toBe("restored_draft");
    expect(transitionKind("draft", "ready")).toBe("marked_ready");
    expect(transitionKind("ready", "draft")).toBe("back_to_draft");
    expect(transitionKind("ready", "void")).toBe("voided");
    expect(historyText("edited", "amount,category")).toBe("Edited amount, category");
    expect(historyText("created_draft", null)).toBe("Created as draft");
    expect(historyText("created_ready", null)).toBe("Created as ready");
    expect(historyText("marked_ready", null)).toBe("Marked as ready");
    expect(historyText("back_to_draft", null)).toBe("Moved back to draft");
    expect(historyText("voided", null)).toBe("Voided");
    expect(historyText("restored_draft", null)).toBe("Restored as draft");
    expect(historyText("restored_ready", null)).toBe("Restored as ready");
  });
  it("lists missing fields, categories and changes", () => {
    const f: ExpenseFields = { amount: null, currency: "VND", item: null, category: null, spentOn: "2026-11-29", note: null };
    expect(missingForReady(f)).toEqual(["amount", "item", "category"]);
    expect(missingForReady({ ...f, amount: 1, item: "a", category: "food" })).toEqual([]);
    expect(CATEGORY_KEYS).toHaveLength(9);
    expect(CATEGORY_LABELS.food).toBe("Food");
    expect(CATEGORY_LABELS.other).toBe("Other");
    expect(isCategory("fun")).toBe(true);
    expect(isCategory("x")).toBe(false);
    const after: ExpenseFields = { ...f, note: "hi", amount: 5, spentOn: "2026-11-28", currency: "EUR" };
    expect(changedFields(f, after)).toEqual(["amount", "currency", "date", "note"]);
  });
  it("checks sheet names by code points", () => {
    expect(checkSheetName("  ")).toBe("Enter a name.");
    expect(checkSheetName("Trip")).toBeNull();
    expect(checkSheetName("😀".repeat(50))).toBeNull();
    expect(checkSheetName("😀".repeat(51))).toBe("Use at most 50 characters.");
  });
});

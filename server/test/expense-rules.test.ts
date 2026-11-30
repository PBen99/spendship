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

const fields = (over: Partial<ExpenseFields> = {}): ExpenseFields => ({
  amount: null, currency: "VND", item: null, category: null, spentOn: "2026-11-29", note: null, paidBy: null, ...over,
});

describe("dates", () => {
  it("month arithmetic crosses years", () => {
    expect(prevMonth("2026-01")).toBe("2025-12");
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(nextMonth("2026-03")).toBe("2026-04");
    expect(monthStart("2026-11")).toBe("2026-11-01");
    expect(monthOf("2026-11-29")).toBe("2026-11");
    expect(monthName("2026-11")).toBe("tháng 11");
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
    expect(dayLabel("2026-11-04", "2026-11-04")).toBe("Hôm nay · 4/11");
    expect(dayLabel("2026-11-03", "2026-11-04")).toBe("T3 · 3/11");
    expect(dayLabel("2025-11-03", "2026-11-04")).toBe("T2 · 3/11/2025");
    expect(longDate("2026-11-03")).toBe("Thứ Ba, 3/11/2026");
  });
  it("formats local times", () => {
    const now = new Date(2026, 10, 4, 12, 0);
    expect(localToday(now)).toBe("2026-11-04");
    expect(eventTime(new Date(2026, 10, 4, 9, 41).getTime(), now)).toBe("Hôm nay · 9:41");
    expect(eventTime(new Date(2026, 10, 3, 18, 20).getTime(), now)).toBe("3/11 · 18:20");
  });
});

describe("expense rules", () => {
  it("validates a ready expense", () => {
    const r = validateExpenseBody({ currency: "VND", spentOn: "2026-11-29" }, "ready");
    expect(r).toEqual({
      ok: false,
      errors: {
        amount: "Nhập số tiền lớn hơn 0.",
        item: 'Nhập tên ngắn, ví dụ "Ăn trưa".',
        category: "Chọn danh mục để khoản chi hiện trong thống kê.",
      },
    });
  });
  it("accepts a complete ready expense and trims", () => {
    const r = validateExpenseBody(
      { amount: 3650, currency: "VND", item: "  Lunch ", category: "food", spentOn: "2026-11-29", note: "  " },
      "ready",
    );
    expect(r).toEqual({
      ok: true,
      value: { amount: 3650, currency: "VND", item: "Lunch", category: "food", spentOn: "2026-11-29", note: null, paidBy: null },
    });
  });
  it("lets a draft miss fields but not everything", () => {
    expect(validateExpenseBody({ ...base, item: "Taxi" }, "draft").ok).toBe(true);
    expect(validateExpenseBody({ ...base, amount: 5 }, "draft").ok).toBe(true);
    expect(validateExpenseBody(base, "draft")).toEqual({
      ok: false,
      errors: { form: "Nhập số tiền hoặc nội dung để lưu nháp." },
    });
  });
  it("refuses a currency other than VND", () => {
    for (const currency of ["EUR", "USD", "XXX", 5]) {
      const r = validateExpenseBody({ ...base, currency, amount: 1, item: "x", category: "food" }, "ready");
      expect(r).toEqual({ ok: false, errors: { currency: "Chỉ hỗ trợ VND." } });
    }
    expect(validateExpenseBody({ spentOn: "2026-11-29", amount: 1, item: "x", category: "food" }, "ready").ok).toBe(true);
  });
  it("rejects wrong types", () => {
    for (const amount of ["100", 36.5, -1, 0, 1e13]) {
      const r = validateExpenseBody(
        { amount, currency: "VND", spentOn: "2026-11-29", item: "x", category: "food" },
        "ready",
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.amount).toBe("Nhập số tiền lớn hơn 0.");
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
        currency: "Chỉ hỗ trợ VND.",
        item: "Tối đa 80 ký tự.",
        category: "Chọn danh mục để khoản chi hiện trong thống kê.",
        spentOn: "Nhập ngày hợp lệ.",
        note: "Tối đa 500 ký tự.",
      },
    });
  });
  it("knows the transitions and history text", () => {
    expect(TRANSITIONS.void).toEqual(["draft"]);
    expect(TRANSITIONS.draft).toEqual(["ready", "void"]);
    expect(TRANSITIONS.ready).toEqual(["draft", "void"]);
    expect(transitionKind("void", "draft")).toBe("restored_draft");
    expect(transitionKind("draft", "ready")).toBe("marked_ready");
    expect(transitionKind("ready", "draft")).toBe("back_to_draft");
    expect(transitionKind("ready", "void")).toBe("voided");
    expect(historyText("edited", "amount,category")).toBe("Đã sửa số tiền, danh mục");
    expect(historyText("created_draft", null)).toBe("Tạo dạng nháp");
    expect(historyText("created_ready", null)).toBe("Tạo và chốt");
    expect(historyText("marked_ready", null)).toBe("Đã chốt");
    expect(historyText("back_to_draft", null)).toBe("Chuyển về nháp");
    expect(historyText("voided", null)).toBe("Đã hủy");
    expect(historyText("restored_draft", null)).toBe("Khôi phục về nháp");
    expect(historyText("restored_ready", null)).toBe("Khôi phục và chốt");
  });
  it("lists missing fields, categories and changes", () => {
    const f: ExpenseFields = fields();
    expect(missingForReady(f)).toEqual(["amount", "item", "category"]);
    expect(missingForReady({ ...f, amount: 1, item: "a", category: "food" })).toEqual([]);
    expect(CATEGORY_KEYS).toHaveLength(9);
    expect(CATEGORY_LABELS.food).toBe("Ăn uống");
    expect(CATEGORY_LABELS.other).toBe("Khác");
    expect(isCategory("fun")).toBe(true);
    expect(isCategory("x")).toBe(false);
    const after: ExpenseFields = { ...f, note: "hi", amount: 5, spentOn: "2026-11-28" };
    expect(changedFields(f, after)).toEqual(["amount", "date", "note"]);
  });
  it("checks sheet names by code points", () => {
    expect(checkSheetName("  ")).toBe("Nhập tên sổ.");
    expect(checkSheetName("Trip")).toBeNull();
    expect(checkSheetName("😀".repeat(50))).toBeNull();
    expect(checkSheetName("😀".repeat(51))).toBe("Tối đa 50 ký tự.");
  });
  it("payer in validation and history", () => {
    const ok = validateExpenseBody({ amount: 1, item: "x", category: "food", spentOn: "2026-11-10", paidBy: "p1" }, "ready");
    expect(ok.ok && ok.value.paidBy).toBe("p1");
    expect(validateExpenseBody({ amount: 1, item: "x", category: "food", spentOn: "2026-11-10", paidBy: 5 }, "ready"))
      .toMatchObject({ ok: false, errors: { paidBy: "Chọn người trả." } });
    expect(changedFields(fields({ paidBy: "a" }), fields({ paidBy: "b" }))).toEqual(["payer"]);
    expect(historyText("edited", "payer")).toBe("Đã sửa người trả");
  });
});

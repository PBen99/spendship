import { isDate } from "./dates";
import { PAYER_MESSAGE } from "./participants";
import { MAX_AMOUNT, type Currency } from "./money";

export const CURRENCY_MESSAGE = "Chỉ hỗ trợ VND.";

/** Currency is optional: VND is the only supported one. */
export function checkCurrency(v: unknown): string | null {
  return v === undefined || v === null || v === "VND" ? null : CURRENCY_MESSAGE;
}

export const CATEGORY_KEYS = [
  "food", "groceries", "transport", "home", "stay", "fun", "shopping", "health", "other",
] as const;
export type Category = (typeof CATEGORY_KEYS)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  food: "Ăn uống",
  groceries: "Đi chợ",
  transport: "Đi lại",
  home: "Nhà cửa",
  stay: "Lưu trú",
  fun: "Giải trí",
  shopping: "Mua sắm",
  health: "Sức khỏe",
  other: "Khác",
};

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORY_KEYS as readonly string[]).includes(v);
}

export type Status = "draft" | "ready" | "void";

export const TRANSITIONS: Record<Status, readonly Status[]> = {
  draft: ["ready", "void"],
  ready: ["draft", "void"],
  void: ["draft"],
};

export type ExpenseFields = {
  amount: number | null;
  currency: Currency;
  item: string | null;
  category: Category | null;
  spentOn: string;
  note: string | null;
  paidBy: string | null;
};

export const READY_MESSAGES = {
  amount: "Nhập số tiền lớn hơn 0.",
  item: 'Nhập tên ngắn, ví dụ "Ăn trưa".',
  category: "Chọn danh mục để khoản chi hiện trong thống kê.",
} as const;

export function missingForReady(f: ExpenseFields): ("amount" | "item" | "category")[] {
  const missing: ("amount" | "item" | "category")[] = [];
  if (f.amount === null || f.amount <= 0) missing.push("amount");
  if (f.item === null || f.item === "") missing.push("item");
  if (f.category === null) missing.push("category");
  return missing;
}

const length = (s: string) => [...s].length;

/** A whole amount in đồng, 1 … MAX_AMOUNT (expenses and payments). */
export function isAmount(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0 && v <= MAX_AMOUNT;
}

export const NOTE_MESSAGE = "Tối đa 500 ký tự.";

/** An optional note: trimmed, empty → null, at most 500 characters; `ok: false` otherwise. */
export function parseNote(v: unknown): { ok: true; value: string | null } | { ok: false } {
  const t = text(v);
  return t === undefined || (t !== null && length(t) > 500) ? { ok: false } : { ok: true, value: t };
}

type Validation =
  | { ok: true; value: ExpenseFields }
  | { ok: false; errors: Record<string, string> };

// Trimmed text, or null when empty or absent. undefined means the value is not text.
function text(v: unknown): string | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? null : t;
}

export function validateExpenseBody(body: Record<string, unknown>, target: Status): Validation {
  const errors: Record<string, string> = {};

  let amount: number | null = null;
  if (body.amount !== undefined && body.amount !== null) {
    if (isAmount(body.amount)) amount = body.amount;
    else errors.amount = READY_MESSAGES.amount;
  }

  const currency: Currency = "VND";
  const currencyError = checkCurrency(body.currency);
  if (currencyError) errors.currency = currencyError;

  const rawItem = text(body.item);
  let item: string | null = null;
  if (rawItem === undefined) errors.item = READY_MESSAGES.item;
  else if (rawItem !== null && length(rawItem) > 80) errors.item = "Tối đa 80 ký tự.";
  else item = rawItem;

  let category: Category | null = null;
  const rawCategory = text(body.category);
  if (rawCategory === undefined || (rawCategory !== null && !isCategory(rawCategory))) {
    errors.category = READY_MESSAGES.category;
  } else category = rawCategory as Category | null;

  let spentOn = "";
  if (isDate(body.spentOn)) spentOn = body.spentOn;
  else errors.spentOn = "Nhập ngày hợp lệ.";

  const parsedNote = parseNote(body.note);
  let note: string | null = null;
  if (parsedNote.ok) note = parsedNote.value;
  else errors.note = NOTE_MESSAGE;

  let paidBy: string | null = null;
  if (body.paidBy !== undefined && body.paidBy !== null) {
    if (typeof body.paidBy === "string" && body.paidBy !== "") paidBy = body.paidBy;
    else errors.paidBy = PAYER_MESSAGE;
  }

  if (target === "ready") {
    const missing = missingForReady({ amount, currency, item, category, spentOn, note, paidBy });
    for (const field of missing) errors[field] ??= READY_MESSAGES[field];
  } else if (target === "draft" && amount === null && item === null && !errors.amount && !errors.item) {
    errors.form = "Nhập số tiền hoặc nội dung để lưu nháp.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { amount, currency, item, category, spentOn, note, paidBy } };
}

export function checkSheetName(name: string): string | null {
  const t = name.trim();
  if (t === "") return "Nhập tên sổ.";
  if (length(t) > 50) return "Tối đa 50 ký tự.";
  return null;
}

export function changedFields(before: ExpenseFields, after: ExpenseFields): string[] {
  const changed: string[] = [];
  if (before.amount !== after.amount) changed.push("amount");
  if (before.item !== after.item) changed.push("item");
  if (before.spentOn !== after.spentOn) changed.push("date");
  if (before.category !== after.category) changed.push("category");
  if (before.note !== after.note) changed.push("note");
  if (before.paidBy !== after.paidBy) changed.push("payer");
  return changed;
}

export type EventKind =
  | "created_draft"
  | "created_ready"
  | "edited"
  | "marked_ready"
  | "back_to_draft"
  | "voided"
  | "restored_draft"
  | "restored_ready"
  /** Created by a recurring rule (spec 020). */
  | "created_recurring";

// "restored_ready" can no longer be produced (void only goes back to draft); it stays in
// EventKind and historyText so old history rows still render.
export function transitionKind(from: Status, to: Status): EventKind {
  if (to === "void") return "voided";
  if (from === "void") return "restored_draft";
  return to === "ready" ? "marked_ready" : "back_to_draft";
}

const FIELD_LABELS: Record<string, string> = {
  amount: "số tiền",
  item: "nội dung",
  date: "ngày",
  category: "danh mục",
  note: "ghi chú",
  payer: "người trả",
  split: "cách chia",
};

export function historyText(kind: EventKind, detail: string | null): string {
  switch (kind) {
    case "created_draft": return "Tạo dạng nháp";
    case "created_ready": return "Tạo và chốt";
    case "edited": {
      const fields = (detail ?? "").split(",").filter(Boolean).map((f) => FIELD_LABELS[f] ?? f);
      return `Đã sửa ${fields.join(", ")}`.trimEnd();
    }
    case "marked_ready": return "Đã chốt";
    case "back_to_draft": return "Chuyển về nháp";
    case "voided": return "Đã hủy";
    case "restored_draft": return "Khôi phục về nháp";
    case "restored_ready": return "Khôi phục và chốt";
    case "created_recurring": return "Tự tạo từ khoản định kỳ";
  }
}

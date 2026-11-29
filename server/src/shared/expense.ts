import { isDate } from "./dates";
import { MAX_MINOR, isCurrency, type Currency } from "./money";

export const CATEGORY_KEYS = [
  "food", "groceries", "transport", "home", "stay", "fun", "shopping", "health", "other",
] as const;
export type Category = (typeof CATEGORY_KEYS)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  food: "Food",
  groceries: "Groceries",
  transport: "Transport",
  home: "Home",
  stay: "Stay",
  fun: "Fun",
  shopping: "Shopping",
  health: "Health",
  other: "Other",
};

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORY_KEYS as readonly string[]).includes(v);
}

export type Status = "draft" | "ready" | "void";

export const TRANSITIONS: Record<Status, readonly Status[]> = {
  draft: ["ready", "void"],
  ready: ["draft", "void"],
  void: ["draft", "ready"],
};

export type ExpenseFields = {
  amount: number | null;
  currency: Currency;
  item: string | null;
  category: Category | null;
  spentOn: string;
  note: string | null;
};

export const READY_MESSAGES = {
  amount: "Enter an amount above 0.",
  item: 'Add a short name, for example "Lunch".',
  category: "Pick a category so it shows up in statistics.",
} as const;

export function missingForReady(f: ExpenseFields): ("amount" | "item" | "category")[] {
  const missing: ("amount" | "item" | "category")[] = [];
  if (f.amount === null || f.amount <= 0) missing.push("amount");
  if (f.item === null || f.item === "") missing.push("item");
  if (f.category === null) missing.push("category");
  return missing;
}

const length = (s: string) => [...s].length;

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
    const a = body.amount;
    if (typeof a === "number" && Number.isInteger(a) && a > 0 && a <= MAX_MINOR) amount = a;
    else errors.amount = READY_MESSAGES.amount;
  }

  let currency: Currency = "VND";
  if (isCurrency(body.currency)) currency = body.currency;
  else errors.currency = "Pick a currency.";

  const rawItem = text(body.item);
  let item: string | null = null;
  if (rawItem === undefined) errors.item = READY_MESSAGES.item;
  else if (rawItem !== null && length(rawItem) > 80) errors.item = "Use at most 80 characters.";
  else item = rawItem;

  let category: Category | null = null;
  const rawCategory = text(body.category);
  if (rawCategory === undefined || (rawCategory !== null && !isCategory(rawCategory))) {
    errors.category = READY_MESSAGES.category;
  } else category = rawCategory as Category | null;

  let spentOn = "";
  if (isDate(body.spentOn)) spentOn = body.spentOn;
  else errors.spentOn = "Enter a valid date.";

  const rawNote = text(body.note);
  let note: string | null = null;
  if (rawNote === undefined || (rawNote !== null && length(rawNote) > 500)) {
    errors.note = "Use at most 500 characters.";
  } else note = rawNote;

  if (target === "ready") {
    const missing = missingForReady({ amount, currency, item, category, spentOn, note });
    for (const field of missing) errors[field] ??= READY_MESSAGES[field];
  } else if (target === "draft" && amount === null && item === null && !errors.amount && !errors.item) {
    errors.form = "Add an amount or an item to save a draft.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { amount, currency, item, category, spentOn, note } };
}

export function checkSheetName(name: string): string | null {
  const t = name.trim();
  if (t === "") return "Enter a name.";
  if (length(t) > 50) return "Use at most 50 characters.";
  return null;
}

export function changedFields(before: ExpenseFields, after: ExpenseFields): string[] {
  const changed: string[] = [];
  if (before.amount !== after.amount) changed.push("amount");
  if (before.currency !== after.currency) changed.push("currency");
  if (before.item !== after.item) changed.push("item");
  if (before.spentOn !== after.spentOn) changed.push("date");
  if (before.category !== after.category) changed.push("category");
  if (before.note !== after.note) changed.push("note");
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
  | "restored_ready";

export function transitionKind(from: Status, to: Status): EventKind {
  if (to === "void") return "voided";
  if (from === "void") return to === "ready" ? "restored_ready" : "restored_draft";
  return to === "ready" ? "marked_ready" : "back_to_draft";
}

export function historyText(kind: EventKind, detail: string | null): string {
  switch (kind) {
    case "created_draft": return "Created as draft";
    case "created_ready": return "Created as ready";
    case "edited": return `Edited ${(detail ?? "").split(",").filter(Boolean).join(", ")}`.trimEnd();
    case "marked_ready": return "Marked as ready";
    case "back_to_draft": return "Moved back to draft";
    case "voided": return "Voided";
    case "restored_draft": return "Restored as draft";
    case "restored_ready": return "Restored as ready";
  }
}

import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { badMonth, notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthRange } from "../shared/dates";
import {
  READY_MESSAGES,
  TRANSITIONS,
  changedFields,
  missingForReady,
  transitionKind,
  validateExpenseBody,
  type EventKind,
  type ExpenseFields,
  type Status,
} from "../shared/expense";
import type { Category } from "../shared/expense";
import type { Currency } from "../shared/money";
import { PAYER_MESSAGE } from "../shared/participants";
import { SPLIT_MESSAGES, isBalanced, parseSplit, sameSplit, type SplitMethod } from "../shared/splits";
import type { Expense, ExpenseDetail, ExpenseEvent } from "../shared/types";
import {
  SHARE_COLUMNS,
  loadSplitContext,
  planSplit,
  shareColumns,
  splitWrites,
  type ShareColumns,
} from "./expense-splits";
import { loadOwnedSheet, ownerParticipant, touchSheet } from "./sheets";

type ExpenseRow = {
  id: string;
  sheet_id: string;
  status: Status;
  amount: number | null;
  currency: Currency;
  item: string | null;
  category: Category | null;
  spent_on: string;
  note: string | null;
  paid_by: string | null;
  split_method: SplitMethod;
  created_at: number;
  updated_at: number;
} & ShareColumns;

export const expenses = new Hono<AppEnv>();

expenses.use("/expenses", requireUser);
expenses.use("/expenses/*", requireUser);

const invalidTransition = (c: AppContext) => c.json({ error: "invalid_transition" }, 409);
const badPayer = (c: AppContext) => c.json({ errors: { paidBy: PAYER_MESSAGE } }, 400);

const toExpense = (r: ExpenseRow): Expense => ({
  id: r.id,
  sheetId: r.sheet_id,
  status: r.status,
  amount: r.amount,
  currency: r.currency,
  item: r.item,
  category: r.category,
  spentOn: r.spent_on,
  note: r.note,
  paidBy: r.paid_by,
  myShare: r.amount === null ? null : (r.my_share ?? 0),
  shareCount: r.share_count,
  balanced: r.amount !== null && r.share_sum === r.amount,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const fieldsOf = (r: ExpenseRow): ExpenseFields => ({
  amount: r.amount,
  currency: r.currency,
  item: r.item,
  category: r.category,
  spentOn: r.spent_on,
  note: r.note,
  paidBy: r.paid_by,
});

const badSplit = (c: AppContext, message: string) => c.json({ errors: { split: message } }, 400);

const rowFields = (f: ExpenseFields) => ({
  amount: f.amount,
  currency: f.currency,
  item: f.item,
  category: f.category,
  spent_on: f.spentOn,
  note: f.note,
  paid_by: f.paidBy,
});

/** The expense (with its sheet name) when its sheet belongs to the signed-in user. */
async function loadOwnedExpense(c: AppContext, id: string) {
  return c.env.DB.prepare(
    `SELECT e.*, s.name AS sheet_name, ${SHARE_COLUMNS} FROM expenses e JOIN sheets s ON s.id = e.sheet_id
      WHERE e.id = ? AND s.owner_id = ?`,
  )
    .bind(id, c.var.user.id)
    .first<ExpenseRow & { sheet_name: string }>();
}

/**
 * The payer to store: `fallback` when none was requested, the requested id when it is an active
 * participant of the sheet, otherwise null (the caller answers 400 paidBy).
 */
async function resolvePayer(db: D1Database, sheetId: string, requested: string | null, fallback: string | null): Promise<string | null> {
  if (requested === null) return fallback;
  const row = await db
    .prepare("SELECT id FROM participants WHERE id = ? AND sheet_id = ? AND removed_at IS NULL")
    .bind(requested, sheetId)
    .first<{ id: string }>();
  return row ? row.id : null;
}

function insertEvent(db: D1Database, expenseId: string, userId: string, kind: EventKind, detail: string | null, at: number) {
  return db
    .prepare("INSERT INTO expense_events (expense_id, user_id, kind, detail, at) VALUES (?, ?, ?, ?, ?)")
    .bind(expenseId, userId, kind, detail, at);
}

function updateExpense(db: D1Database, id: string, status: Status, f: ExpenseFields, now: number) {
  return db
    .prepare(
      `UPDATE expenses SET status = ?, amount = ?, currency = ?, item = ?, category = ?, spent_on = ?, note = ?, paid_by = ?,
          updated_at = ? WHERE id = ?`,
    )
    .bind(status, f.amount, f.currency, f.item, f.category, f.spentOn, f.note, f.paidBy, now, id);
}

expenses.get("/sheets/:id/expenses", async (c) => {
  const month = c.req.query("month");
  if (month !== undefined && !isMonth(month)) return badMonth(c);
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const range = month ? monthRange(month) : [];
  const { results } = await c.env.DB.prepare(
    `SELECT e.*, ${SHARE_COLUMNS} FROM expenses e WHERE e.sheet_id = ?${month ? " AND e.spent_on >= ? AND e.spent_on < ?" : ""}
      ORDER BY e.spent_on DESC, e.created_at DESC`,
  )
    .bind(sheet.id, ...range)
    .all<ExpenseRow>();
  return c.json({ expenses: results.map(toExpense) });
});

expenses.post("/sheets/:id/expenses", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const body = await readJson(c);
  const status = body.status;
  if (status !== "draft" && status !== "ready") return c.json({ errors: { status: "Chọn nháp hoặc đã chốt." } }, 400);
  const checked = validateExpenseBody(body, status);
  if (!checked.ok) return c.json({ errors: checked.errors }, 400);
  const db = c.env.DB;
  const paidBy = await resolvePayer(db, sheet.id, checked.value.paidBy, await ownerParticipant(db, sheet.id));
  if (paidBy === null) return badPayer(c);
  const f = { ...checked.value, paidBy };
  const parsed = parseSplit(body.split);
  if (!parsed.ok) return badSplit(c, parsed.error);
  const ctx = await loadSplitContext(db, sheet.id, null);
  const plan = planSplit(ctx, parsed.value, f.amount);
  if (!plan.ok) return badSplit(c, plan.error);
  if (status === "ready" && !isBalanced(f.amount, plan.shares)) return badSplit(c, SPLIT_MESSAGES.unbalanced);

  const now = Date.now();
  const id = crypto.randomUUID();
  const row: ExpenseRow = {
    id,
    sheet_id: sheet.id,
    status,
    amount: f.amount,
    currency: f.currency,
    item: f.item,
    category: f.category,
    spent_on: f.spentOn,
    note: f.note,
    paid_by: f.paidBy,
    split_method: plan.method,
    ...shareColumns(ctx.ownerId, plan.shares),
    created_at: now,
    updated_at: now,
  };
  await db.batch([
    db
      .prepare(
        `INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, item, category, spent_on, note, paid_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, sheet.id, c.var.user.id, status, f.amount, f.currency, f.item, f.category, f.spentOn, f.note, f.paidBy, now, now),
    ...splitWrites(db, id, plan.method, plan.shares),
    insertEvent(db, id, c.var.user.id, status === "ready" ? "created_ready" : "created_draft", null, now),
    touchSheet(db, sheet.id, now),
  ]);
  return c.json({ expense: toExpense(row) }, 201);
});

expenses.get("/expenses/:id", async (c) => {
  const row = await loadOwnedExpense(c, c.req.param("id"));
  if (!row) return notFound(c);
  const db = c.env.DB;
  const [{ results }, payer, members, shares] = await Promise.all([
    db
      .prepare("SELECT kind, detail, at FROM expense_events WHERE expense_id = ? ORDER BY at DESC, id DESC")
      .bind(row.id)
      .all<ExpenseEvent>(),
    row.paid_by === null
      ? null
      : db.prepare("SELECT name, user_id FROM participants WHERE id = ?").bind(row.paid_by).first<{ name: string; user_id: string | null }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM participants WHERE sheet_id = ? AND removed_at IS NULL")
      .bind(row.sheet_id)
      .first<number>("n"),
    db
      .prepare(
        `SELECT x.participant_id AS participantId, p.name AS name, p.user_id AS user_id, p.removed_at AS removed_at, x.amount AS amount
           FROM expense_shares x JOIN participants p ON p.id = x.participant_id
          WHERE x.expense_id = ? ORDER BY p.user_id IS NULL, p.created_at, p.rowid`,
      )
      .bind(row.id)
      .all<{ participantId: string; name: string; user_id: string | null; removed_at: number | null; amount: number }>(),
  ]);
  const detail: ExpenseDetail = {
    ...toExpense(row),
    sheetName: row.sheet_name,
    payer: payer ? { name: payer.name, isOwner: payer.user_id !== null } : null,
    sheetMembers: members ?? 0,
    history: results,
    split: {
      method: row.split_method,
      shares: shares.results.map((s) => ({
        participantId: s.participantId,
        name: s.name,
        isOwner: s.user_id !== null,
        removed: s.removed_at !== null,
        amount: s.amount,
      })),
    },
  };
  return c.json({ expense: detail });
});

expenses.patch("/expenses/:id", async (c) => {
  const row = await loadOwnedExpense(c, c.req.param("id"));
  if (!row) return notFound(c);
  const body = await readJson(c);
  if (body.status !== undefined && body.status !== "ready") return invalidTransition(c);
  const toReady = body.status === "ready";
  // Void is not editable and can only go back to draft (through the status endpoint).
  if (row.status === "void") return invalidTransition(c);

  const target: Status = row.status === "ready" || toReady ? "ready" : "draft";
  const checked = validateExpenseBody(body, target);
  if (!checked.ok) return c.json({ errors: checked.errors }, 400);
  const db = c.env.DB;
  // No payer in the body keeps the stored one, even a removed participant.
  const paidBy = await resolvePayer(db, row.sheet_id, checked.value.paidBy, row.paid_by);
  if (checked.value.paidBy !== null && paidBy === null) return badPayer(c);
  const f = { ...checked.value, paidBy };
  const parsed = parseSplit(body.split);
  if (!parsed.ok) return badSplit(c, parsed.error);
  const ctx = await loadSplitContext(db, row.sheet_id, row.id);
  const plan = planSplit(ctx, parsed.value, f.amount, row.amount);
  if (!plan.ok) return badSplit(c, plan.error);
  if (target === "ready" && !isBalanced(f.amount, plan.shares)) return badSplit(c, SPLIT_MESSAGES.unbalanced);

  const changed = changedFields(fieldsOf(row), f);
  // The first parts of a Draft that had no amount are not a change of the split, so they are not logged.
  const before = { method: row.split_method, shares: ctx.current?.shares ?? [] };
  const splitChanged = !sameSplit(before, plan);
  if (before.shares.length > 0 && splitChanged) changed.push("split");
  const statusChanged = target !== row.status;
  const now = Date.now();
  const wrote = changed.length > 0 || statusChanged || splitChanged;
  if (wrote) {
    const userId = c.var.user.id;
    const writes = [updateExpense(db, row.id, target, f, now), ...splitWrites(db, row.id, plan.method, plan.shares)];
    if (changed.length > 0) writes.push(insertEvent(db, row.id, userId, "edited", changed.join(","), now));
    if (statusChanged) writes.push(insertEvent(db, row.id, userId, transitionKind(row.status, target), null, now));
    writes.push(touchSheet(db, row.sheet_id, now));
    await db.batch(writes);
  }
  const updated: ExpenseRow = wrote
    ? { ...row, status: target, ...rowFields(f), split_method: plan.method, ...shareColumns(ctx.ownerId, plan.shares), updated_at: now }
    : row;
  return c.json({ expense: toExpense(updated) });
});

expenses.post("/expenses/:id/status", async (c) => {
  const row = await loadOwnedExpense(c, c.req.param("id"));
  if (!row) return notFound(c);
  const body = await readJson(c);
  const to = body.to;
  if (typeof to !== "string" || !(TRANSITIONS[row.status] as readonly string[]).includes(to)) return invalidTransition(c);
  const next = to as Status;
  if (next === "ready") {
    const missing = missingForReady(fieldsOf(row));
    if (missing.length > 0) {
      return c.json({ errors: Object.fromEntries(missing.map((k) => [k, READY_MESSAGES[k]])) }, 400);
    }
    if (!isBalanced(row.amount, [{ participantId: "", amount: row.share_sum }])) return badSplit(c, SPLIT_MESSAGES.unbalanced);
  }
  const now = Date.now();
  const db = c.env.DB;
  await db.batch([
    db.prepare("UPDATE expenses SET status = ?, updated_at = ? WHERE id = ?").bind(next, now, row.id),
    insertEvent(db, row.id, c.var.user.id, transitionKind(row.status, next), null, now),
    touchSheet(db, row.sheet_id, now),
  ]);
  return c.json({ expense: toExpense({ ...row, status: next, updated_at: now }) });
});

expenses.delete("/expenses/:id", async (c) => {
  const row = await loadOwnedExpense(c, c.req.param("id"));
  if (!row) return notFound(c);
  if (row.status !== "void") return invalidTransition(c);
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM expense_events WHERE expense_id = ?").bind(row.id),
    db.prepare("DELETE FROM expenses WHERE id = ?").bind(row.id),
    touchSheet(db, row.sheet_id, Date.now()),
  ]);
  return c.body(null, 204);
});

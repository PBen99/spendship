import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { badMonth, notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { isUuid } from "../lib/validate";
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
import { SPLIT_MESSAGES, isBalanced, parseSplit, planSplit, sameSplit, type SplitMethod } from "../shared/splits";
import type { Expense, ExpenseDetail, ExpenseEvent, Who } from "../shared/types";
import { canEdit, forbidden, loadSheet, sheetFor, sheetOrder, type SheetAccess } from "./access";
import {
  SHARE_COLUMNS,
  loadSplitContext,
  shareColumns,
  splitWrites,
  type ShareColumns,
} from "./expense-splits";
import { noticeWrites, pushLater, sheetPeople, type NewNotice } from "../lib/notify";
import { expenseNotices, keptNotices } from "./notices";
import { ownerParticipant, touchSheet } from "./sheets";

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
  created_by: string;
  created_at: number;
  updated_at: number;
  recurring_rule_id: string | null;
} & ShareColumns;

export const expenses = new Hono<AppEnv>();

expenses.use("/expenses", requireUser);
expenses.use("/expenses/*", requireUser);

const invalidTransition = (c: AppContext) => c.json({ error: "invalid_transition" }, 409);
/** Someone else changed the status first (spec 009): the same answer as an invalid transition. */
const lostRace = invalidTransition;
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
  recurring: r.recurring_rule_id !== null,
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


/** Drafts are seen only by the user who created them (spec 009). */
const MY_DRAFTS = "(e.status <> 'draft' OR e.created_by = ?)";

/**
 * The expense with its sheet when the signed-in user is in that sheet and may see it (another user's
 * draft is hidden), and their role allows `need`; otherwise the answer to send (404 or 403).
 */
async function expenseFor(c: AppContext, id: string, need: "read" | "edit") {
  const userId = c.var.user.id;
  const row = await c.env.DB.prepare(`SELECT e.*, ${SHARE_COLUMNS} FROM expenses e WHERE e.id = ? AND ${MY_DRAFTS}`)
    .bind(userId, id, userId)
    .first<ExpenseRow>();
  const sheet = row ? await loadSheet(c, row.sheet_id) : null;
  if (!row || !sheet) return c.json({ error: "not_found" }, 404);
  if (need === "edit" && !canEdit(sheet.role)) return forbidden(c);
  return { row, sheet };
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

/**
 * A history line written only when the guarded write before it in the batch went through, i.e. the
 * expense now has `status` and was updated at `at` (spec 009: several people write to one sheet).
 */
function eventIfWritten(db: D1Database, expenseId: string, userId: string, kind: EventKind, detail: string | null, at: number, status: Status) {
  return db
    .prepare(
      `INSERT INTO expense_events (expense_id, user_id, kind, detail, at)
       SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM expenses WHERE id = ?1 AND status = ?6 AND updated_at = ?5)`,
    )
    .bind(expenseId, userId, kind, detail, at, status);
}

/**
 * Writes the fields and status, only while the expense is still the version it was read as (same
 * status and `updated_at`, spec 011), so two saves racing each other never both go through.
 */
function updateExpense(db: D1Database, row: ExpenseRow, status: Status, f: ExpenseFields, now: number) {
  return db
    .prepare(
      `UPDATE expenses SET status = ?, amount = ?, currency = ?, item = ?, category = ?, spent_on = ?, note = ?, paid_by = ?,
          updated_at = ? WHERE id = ? AND status = ? AND updated_at = ?`,
    )
    .bind(status, f.amount, f.currency, f.item, f.category, f.spentOn, f.note, f.paidBy, now, row.id, row.status, row.updated_at);
}

/** The expense changed since the version the client edited (spec 011). */
const conflict = (c: AppContext) => c.json({ error: "conflict" }, 409);

/** Holds after a guarded write in the batch went through: the expense has `status` and was updated at `at`. */
const written = (id: string, status: Status, at: number) => ({
  sql: "EXISTS (SELECT 1 FROM expenses WHERE id = ? AND status = ? AND updated_at = ?)",
  binds: [id, status, at],
});

/** People to tell about an expense that became Ready (spec 010); none in a sheet without other members. */
async function readyNotices(c: AppContext, sheet: SheetAccess, e: Parameters<typeof expenseNotices>[3]): Promise<NewNotice[]> {
  if (sheet.members < 2) return [];
  return expenseNotices(await sheetPeople(c.env.DB, sheet.id), c.var.user.id, sheet.id, e);
}

/** Rows changed by the first statement of a batch. */
const firstChanges = (results: D1Result[]) => results[0]?.meta.changes ?? 0;

expenses.get("/sheets/:id/expenses", async (c) => {
  const month = c.req.query("month");
  if (month !== undefined && !isMonth(month)) return badMonth(c);
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const range = month ? monthRange(month) : [];
  const userId = c.var.user.id;
  const { results } = await c.env.DB.prepare(
    `SELECT e.*, ${SHARE_COLUMNS} FROM expenses e
      WHERE e.sheet_id = ? AND ${MY_DRAFTS}${month ? " AND e.spent_on >= ? AND e.spent_on < ?" : ""}
      ORDER BY e.spent_on DESC, e.created_at DESC`,
  )
    .bind(userId, sheet.id, userId, ...range)
    .all<ExpenseRow>();
  return c.json({ expenses: results.map(toExpense) });
});

expenses.post("/sheets/:id/expenses", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "edit");
  if (sheet instanceof Response) return sheet;
  return createExpense(c, sheet, await readJson(c));
});

/**
 * Creates an expense in a sheet the user may edit, from a body shaped like the request of
 * `POST /api/sheets/:id/expenses`, and answers as that route does. Also used to save a chat draft
 * (spec 024), whose stored body carries the draft id as `id`.
 */
export async function createExpense(c: AppContext, sheet: SheetAccess, body: Record<string, unknown>): Promise<Response> {
  const db = c.env.DB;
  // Spec 004: the client may name the expense, so sending a pending expense twice makes one.
  const given = body.id;
  if (given !== undefined && !isUuid(given)) return c.json({ error: "id" }, 400);
  if (given !== undefined) {
    const userId = c.var.user.id;
    const existing = await db
      .prepare(`SELECT e.*, ${SHARE_COLUMNS} FROM expenses e WHERE e.id = ?`)
      .bind(userId, given)
      .first<ExpenseRow>();
    if (existing) {
      const same = existing.created_by === userId && existing.sheet_id === sheet.id;
      return same ? c.json({ expense: toExpense(existing) }, 200) : c.json({ error: "id" }, 409);
    }
  }
  const status = body.status;
  if (status !== "draft" && status !== "ready") return c.json({ errors: { status: "Chọn nháp hoặc đã chốt." } }, 400);
  const checked = validateExpenseBody(body, status);
  if (!checked.ok) return c.json({ errors: checked.errors }, 400);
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
  const id = given ?? crypto.randomUUID();
  const told = status === "ready" ? await readyNotices(c, sheet, { id, item: f.item, paidBy: f.paidBy, shares: plan.shares }) : [];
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
    recurring_rule_id: null,
    ...shareColumns(sheet.me, plan.shares),
    created_by: c.var.user.id,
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
    ...splitWrites(db, id, plan.method, plan.shares, now),
    insertEvent(db, id, c.var.user.id, status === "ready" ? "created_ready" : "created_draft", null, now),
    touchSheet(db, sheet.id, now),
    ...noticeWrites(db, told, now),
  ]);
  pushLater(c, told);
  return c.json({ expense: toExpense(row) }, 201);
}

/**
 * Names users as the viewer sees them in a sheet: "Bạn" for the viewer, the participant name of a
 * member, and the account's display name for someone who has left the sheet.
 */
async function namesIn(db: D1Database, sheet: SheetAccess, viewer: string, users: readonly string[]): Promise<(id: string) => Who> {
  const ids = [...new Set(users)];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const marks = ids.map(() => "?").join(", ");
    const { results } = await db
      .prepare(
        `SELECT u.id, COALESCE((SELECT p.name FROM participants p WHERE p.sheet_id = ? AND p.user_id = u.id), u.display_name) AS name
           FROM users u WHERE u.id IN (${marks})`,
      )
      .bind(sheet.id, ...ids)
      .all<{ id: string; name: string }>();
    for (const r of results) names.set(r.id, r.name);
  }
  return (id) => ({ name: names.get(id) ?? "", isMe: id === viewer });
}

expenses.get("/expenses/:id", async (c) => {
  const found = await expenseFor(c, c.req.param("id"), "read");
  if (found instanceof Response) return found;
  const { row, sheet } = found;
  const db = c.env.DB;
  const userId = c.var.user.id;
  const [{ results }, payer, members, shares] = await Promise.all([
    db
      .prepare("SELECT kind, detail, at, user_id FROM expense_events WHERE expense_id = ? ORDER BY at DESC, id DESC")
      .bind(row.id)
      .all<Omit<ExpenseEvent, "by"> & { user_id: string }>(),
    row.paid_by === null
      ? null
      : db
          .prepare("SELECT name, user_id, role FROM participants WHERE id = ?")
          .bind(row.paid_by)
          .first<{ name: string; user_id: string | null; role: string | null }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM participants WHERE sheet_id = ? AND removed_at IS NULL")
      .bind(row.sheet_id)
      .first<number>("n"),
    db
      .prepare(
        `SELECT x.participant_id AS participantId, p.name AS name, p.user_id AS user_id, p.role AS role,
                p.removed_at AS removed_at, x.amount AS amount
           FROM expense_shares x JOIN participants p ON p.id = x.participant_id
          WHERE x.expense_id = ? ORDER BY ${sheetOrder("p")}`,
      )
      .bind(row.id)
      .all<{ participantId: string; name: string; user_id: string | null; role: string | null; removed_at: number | null; amount: number }>(),
  ]);
  const who = await namesIn(db, sheet, userId, [row.created_by, ...results.map((e) => e.user_id)]);
  const detail: ExpenseDetail = {
    ...toExpense(row),
    sheetName: sheet.name,
    role: sheet.role,
    payer: payer ? { name: payer.name, isOwner: payer.role === "owner", isMe: payer.user_id === userId } : null,
    createdBy: who(row.created_by),
    sheetMembers: members ?? 0,
    history: results.map(({ user_id, ...e }) => ({ ...e, by: who(user_id) })),
    split: {
      method: row.split_method,
      shares: shares.results.map((s) => ({
        participantId: s.participantId,
        name: s.name,
        isOwner: s.role === "owner",
        isMe: s.user_id === userId,
        removed: s.removed_at !== null,
        amount: s.amount,
      })),
    },
  };
  return c.json({ expense: detail });
});

expenses.patch("/expenses/:id", async (c) => {
  const found = await expenseFor(c, c.req.param("id"), "edit");
  if (found instanceof Response) return found;
  const { row, sheet } = found;
  const body = await readJson(c);
  // Spec 011: a change made on an older version is not applied over a newer one.
  const base = body.baseUpdatedAt;
  if (base !== undefined && (typeof base !== "number" || !Number.isInteger(base))) return c.json({ error: "baseUpdatedAt" }, 400);
  if (base !== undefined && base !== row.updated_at) return conflict(c);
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
    const writes = [updateExpense(db, row, target, f, now), ...splitWrites(db, row.id, plan.method, plan.shares, now)];
    if (changed.length > 0) writes.push(eventIfWritten(db, row.id, userId, "edited", changed.join(","), now, target));
    if (statusChanged) writes.push(eventIfWritten(db, row.id, userId, transitionKind(row.status, target), null, now, target));
    writes.push(touchSheet(db, row.sheet_id, now));
    // Spec 010: a Draft that becomes Ready, and "Giữ bản của bạn" over someone else's change (spec 011).
    const toldReady = statusChanged && target === "ready";
    const toldKept = body.kept === true;
    const told: NewNotice[] = [];
    if (sheet.members > 1 && (toldReady || toldKept)) {
      const [people, replaced] = await Promise.all([
        sheetPeople(db, row.sheet_id),
        toldKept
          ? db
              .prepare("SELECT user_id FROM expense_events WHERE expense_id = ? ORDER BY at DESC, id DESC LIMIT 1")
              .bind(row.id)
              .first<string>("user_id")
          : null,
      ]);
      if (toldReady) told.push(...expenseNotices(people, userId, row.sheet_id, { id: row.id, item: f.item, paidBy: f.paidBy, shares: plan.shares }));
      told.push(...keptNotices(people, userId, replaced, row.sheet_id, { id: row.id, item: f.item, amount: f.amount }));
    }
    writes.push(...noticeWrites(db, told, now, written(row.id, target, now)));
    if (firstChanges(await db.batch(writes)) === 0) return base !== undefined ? conflict(c) : lostRace(c);
    pushLater(c, told);
  }
  const updated: ExpenseRow = wrote
    ? { ...row, status: target, ...rowFields(f), split_method: plan.method, ...shareColumns(sheet.me, plan.shares), updated_at: now }
    : row;
  return c.json({ expense: toExpense(updated) });
});

expenses.post("/expenses/:id/status", async (c) => {
  const found = await expenseFor(c, c.req.param("id"), "edit");
  if (found instanceof Response) return found;
  const { row } = found;
  const body = await readJson(c);
  const to = body.to;
  if (typeof to !== "string" || !(TRANSITIONS[row.status] as readonly string[]).includes(to)) return invalidTransition(c);
  const next = to as Status;
  // Drafts are seen only by their creator, so only they may turn an expense back into one (spec 009).
  if (next === "draft" && row.created_by !== c.var.user.id) return forbidden(c);
  if (next === "ready") {
    const missing = missingForReady(fieldsOf(row));
    if (missing.length > 0) {
      return c.json({ errors: Object.fromEntries(missing.map((k) => [k, READY_MESSAGES[k]])) }, 400);
    }
    if (!isBalanced(row.amount, [{ participantId: "", amount: row.share_sum }])) return badSplit(c, SPLIT_MESSAGES.unbalanced);
  }
  const now = Date.now();
  const db = c.env.DB;
  let told: NewNotice[] = [];
  if (next === "ready" && row.status === "draft" && row.amount !== null) {
    const { results: shares } = await db
      .prepare("SELECT participant_id AS participantId, amount FROM expense_shares WHERE expense_id = ?")
      .bind(row.id)
      .all<{ participantId: string; amount: number }>();
    told = await readyNotices(c, found.sheet, { id: row.id, item: row.item, paidBy: row.paid_by, shares });
  }
  const results = await db.batch([
    db.prepare("UPDATE expenses SET status = ?, updated_at = ? WHERE id = ? AND status = ?").bind(next, now, row.id, row.status),
    eventIfWritten(db, row.id, c.var.user.id, transitionKind(row.status, next), null, now, next),
    touchSheet(db, row.sheet_id, now),
    ...noticeWrites(db, told, now, written(row.id, next, now)),
  ]);
  if (firstChanges(results) === 0) return lostRace(c);
  pushLater(c, told);
  return c.json({ expense: toExpense({ ...row, status: next, updated_at: now }) });
});

expenses.delete("/expenses/:id", async (c) => {
  const found = await expenseFor(c, c.req.param("id"), "edit");
  if (found instanceof Response) return found;
  const { row } = found;
  if (row.status !== "void") return invalidTransition(c);
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM expense_events WHERE expense_id = ?").bind(row.id),
    db.prepare("DELETE FROM expenses WHERE id = ?").bind(row.id),
    touchSheet(db, row.sheet_id, Date.now()),
  ]);
  return c.body(null, 204);
});

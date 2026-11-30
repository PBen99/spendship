import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { PAYMENT_MESSAGES, paymentLimit, validatePaymentBody, type PaymentMethod } from "../shared/balances";
import type { Balance, Balances, Payment } from "../shared/types";
import { loadOwnedSheet, touchSheet } from "./sheets";

export type BalanceRow = {
  sheet_id: string;
  id: string;
  name: string;
  user_id: string | null;
  removed_at: number | null;
  position: number;
  paid: number;
  share: number;
  sent: number;
  received: number;
};

/** paid − share + sent − received: positive when the others owe this person. */
export const balanceOf = (r: BalanceRow) => r.paid - r.share + r.sent - r.received;

/**
 * Every participant (removed ones included) of the sheets selected by `sheetWhere` (on table `s`),
 * in sheet order per sheet, with what they paid and owe from Ready expenses and their payments.
 */
export async function participantBalances(db: D1Database, sheetWhere: string, binds: string[]): Promise<BalanceRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.sheet_id, p.id, p.name, p.user_id, p.removed_at,
              (SELECT COUNT(*) FROM participants q WHERE q.sheet_id = p.sheet_id
                 AND (q.user_id IS NULL, q.created_at, q.rowid) < (p.user_id IS NULL, p.created_at, p.rowid)) AS position,
              COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.paid_by = p.id AND e.status = 'ready'), 0) AS paid,
              COALESCE((SELECT SUM(x.amount) FROM expense_shares x JOIN expenses e ON e.id = x.expense_id
                         WHERE x.participant_id = p.id AND e.status = 'ready'), 0) AS share,
              COALESCE((SELECT SUM(m.amount) FROM payments m WHERE m.from_participant = p.id), 0) AS sent,
              COALESCE((SELECT SUM(m.amount) FROM payments m WHERE m.to_participant = p.id), 0) AS received
         FROM participants p JOIN sheets s ON s.id = p.sheet_id
        WHERE ${sheetWhere}
        ORDER BY p.sheet_id, p.user_id IS NULL, p.created_at, p.rowid`,
    )
    .bind(...binds)
    .all<BalanceRow>();
  return results;
}

/** Per sheet: the owner's balance and whether every balance is 0. */
export function sheetBalanceSummary(rows: readonly BalanceRow[]): Map<string, { myBalance: number; settled: boolean }> {
  const map = new Map<string, { myBalance: number; settled: boolean }>();
  for (const r of rows) {
    const entry = map.get(r.sheet_id) ?? { myBalance: 0, settled: true };
    const b = balanceOf(r);
    if (r.user_id !== null) entry.myBalance = b;
    if (b !== 0) entry.settled = false;
    map.set(r.sheet_id, entry);
  }
  return map;
}

type PaymentRow = {
  id: string;
  from_participant: string;
  to_participant: string;
  amount: number;
  method: PaymentMethod;
  paid_on: string;
  note: string | null;
  created_at: number;
};

function toPayment(r: PaymentRow): Payment {
  return {
    id: r.id,
    from: r.from_participant,
    to: r.to_participant,
    amount: r.amount,
    method: r.method,
    paidOn: r.paid_on,
    note: r.note,
    createdAt: r.created_at,
  };
}

function toBalance(r: BalanceRow): Balance {
  return {
    participant: { id: r.id, name: r.name, isOwner: r.user_id !== null, removed: r.removed_at !== null, position: r.position },
    paid: r.paid,
    share: r.share,
    sent: r.sent,
    received: r.received,
    balance: balanceOf(r),
  };
}

export const balances = new Hono<AppEnv>();

balances.use("/sheets/*", requireUser);
balances.use("/payments/*", requireUser);

balances.get("/sheets/:id/balances", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const db = c.env.DB;
  const [rows, payments, total] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id]),
    db
      .prepare(
        `SELECT id, from_participant, to_participant, amount, method, paid_on, note, created_at
           FROM payments WHERE sheet_id = ? ORDER BY paid_on DESC, created_at DESC, rowid DESC`,
      )
      .bind(sheet.id)
      .all<PaymentRow>(),
    db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE sheet_id = ? AND status = 'ready'")
      .bind(sheet.id)
      .first<number>("total"),
  ]);
  const body: Balances = { total: total ?? 0, balances: rows.map(toBalance), payments: payments.results.map(toPayment) };
  return c.json(body);
});

balances.post("/sheets/:id/payments", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const parsed = validatePaymentBody(await readJson(c));
  if (!parsed.ok) return c.json({ errors: parsed.errors }, 400);
  const p = parsed.value;

  const db = c.env.DB;
  const rows = await participantBalances(db, "s.id = ?", [sheet.id]);
  const from = rows.find((r) => r.id === p.from);
  const to = rows.find((r) => r.id === p.to);
  if (!from || !to) return c.json({ errors: { to: PAYMENT_MESSAGES.person } }, 400);
  const limit = paymentLimit(balanceOf(from), balanceOf(to));
  if (p.amount > limit) return c.json({ errors: { amount: PAYMENT_MESSAGES.over(limit) } }, 400);

  const now = Date.now();
  const row: PaymentRow = {
    id: crypto.randomUUID(),
    from_participant: p.from,
    to_participant: p.to,
    amount: p.amount,
    method: p.method,
    paid_on: p.paidOn,
    note: p.note,
    created_at: now,
  };
  await db.batch([
    db
      .prepare(
        `INSERT INTO payments (id, sheet_id, from_participant, to_participant, amount, method, paid_on, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(row.id, sheet.id, row.from_participant, row.to_participant, row.amount, row.method, row.paid_on, row.note, c.var.user.id, now),
    touchSheet(db, sheet.id, now),
  ]);
  return c.json({ payment: toPayment(row) }, 201);
});

balances.delete("/payments/:id", async (c) => {
  const db = c.env.DB;
  const row = await db
    .prepare("SELECT m.id, m.sheet_id FROM payments m JOIN sheets s ON s.id = m.sheet_id WHERE m.id = ? AND s.owner_id = ?")
    .bind(c.req.param("id"), c.var.user.id)
    .first<{ id: string; sheet_id: string }>();
  if (!row) return notFound(c);
  const now = Date.now();
  await db.batch([db.prepare("DELETE FROM payments WHERE id = ?").bind(row.id), touchSheet(db, row.sheet_id, now)]);
  return c.body(null, 204);
});

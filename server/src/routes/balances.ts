import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { PAYMENT_MESSAGES, paymentLimit, validatePaymentBody, type PaymentMethod } from "../shared/balances";
import type { Balance, Balances, Payment } from "../shared/types";
import { balanceOf, participantBalances, type BalanceRow } from "./balance-queries";
import { closeClaims } from "./links";
import { loadOwnedSheet, touchSheet } from "./sheets";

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
  const body = await readJson(c);
  const parsed = validatePaymentBody(body);
  if (!parsed.ok) return c.json({ errors: parsed.errors }, 400);
  const p = parsed.value;

  const db = c.env.DB;
  // Confirming a "Tôi đã trả" claim (spec 008): it must be open on this sheet, from this payer to the owner.
  const claimId = typeof body.claimId === "string" ? body.claimId : null;
  const [rows, claim] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id]),
    claimId === null
      ? null
      : db
          .prepare("SELECT participant_id FROM payment_claims WHERE id = ? AND sheet_id = ? AND closed_at IS NULL")
          .bind(claimId, sheet.id)
          .first<{ participant_id: string }>(),
  ]);
  const from = rows.find((r) => r.id === p.from);
  const to = rows.find((r) => r.id === p.to);
  if (!from || !to) return c.json({ errors: { to: PAYMENT_MESSAGES.person } }, 400);
  const limit = paymentLimit(balanceOf(from), balanceOf(to));
  if (p.amount > limit) return c.json({ errors: { amount: PAYMENT_MESSAGES.over(limit) } }, 400);
  if (claimId !== null && (!claim || claim.participant_id !== p.from || to.user_id === null)) return notFound(c);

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
    ...(claimId === null
      ? []
      : [db.prepare(closeClaims("confirmed", "id = ?")).bind(now, claimId)]),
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

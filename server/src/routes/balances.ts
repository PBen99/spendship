import { Hono } from "hono";
import { noticeWrites, pushLater, sheetPeople } from "../lib/notify";
import { paymentNotices } from "./notices";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { PAYMENT_MESSAGES, parseBalancePeriod, paymentLimit, validatePaymentBody, type PaymentMethod } from "../shared/balances";
import type { Account, Balance, Balances, Payment } from "../shared/types";
import { bankName } from "../shared/vietqr";
import { forbidden, loadSheet, sheetFor, type SheetAccess } from "./access";
import { balanceOf, participantBalances, periodFilter, type BalanceRow } from "./balance-queries";
import { closeClaims } from "./links";
import { touchSheet } from "./sheets";

type PaymentRow = {
  id: string;
  from_participant: string;
  to_participant: string;
  amount: number;
  method: PaymentMethod;
  paid_on: string;
  note: string | null;
  created_by: string;
  created_at: number;
};

/** The owner may undo any payment, anyone else the ones they recorded (spec 009). */
const mayUndo = (sheet: SheetAccess, userId: string, r: Pick<PaymentRow, "created_by">) =>
  sheet.role === "owner" || r.created_by === userId;

function toPayment(r: PaymentRow, canUndo: boolean): Payment {
  return {
    id: r.id,
    from: r.from_participant,
    to: r.to_participant,
    amount: r.amount,
    method: r.method,
    paidOn: r.paid_on,
    note: r.note,
    createdAt: r.created_at,
    canUndo,
  };
}

function toBalance(r: BalanceRow, me: string): Balance {
  return {
    participant: {
      id: r.id,
      name: r.name,
      isOwner: r.role === "owner",
      isMe: r.user_id === me,
      member: r.user_id !== null,
      removed: r.removed_at !== null,
      position: r.position,
    },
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
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  // A period (spec 026): only expenses and payments dated inside it; without one, the whole sheet.
  const parsed = parseBalancePeriod({ from: c.req.query("from"), to: c.req.query("to"), payments: c.req.query("payments") });
  if (!parsed.ok) return c.json({ errors: parsed.errors }, 400);
  const period = parsed.value;
  const paymentArgs = [sheet.id];
  const paidIn = periodFilter("paid_on", period, paymentArgs);
  const expenseArgs = [sheet.id];
  const spentIn = periodFilter("spent_on", period, expenseArgs);
  const db = c.env.DB;
  const me = c.var.user.id;
  const [rows, payments, totals, accounts] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id], period),
    db
      .prepare(
        `SELECT id, from_participant, to_participant, amount, method, paid_on, note, created_by, created_at
           FROM payments WHERE sheet_id = ?${paidIn} ORDER BY paid_on DESC, created_at DESC, rowid DESC`,
      )
      .bind(...paymentArgs)
      .all<PaymentRow>(),
    db
      .prepare(`SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM expenses WHERE sheet_id = ? AND status = 'ready'${spentIn}`)
      .bind(...expenseArgs)
      .first<{ total: number; n: number }>(),
    // Members' bank accounts, for "Mã QR" between members; only members of this sheet get here.
    db
      .prepare(
        `SELECT p.id AS participant_id, i.bank_bin, i.account_number, i.account_name
           FROM participants p JOIN payment_info i ON i.user_id = p.user_id WHERE p.sheet_id = ?`,
      )
      .bind(sheet.id)
      .all<{ participant_id: string; bank_bin: string; account_number: string; account_name: string }>(),
  ]);
  const body: Balances = {
    total: totals?.total ?? 0,
    expenseCount: totals?.n ?? 0,
    balances: rows.map((r) => toBalance(r, me)),
    payments: period.payments ? payments.results.map((r) => toPayment(r, mayUndo(sheet, me, r))) : [],
    accounts: Object.fromEntries(
      accounts.results.map((a): [string, Account] => [
        a.participant_id,
        { bankBin: a.bank_bin, bankName: bankName(a.bank_bin) ?? a.bank_bin, accountNumber: a.account_number, accountName: a.account_name },
      ]),
    ),
  };
  return c.json(body);
});

balances.post("/sheets/:id/payments", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const body = await readJson(c);
  const parsed = validatePaymentBody(body);
  if (!parsed.ok) return c.json({ errors: parsed.errors }, 400);
  const p = parsed.value;
  // The owner records any payment; a member only the ones they receive (spec 009).
  if (sheet.role !== "owner" && p.to !== sheet.me) return forbidden(c);

  const db = c.env.DB;
  // Confirming a "Tôi đã trả" claim (specs 008, 009): open on this sheet, from this payer to this receiver.
  const claimId = typeof body.claimId === "string" ? body.claimId : null;
  const [rows, claim] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id]),
    claimId === null
      ? null
      : db
          .prepare("SELECT participant_id, to_participant FROM payment_claims WHERE id = ? AND sheet_id = ? AND closed_at IS NULL")
          .bind(claimId, sheet.id)
          .first<{ participant_id: string; to_participant: string }>(),
  ]);
  const from = rows.find((r) => r.id === p.from);
  const to = rows.find((r) => r.id === p.to);
  if (!from || !to) return c.json({ errors: { to: PAYMENT_MESSAGES.person } }, 400);
  const limit = paymentLimit(balanceOf(from), balanceOf(to));
  if (p.amount > limit) return c.json({ errors: { amount: PAYMENT_MESSAGES.over(limit) } }, 400);
  if (claimId !== null && (!claim || claim.participant_id !== p.from || claim.to_participant !== p.to)) return notFound(c);

  const now = Date.now();
  const row: PaymentRow = {
    id: crypto.randomUUID(),
    from_participant: p.from,
    to_participant: p.to,
    amount: p.amount,
    method: p.method,
    paid_on: p.paidOn,
    note: p.note,
    created_by: c.var.user.id,
    created_at: now,
  };
  // Spec 010: the payer and the receiver hear of it, apart from whoever recorded it.
  const told = paymentNotices(await sheetPeople(db, sheet.id), c.var.user.id, sheet.id, {
    id: row.id,
    from: row.from_participant,
    to: row.to_participant,
    amount: row.amount,
  });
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
    ...noticeWrites(db, told, now),
  ]);
  pushLater(c, told);
  return c.json({ payment: toPayment(row, true) }, 201);
});

balances.delete("/payments/:id", async (c) => {
  const db = c.env.DB;
  const row = await db
    .prepare("SELECT id, sheet_id, created_by FROM payments WHERE id = ?")
    .bind(c.req.param("id"))
    .first<{ id: string; sheet_id: string; created_by: string }>();
  const sheet = row ? await loadSheet(c, row.sheet_id) : null;
  if (!row || !sheet) return notFound(c);
  if (!mayUndo(sheet, c.var.user.id, row)) return forbidden(c);
  const now = Date.now();
  await db.batch([db.prepare("DELETE FROM payments WHERE id = ?").bind(row.id), touchSheet(db, row.sheet_id, now)]);
  return c.body(null, 204);
});

import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { str } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { PAYER_MESSAGE, checkParticipantName } from "../shared/participants";
import type { Participant } from "../shared/types";
import { balanceOf, participantBalances } from "./balance-queries";
import { loadOwnedSheet, touchSheet } from "./sheets";

type ParticipantRow = {
  id: string;
  name: string;
  user_id: string | null;
  removed_at: number | null;
  created_at: number;
  expense_count: number;
  payment_count: number;
  position: number;
};

export const participants = new Hono<AppEnv>();

participants.use("/participants/*", requireUser);

function toParticipant(r: ParticipantRow, balance: number): Participant {
  return {
    id: r.id,
    name: r.name,
    isOwner: r.user_id !== null,
    removed: r.removed_at !== null,
    expenseCount: r.expense_count,
    paymentCount: r.payment_count,
    position: r.position,
    balance,
  };
}

/** Expenses paid by `p` or in which `p` has a part. */
const EXPENSES = `(SELECT COUNT(*) FROM expenses e
    WHERE e.sheet_id = p.sheet_id
      AND (e.paid_by = p.id
       OR EXISTS (SELECT 1 FROM expense_shares x WHERE x.expense_id = e.id AND x.participant_id = p.id)))`;

/** Payments from or to `p`. */
const PAYMENTS = "(SELECT COUNT(*) FROM payments m WHERE m.from_participant = p.id OR m.to_participant = p.id)";

participants.get("/sheets/:id/participants", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.name, p.user_id, p.removed_at, p.created_at,
            (SELECT COUNT(*) FROM participants q WHERE q.sheet_id = p.sheet_id
               AND (q.user_id IS NULL, q.created_at, q.rowid) < (p.user_id IS NULL, p.created_at, p.rowid)) AS position,
            ${EXPENSES} AS expense_count, ${PAYMENTS} AS payment_count
       FROM participants p WHERE p.sheet_id = ?
      ORDER BY p.removed_at IS NOT NULL, p.user_id IS NULL, p.created_at, p.rowid`,
  )
    .bind(sheet.id)
    .all<ParticipantRow>();
  const balances = new Map((await participantBalances(c.env.DB, "s.id = ?", [sheet.id])).map((r) => [r.id, balanceOf(r)]));
  return c.json({ participants: results.map((r) => toParticipant(r, balances.get(r.id) ?? 0)) });
});

participants.post("/sheets/:id/participants", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const body = await readJson(c);
  const name = str(body.name).trim();
  const { results } = await c.env.DB.prepare("SELECT name FROM participants WHERE sheet_id = ? AND removed_at IS NULL")
    .bind(sheet.id)
    .all<{ name: string }>();
  const problem = checkParticipantName(name, results.map((r) => r.name), results.length);
  if (problem) return c.json({ errors: { name: problem } }, 400);

  const now = Date.now();
  const id = crypto.randomUUID();
  const position = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM participants WHERE sheet_id = ?").bind(sheet.id).first<number>("n")) ?? 0;
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES (?, ?, ?, NULL, ?)").bind(
      id,
      sheet.id,
      name,
      now,
    ),
    touchSheet(c.env.DB, sheet.id, now),
  ]);
  const participant: Participant = { id, name, isOwner: false, removed: false, expenseCount: 0, paymentCount: 0, position, balance: 0 };
  return c.json({ participant }, 201);
});

/** A participant of a sheet owned by the signed-in user, with the number of expenses and payments they are in. */
async function loadOwnedParticipant(c: AppContext, id: string) {
  return c.env.DB.prepare(
    `SELECT p.id, p.sheet_id, p.user_id, p.removed_at, ${EXPENSES} + ${PAYMENTS} AS expense_count
       FROM participants p JOIN sheets s ON s.id = p.sheet_id
      WHERE p.id = ? AND s.owner_id = ?`,
  )
    .bind(id, c.var.user.id)
    .first<{ id: string; sheet_id: string; user_id: string | null; removed_at: number | null; expense_count: number }>();
}

participants.delete("/participants/:id", async (c) => {
  const p = await loadOwnedParticipant(c, c.req.param("id"));
  if (!p) return notFound(c);
  if (p.user_id !== null) return c.json({ error: "owner" }, 409);
  const db = c.env.DB;
  const now = Date.now();
  const moveTo = c.req.query("moveTo");

  if (moveTo === undefined) {
    await db.batch([
      p.expense_count === 0
        ? db.prepare("DELETE FROM participants WHERE id = ?").bind(p.id)
        : db.prepare("UPDATE participants SET removed_at = ? WHERE id = ?").bind(now, p.id),
      touchSheet(db, p.sheet_id, now),
    ]);
    return c.body(null, 204);
  }

  const target = await db
    .prepare("SELECT id FROM participants WHERE id = ? AND sheet_id = ? AND removed_at IS NULL")
    .bind(moveTo, p.sheet_id)
    .first<{ id: string }>();
  if (!target || target.id === p.id) return c.json({ errors: { moveTo: PAYER_MESSAGE } }, 400);

  const hasShare = (who: string) =>
    `EXISTS (SELECT 1 FROM expense_shares x WHERE x.expense_id = e.id AND x.participant_id = ${who})`;
  const involved = `(e.paid_by = ?1 OR ${hasShare("?1")})`;
  await db.batch([
    // History first: once moved, these expenses can no longer be told apart from the target's own.
    db
      .prepare(
        `INSERT INTO expense_events (expense_id, user_id, kind, detail, at)
         SELECT e.id, ?2, 'edited',
                CASE WHEN e.paid_by = ?1 THEN CASE WHEN ${hasShare("?1")} THEN 'payer,split' ELSE 'payer' END ELSE 'split' END,
                ?3
           FROM expenses e WHERE ${involved}`,
      )
      .bind(p.id, c.var.user.id, now),
    db.prepare(`UPDATE expenses AS e SET updated_at = ?2 WHERE ${involved}`).bind(p.id, now),
    // Merging adds amounts and never re-divides, so the parts still add up; the split is no longer equal.
    db
      .prepare(`UPDATE expenses AS e SET split_method = 'exact' WHERE ${hasShare("?1")} AND ${hasShare("?2")}`)
      .bind(p.id, target.id),
    db
      .prepare(
        `UPDATE expense_shares SET amount = amount + (
           SELECT r.amount FROM expense_shares r
            WHERE r.expense_id = expense_shares.expense_id AND r.participant_id = ?1)
          WHERE participant_id = ?2
            AND EXISTS (SELECT 1 FROM expense_shares r WHERE r.expense_id = expense_shares.expense_id AND r.participant_id = ?1)`,
      )
      .bind(p.id, target.id),
    db
      .prepare(
        `DELETE FROM expense_shares WHERE participant_id = ?1
            AND EXISTS (SELECT 1 FROM expense_shares t WHERE t.expense_id = expense_shares.expense_id AND t.participant_id = ?2)`,
      )
      .bind(p.id, target.id),
    db.prepare("UPDATE expense_shares SET participant_id = ? WHERE participant_id = ?").bind(target.id, p.id),
    db.prepare("UPDATE expenses SET paid_by = ? WHERE paid_by = ?").bind(target.id, p.id),
    // Payments between the two would become a payment to oneself (refused by the table), so they go first.
    db
      .prepare(
        `DELETE FROM payments WHERE (from_participant = ?1 AND to_participant = ?2)
                                 OR (from_participant = ?2 AND to_participant = ?1)`,
      )
      .bind(p.id, target.id),
    db.prepare("UPDATE payments SET from_participant = ? WHERE from_participant = ?").bind(target.id, p.id),
    db.prepare("UPDATE payments SET to_participant = ? WHERE to_participant = ?").bind(target.id, p.id),
    db.prepare("DELETE FROM participants WHERE id = ?").bind(p.id),
    touchSheet(db, p.sheet_id, now),
  ]);
  return c.body(null, 204);
});

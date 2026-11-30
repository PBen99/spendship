import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { str } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { PAYER_MESSAGE, checkParticipantName } from "../shared/participants";
import type { Participant } from "../shared/types";
import { loadOwnedSheet, touchSheet } from "./sheets";

type ParticipantRow = { id: string; name: string; user_id: string | null; removed_at: number | null; paid_count: number };

export const participants = new Hono<AppEnv>();

participants.use("/participants/*", requireUser);

function toParticipant(r: ParticipantRow): Participant {
  return { id: r.id, name: r.name, isOwner: r.user_id !== null, removed: r.removed_at !== null, paidCount: r.paid_count };
}

participants.get("/sheets/:id/participants", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.name, p.user_id, p.removed_at,
            (SELECT COUNT(*) FROM expenses e WHERE e.paid_by = p.id) AS paid_count
       FROM participants p WHERE p.sheet_id = ?
      ORDER BY p.removed_at IS NOT NULL, p.user_id IS NULL, p.created_at, p.rowid`,
  )
    .bind(sheet.id)
    .all<ParticipantRow>();
  return c.json({ participants: results.map(toParticipant) });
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
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES (?, ?, ?, NULL, ?)").bind(
      id,
      sheet.id,
      name,
      now,
    ),
    touchSheet(c.env.DB, sheet.id, now),
  ]);
  const participant: Participant = { id, name, isOwner: false, removed: false, paidCount: 0 };
  return c.json({ participant }, 201);
});

/** A participant of a sheet owned by the signed-in user, with the number of expenses they paid. */
async function loadOwnedParticipant(c: AppContext, id: string) {
  return c.env.DB.prepare(
    `SELECT p.id, p.sheet_id, p.user_id, p.removed_at,
            (SELECT COUNT(*) FROM expenses e WHERE e.paid_by = p.id) AS paid_count
       FROM participants p JOIN sheets s ON s.id = p.sheet_id
      WHERE p.id = ? AND s.owner_id = ?`,
  )
    .bind(id, c.var.user.id)
    .first<{ id: string; sheet_id: string; user_id: string | null; removed_at: number | null; paid_count: number }>();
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
      p.paid_count === 0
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

  await db.batch([
    // History first: once moved, these expenses can no longer be told apart from the target's own.
    db
      .prepare(
        `INSERT INTO expense_events (expense_id, user_id, kind, detail, at)
         SELECT id, ?, 'edited', 'payer', ? FROM expenses WHERE paid_by = ?`,
      )
      .bind(c.var.user.id, now, p.id),
    db.prepare("UPDATE expenses SET paid_by = ?, updated_at = ? WHERE paid_by = ?").bind(target.id, now, p.id),
    db.prepare("DELETE FROM participants WHERE id = ?").bind(p.id),
    touchSheet(db, p.sheet_id, now),
  ]);
  return c.body(null, 204);
});

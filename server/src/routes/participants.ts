import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { str } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { checkParticipantName } from "../shared/participants";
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

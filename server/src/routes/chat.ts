// Adding expenses by chat (spec 024): POST /api/chat runs the model with one tool and stores the
// expenses it proposes as drafts; saving a draft creates the expense through the form's own code.
import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { countUse } from "../lib/ai-limits";
import { CHAT_DAILY_LIMIT, CHAT_FALLBACK_MODEL, CHAT_MODEL, CHAT_SHEETS_MAX, CHAT_TEXT, DRAFT_TTL_MS, workersAiModel } from "../lib/chat-ai";
import { readMessages, runChat, type EditableSheet } from "../lib/chat-run";
import { notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import type { Member } from "../shared/chat";
import { vietnamDay } from "../shared/dates";
import { ownerParticipant, sheetFor, sheetOrder } from "./access";
import { createExpense } from "./expenses";

export const chat = new Hono<AppEnv>();

chat.use("/chat", requireUser);
chat.use("/chat/*", requireUser);

/** The sheets the user can add expenses to (owner or editor), most recently changed first, with their members. */
async function editableSheets(c: AppContext): Promise<EditableSheet[]> {
  const db = c.env.DB;
  const { results } = await db
    .prepare(
      `SELECT s.id, s.name, p.id AS me FROM sheets s
         LEFT JOIN participants p ON p.sheet_id = s.id AND p.user_id = ?1
        WHERE s.owner_id = ?1 OR p.role = 'editor'
        ORDER BY s.activity_at DESC, s.created_at DESC`,
    )
    .bind(c.var.user.id)
    .all<{ id: string; name: string; me: string | null }>();
  if (results.length === 0) return [];
  const marks = results.map(() => "?").join(", ");
  const [{ results: people }, mine] = await Promise.all([
    db
      .prepare(
        `SELECT p.id, p.sheet_id, p.name FROM participants p
          WHERE p.sheet_id IN (${marks}) AND p.removed_at IS NULL ORDER BY p.sheet_id, ${sheetOrder("p")}`,
      )
      .bind(...results.map((r) => r.id))
      .all<{ id: string; sheet_id: string; name: string }>(),
    // A sheet made before its owner had a participant gets one (see ownerParticipant).
    Promise.all(results.map((r) => r.me ?? ownerParticipant(db, r.id))),
  ]);
  const bySheet = new Map<string, Member[]>();
  for (const p of people) bySheet.set(p.sheet_id, [...(bySheet.get(p.sheet_id) ?? []), { id: p.id, name: p.name }]);
  return results.map((r, i) => ({ id: r.id, name: r.name, me: mine[i], members: bySheet.get(r.id) ?? [] }));
}

chat.post("/chat", async (c) => {
  const body = await readJson(c);
  const history = readMessages(body.messages);
  if (!history) return c.json({ error: "messages" }, 400);
  const db = c.env.DB;
  const userId = c.var.user.id;
  const now = Date.now();
  const today = vietnamDay(now);

  const used = await countUse(db, "chat_usage", userId, today);
  if (used === null || used > CHAT_DAILY_LIMIT) return c.json({ reply: CHAT_TEXT.limit, drafts: [] });
  const [, all] = await Promise.all([
    db.prepare("DELETE FROM chat_drafts WHERE user_id = ? AND expires_at < ?").bind(userId, now).run(),
    editableSheets(c),
  ]);
  if (all.length === 0) return c.json({ reply: CHAT_TEXT.noSheet, drafts: [] });
  const current = all.find((s) => s.id === body.currentSheetId) ?? null;
  const sheets = all.slice(0, CHAT_SHEETS_MAX);
  if (current && !sheets.includes(current)) sheets.push(current);

  const ai = c.env.AI;
  if (!ai) return c.json({ reply: CHAT_TEXT.failed, drafts: [] });
  const models = [workersAiModel(ai, CHAT_MODEL), workersAiModel(ai, CHAT_FALLBACK_MODEL)];
  const result = await runChat(models, history, sheets, current?.id ?? null, today);
  if (!result) return c.json({ reply: CHAT_TEXT.failed, drafts: [] });

  const { accepted } = result;
  if (accepted.length > 0) {
    await db.batch(
      accepted.map(({ draft, body: b }) =>
        db
          .prepare(
            `INSERT INTO chat_drafts (id, user_id, sheet_id, body, state, created_at, expires_at)
             VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
          )
          .bind(draft.id, userId, draft.sheetId, JSON.stringify(b), now, now + DRAFT_TTL_MS),
      ),
    );
  }
  const reply = result.reply === "" && accepted.length === 0 ? CHAT_TEXT.unclear : result.reply;
  return c.json({ reply, drafts: accepted.map((a) => a.draft) });
});

type DraftRow = { id: string; sheet_id: string; body: string; state: "pending" | "saved" | "dropped"; expires_at: number };

/** The request's draft when it is the signed-in user's. */
const findDraft = (c: AppContext) =>
  c.env.DB.prepare("SELECT * FROM chat_drafts WHERE id = ? AND user_id = ?").bind(c.req.param("id"), c.var.user.id).first<DraftRow>();

chat.post("/chat/drafts/:id/save", async (c) => {
  const row = await findDraft(c);
  if (!row) return notFound(c);
  if (row.state === "dropped" || row.expires_at < Date.now()) return c.json({ error: "expired", message: CHAT_TEXT.expired }, 410);
  const sheet = await sheetFor(c, row.sheet_id, "edit");
  if (sheet instanceof Response) return sheet;
  // The stored body, never anything the client sends now. Its `id` is the draft's, so a second save
  // returns the same expense (spec 004) instead of making another.
  const res = await createExpense(c, sheet, JSON.parse(row.body) as Record<string, unknown>);
  if (res.ok) await c.env.DB.prepare("UPDATE chat_drafts SET state = 'saved' WHERE id = ?").bind(row.id).run();
  return res;
});

chat.post("/chat/drafts/:id/drop", async (c) => {
  const row = await findDraft(c);
  if (!row) return notFound(c);
  if (row.state !== "pending") return c.json({ state: row.state });
  await c.env.DB.prepare("UPDATE chat_drafts SET state = 'dropped' WHERE id = ? AND state = 'pending'").bind(row.id).run();
  return c.json({ state: "dropped" });
});

// "Trợ lý vui vẻ" part B (spec 016): an AI comment on an expense the user just created, with the fixed
// lines as the fallback whenever the AI is slow, failing, over its daily limit or says something unusable.
import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { BUDDY_DAILY_LIMIT, BUDDY_MODEL, BUDDY_TIMEOUT_MS, buddyMessages, replyText, type PromptExpense } from "../lib/buddy-ai";
import { monthOf, monthRange, vietnamDay } from "../shared/dates";
import { requireUser } from "../middleware/require-user";
import { DEFAULT_PERSONA, PERSONAS, isPersona, pickLine, type PersonaId } from "../shared/buddy-lines";
import { isCategory } from "../shared/expense";

export type BuddyComment = { text: string; source: "ai" | "list" };

export const buddy = new Hono<AppEnv>();

buddy.use("/buddy/*", requireUser);

buddy.post("/buddy/comment", async (c) => {
  const body = await readJson(c);
  const { expenseId } = body;
  const persona = isPersona(body.persona) ? body.persona : DEFAULT_PERSONA;
  if (typeof expenseId !== "string") return notFound(c);
  const row = await c.env.DB.prepare(
    "SELECT item, amount, category, spent_on, created_at FROM expenses WHERE id = ? AND created_by = ?",
  )
    .bind(expenseId, c.var.user.id)
    .first<{ item: string | null; amount: number | null; category: string | null; spent_on: string; created_at: number }>();
  if (!row) return notFound(c);

  const expense: PromptExpense = {
    item: row.item,
    amount: row.amount,
    category: isCategory(row.category) ? row.category : null,
    spentOn: row.spent_on,
    createdAt: row.created_at,
    monthTotal: PERSONAS[persona].over ? await monthTotal(c, row.spent_on) : null,
  };
  const text = await aiComment(c, expense, persona);
  const answer: BuddyComment =
    text === null ? { text: pickLine(expense, persona).text, source: "list" } : { text, source: "ai" };
  return c.json(answer);
});

/**
 * Part D: what the user has spent this month (Vietnam time), the new expense included, or null for an
 * expense dated in another month. The same number as Statistics for "Tất cả sổ" (spec 003): the user's
 * own part of every "Đã chốt" expense.
 */
async function monthTotal(c: AppContext, spentOn: string): Promise<number | null> {
  const month = monthOf(vietnamDay(Date.now()));
  if (monthOf(spentOn) !== month) return null;
  return c.env.DB.prepare(
    `SELECT COALESCE(SUM(my.amount), 0) AS total FROM expenses e
       JOIN expense_shares my ON my.expense_id = e.id
       JOIN participants mp ON mp.id = my.participant_id AND mp.user_id = ?
      WHERE e.status = 'ready' AND e.currency = 'VND' AND e.spent_on >= ? AND e.spent_on < ?`,
  )
    .bind(c.var.user.id, ...monthRange(month))
    .first<number>("total");
}

/** The AI's comment, or null for the list. */
async function aiComment(c: AppContext, expense: PromptExpense, persona: PersonaId): Promise<string | null> {
  const ai = c.env.AI;
  if (!ai) return null;
  // Counted before the call, so concurrent requests cannot slip past the limit.
  const used = await c.env.DB.prepare(
    `INSERT INTO buddy_usage (user_id, day, count) VALUES (?, ?, 1)
     ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 RETURNING count`,
  )
    .bind(c.var.user.id, vietnamDay(Date.now()))
    .first<number>("count");
  if (used === null || used > BUDDY_DAILY_LIMIT) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), BUDDY_TIMEOUT_MS);
  });
  try {
    const reply = await Promise.race([
      ai.run(BUDDY_MODEL, { messages: buddyMessages(expense, persona), max_tokens: 160, temperature: 0.9 }),
      timeout,
    ]);
    return replyText(reply);
  } catch (err) {
    // A failure or the provider's quota: the list answers instead.
    console.warn("buddy: AI comment failed", err instanceof Error ? err.message : err);
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// Spec 020: the owner's recurring expenses of a sheet. Everyone else gets 404.
import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import type { RuleRow } from "../lib/recurring";
import { requireUser } from "../middleware/require-user";
import { vietnamDay, vietnamTime } from "../shared/dates";
import { PAYER_MESSAGE } from "../shared/participants";
import {
  RECURRING_MESSAGES,
  nextAt,
  validateRuleBody,
  type RecurringRule,
  type RuleFields,
  type RuleSplit,
  type VietnamNow,
} from "../shared/recurring";
import { SPLIT_MESSAGES, isBalanced, parseSplit, resolveSplit } from "../shared/splits";
import { allows, loadSheet, sheetOrder, type SheetAccess } from "./access";
import { loadSplitContext } from "./expense-splits";
import { touchSheet } from "./sheets";

const vietnamNow = (ms: number): VietnamNow => ({ day: vietnamDay(ms), time: vietnamTime(ms) });

type ShareRow = { rule_id: string; participant_id: string; amount: number | null; removed_at: number | null };

export const recurring = new Hono<AppEnv>();

recurring.use("/sheets/:id/recurring", requireUser);
recurring.use("/recurring/*", requireUser);

/** The sheet when the signed-in user owns it; null for anyone else (they get 404). */
async function ownedSheet(c: AppContext, id: string): Promise<SheetAccess | null> {
  const sheet = await loadSheet(c, id);
  return sheet && allows(sheet.role, "owner") ? sheet : null;
}

async function ownedRule(c: AppContext, id: string): Promise<{ rule: RuleRow; sheet: SheetAccess } | null> {
  const rule = await c.env.DB.prepare("SELECT * FROM recurring_rules WHERE id = ?").bind(id).first<RuleRow>();
  const sheet = rule ? await ownedSheet(c, rule.sheet_id) : null;
  return rule && sheet ? { rule, sheet } : null;
}

async function sharesOf(db: D1Database, ruleIds: readonly string[]): Promise<ShareRow[]> {
  if (ruleIds.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT x.rule_id, x.participant_id, x.amount, p.removed_at FROM recurring_rule_shares x
         JOIN participants p ON p.id = x.participant_id
        WHERE x.rule_id IN (${ruleIds.map(() => "?").join(", ")}) ORDER BY ${sheetOrder("p")}`,
    )
    .bind(...ruleIds)
    .all<ShareRow>();
  return results;
}

function toRule(r: RuleRow, shares: readonly ShareRow[]): RecurringRule {
  const mine = shares.filter((s) => s.rule_id === r.id);
  const split: RuleSplit =
    mine.length === 0
      ? null
      : r.split_method === "exact"
        ? { method: "exact", shares: mine.map((s) => ({ participantId: s.participant_id, amount: s.amount ?? 0 })) }
        : { method: "equal", participants: mine.map((s) => s.participant_id) };
  return {
    id: r.id,
    sheetId: r.sheet_id,
    item: r.item,
    category: r.category,
    amount: r.amount,
    note: r.note,
    paidBy: r.paid_by,
    split,
    frequency: r.frequency,
    startOn: r.start_on,
    atTime: r.at_time,
    endOn: r.end_on,
    nextOn: r.next_on,
    paused: r.paused_at !== null,
    pauseReason: r.pause_reason,
    ended: r.end_on !== null && r.next_on > r.end_on,
  };
}

type Checked = { ok: true; fields: RuleFields; paidBy: string; split: RuleSplit } | { ok: false; errors: Record<string, string> };

/** The body as a rule of `sheet`: its fields, payer and split, or the messages per field. */
async function checkBody(c: AppContext, sheet: SheetAccess, body: Record<string, unknown>, kept: RuleRow | null): Promise<Checked> {
  const db = c.env.DB;
  const checked = validateRuleBody(body, vietnamNow(Date.now()), kept && { startOn: kept.start_on, atTime: kept.at_time });
  if (!checked.ok) return checked;
  const f = checked.value;
  const ctx = await loadSplitContext(db, sheet.id, null);
  const owner = ctx.ownerId;
  const active = ctx.order.filter((id) => ctx.active.has(id));
  if (active.length < 2) return { ok: true, fields: f, paidBy: owner, split: null };

  let paidBy = owner;
  if (body.paidBy !== undefined && body.paidBy !== null) {
    if (typeof body.paidBy !== "string" || !active.includes(body.paidBy)) return { ok: false, errors: { paidBy: PAYER_MESSAGE } };
    paidBy = body.paidBy;
  }
  const parsed = parseSplit(body.split);
  if (!parsed.ok) return { ok: false, errors: { split: parsed.error } };
  const input = parsed.value ?? { method: "equal" as const, participants: active };
  if (input.method === "exact" && f.amount === null) return { ok: false, errors: { split: RECURRING_MESSAGES.equalOnly } };
  const resolved = resolveSplit(input, f.amount, active, new Set(active));
  if (!resolved.ok) return { ok: false, errors: { split: resolved.error } };
  if (input.method === "exact") {
    if (!isBalanced(f.amount, resolved.shares)) return { ok: false, errors: { split: SPLIT_MESSAGES.unbalanced } };
    return { ok: true, fields: f, paidBy, split: { method: "exact", shares: resolved.shares } };
  }
  const ids = [...input.participants].sort((a, b) => active.indexOf(a) - active.indexOf(b));
  return { ok: true, fields: f, paidBy, split: { method: "equal", participants: ids } };
}

const methodOf = (split: RuleSplit) => split?.method ?? "equal";

/** Replaces the rule's people: the parts of an exact split, or the people of an equal one (no amount). */
function shareWrites(db: D1Database, ruleId: string, split: RuleSplit) {
  const stored =
    split === null
      ? []
      : split.method === "exact"
        ? split.shares
        : split.participants.map((participantId) => ({ participantId, amount: null }));
  return [
    db.prepare("DELETE FROM recurring_rule_shares WHERE rule_id = ?").bind(ruleId),
    ...stored.map((s) =>
      db.prepare("INSERT INTO recurring_rule_shares (rule_id, participant_id, amount) VALUES (?, ?, ?)").bind(ruleId, s.participantId, s.amount),
    ),
  ];
}

async function ruleJson(db: D1Database, id: string): Promise<RecurringRule> {
  const row = await db.prepare("SELECT * FROM recurring_rules WHERE id = ?").bind(id).first<RuleRow>();
  return toRule(row!, await sharesOf(db, [id]));
}

recurring.get("/sheets/:id/recurring", async (c) => {
  const sheet = await ownedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const { results } = await c.env.DB.prepare("SELECT * FROM recurring_rules WHERE sheet_id = ?").bind(sheet.id).all<RuleRow>();
  const shares = await sharesOf(c.env.DB, results.map((r) => r.id));
  // The nearest next moment first; paused and ended ones last.
  const rank = (r: RecurringRule) => (r.paused || r.ended ? 1 : 0);
  const rules = results
    .map((r) => toRule(r, shares))
    .sort((a, b) => rank(a) - rank(b) || a.nextOn.localeCompare(b.nextOn) || a.atTime.localeCompare(b.atTime) || a.item.localeCompare(b.item));
  return c.json({ rules });
});

recurring.post("/sheets/:id/recurring", async (c) => {
  const sheet = await ownedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const checked = await checkBody(c, sheet, await readJson(c), null);
  if (!checked.ok) return c.json({ errors: checked.errors }, 400);
  const { fields: f, paidBy, split } = checked;
  const db = c.env.DB;
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO recurring_rules (id, sheet_id, item, category, amount, note, paid_by, split_method, frequency, start_on, at_time,
                                      end_on, next_on, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, sheet.id, f.item, f.category, f.amount, f.note, paidBy, methodOf(split), f.frequency, f.startOn, f.atTime, f.endOn, f.startOn, now, now),
    ...shareWrites(db, id, split),
    touchSheet(db, sheet.id, now),
  ]);
  return c.json({ rule: await ruleJson(db, id) }, 201);
});

recurring.get("/recurring/:id", async (c) => {
  const found = await ownedRule(c, c.req.param("id"));
  if (!found) return notFound(c);
  return c.json({ rule: toRule(found.rule, await sharesOf(c.env.DB, [found.rule.id])) });
});

recurring.patch("/recurring/:id", async (c) => {
  const found = await ownedRule(c, c.req.param("id"));
  if (!found) return notFound(c);
  const { rule, sheet } = found;
  const db = c.env.DB;
  const body = await readJson(c);
  const now = Date.now();

  // "Tạm dừng" / "Tiếp tục".
  if (Object.keys(body).length === 1 && typeof body.paused === "boolean") {
    if (body.paused) {
      await db.prepare("UPDATE recurring_rules SET paused_at = ?, pause_reason = 'manual', updated_at = ? WHERE id = ? AND paused_at IS NULL")
        .bind(now, now, rule.id)
        .run();
    } else if (rule.paused_at !== null) {
      const [shares, payer] = await Promise.all([
        sharesOf(db, [rule.id]),
        rule.paid_by
          ? db.prepare("SELECT removed_at FROM participants WHERE id = ?").bind(rule.paid_by).first<{ removed_at: number | null }>()
          : null,
      ]);
      const broken = !payer || payer.removed_at !== null || shares.some((s) => s.removed_at !== null);
      if (broken) return c.json({ errors: { form: RECURRING_MESSAGES.resume } }, 409);
      // Dates missed while paused are not added: carry on from the next moment ahead.
      const next = nextAt(rule.frequency, rule.start_on, rule.at_time, vietnamNow(now));
      await db.prepare("UPDATE recurring_rules SET paused_at = NULL, pause_reason = NULL, next_on = ?, updated_at = ? WHERE id = ?")
        .bind(next, now, rule.id)
        .run();
    }
    return c.json({ rule: await ruleJson(db, rule.id) });
  }

  const checked = await checkBody(c, sheet, body, rule);
  if (!checked.ok) return c.json({ errors: checked.errors }, 400);
  const { fields: f, paidBy, split } = checked;
  // A new start, schedule or time starts over from the next moment ahead; otherwise the next date stays.
  const reschedule = f.startOn !== rule.start_on || f.frequency !== rule.frequency || f.atTime !== rule.at_time;
  const next = reschedule ? nextAt(f.frequency, f.startOn, f.atTime, vietnamNow(now)) : rule.next_on;
  await db.batch([
    db
      .prepare(
        `UPDATE recurring_rules SET item = ?, category = ?, amount = ?, note = ?, paid_by = ?, split_method = ?, frequency = ?,
                start_on = ?, at_time = ?, end_on = ?, next_on = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(f.item, f.category, f.amount, f.note, paidBy, methodOf(split), f.frequency, f.startOn, f.atTime, f.endOn, next, now, rule.id),
    ...shareWrites(db, rule.id, split),
  ]);
  return c.json({ rule: await ruleJson(db, rule.id) });
});

recurring.delete("/recurring/:id", async (c) => {
  const found = await ownedRule(c, c.req.param("id"));
  if (!found) return notFound(c);
  await c.env.DB.prepare("DELETE FROM recurring_rules WHERE id = ?").bind(found.rule.id).run();
  return c.body(null, 204);
});

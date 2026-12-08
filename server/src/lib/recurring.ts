// Spec 020: the daily run that adds due recurring expenses, and pausing rules when a member goes.
import { splitWrites } from "../routes/expense-splits";
import { expenseNotices } from "../routes/notices";
import { ownerParticipant, sheetOrder } from "../routes/access";
import { touchSheet } from "../routes/sheets";
import { vietnamDay, vietnamTime } from "../shared/dates";
import type { Category } from "../shared/expense";
import { formatMoney } from "../shared/money";
import { datesDue, type Frequency, type VietnamNow } from "../shared/recurring";
import { splitEqually, type Share, type SplitMethod } from "../shared/splits";
import { notice, noticeWrites, sheetPeople, type NewNotice } from "./notify";

/** A row of `recurring_rules`. */
export type RuleRow = {
  id: string;
  sheet_id: string;
  item: string;
  category: Category;
  amount: number | null;
  note: string | null;
  paid_by: string | null;
  split_method: SplitMethod;
  frequency: Frequency;
  start_on: string;
  at_time: string;
  end_on: string | null;
  next_on: string;
  paused_at: number | null;
  pause_reason: "manual" | "member_removed" | null;
};

type DueRule = RuleRow & { owner_id: string };

/** Holds once the expense `id` was inserted earlier in the batch. */
const inserted = (id: string) => ({ sql: "EXISTS (SELECT 1 FROM expenses WHERE id = ?)", binds: [id] });

/**
 * The parts of one created expense. A rule without people (a private sheet) gives the owner all of
 * it. A Draft has no amount yet: an equal split keeps its people with 0, so filling in the amount
 * splits between them (spec 006's `planSplit`).
 */
function sharesFor(rule: DueRule, people: { participant_id: string; amount: number | null }[], owner: string): Share[] {
  if (people.length === 0) return rule.amount === null ? [] : [{ participantId: owner, amount: rule.amount }];
  if (rule.amount === null) return people.map((p) => ({ participantId: p.participant_id, amount: 0 }));
  if (rule.split_method === "exact") {
    return people.filter((p) => (p.amount ?? 0) > 0).map((p) => ({ participantId: p.participant_id, amount: p.amount! }));
  }
  return splitEqually(rule.amount, people.map((p) => p.participant_id));
}

/**
 * Adds every due date of every active rule whose moment has come (Vietnam: before today, or today at
 * or after the rule's time), each rule in one batch, and returns the stored notifications to push. A
 * date already in `recurring_runs` is never added again, so overlapping runs add nothing twice.
 */
export async function runRecurring(db: D1Database, now: number): Promise<NewNotice[]> {
  const at: VietnamNow = { day: vietnamDay(now), time: vietnamTime(now) };
  const { results: rules } = await db
    .prepare(
      `SELECT r.*, s.owner_id AS owner_id FROM recurring_rules r JOIN sheets s ON s.id = r.sheet_id
        WHERE r.paused_at IS NULL AND r.next_on <= ?1 AND (r.next_on < ?1 OR r.at_time <= ?2)
          AND (r.end_on IS NULL OR r.next_on <= r.end_on)`,
    )
    .bind(at.day, at.time)
    .all<DueRule>();
  const told: NewNotice[] = [];
  for (const rule of rules) told.push(...(await runRule(db, rule, at, now)));
  return told;
}

/** One rule's due dates in one batch; returns the notifications of the dates this run added. */
async function runRule(db: D1Database, rule: DueRule, at: VietnamNow, now: number): Promise<NewNotice[]> {
  const { dates, next } = datesDue(
    { frequency: rule.frequency, startOn: rule.start_on, atTime: rule.at_time, endOn: rule.end_on, nextOn: rule.next_on },
    at,
  );
  if (dates.length === 0) return [];
  const [{ results: people }, sheet] = await Promise.all([
    db
      .prepare(
        `SELECT x.participant_id, x.amount FROM recurring_rule_shares x JOIN participants p ON p.id = x.participant_id
          WHERE x.rule_id = ? ORDER BY ${sheetOrder("p")}`,
      )
      .bind(rule.id)
      .all<{ participant_id: string; amount: number | null }>(),
    sheetPeople(db, rule.sheet_id),
  ]);
  const owner = sheet.people.find((p) => p.role === "owner")?.id ?? (await ownerParticipant(db, rule.sheet_id));
  const shares = sharesFor(rule, people, owner);
  const status = rule.amount === null ? "draft" : "ready";
  const paidBy = rule.paid_by ?? owner;
  const shared = sheet.people.length > 1;

  const statements: D1PreparedStatement[] = [];
  /** Per date: its expense, the position of the expense's INSERT in the batch, and its notifications. */
  const added: { id: string; at: number; notices: NewNotice[] }[] = [];
  for (const due of dates) {
    const id = crypto.randomUUID();
    const members = status === "ready" && shared ? expenseNotices(sheet, rule.owner_id, rule.sheet_id, { id, item: rule.item, paidBy, shares }) : [];
    added.push({ id, at: statements.length, notices: members });
    statements.push(
      db
        .prepare(
          `INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, item, category, spent_on, note, paid_by,
                                 recurring_rule_id, created_at, updated_at)
           SELECT ?1, ?2, ?3, ?4, ?5, 'VND', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12
            WHERE NOT EXISTS (SELECT 1 FROM recurring_runs WHERE rule_id = ?11 AND due_on = ?8)`,
        )
        .bind(id, rule.sheet_id, rule.owner_id, status, rule.amount, rule.item, rule.category, due, rule.note, paidBy, rule.id, now),
      ...splitWrites(db, id, rule.split_method, shares, now),
      db
        .prepare(
          `INSERT INTO expense_events (expense_id, user_id, kind, detail, at)
           SELECT ?1, ?2, 'created_recurring', NULL, ?3 WHERE EXISTS (SELECT 1 FROM expenses WHERE id = ?1)`,
        )
        .bind(id, rule.owner_id, now),
      db.prepare("INSERT OR IGNORE INTO recurring_runs (rule_id, due_on, expense_id) VALUES (?, ?, ?)").bind(rule.id, due, id),
      ...noticeWrites(db, members, now, inserted(id)),
    );
  }
  // The owner hears once, about the newest date.
  const newest = added.at(-1)!;
  const mine =
    status === "ready"
      ? notice("recurring", rule.owner_id, rule.sheet_id, newest.id, `Đã thêm ${rule.item} định kỳ`, `${formatMoney(rule.amount!)} · ${sheet.name}`)
      : notice("recurring_due", rule.owner_id, rule.sheet_id, newest.id, `Đến hạn ${rule.item}: hãy điền số tiền`, `Khoản nháp · ${sheet.name}`);
  newest.notices.push(mine);
  statements.push(
    ...noticeWrites(db, [mine], now, inserted(newest.id)),
    db.prepare("UPDATE recurring_rules SET next_on = ? WHERE id = ? AND next_on = ?").bind(next, rule.id, rule.next_on),
    touchSheet(db, rule.sheet_id, now),
  );
  const results = await db.batch(statements);
  // A date another run added first inserted nothing: its notifications were not stored either.
  return added.flatMap((d) => ((results[d.at]?.meta.changes ?? 0) > 0 ? d.notices : []));
}

/**
 * Pauses the active rules that name a participant who is being removed (spec 005), and tells the
 * owner. The statements go first in the batch that removes them.
 */
export async function pauseForRemoved(
  db: D1Database,
  sheetId: string,
  participant: { id: string; name: string },
  now: number,
): Promise<{ statements: D1PreparedStatement[]; notices: NewNotice[] }> {
  const naming = `r.sheet_id = ?1 AND r.paused_at IS NULL
    AND (r.paid_by = ?2 OR EXISTS (SELECT 1 FROM recurring_rule_shares x WHERE x.rule_id = r.id AND x.participant_id = ?2))`;
  const { results } = await db
    .prepare(
      `SELECT r.id, r.item, s.owner_id, s.name AS sheet_name FROM recurring_rules r JOIN sheets s ON s.id = r.sheet_id WHERE ${naming}`,
    )
    .bind(sheetId, participant.id)
    .all<{ id: string; item: string; owner_id: string; sheet_name: string }>();
  if (results.length === 0) return { statements: [], notices: [] };
  const notices = results.map((r) =>
    notice("recurring_paused", r.owner_id, sheetId, r.id, `Đã tạm dừng ${r.item} định kỳ`, `${participant.name} không còn trong sổ · ${r.sheet_name}`),
  );
  return {
    statements: [
      db
        .prepare(`UPDATE recurring_rules AS r SET paused_at = ?3, pause_reason = 'member_removed', updated_at = ?3 WHERE ${naming}`)
        .bind(sheetId, participant.id, now),
      ...noticeWrites(db, notices, now),
    ],
    notices,
  };
}

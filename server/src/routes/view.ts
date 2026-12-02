// The guest side of a read-only link (spec 008): no session needed, and a session is ignored. Only what
// the guest page shows leaves the server: no notes, history, accounts, drafts or voided expenses.
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { PAYMENT_MESSAGES, paymentLimit } from "../shared/balances";
import { CLAIM_LIMIT_PER_DAY, CLAIM_MESSAGES, isToken, vietnamDayStart } from "../shared/share-links";
import type { Claim, GuestView } from "../shared/types";
import { bankName } from "../shared/vietqr";
import { balanceOf, participantBalances } from "./balance-queries";
import { checkLink, isSettled, type LinkRow } from "./links";

type ViewRow = LinkRow & { sheet_name: string; activity_at: number; owner_id: string; owner_name: string };

export const view = new Hono<AppEnv>();

view.use("/view/*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
});

/** The link with its sheet and balances when it works, otherwise null (callers answer 404). */
async function openLink(db: D1Database, token: string, now: number) {
  if (!isToken(token)) return null;
  const link = await db
    .prepare(
      `SELECT l.*, s.name AS sheet_name, s.activity_at, s.owner_id, u.display_name AS owner_name
         FROM share_links l JOIN sheets s ON s.id = l.sheet_id JOIN users u ON u.id = s.owner_id
        WHERE l.token = ?`,
    )
    .bind(token)
    .first<ViewRow>();
  if (!link) return null;
  const rows = await participantBalances(db, "s.id = ?", [link.sheet_id]);
  return (await checkLink(db, link, isSettled(rows), now)) ? { link, rows } : null;
}

view.get("/view/:token", async (c) => {
  const db = c.env.DB;
  const opened = await openLink(db, c.req.param("token"), Date.now());
  if (!opened) return notFound(c);
  const { link, rows } = opened;

  const [expenses, shares, claims, info] = await Promise.all([
    db
      .prepare(
        `SELECT id, item, paid_by, spent_on FROM expenses
          WHERE sheet_id = ? AND status = 'ready' ORDER BY spent_on DESC, created_at DESC, rowid DESC`,
      )
      .bind(link.sheet_id)
      .all<{ id: string; item: string | null; paid_by: string | null; spent_on: string }>(),
    db
      .prepare(
        `SELECT x.expense_id, x.participant_id, x.amount FROM expense_shares x JOIN expenses e ON e.id = x.expense_id
          WHERE e.sheet_id = ? AND e.status = 'ready'`,
      )
      .bind(link.sheet_id)
      .all<{ expense_id: string; participant_id: string; amount: number }>(),
    db
      .prepare("SELECT participant_id, amount, created_at FROM payment_claims WHERE sheet_id = ? AND closed_at IS NULL")
      .bind(link.sheet_id)
      .all<{ participant_id: string; amount: number; created_at: number }>(),
    link.show_payment === 1
      ? db
          .prepare("SELECT bank_bin, account_number, account_name FROM payment_info WHERE user_id = ?")
          .bind(link.owner_id)
          .first<{ bank_bin: string; account_number: string; account_name: string }>()
      : null,
  ]);

  const parts = new Map<string, Record<string, number>>();
  for (const x of shares.results) parts.set(x.expense_id, { ...parts.get(x.expense_id), [x.participant_id]: x.amount });

  const body: GuestView = {
    sheet: { name: link.sheet_name, ownerName: link.owner_name, activityAt: link.activity_at },
    people: rows
      .filter((r) => r.removed_at === null || balanceOf(r) !== 0)
      .map((r) => ({ id: r.id, name: r.name, isOwner: r.user_id !== null, balance: balanceOf(r) })),
    expenses: expenses.results.map((e) => ({
      id: e.id,
      item: e.item ?? "",
      paidBy: e.paid_by,
      spentOn: e.spent_on,
      parts: parts.get(e.id) ?? {},
    })),
    payment: info
      ? {
          bankBin: info.bank_bin,
          bankName: bankName(info.bank_bin) ?? info.bank_bin,
          accountNumber: info.account_number,
          accountName: info.account_name,
        }
      : null,
    claims: Object.fromEntries(claims.results.map((cl) => [cl.participant_id, { amount: cl.amount, createdAt: cl.created_at }])),
  };
  return c.json(body);
});

view.post("/view/:token/claims", async (c) => {
  const db = c.env.DB;
  const now = Date.now();
  const opened = await openLink(db, c.req.param("token"), now);
  if (!opened) return notFound(c);
  const { link, rows } = opened;

  const { participantId, amount } = await readJson(c);
  const person = rows.find((r) => r.id === participantId && r.user_id === null);
  const owner = rows.find((r) => r.user_id !== null);
  if (!person || !owner) return notFound(c);
  const limit = paymentLimit(balanceOf(person), balanceOf(owner));
  if (limit === 0) return c.json({ errors: { amount: CLAIM_MESSAGES.nothing(link.owner_name) } }, 409);
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
    return c.json({ errors: { amount: PAYMENT_MESSAGES.amount } }, 400);
  }
  if (amount > limit) return c.json({ errors: { amount: PAYMENT_MESSAGES.over(limit) } }, 400);

  const today = await db
    .prepare("SELECT COUNT(*) AS n FROM payment_claims WHERE sheet_id = ? AND created_at >= ?")
    .bind(link.sheet_id, vietnamDayStart(now))
    .first<number>("n");
  if ((today ?? 0) >= CLAIM_LIMIT_PER_DAY) return c.json({ errors: { amount: CLAIM_MESSAGES.tooMany } }, 429);

  // One open claim per person: a new one replaces the open one, which stays as a row for the daily count.
  const claim: Claim = { id: crypto.randomUUID(), participantId: person.id, amount, createdAt: now };
  await db.batch([
    db
      .prepare("UPDATE payment_claims SET closed_at = ?, closed_how = 'replaced' WHERE participant_id = ? AND closed_at IS NULL")
      .bind(now, person.id),
    db
      .prepare("INSERT INTO payment_claims (id, sheet_id, participant_id, amount, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(claim.id, link.sheet_id, person.id, amount, now),
  ]);
  return c.json({ claim }, 201);
});

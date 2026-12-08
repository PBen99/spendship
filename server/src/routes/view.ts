// The guest side of a read-only link (spec 008): no session needed, and a session is ignored. Only what
// the guest page shows leaves the server: no notes, history, accounts, drafts or voided expenses.
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { noticeWrites, pushLater, sheetPeople } from "../lib/notify";
import { PAYMENT_MESSAGES, paymentLimit } from "../shared/balances";
import { vietnamDayStart } from "../shared/dates";
import { CLAIM_LIMIT_PER_DAY, CLAIM_MESSAGES, isToken } from "../shared/share-links";
import type { Claim, GuestView } from "../shared/types";
import { bankName } from "../shared/vietqr";
import { balanceOf, isSettled, ownerOf, participantBalances } from "./balance-queries";
import { checkLink, closeClaims, type LinkRow } from "./links";
import { claimNotices } from "./notices";

type ViewRow = LinkRow & { sheet_name: string; activity_at: number; owner_id: string; owner_name: string };

/** The sheet of the link given as the first bind value. */
const SHEET_OF_TOKEN = "(SELECT sheet_id FROM share_links WHERE token = ?)";

export const view = new Hono<AppEnv>();

view.use("/view/*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
});

/**
 * The link with its sheet and balances when it works, otherwise null (callers answer 404). `more` runs
 * alongside, keyed on the token, so a page needs one round of queries.
 */
async function openLink<T>(db: D1Database, token: string, now: number, more: () => Promise<T>) {
  if (!isToken(token)) return null;
  const [link, rows, extra] = await Promise.all([
    db
      .prepare(
        `SELECT l.*, s.name AS sheet_name, s.activity_at, s.owner_id, u.display_name AS owner_name
           FROM share_links l JOIN sheets s ON s.id = l.sheet_id JOIN users u ON u.id = s.owner_id
          WHERE l.token = ?`,
      )
      .bind(token)
      .first<ViewRow>(),
    participantBalances(db, `s.id = ${SHEET_OF_TOKEN}`, [token]),
    more(),
  ]);
  if (!link || !(await checkLink(db, link, async () => isSettled(rows), now))) return null;
  return { link, rows, extra };
}

view.get("/view/:token", async (c) => {
  const db = c.env.DB;
  const token = c.req.param("token");
  const opened = await openLink(db, token, Date.now(), () =>
    Promise.all([
      db
        .prepare(
          `SELECT id, item, paid_by FROM expenses
            WHERE sheet_id = ${SHEET_OF_TOKEN} AND status = 'ready' ORDER BY spent_on DESC, created_at DESC, rowid DESC`,
        )
        .bind(token)
        .all<{ id: string; item: string | null; paid_by: string | null }>(),
      db
        .prepare(
          `SELECT x.expense_id, x.participant_id, x.amount FROM expense_shares x JOIN expenses e ON e.id = x.expense_id
            WHERE e.sheet_id = ${SHEET_OF_TOKEN} AND e.status = 'ready'`,
        )
        .bind(token)
        .all<{ expense_id: string; participant_id: string; amount: number }>(),
      db
        // Claims to the owner only: the guest page claims to nobody else (spec 009).
        .prepare(
          `SELECT c.participant_id, c.amount, c.created_at FROM payment_claims c JOIN participants o ON o.id = c.to_participant
            WHERE c.sheet_id = ${SHEET_OF_TOKEN} AND c.closed_at IS NULL AND o.role = 'owner'`,
        )
        .bind(token)
        .all<{ participant_id: string; amount: number; created_at: number }>(),
      // The owner's bank account, only while the summary's QR switch is on.
      db
        .prepare(
          `SELECT i.bank_bin, i.account_number FROM payment_info i
             JOIN sheets s ON s.owner_id = i.user_id JOIN share_links l ON l.sheet_id = s.id
            WHERE l.token = ? AND l.show_payment = 1`,
        )
        .bind(token)
        .first<{ bank_bin: string; account_number: string }>(),
    ]),
  );
  if (!opened) return notFound(c);
  const { link, rows } = opened;
  const [expenses, shares, claims, info] = opened.extra;

  const parts = new Map<string, Record<string, number>>();
  for (const x of shares.results) parts.set(x.expense_id, { ...parts.get(x.expense_id), [x.participant_id]: x.amount });

  const body: GuestView = {
    sheet: { name: link.sheet_name, ownerName: link.owner_name, activityAt: link.activity_at },
    people: rows
      .filter((r) => r.removed_at === null || balanceOf(r) !== 0)
      .map((r) => ({ id: r.id, name: r.name, isOwner: r.role === "owner", balance: balanceOf(r) })),
    expenses: expenses.results.map((e) => ({ id: e.id, item: e.item ?? "", paidBy: e.paid_by, parts: parts.get(e.id) ?? {} })),
    payment: info
      ? { bankBin: info.bank_bin, bankName: bankName(info.bank_bin) ?? info.bank_bin, accountNumber: info.account_number }
      : null,
    claims: Object.fromEntries(claims.results.map((cl) => [cl.participant_id, { amount: cl.amount, createdAt: cl.created_at }])),
  };
  return c.json(body);
});

view.post("/view/:token/claims", async (c) => {
  const db = c.env.DB;
  const now = Date.now();
  const token = c.req.param("token");
  const opened = await openLink(db, token, now, () =>
    db
      .prepare(`SELECT COUNT(*) AS n FROM payment_claims WHERE sheet_id = ${SHEET_OF_TOKEN} AND created_by IS NULL AND created_at >= ?`)
      .bind(token, vietnamDayStart(now))
      .first<number>("n"),
  );
  if (!opened) return notFound(c);
  const { link, rows, extra: today } = opened;

  const { participantId, amount } = await readJson(c);
  const person = rows.find((r) => r.id === participantId && r.role !== "owner");
  const owner = ownerOf(rows);
  if (!person || !owner) return notFound(c);
  const limit = paymentLimit(balanceOf(person), balanceOf(owner));
  if (limit === 0) return c.json({ errors: { amount: CLAIM_MESSAGES.nothing(link.owner_name) } }, 409);
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
    return c.json({ errors: { amount: PAYMENT_MESSAGES.amount } }, 400);
  }
  if (amount > limit) return c.json({ errors: { amount: PAYMENT_MESSAGES.over(limit) } }, 400);
  if ((today ?? 0) >= CLAIM_LIMIT_PER_DAY) return c.json({ errors: { amount: CLAIM_MESSAGES.tooMany } }, 429);

  // One open claim per person and receiver: a new one replaces the open one, which stays as a row for the daily count.
  const claim: Claim = { id: crypto.randomUUID(), participantId: person.id, to: owner.id, amount, createdAt: now };
  const told = claimNotices(await sheetPeople(db, link.sheet_id), link.sheet_id, { id: claim.id, from: person.id, to: owner.id, amount });
  await db.batch([
    db.prepare(closeClaims("replaced", "participant_id = ? AND to_participant = ?")).bind(now, person.id, owner.id),
    db
      .prepare("INSERT INTO payment_claims (id, sheet_id, participant_id, to_participant, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(claim.id, link.sheet_id, person.id, owner.id, amount, now),
    ...noticeWrites(db, told, now),
  ]);
  pushLater(c, told);
  return c.json({ claim }, 201);
});

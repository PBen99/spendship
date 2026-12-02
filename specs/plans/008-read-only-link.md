# 008 Read-only Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner of a shared sheet can share a read-only link from "Chia sẻ tóm tắt". Anyone with the link opens `/view/:token` without an account, picks their name, and sees what they owe, how to pay and their expenses. "Tôi đã trả" sends a claim, which the owner confirms or dismisses on "Thanh toán".

**Architecture:**
- **Migration.** `0007` adds `share_links` and `payment_claims`.
- **Pure rules.** They go in `server/src/shared/share-links.ts`: expiry choices, whether a link is active, the guest-view shape, and claim validation.
- **Owner endpoints.** A new `server/src/routes/links.ts` behind `requireUser` + `loadOwnedSheet` holds the link and claim endpoints.
- **Guest endpoints.** A new `server/src/routes/view.ts` holds the public guest endpoints. It reads balances through `participantBalances` (spec 007) and never runs `fewestTransfers`: the guest page computes transfers on the client, exactly as `useSettleView` does.
- **Claims.** A claim is checked on the server against `paymentLimit(person, owner)`.
- **Client.**
  - `ShareSummary.tsx` gets the link controls; "Thành viên" gets "Xem trước liên kết".
  - A new public page `client/src/pages/GuestView.tsx` is matched before the auth gate in `App.tsx`.
  - `SettleUp.tsx` gets "Chờ xác nhận". `RecordPayment.tsx` accepts a `claim` query (amount, date) and sends `claimId`.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers, D1, vitest with the `node:sqlite` shim, React 19 + Vite. No new dependency.

**Spec:** `specs/008-read-only-link.md`, with `specs/ui-copy-vi.md` section "Read-only link (spec 008)". This plan does not repeat copy or design deviations.

## Global Constraints

- **Copy and money.** Vietnamese only, every string verbatim from `ui-copy-vi.md`. Money only through `formatMoney`; dates through `dates.ts` helpers.
- **Migrations.** Never edit `0001`–`0006`; new tables only in `server/migrations/0007_share_links.sql`. Times are epoch ms; days are `YYYY-MM-DD`.
- **Owner endpoints.** Use `requireUser` + `loadOwnedSheet`. Another user's sheet, link or claim answers `404 {"error":"not_found"}`. Writes keep `originCheck`.
- **Guest endpoints.** They never read the session and never return:
  - notes, history, usernames, emails, user ids, other sheets;
  - drafts or voided expenses;
  - bank details while `show_payment` is 0.

  One test asserts this on the raw JSON.
- **Tokens.** 16 random bytes, base64url (22 characters), from `crypto.getRandomValues`. An inactive, unknown or malformed token gives the same `404`.
- **Transfers.** Computed on the client only (`fewestTransfers`). The server's claim check uses `paymentLimit`.
- **Checks.** `npm run typecheck`, `npm test` and `npm run build` pass at the end of every task. All existing tests keep passing.

## Review Focus

1. **What a guest can read.** `GET /api/view/:token` selects only the columns it needs: the person's own expense parts, not every share. A body test checks that the strings "secret note", the owner's username and email, and the account number (when the QR switch is off) are absent (Task 4).
2. **"Settled" links die for good.** A settle-type link read while every balance is 0 gets `revoked_at` set in the same request. Adding an expense later does not bring it back (Task 4 test `settle link stays dead`).
3. **Claim limits.**
   - The amount must be ≤ `paymentLimit(person, owner)` at claim time.
   - A second claim by the same person replaces the open one: an update, not a second row (unique partial index).
   - The 21st claim of the Vietnam day on one sheet answers `429` (Task 4).
4. **Confirming closes exactly one claim.** `POST /payments` with `claimId` closes that claim in the same `batch` as the insert. A `claimId` of another sheet answers `404` and writes nothing (Task 5).
5. **Public route before the auth gate.** `/view/:token` renders while `/api/me` is still loading and when it answers `401`. Signed-in users see the same page (Task 7).

---

### Task 1: Migration `0007_share_links.sql`

**Files:**
- Create: `server/migrations/0007_share_links.sql`
- Test: `server/test/migrations.test.ts` (tables exist, cascades on sheet delete)

**Interfaces:**

```sql
CREATE TABLE share_links (
  token              TEXT PRIMARY KEY,
  sheet_id           TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  created_at         INTEGER NOT NULL,
  expires_at         INTEGER,            -- null with expires_settled = 1
  expires_settled    INTEGER NOT NULL DEFAULT 0,
  show_payment       INTEGER NOT NULL DEFAULT 1,
  revoked_at         INTEGER
);
CREATE INDEX share_links_sheet ON share_links(sheet_id);

CREATE TABLE payment_claims (
  id             TEXT PRIMARY KEY,
  sheet_id       TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  amount         INTEGER NOT NULL CHECK (amount > 0),
  created_at     INTEGER NOT NULL,
  closed_at      INTEGER,
  closed_how     TEXT CHECK (closed_how IN ('confirmed', 'dismissed', 'settled'))
);
CREATE UNIQUE INDEX payment_claims_open ON payment_claims(participant_id) WHERE closed_at IS NULL;
CREATE INDEX payment_claims_sheet ON payment_claims(sheet_id, created_at);
```

- [ ] Write the migration; add a migrations test: deleting a sheet removes its links and claims. A second open claim for one participant fails, while a closed one plus an open one is fine.
- [ ] Run `npm run db:migrate:local -w server`, `npm test`.

### Task 2: Shared rules `server/src/shared/share-links.ts`

**Interfaces:**
- `EXPIRY_CHOICES = ["7d", "30d", "settled"] as const`, `type Expiry`, and `EXPIRY_LABELS` ("sau 7 ngày", …).
- `expiresAt(choice, now): number | null`.
- `linkActive(row, now, settled): boolean` (revoked → false, past `expires_at` → false, `expires_settled && settled` → false).
- `vietnamDayStart(now)` (epoch ms of 00:00 in Vietnam), used by the claim limit.
- `CLAIM_LIMIT_PER_DAY = 20` and `CLAIM_MESSAGES` (`tooMany`, `nothing(owner)`).
- Types in `shared/types.ts`:
  - `ShareLink = { token; expiresAt: number | null; expiresSettled: boolean; showPayment: boolean }`
  - `GuestView = { sheet: { name; ownerName; activityAt }; people: { id; name; isOwner; removed; balance }[]; expenses: { id; item; paidBy; spentOn; parts: Record<pid, number> }[]; payment: { bankName; bankBin; accountNumber; accountName } | null; claims: Record<pid, { amount; createdAt }> }`
  - `Claim = { id; participantId; amount; createdAt }`

- [ ] Unit tests: expiry arithmetic, `linkActive` cases, and the Vietnam day start around midnight UTC+7.

### Task 3: Owner link endpoints `server/src/routes/links.ts`

- `GET /api/sheets/:id/link` returns `{ link: ShareLink | null }`, the active link only. Activity uses `sheetBalanceSummary` for `settled`. A settle-type link found settled is marked revoked here too.
- `POST /api/sheets/:id/link` with `{ expiry?, showPayment? }` returns the active link or creates one: `201` new, `200` existing. It answers `404` for a private sheet (members ≤ 1).
- `PATCH /api/sheets/:id/link` with `{ expiry?, showPayment? }` returns `{ link }`, or `404` without an active link. `expiry: "settled"` answers `400` when the sheet is settled.
- `DELETE /api/sheets/:id/link` sets `revoked_at` and answers `204` (also when there was none).
- Mount in `index.ts`; add tests in `server/test/links.test.ts`:
  - create returns the same link twice;
  - patch changes the expiry;
  - delete then create gives a new token;
  - another user gets `404`, no session gets `401`, a private sheet gets `404`.

- [ ] Implement + tests.

### Task 4: Guest endpoints `server/src/routes/view.ts`

- `GET /api/view/:token`:
  - Load the link with its sheet and the owner's display name. Compute balances with `participantBalances(db, "s.id = ?", [sheetId])` and apply `linkActive`; mark a settled settle-type link revoked. Answer `404` when inactive.
  - Read the Ready expenses (`id, item, paid_by, spent_on, created_at`) and their `expense_shares` (participant id → amount). Read open claims, payment info (only when `show_payment`), and `sheets.activity_at`.
  - Return `GuestView`. People are every participant except removed ones with balance 0; the owner is included with `isOwner` so the client can compute transfers.
  - Headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
- `POST /api/view/:token/claims` with `{ participantId, amount }`:
  - Check the link is active; the participant is in the sheet and not the owner.
  - Answer `409` if `paymentLimit(balance(person), balance(owner)) === 0`; answer `400 {errors:{amount}}` if `amount` is not a positive integer or exceeds the limit.
  - Answer `429` when `COUNT(*) FROM payment_claims WHERE sheet_id = ? AND created_at >= vietnamDayStart(now)` ≥ 20.
  - Upsert: update the open claim's amount and time, or insert one. Answer `201 { claim }`.
- These routes skip `requireUser`. `originCheck` already applies to the POST.
- Tests in `server/test/view.test.ts`:
  - page data for a sheet with two guests, one with a note on an expense;
  - the body-leak test;
  - QR off hides payment;
  - drafts and voided expenses are missing;
  - unknown, revoked and expired (fake `Date.now`) tokens answer `404`;
  - `settle link stays dead`;
  - claim `201` then replace (one open row);
  - `409`, `400` and the 21st claim answering `429`;
  - a claim through another origin gets `403`.

- [ ] Implement + tests.

### Task 5: Owner claims

- `GET /api/sheets/:id/claims` returns the open claims, newest first. First it closes, as `settled`, every open claim whose person can no longer pay the owner (`paymentLimit` = 0), in one batch.
- `POST /api/sheets/:id/claims/:claimId/dismiss` answers `204`; it answers `404` if the claim is not open or belongs to another sheet.
- `POST /api/sheets/:id/payments` (spec 007) takes an optional `claimId`. It checks the claim is open on this sheet and that `from` is the claim's participant and `to` is the owner, answering `404` otherwise. It closes the claim as `confirmed` in the same batch as the insert.
- Tests extend `server/test/balances.test.ts` and `view.test.ts`.

- [ ] Implement + tests.

### Task 6: "Chia sẻ tóm tắt" and "Thành viên" (client)

- `ShareSummary.tsx`:
  - Load `GET …/link`.
  - "Kèm liên kết chỉ xem": on → `POST` and show the line `Xem mọi khoản chi: ${origin}/view/${token}` in `summaryText` (new optional `linkUrl` argument); off → only hides the line.
  - Expiry `<select>` (the settled choice is hidden while the sheet is settled) → `PATCH`, with "Hết hạn ‹longDate›" / "Hết hạn khi sổ đã thanh toán xong" under it.
  - "Xem trước những gì họ thấy" → `navigate(/view/token)`.
  - "Thu hồi liên kết" → confirm dialog → `DELETE`.
  - The QR switch starts from `link.showPayment` when a link exists and `PATCH`es it on change.
- `People.tsx`: while a link exists, each name-only row gets the link "Xem trước liên kết" → `/view/:token?as=:pid`.
- Update `summaryText` tests if any; no new server work.

- [ ] Implement; check it in the browser.

### Task 7: Guest page `client/src/pages/GuestView.tsx`

- `App.tsx`: before the `loading` check in `Routes`, match `/view/:token` and render `<GuestView token>` (no `Buddy`, no bottom nav).
- Fetch with `useApi`; refresh on focus as spec 007 pages do (reuse the existing refresh hook). A `404` shows the invalid-link page.
- Person choice: `?as=` wins; otherwise `localStorage["spendship-view-" + token]` in try/catch; otherwise none.
- Transfers: `fewestTransfers` over `people`; the chosen person's transfers decide the card (owes the owner only / several / receives / even).
- The payment hint with `QrCode` + `vietqrPayload({ bin, accountNumber, amount, note: "‹sổ› ‹tên›" })` appears only when `payment` is set and the person pays the owner.
- "Tôi đã trả ‹owner›" → `Dialog` → `POST claims`. Show "Đã báo trả …" from `claims[pid]` (after the post, reload).
- Expense list from `expenses` where `parts[pid]` exists. Payer label: "Bạn trả" or "‹payer› trả".
- Sign-up card links to `/signup`. Set `<meta name="robots" content="noindex">` while mounted.
- Use `formatMoney`, `dates.ts` for "cập nhật hôm nay 9:12" (`eventTime`).

- [ ] Implement; check signed out (private window) and signed in, light and dark.

### Task 8: "Chờ xác nhận" on "Thanh toán" (client)

- `SettleUp.tsx`: load `GET …/claims` alongside the balances. Above the transfers, a section "Chờ xác nhận" with one row per claim.
  - "Xác nhận" → `/sheets/:id/settle/pay?from=pid&to=owner&claim=id&amount=x&date=YYYY-MM-DD`.
  - "Bỏ qua" → confirm → `POST dismiss` → reload.
- `RecordPayment.tsx`: read `claim`, `amount`, `date` from the search. Prefill the amount, method "Chuyển khoản" and the date. Send `claimId`.

- [ ] Implement; check it in the browser.

### Task 9: Verify and finish

- [ ] `npm run typecheck`, `npm test`, `npm run build`.
- [ ] Local end to end:
  - turn on the link;
  - open it signed out in another browser context;
  - pick a person and see the right amounts;
  - claim;
  - the owner confirms and the balance changes;
  - revoke, and the link shows the invalid page.
- [ ] Tick the spec's tasks (not the manual check on the deployed site).

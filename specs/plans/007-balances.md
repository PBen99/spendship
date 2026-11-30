# 007 Balances and Settling Up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each shared sheet shows every person's balance, the fewest transfers that settle it, a way to record and undo payments, the owner's bank account as a VietQR code, and a text summary to paste into a chat; Home and the sheets list show the owner's balance.

**Architecture:** Migration `0005` adds `payments` and `payment_info`. Balances are never stored: one SQL helper in a new `server/src/routes/balances.ts` sums, per participant, Ready expenses paid, Ready parts, payments sent and payments received, and every reader (balances endpoint, sheets list, summary, participants, payment check) uses it. Pure rules go into `server/src/shared/`: `balances.ts` (`fewestTransfers`, `paymentLimit`, payment validation) and `vietqr.ts` + `banks.ts` (payload, CRC, bank list, payment info validation). The client runs `fewestTransfers` itself, so the Worker never runs the 2^n search. New client pages: "Thanh toán", "Ghi nhận thanh toán", "Chia sẻ tóm tắt", "Thông tin thanh toán", "Chọn sổ"; QR codes are drawn with one small npm library.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers, D1 (SQLite), vitest with the `node:sqlite` shim (foreign keys on), React 19 + Vite.

**Spec:** `specs/007-balances.md` (read it first, with `specs/ui-copy-vi.md` sections "Participants (spec 005)", "Splitting (spec 006)" and "Balances and settling up (spec 007)"; the plan does not repeat copy or design deviations).

## Global Constraints

- VND-only and Vietnamese-only: every user-visible string verbatim from `specs/ui-copy-vi.md`; money only through `formatMoney` / `formatAmount`; amounts typed by the user only through `parseAmount`.
- One new dependency, in `client` only: a QR encoder (Task 8). Check it on registry.npmjs.org first (licence, no runtime dependencies, no network calls), pin it, and make sure `package-lock.json` keeps `registry.npmjs.org` URLs. Server code stays Workers-runtime.
- Never edit `0001`–`0004`; schema changes live in `server/migrations/0005_payments.sql`. Times epoch ms; dates `YYYY-MM-DD`.
- Owner-only access: another user's or a missing sheet / participant / payment answers `404 {"error":"not_found"}` (reuse `loadOwnedSheet`, `notFound`). Writes keep the existing `originCheck`. Payment info is read and written only by its user.
- Validation errors answer `400 {"errors": {field: message}}` so `fieldErrors()` works unchanged.
- Sheet order of participants everywhere: owner first, then `created_at`, then `rowid`.
- Balances count Ready expenses only and include removed participants. The balances of a sheet add up to 0; tests assert it wherever balances are read.
- The account number never goes into a URL, a log line or a third-party request; the QR code is built and drawn locally.
- Private sheets with every balance at 0: what the user sees and every total stay exactly as before; all existing tests keep passing.
- `npm run typecheck`, `npm test` and `npm run build` pass at the end of every task.

## Review Focus

1. **Moving a person onto someone they paid** — "Chuyển phần của Huy cho An" when Huy paid An: the Huy→An payment would become An→An and break `CHECK (from_participant <> to_participant)`. The batch deletes payments between the two before it moves the rest (Task 6 test `move drops payments between the two`).
2. **Fewest transfers, not greedy** — balances +4 / +3 / −3 / −2 / −2 give 3 transfers (greedy gives 4); the same balances always give the same list; 20 people with non-zero balances finish fast (Task 2 tests).
3. **Payment limit** — amount ≤ min(what the payer owes, what the receiver is owed) at save time; a payer who owes nothing gets "Nhiều hơn số cần chuyển (0 ₫)." and nothing is written (Task 5 test `payment limit`).
4. **Removed people keep balances** — remove everyone but the owner with "Giữ" while they still owe: the sheet is private by member count but `settled` is false, so the balance card and "Thanh toán" stay (Task 6 test `kept people keep the sheet unsettled`, Task 9 check).
5. **VietQR bytes** — the TLV lengths are counted on the ASCII text after accents are removed, and the CRC is CRC-16/CCITT-FALSE over everything up to and including `6304` (Task 3 tests against the check value and a hand-built payload; Task 12 scans a real code).

---

### Task 1: Migration `0005_payments.sql`

**Files:**
- Create: `server/migrations/0005_payments.sql`
- Modify: `server/test/client.ts` (add `insertPayment(client, sheetId, from, to, amount)`)
- Test: `server/test/migrations.test.ts`

**Interfaces:**
- Produces:

```sql
CREATE TABLE payments (
  id               TEXT PRIMARY KEY,
  sheet_id         TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  from_participant TEXT NOT NULL REFERENCES participants(id),
  to_participant   TEXT NOT NULL REFERENCES participants(id),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  method           TEXT NOT NULL CHECK (method IN ('bank', 'cash')),
  paid_on          TEXT NOT NULL,
  note             TEXT,
  created_by       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       INTEGER NOT NULL,
  CHECK (from_participant <> to_participant)
);
CREATE INDEX payments_sheet_day ON payments(sheet_id, paid_on);
CREATE INDEX payments_from ON payments(from_participant);
CREATE INDEX payments_to ON payments(to_participant);

CREATE TABLE payment_info (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bank_bin       TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name   TEXT NOT NULL,
  updated_at     INTEGER NOT NULL
);
```

- [ ] **Step 1: Write the failing test** `payments table refuses self-payments and cascades with the sheet`: `dbUpTo("0004_splits.sql")`, insert a user, a sheet and two participants, exec `0005_payments.sql`; inserting a payment from A to A throws; one from A to B with amount 0 throws; a valid one succeeds; deleting the sheet removes it.
- [ ] **Step 2: Run** `npm run test -w server -- test/migrations.test.ts`. Expected: FAIL (`no such table: payments`).
- [ ] **Step 3: Write the migration** and `insertPayment`.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS. Then `npm run db:migrate:local -w server`. Expected: `0005_payments.sql ✅`.
- [ ] **Step 5: Commit** `feat(server): payments and payment info tables`.

### Task 2: Shared balance rules

**Files:**
- Create: `server/src/shared/balances.ts`
- Modify: `server/src/shared/types.ts`
- Test: `server/test/balances-rules.test.ts`

**Interfaces:**
- Produces (`balances.ts`):
  - `type PaymentMethod = "bank" | "cash"`; `METHOD_LABELS: Record<PaymentMethod, string>` = `{ bank: "Chuyển khoản", cash: "Tiền mặt" }`.
  - `type Transfer = { from: string; to: string; amount: number }`.
  - `fewestTransfers(balances: readonly { id: string; balance: number }[]): Transfer[]`. Input is in sheet order and adds up to 0 (throw otherwise). Steps: keep the non-zero people (n ≤ 20); `sum[mask]` built from `sum[mask & (mask - 1)]` in a `Float64Array`; `dp[mask] = max over i in mask of dp[mask ^ bit i] + (sum[mask] === 0 ? 1 : 0)` in a `Uint8Array`, ties to the lowest `i`; walk back from the full mask to get the removal order, and cut it into groups wherever the running sum is 0; inside each group, repeatedly let the person who owes most pay the person owed most (ties by sheet order) the smaller of the two amounts. Output order: groups as found, transfers in the order made.
  - `paymentLimit(fromBalance: number, toBalance: number): number` = `Math.max(0, Math.min(-fromBalance, toBalance))`.
  - `PAYMENT_MESSAGES = { person: "Chọn người trong sổ.", method: "Chọn cách trả.", date: "Nhập ngày hợp lệ.", note: "Tối đa 500 ký tự.", over: (limit: number) => \`Nhiều hơn số cần chuyển (${formatMoney(limit)}).\` }`.
  - `validatePaymentBody(body: Record<string, unknown>): { ok: true; value: { from: string; to: string; amount: number; method: PaymentMethod; paidOn: string; note: string | null } } | { ok: false; errors: Record<string, string> }`. `amount` an integer, 1..`MAX_AMOUNT` (else "Nhập số tiền lớn hơn 0."); `from` / `to` non-empty, different strings (else `to: person`); `method` one of the two; `paidOn` passes `isDate`; `note` trimmed, ≤ 500 characters, empty → null.
- Produces (`types.ts`): `Sheet` gains `myBalance: number; settled: boolean`; `Summary` gains `unsettledSheets: string[]`; `Participant` gains `balance: number`; new `Balance = { participant: { id; name; isOwner; removed; position }; paid; share; sent; received; balance }`, `Payment = { id; from: string; to: string; amount; method: PaymentMethod; paidOn; note: string | null; createdAt }`, `Balances = { total: number; balances: Balance[]; payments: Payment[] }`, `PaymentInfo = { bankBin; bankName; accountNumber; accountName }`. Fill the new fields with placeholders where typecheck needs them; Tasks 5–7 make them real.

- [ ] **Step 1: Write the failing tests:**

```ts
const b = (...xs: number[]) => xs.map((balance, i) => ({ id: `p${i}`, balance }));
const settle = (list: { id: string; balance: number }[], ts: Transfer[]) => {
  const m = new Map(list.map((x) => [x.id, x.balance]));
  for (const t of ts) { m.set(t.from, m.get(t.from)! + t.amount); m.set(t.to, m.get(t.to)! - t.amount); }
  return [...m.values()];
};
it("finds fewer transfers than paying the largest debt first", () => {
  const list = b(4, 3, -3, -2, -2);
  const ts = fewestTransfers(list);
  expect(ts).toHaveLength(3);
  expect(settle(list, ts).every((x) => x === 0)).toBe(true);
});
it("is deterministic and skips people at zero", () => {
  const list = b(0, 300, -100, -200);
  expect(fewestTransfers(list)).toEqual(fewestTransfers(list));
  expect(fewestTransfers(list).some((t) => t.from === "p0" || t.to === "p0")).toBe(false);
  expect(fewestTransfers(b(0, 0))).toEqual([]);
});
it("handles 20 people quickly", () => {
  const xs = Array.from({ length: 19 }, (_, i) => (i % 2 ? 1000 * (i + 1) : -700 * (i + 1)));
  const list = b(...xs, -xs.reduce((s, x) => s + x, 0));
  const t0 = performance.now();
  const ts = fewestTransfers(list);
  expect(performance.now() - t0).toBeLessThan(1500);
  expect(settle(list, ts).every((x) => x === 0)).toBe(true);
  expect(ts.length).toBeLessThanOrEqual(19);
});
it("refuses balances that do not add up", () => {
  expect(() => fewestTransfers(b(1, -2))).toThrow();
});
it("payment limit", () => {
  expect(paymentLimit(-300, 500)).toBe(300);
  expect(paymentLimit(-300, 100)).toBe(100);
  expect(paymentLimit(200, 100)).toBe(0);
});
it("validates payment bodies", () => {
  const ok = { from: "a", to: "b", amount: 1000, method: "cash", paidOn: "2026-11-30" };
  expect(validatePaymentBody(ok).ok).toBe(true);
  expect(validatePaymentBody({ ...ok, to: "a" })).toMatchObject({ ok: false, errors: { to: "Chọn người trong sổ." } });
  expect(validatePaymentBody({ ...ok, amount: 0 })).toMatchObject({ ok: false, errors: { amount: "Nhập số tiền lớn hơn 0." } });
  expect(validatePaymentBody({ ...ok, method: "card" })).toMatchObject({ ok: false, errors: { method: "Chọn cách trả." } });
  expect(validatePaymentBody({ ...ok, paidOn: "2026-02-30" })).toMatchObject({ ok: false, errors: { paidOn: "Nhập ngày hợp lệ." } });
});
```

- [ ] **Step 2: Run** `npm run test -w server -- test/balances-rules.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `balances.ts` and the types.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): fewest transfers and payment rules`.

### Task 3: VietQR payload, bank list, payment info rules

**Files:**
- Create: `server/src/shared/vietqr.ts`, `server/src/shared/banks.ts`
- Test: `server/test/vietqr.test.ts`

**Interfaces:**
- Produces (`banks.ts`): `BANKS: readonly { bin: string; name: string }[]` (short names as banks show them, e.g. `{ bin: "970436", name: "Vietcombank" }`), sorted by name; `bankName(bin): string | null`. Built once from the public VietQR bank list (`https://api.vietqr.io/v2/banks`, entries with `transferSupported === 1`, fields `bin` and `shortName`); a comment at the top gives the source URL and the date it was copied. No runtime fetch.
- Produces (`vietqr.ts`):
  - `toAscii(s: string): string`: NFD, drop combining marks, `đ`→`d`, `Đ`→`D`, keep `[A-Za-z0-9 ]`, collapse spaces, trim.
  - `crc16(s: string): string`: CRC-16/CCITT-FALSE (poly `0x1021`, init `0xFFFF`), 4 upper-case hex digits.
  - `vietqrPayload({ bin, accountNumber, amount, note }: { bin: string; accountNumber: string; amount?: number; note?: string }): string`, built from TLV fields (`id` + 2-digit length + value): `00`=`01`; `01`=`12` with an amount, `11` without; `38` = (`00`=`A000000727`, `01` = (`00`=bin, `01`=account), `02`=`QRIBFTTA`); `53`=`704`; `54`=amount (when given); `58`=`VN`; `62` = (`08`=`toAscii(note)` cut to 25) when the note is not empty; then `6304` + `crc16` of everything before it including `6304`.
  - `normalizeAccountName(s: string): string` = `toAscii(s).toUpperCase()`.
  - `validatePaymentInfo(body): { ok: true; value: { bankBin; accountNumber; accountName } } | { ok: false; errors }`: `bankBin` in `BANKS` (else "Chọn ngân hàng."); `accountNumber` with spaces removed matches `^\d{6,19}$` (else "Số tài khoản gồm 6–19 chữ số."); `accountName` normalized, empty → "Nhập tên chủ tài khoản.", over 50 → "Tối đa 50 ký tự.".
  - `maskAccount(n: string): string` → `"•••• " + last 4`.

- [ ] **Step 1: Write the failing tests:** `crc16("123456789") === "29B1"`; `toAscii("Chuyến Đà Nẵng  An") === "Chuyen Da Nang An"`; a payload for bin `970436`, account `0123456789`, no amount, no note equals the string assembled by hand in the test from the TLV rules (so a wrong length or field order shows up), and ends in its own `crc16`; with amount `300000` and note "Chuyến Đà Nẵng Huy" it contains `0102125406300000` and `62` + the ASCII note cut to 25; `validatePaymentInfo` refuses an unknown bin, `"12 34"`, a 20-digit number and an empty name, and accepts `{ bankBin: "970436", accountNumber: "0123 4567 89", accountName: "Trần Linh" }` as `0123456789` / `TRAN LINH`; `maskAccount("0123456784821") === "•••• 4821"`.
- [ ] **Step 2: Run** `npm run test -w server -- test/vietqr.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files (fetch the bank list once with `curl`, keep the snapshot in the file).
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): VietQR payload and bank list`.

### Task 4: Balance queries

**Files:**
- Create: `server/src/routes/balances.ts`
- Modify: `server/src/index.ts` (mount the router)
- Test: `server/test/balances.test.ts` (new; set up a shared sheet through `POST /api/sheets` with `participants: ["An", "Huy"]` and Ready expenses through the API with `paidBy` and `split`)

**Interfaces:**
- Produces:
  - `participantBalances(db, sheetWhere: string, binds: string[]): Promise<BalanceRow[]>`, where `BalanceRow = { sheet_id; id; name; user_id; removed_at; position; paid; share; sent; received }` and `sheetWhere` filters table `s` (`"s.id = ?"` or `"s.owner_id = ?"`). One query over `participants p JOIN sheets s`, with four correlated `COALESCE(SUM…, 0)` subqueries: Ready expenses with `paid_by = p.id`; Ready `expense_shares` of `p`; payments with `from_participant = p.id`; payments with `to_participant = p.id`. Rows in sheet order per sheet. `balance = paid - share + sent - received`.
  - `GET /api/sheets/:id/balances` → `Balances`: `total` = whole Ready total of the sheet over all months; balances from `participantBalances`; payments newest first (`paid_on DESC, created_at DESC`).
- [ ] **Step 1: Write the failing tests:**
  - `balances follow ready expenses` — owner pays 90.000 split between three people, An pays 60.000 split between An and Huy → owner +60.000, An 0, Huy −60.000; sum 0; a Draft and a Void expense change nothing; an expense on another sheet changes nothing.
  - `payments move balances` — `insertPayment` Huy→owner 20.000 → owner +40.000, Huy −40.000; `payments` lists it.
  - `removed people stay` — remove Huy with "Giữ" → Huy is still listed with `removed: true` and the same balance.
  - `other users get 404` — a second user reads the balances → 404.
- [ ] **Step 2: Run** `npm run test -w server -- test/balances.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `balances.ts` and mount it.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): sheet balances`.

### Task 5: Payments API

**Files:**
- Modify: `server/src/routes/balances.ts`
- Test: `server/test/balances.test.ts`

**Interfaces:**
- Consumes: Task 2 (`validatePaymentBody`, `paymentLimit`, `PAYMENT_MESSAGES`), Task 4 (`participantBalances`), `touchSheet`.
- Produces:
  - `POST /api/sheets/:id/payments`: validate the body; both people must be participants of this sheet, active or removed (else `400 { errors: { to: person } }`); limit from the current balances (else `400 { errors: { amount: over(limit) } }`); insert with `created_by` = user and `touchSheet` in one batch; `201 { payment }`.
  - `DELETE /api/payments/:id`: the payment of a sheet the user owns (else 404); delete it and `touchSheet` in one batch; `204`.
- [ ] **Step 1: Write the failing tests:**
  - `records a payment` — Huy owes 60.000 → POST Huy→owner 60.000 cash → 201; balances all 0; sheet `activity_at` bumped.
  - `payment limit` — POST Huy→owner 70.000 → `400 { errors: { amount: "Nhiều hơn số cần chuyển (60.000 ₫)." } }`; owner→Huy 1.000 → `400 … (0 ₫)`; nothing written.
  - `payment refusals write nothing` — a participant of another sheet, the same person twice, method `"card"`, `paidOn: "x"`, a 501-character note → 400 with the matching field; `COUNT(*) FROM payments` stays 0.
  - `undo` — DELETE the payment → 204 and the balances are back; DELETE again → 404; a second user deleting a payment → 404.
- [ ] **Step 2: Run** `npm run test -w server -- test/balances.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** both endpoints.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): record and undo payments`.

### Task 6: Balances on sheets, summary and participants

**Files:**
- Modify: `server/src/routes/sheets.ts`, `server/src/routes/participants.ts`
- Test: `server/test/sheets.test.ts`, `server/test/participants.test.ts`

**Interfaces:**
- Consumes: Task 4 (`participantBalances`).
- Produces:
  - `GET /api/sheets` and `GET /api/sheets/:id` (and `PATCH /api/sheets/:id`): `myBalance` = the owner participant's balance, `settled` = every balance in the sheet is 0. One `participantBalances(db, "s.owner_id = ?", …)` call for the list (`"s.id = ?"` for one sheet), grouped in JS.
  - `GET /api/summary`: `unsettledSheets` = ids of the user's sheets that are not settled, most recent activity first.
  - `GET /api/sheets/:id/participants`: `balance` per participant; `expense_count` also counts payments from or to them.
  - `DELETE /api/participants/:id`: without `moveTo`, a participant with a payment is marked removed, not deleted. With `moveTo`, before the existing share and payer moves in the same batch: `DELETE FROM payments WHERE (from_participant = ?1 AND to_participant = ?2) OR (from_participant = ?2 AND to_participant = ?1)`, then `UPDATE payments SET from_participant = ?2 WHERE from_participant = ?1` and the same for `to_participant`, before `DELETE FROM participants`.
- [ ] **Step 1: Write the failing tests:**
  - sheets: `lists carry the owner's balance` — owner +60.000 on a shared sheet; a private sheet `myBalance` 0 and `settled` true; `summary.unsettledSheets` holds only the shared sheet; private sheet totals are unchanged.
  - sheets: `kept people keep the sheet unsettled` — remove An and Huy with "Giữ" while Huy owes → `members` 1, `settled` false, `unsettledSheets` still holds it.
  - participants: `balance per participant` — Huy `balance` −60.000; someone with only a payment has `expenseCount` 1 and a plain DELETE marks them removed.
  - participants: `move drops payments between the two` — Huy paid An 10.000 and paid the owner 5.000; remove Huy `?moveTo=<An>` → 204; no payment from Huy to An or An to An; the 5.000 now comes from An; the balances still add up to 0.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the queries and the removal statements.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): balances on sheets, summary and participants`.

### Task 7: Payment info API

**Files:**
- Create: `server/src/routes/payment-info.ts`
- Modify: `server/src/index.ts`
- Test: `server/test/payment-info.test.ts`

**Interfaces:**
- Consumes: Task 3 (`validatePaymentInfo`, `bankName`).
- Produces: `GET /api/me/payment-info` → `{ paymentInfo: PaymentInfo | null }`; `PUT` → `200 { paymentInfo }` (upsert, `updated_at` now) or `400 { errors }`; `DELETE` → `204`. All behind `requireUser`; rows keyed by the session user only.
- [ ] **Step 1: Write the failing tests:** empty → `null`; PUT valid → GET returns it with `bankName` and the normalized name; PUT invalid → 400 with each field message and the old row unchanged; DELETE → `null`; a second user never sees the first user's info; a request without a session → 401.
- [ ] **Step 2: Run** `npm run test -w server -- test/payment-info.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** and mount.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(server): payment info`.

### Task 8: Client QR and "Thông tin thanh toán"

**Files:**
- Create: `client/src/qr.tsx`, `client/src/pages/PaymentInfo.tsx`
- Modify: `client/package.json`, `package-lock.json`, `client/src/App.tsx` (route `/payment-info`), `client/src/pages/Home.tsx` (avatar menu item "Thông tin thanh toán"), `client/src/styles.css`

**Interfaces:**
- Consumes: Task 3 (`vietqrPayload`, `BANKS`, `normalizeAccountName`, `maskAccount`), Task 7.
- Produces:
  - `QrCode({ payload, label, size }: { payload: string; label: string; size?: number })`: an SVG drawn by the QR library (error correction M, a quiet zone of 4 modules, dark on white in both themes), `role="img"` with `aria-label={label}`.
  - `qrPng(payload: string): Promise<Blob>`: the same code drawn onto a canvas, for sharing.
  - `PaymentInfo` page: fields from the glossary, a bank picker with "Tìm ngân hàng" filtering `BANKS`, a live `QrCode` preview once the bank and account are valid, "Lưu" (PUT, then "Đã lưu thông tin thanh toán." and back to where it was opened from, `?back=` when given, else `/`), "Xóa thông tin thanh toán" with the `ConfirmDialog`.
- [ ] **Step 1: Add the QR library** (pick one such as `uqr` or `qrcode-generator`: MIT, no dependencies, ESM; check it on registry.npmjs.org) with `npm install -w client --save-exact`; confirm the lockfile's `resolved` URLs.
- [ ] **Step 2: Build** `qr.tsx` and the page; wire the route and the menu item.
- [ ] **Step 3: Run** `npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 4: Check in the browser** (`npm run dev:server` + `npm run dev:client`, light and dark): add, change and remove info; field messages; the preview updates; scan the preview with a banking app (it should open a transfer to that bank and account).
- [ ] **Step 5: Commit** `feat(client): payment info with VietQR preview`.

### Task 9: Balances on the sheet, Home and the sheets list

**Files:**
- Create: `client/src/balances.tsx` (`hasBalances(sheet)`, `balanceLabel(n)`, `SignedMoney`), `client/src/pages/SettleChooser.tsx`
- Modify: `client/src/components.tsx` (`SheetRow`), `client/src/pages/SheetDetail.tsx`, `client/src/pages/Home.tsx`, `client/src/App.tsx` (route `/settle`), `client/src/styles.css`

**Interfaces:**
- Consumes: `Sheet.myBalance`, `Sheet.settled`, `Summary.unsettledSheets`, `GET /api/sheets/:id/balances` (for "Tổng chuyến đi").
- Behaviour:
  - `hasBalances(sheet) = sheet.members > 1 || !sheet.settled`.
  - `SheetRow`: when `hasBalances` and `myBalance !== 0`, "+ x" / "− x" with "bạn sẽ nhận" / "bạn nợ" in the positive / negative colour; otherwise as before.
  - `SheetDetail`: when `hasBalances`, the balance card and the action row ("Thêm", "Thành viên", "Thanh toán" → `/sheets/:id/settle`, "Thống kê" → `/stats?sheet=:id`) above the month view; the avatars move into the card.
  - Home: quick action "Thanh toán" when `unsettledSheets` is not empty → `/sheets/:id/settle` for one, `/settle` for several. `SettleChooser` lists those sheets with `SheetRow`.
- [ ] **Step 1: Implement** the helpers, the card, the rows, the Home action and the chooser.
- [ ] **Step 2: Run** `npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 3: Check in the browser**, light and dark: positive, negative and zero balances on Home, the sheets list and the card; a private sheet unchanged; a sheet emptied with "Giữ" while someone owes still shows the card.
- [ ] **Step 4: Commit** `feat(client): balances on sheets and Home`.

### Task 10: "Thanh toán" and "Ghi nhận thanh toán"

**Files:**
- Create: `client/src/pages/SettleUp.tsx`, `client/src/pages/RecordPayment.tsx`
- Modify: `client/src/App.tsx` (routes `/sheets/:id/settle`, `/sheets/:id/settle/pay`), `client/src/styles.css`

**Interfaces:**
- Consumes: Task 2 (`fewestTransfers`, `METHOD_LABELS`, `paymentLimit`), Task 3 (`vietqrPayload`, `maskAccount`), Task 8 (`QrCode`), Task 5 endpoints, `GET /api/me/payment-info`.
- Behaviour:
  - `SettleUp` loads balances and payment info and computes `fewestTransfers` from `balances`. Cards are grouped and sorted as in the spec, each with "Chi tiết" (the two people's paid / part / sent or received / balance rows), "Đánh dấu đã trả" (→ `/sheets/:id/settle/pay?from=&to=`) and, for transfers to the owner with payment info, "Mã QR" (dialog with `vietqrPayload({ bin, accountNumber, amount, note: \`${sheet} ${payer}\` })`). Then "Số dư từng người", the payment info card (links to `/payment-info?back=…`), and "Lịch sử" (five rows; `?all=1` shows all). Tapping a payment opens a dialog with its details, note and "Hoàn tác thanh toán" → `ConfirmDialog` → DELETE → reload.
  - `RecordPayment` reads `from` / `to` from the query, loads balances, prefills the amount with that pair's transfer from `fewestTransfers` (or `paymentLimit` when the pair is no longer suggested), and shows the help lines from the glossary as the amount changes. "Đủ số tiền" fills the suggested amount. POST with `paidOn` = `localToday()` unless changed; a `400` shows field errors; success goes back to `/sheets/:id/settle`.
- [ ] **Step 1: Implement** both pages.
- [ ] **Step 2: Run** `npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 3: Check in the browser**, light and dark, on a sheet with four people: the transfer cards match a hand calculation; full and partial payments; an amount over the limit; undo; a transfer between two others recorded by the owner; "Mã QR" scans with the amount and the note.
- [ ] **Step 4: Commit** `feat(client): settle up and record payment`.

### Task 11: "Chia sẻ tóm tắt" and participant texts

**Files:**
- Create: `client/src/pages/ShareSummary.tsx`
- Modify: `client/src/App.tsx` (route `/sheets/:id/settle/share`), `client/src/pages/People.tsx`, `client/src/styles.css`

**Interfaces:**
- Consumes: Task 2, Task 3, Task 8 (`QrCode`, `qrPng`), `Participant.balance`.
- Behaviour:
  - Summary text built by one pure function `summaryText(sheetName, total, transfers, names, info | null)` in the page file (the owner by display name, the bank line only when `info` is given). "Sao chép nội dung" uses `navigator.clipboard.writeText`; "Chia sẻ…" shows only when `navigator.share` exists and passes `files: [qr.png]` only when the switch is on and `navigator.canShare({ files })` says yes.
  - `People`: sub-line "Trong ‹n› khoản chi · cần trả x" / "· sẽ nhận x" from `balance`; the remove page sub-line and the "Giữ" / "Chuyển phần của ‹tên› cho người khác" texts from the glossary.
- [ ] **Step 1: Implement** the page and the People changes.
- [ ] **Step 2: Run** `npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 3: Check in the browser**, light and dark: the summary text with and without the QR switch; copying; "Chia sẻ…" on a phone (or hidden on desktop); People and remove-page texts.
- [ ] **Step 4: Tick the spec tasks** done so far in `specs/007-balances.md` and commit `feat(client): share summary and balances on people`.

### Task 12: Acceptance check

- [ ] **Step 1:** After deploy, walk every acceptance criterion of `specs/007-balances.md` on the deployed site, light and dark, including scanning a QR code (with and without an amount) in a Vietnamese banking app without sending money; fix the spec first if it turns out wrong.
- [ ] **Step 2:** Tick the remaining spec items, set `Status: done`, commit `docs(specs): tick 007 balances tasks`.

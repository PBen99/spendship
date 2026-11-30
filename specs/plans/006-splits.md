# 006 Splitting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every expense with an amount stores a split (a method and one part per included person); shared sheets get a two-step form with a "Chia tiền" page; Home and Statistics count only the owner's part.

**Architecture:** Migration `0004` adds `expenses.split_method` and `expense_shares`, and backfills every existing expense in one SQL statement. Pure split rules (parse, equal division with the leftover rule, balance, comparison) go into a new `server/src/shared/splits.ts`, used by the server and by the client's "Chia tiền" page. `expenses.ts` resolves and stores splits on create / PATCH and checks balance on every way into Ready; `sheets.ts` (summary) and `stats.ts` sum the owner's share instead of the amount; `participants.ts` counts and moves shares. On the client, step 2 is a state of the existing `FormBody` (no new route), so step 1's values survive going back.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers, D1 (SQLite), vitest with the `node:sqlite` shim (foreign keys on), React 19 + Vite.

**Spec:** `specs/006-splits.md` (read it first, with `specs/ui-copy-vi.md` sections "Participants (spec 005)" and "Splitting (spec 006)"; the plan does not repeat copy or design deviations).

## Global Constraints

- VND-only and Vietnamese-only: every user-visible string verbatim from `specs/ui-copy-vi.md`; money only through `formatMoney` / `formatAmount`; amounts typed by the user only through `parseAmount` (except that 0 is allowed in a part, see Task 2).
- No new dependencies. Server code stays Workers-runtime (nothing Node-only in `server/src`).
- Never edit `0001`–`0003`; schema changes live in `server/migrations/0004_splits.sql`. Times epoch ms.
- Owner-only access: another user's or a missing sheet / expense / participant answers `404 {"error":"not_found"}` (reuse `loadOwnedSheet`, `loadOwnedExpense`, `notFound`). Writes keep the existing `originCheck`.
- Validation errors answer `400 {"errors": {field: message}}` so `fieldErrors()` works unchanged; split errors use the field `split`.
- Sheet order of participants everywhere: owner first, then `created_at`, then `rowid` (the order `GET /sheets/:id/participants` already uses).
- Private sheets: what the user sees and every total stay exactly as before; all existing tests keep passing.
- `npm run typecheck`, `npm test` and `npm run build` pass at the end of every task.

## Review Focus

1. **Fewer đồng than people** — 2 ₫ split equally between 3 gives 1 / 1 / 0, still balanced, and the 0 part is stored and shown (Task 2 test `leftover goes to the first in sheet order`).
2. **Hostile split bodies** — duplicate ids, a non-array, negative / fractional / string amounts, an unknown `method`: `400 split`, nothing written (Task 2 test `parseSplit refuses bad shapes`, Task 3 test `split refusals write nothing`).
3. **Amount edited on a Ready exact split** — PATCH with a new amount and no `split` answers `400 split` and leaves the row unchanged; the same on a Draft saves it unbalanced (Task 3 test `amount change re-divides equal, unbalances exact`).
4. **Old expenses with removed people** — an expense that includes a removed ("kept") person can be re-saved with them; adding a removed person who was not in it is refused (Task 3 test `removed people stay only where they were`).
5. **Move onto someone already in the expense** — "Chuyển cho" merges the two parts, the split becomes `exact`, the parts still add up, and history says "Đã sửa cách chia" (Task 4 test `move merges parts`).

---

### Task 1: Migration `0004_splits.sql`

**Files:**
- Create: `server/migrations/0004_splits.sql`
- Modify: `server/test/client.ts` (`insertExpense` also inserts the owner's share: the whole amount, when the amount is not null)
- Test: `server/test/migrations.test.ts`

**Interfaces:**
- Produces: `expenses.split_method TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal','exact'))`; `expense_shares(expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE, participant_id TEXT NOT NULL REFERENCES participants(id), amount INTEGER NOT NULL CHECK (amount >= 0), PRIMARY KEY (expense_id, participant_id))`; index `expense_shares_participant(participant_id)`.
- Backfill (one statement; a private sheet has only its owner active, so the same rule gives the owner the whole amount):

```sql
INSERT INTO expense_shares (expense_id, participant_id, amount)
SELECT e.id, r.id,
       e.amount / r.n + CASE WHEN r.rank <= e.amount % r.n THEN 1 ELSE 0 END
FROM expenses e
JOIN (SELECT p.id, p.sheet_id,
             ROW_NUMBER() OVER (PARTITION BY p.sheet_id ORDER BY p.user_id IS NULL, p.created_at, p.rowid) AS rank,
             COUNT(*) OVER (PARTITION BY p.sheet_id) AS n
        FROM participants p WHERE p.removed_at IS NULL) r ON r.sheet_id = e.sheet_id
WHERE e.amount IS NOT NULL;
```

- [ ] **Step 1: Write the failing test** `backfills shares` in `server/test/migrations.test.ts`: `dbUpTo("0003_participants.sql")`, insert a user, a private sheet with an expense of 50.000, a shared sheet (owner + "An" + "Huy", plus a removed "Mai") with an expense of 100.000 and a Draft with amount NULL; exec `0004_splits.sql`; assert the private expense has one share (owner, 50000); the shared one has owner 33334, An 33333, Huy 33333 and no share for Mai; the Draft has none; every `split_method` is `'equal'`.
- [ ] **Step 2: Run** `npm run test -w server -- test/migrations.test.ts` — Expected: FAIL (`no such table: expense_shares`).
- [ ] **Step 3: Write the migration** and update `insertExpense`.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS. Then `npm run db:migrate:local -w server` — Expected: `0004_splits.sql ✅`.
- [ ] **Step 5: Commit** `feat(server): expense shares migration with equal backfill`.

### Task 2: Shared split rules

**Files:**
- Create: `server/src/shared/splits.ts`
- Modify: `server/src/shared/expense.ts` (`FIELD_LABELS.split = "cách chia"`), `server/src/shared/types.ts`
- Test: `server/test/splits-rules.test.ts`

**Interfaces:**
- Produces (`splits.ts`):
  - `type SplitMethod = "equal" | "exact"`; `type Share = { participantId: string; amount: number }`
  - `type SplitInput = { method: "equal"; participants: string[] } | { method: "exact"; shares: Share[] }`
  - `SPLIT_MESSAGES = { none: "Chọn ít nhất một người.", outside: "Chọn người trong sổ.", unbalanced: "Các phần phải bằng tổng." } as const`
  - `parseSplit(v: unknown): { ok: true; value: SplitInput | null } | { ok: false; error: string }` — `undefined`/`null` → `value: null`; equal needs a non-empty array of distinct non-empty strings (empty → `none`); exact needs a non-empty array of `{ participantId, amount }` with distinct ids and integer amounts `0 ≤ amount ≤ MAX_AMOUNT`; any other shape → `outside`.
  - `splitEqually(amount: number, ids: readonly string[]): Share[]` — `ids` already in sheet order; `floor(amount / n)` each, the first `amount % n` get +1.
  - `resolveSplit(input: SplitInput, amount: number | null, order: readonly string[], allowed: ReadonlySet<string>): { ok: true; shares: Share[] } | { ok: false; error: string }` — any id not in `allowed` → `outside`; `amount === null` → `[]`; equal → `splitEqually` over the chosen ids sorted by their index in `order`; exact → the given shares without 0 parts, sorted by `order`.
  - `isBalanced(amount: number | null, shares: readonly Share[]): boolean` — `amount !== null` and the sum equals it.
  - `sameSplit(a: { method: SplitMethod; shares: readonly Share[] }, b: same): boolean` — equal: same method and same set of ids (amounts ignored, so a pure amount change logs only "số tiền"); exact: same method and same id → amount pairs.
- Produces (`types.ts`): `Expense` gains `myShare: number | null; shareCount: number; balanced: boolean`; `ExpenseDetail` gains `split: { method: SplitMethod; shares: { participantId: string; name: string; isOwner: boolean; removed: boolean; amount: number }[] }` (the spec's response shape); `Participant.paidCount` is renamed `expenseCount` (Task 4 does the rename; keep `paidCount` until then).

- [ ] **Step 1: Write the failing tests:**

```ts
it("leftover goes to the first in sheet order", () => {
  expect(splitEqually(100000, ["o", "a", "h"]).map((s) => s.amount)).toEqual([33334, 33333, 33333]);
  expect(splitEqually(2, ["o", "a", "h"]).map((s) => s.amount)).toEqual([1, 1, 0]);
  const r = resolveSplit({ method: "equal", participants: ["h", "o"] }, 101, ["o", "a", "h"], new Set(["o", "a", "h"]));
  expect(r).toEqual({ ok: true, shares: [{ participantId: "o", amount: 51 }, { participantId: "h", amount: 50 }] });
});
it("parseSplit refuses bad shapes", () => {
  expect(parseSplit({ method: "equal", participants: [] })).toEqual({ ok: false, error: "Chọn ít nhất một người." });
  for (const bad of [
    { method: "equal", participants: ["a", "a"] },
    { method: "exact", shares: [{ participantId: "a", amount: -1 }] },
    { method: "exact", shares: [{ participantId: "a", amount: 1.5 }] },
    { method: "exact", shares: [{ participantId: "a", amount: "5" }] },
    { method: "thirds", participants: ["a"] },
    "equal",
  ]) expect(parseSplit(bad).ok).toBe(false);
  expect(parseSplit(undefined)).toEqual({ ok: true, value: null });
});
it("resolveSplit refuses people outside the allowed set", () => {
  expect(resolveSplit({ method: "equal", participants: ["x"] }, 10, ["o"], new Set(["o"]))).toEqual({ ok: false, error: "Chọn người trong sổ." });
});
it("exact drops zero parts and checks balance", () => {
  const r = resolveSplit({ method: "exact", shares: [{ participantId: "a", amount: 0 }, { participantId: "o", amount: 90 }] }, 100, ["o", "a"], new Set(["o", "a"]));
  expect(r).toEqual({ ok: true, shares: [{ participantId: "o", amount: 90 }] });
  expect(isBalanced(100, [{ participantId: "o", amount: 90 }])).toBe(false);
  expect(isBalanced(null, [])).toBe(false);
});
it("sameSplit ignores re-divided equal amounts", () => {
  const a = { method: "equal" as const, shares: [{ participantId: "o", amount: 50 }, { participantId: "a", amount: 50 }] };
  expect(sameSplit(a, { method: "equal", shares: [{ participantId: "o", amount: 60 }, { participantId: "a", amount: 60 }] })).toBe(true);
  expect(sameSplit(a, { method: "exact", shares: a.shares })).toBe(false);
});
```

- [ ] **Step 2: Run** `npm run test -w server -- test/splits-rules.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement `splits.ts`**, the `FIELD_LABELS` entry and the type additions (fill the new `Expense` fields with placeholders in `toExpense` only if typecheck needs it; Task 3 makes them real).
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): split rules with the leftover rule`.

### Task 3: Splits on the expense API

**Files:**
- Modify: `server/src/routes/expenses.ts`
- Test: `server/test/splits.test.ts` (new; set up a shared sheet through `POST /api/sheets` with `participants: ["An", "Huy"]`)

**Interfaces:**
- Consumes: Task 2 (`parseSplit`, `resolveSplit`, `isBalanced`, `sameSplit`, `splitEqually`, `SPLIT_MESSAGES`).
- Produces:
  - `loadSplitContext(db, sheetId, expenseId: string | null): Promise<{ order: string[]; active: Set<string>; current: { method: SplitMethod; shares: Share[] } | null; ownerId: string; shared: boolean }>` — `order` = all participants of the sheet in sheet order; `allowed` for a request = `active` ∪ ids in `current.shares`.
  - Every expense response row is read with `SHARE_COLUMNS`, an SQL fragment selecting `my_share` (owner participant's share amount, NULL when none), `share_count`, `share_sum`; `toExpense` maps `myShare` (`0` when the expense has an amount but no owner share, `null` without an amount), `shareCount`, `balanced = amount !== null && share_sum = amount`.
- Behaviour to implement (spec "Data model and API"):
  - Private sheet (`shared` false): ignore any `split`; shares are `[owner: amount]`, method `equal`.
  - Create: `split` missing → equal over all active participants. PATCH: `split` missing → equal over the stored people (all active when none are stored), exact kept as is.
  - Target Ready (create with `status: "ready"`, PATCH on a Ready expense or with `status: "ready"`, `POST /expenses/:id/status` to `ready`) and not balanced → `400 {"errors":{"split":"Các phần phải bằng tổng."}}`, nothing written.
  - Writes in the same `db.batch`: `UPDATE expenses SET split_method`, `DELETE FROM expense_shares WHERE expense_id = ?`, one `INSERT` per share. `changedFields` plus `"split"` when `!sameSplit(before, after)`.
  - `GET /expenses/:id` adds `split: { method, shares }` (name, `isOwner`, `removed` from `participants`), shares in sheet order.

- [ ] **Step 1: Write the failing tests** in `server/test/splits.test.ts`:
  - `new shared expense splits equally by default` — POST draft `{ amount: 100000, item: "Vé" }` → detail `split.shares` amounts `[33334, 33333, 33333]`, `myShare` 33334, `shareCount` 3, `balanced` true.
  - `ready needs a balanced split` — POST ready with `{ method: "exact", shares: [owner 40000, An 30000] }` on 100000 → `400 split`, `COUNT(*) FROM expenses` 0; POST draft with it → 201, `balanced` false; `POST /status {to:"ready"}` → `400 split`; PATCH with `split` owner 70000 + An 30000 and `status: "ready"` → 200, status `ready`, history `Đã sửa cách chia`.
  - `amount change re-divides equal, unbalances exact` — equal Ready 90000 between owner and An, PATCH `{ amount: 100000 }` → parts 50000/50000; exact Ready 60000/40000, PATCH `{ amount: 120000 }` → `400 split` and row unchanged; same on a Draft → 200, `balanced` false.
  - `split refusals write nothing` — participant from another sheet, a duplicate id, a negative amount: `400 split`, no row changed.
  - `removed people stay only where they were` — expense includes Huy; remove Huy with "keep"; PATCH that expense with a split still naming Huy → 200; POST a new expense naming Huy → `400 {"errors":{"split":"Chọn người trong sổ."}}`.
  - `private sheet ignores split` — on a sheet without people, POST with an exact split naming a random id → 201, one share (owner, whole amount).
  - `other users get 404` — a second user PATCHes with a split → 404.
- [ ] **Step 2: Run** `npm run test -w server -- test/splits.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** in `expenses.ts` as described.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS (old expense tests unchanged).
- [ ] **Step 5: Commit** `feat(server): store and check expense splits`.

### Task 4: Your part in totals; participants and shares

**Files:**
- Modify: `server/src/routes/sheets.ts` (`monthSummary` only; `readyTotals` stays whole), `server/src/routes/stats.ts`, `server/src/routes/participants.ts`, `server/src/shared/types.ts` (`paidCount` → `expenseCount`), `client/src/pages/People.tsx` and any other `paidCount` reader
- Test: `server/test/stats.test.ts`, `server/test/sheets.test.ts`, `server/test/participants.test.ts`

**Interfaces:**
- Consumes: Task 1 tables, Task 3 writes.
- Produces:
  - Owner-share join used by summary and stats: `JOIN expense_shares my ON my.expense_id = e.id JOIN participants mp ON mp.id = my.participant_id AND mp.user_id IS NOT NULL` with `my.amount > 0`; Ready totals and counts become `SUM(my.amount)` / `COUNT(*)`.
  - Stats drafts: `LEFT JOIN` the same, counting drafts where `e.amount IS NULL OR my.amount > 0`, amount `COALESCE(SUM(my.amount), 0)`.
  - `expenseCount` = expenses the person paid or has a share in (`COUNT(DISTINCT e.id)` over both).
  - `DELETE /participants/:id` without `moveTo`: hard delete only when `expenseCount = 0`, else mark removed. With `moveTo`, in one batch and in this order: history rows (`'edited'`, detail `payer`, `split` or `payer,split` per expense); `UPDATE expenses SET split_method = 'exact'` where both people have a share; add the removed person's amount to the target's share where both have one; delete those shares of the removed person; move the remaining shares (`participant_id = target`); move `paid_by`; set `updated_at`; delete the participant.

- [ ] **Step 1: Write the failing tests:**
  - stats: `shared expenses count your part` — Ready 90000 split owner/An/Huy, Ready 50000 split An/Huy only, Ready 20000 on a private sheet → `total` 50000, category counts skip the An/Huy-only expense; a Draft split An/Huy only is not in `drafts`, a Draft without amount is.
  - sheets: `summary counts your part, sheet totals stay whole` — same data → `/api/summary` total 50000 and count 2; `/api/sheets` shared sheet total 140000.
  - participants: `move merges parts` — owner/An/Huy equal 90000; remove Huy `?moveTo=<An>` → An 60000, owner 30000, `split_method` exact, `balanced` true, history contains "Đã sửa cách chia"; `expenseCount counts shares` — An paid nothing but has a share → `expenseCount` 1 and a plain DELETE marks An removed instead of deleting.
- [ ] **Step 2: Run** `npm test` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the queries, the rename (server and client) and the removal batch.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS; private-sheet stats tests unchanged.
- [ ] **Step 5: Commit** `feat(server): count your part and move shares with participants`.

### Task 5: Client "Chia tiền" step

**Files:**
- Create: `client/src/pages/SplitStep.tsx`
- Modify: `client/src/pages/ExpenseForm.tsx`, `client/src/styles.css`

**Interfaces:**
- Consumes: Task 2 (`splitEqually`, `isBalanced`, `SplitInput`), Task 3 (`ExpenseDetail.split`), `participants.tsx` (`Avatar`, `payerName`).
- Produces: `SplitStep({ amount, item, payerName, people, initial, busy, errors, onBack, onSave }: { amount: number; item: string; payerName: string; people: Participant[]; initial: SplitInput; busy: boolean; errors: FieldErrors; onBack(): void; onSave(split: SplitInput): void })`.
- Behaviour:
  - `FormBody` on a shared sheet gets `const [step, setStep] = useState<1 | 2>(wantSplit ? 2 : 1)` where `wantSplit` comes from `?split=1`. Step 1 shows "‹sheet› · bước 1/2"; buttons "Lưu nháp" (when `canDraft`) and "Tiếp: chia tiền" (runs `check(values, "ready")`, then `setStep(2)`). Private sheets keep the current buttons.
  - `onSave(split)` calls the existing `save("ready")` with `split` added to the body; `400` with `errors.split` stays on step 2 and shows it.
  - `people` for step 2: active participants plus removed ones already in `expense.split.shares`. `initial`: the expense's split for an edit (equal → its ids; exact → its shares), else equal over all active people.
  - Equal and exact as in the spec; switching equal → exact pre-fills `splitEqually`; exact fields accept `parseAmount` input or empty / "0" as 0; "Gán phần còn lại cho tôi" adds the rest to the owner's field; "Lưu cách chia" disabled until balanced (equal: at least one chosen).
- [ ] **Step 1: Build the step** and wire it into `FormBody`.
- [ ] **Step 2: Run** `npm run typecheck && npm run build` — Expected: PASS.
- [ ] **Step 3: Check in the browser** (`npm run dev:server` + `npm run dev:client`, light and dark): new shared expense 100.000 between 3 → 33.334 / 33.333 / 33.333 and the leftover note; exact 40.000 / 30.000 → "30.000 ₫ chưa được chia…", fix button balances it; back to step 1 keeps the values; "Lưu nháp" on step 1 saves a Draft.
- [ ] **Step 4: Commit** `feat(client): split step for shared expenses`.

### Task 6: Client display of shares

**Files:**
- Modify: `client/src/pages/SheetDetail.tsx`, `client/src/pages/ExpenseDetail.tsx`, `client/src/pages/Stats.tsx`, `client/src/pages/People.tsx` (remove page text), `client/src/styles.css`

**Interfaces:**
- Consumes: `Expense.myShare`, `shareCount`, `balanced`, `ExpenseDetail.split`, `historyText` (Task 2 adds the `split` label).
- Behaviour:
  - Shared sheet rows: "‹payer› trả · ‹n› người" and "phần của bạn ‹formatMoney(myShare)›" under the amount; a Draft with `balanced` false: "‹payer› trả · chưa chia đủ" and "chưa tính".
  - Detail on a shared sheet: section "Cách chia" ("Chia đều · ‹n› người" / "Chia theo mục · ‹n› người"), one row per share with amount > 0, owner "Bạn", and "‹x› ₫ chưa được chia." when unbalanced. "Chốt khoản chi" on a Draft that is complete but not balanced navigates to `/expenses/:id/edit?ready=1&split=1`.
  - Stats: note "Sổ chung chỉ tính phần của bạn." beside "Chỉ tính khoản đã chốt.", shown only when the user has a shared sheet (`sheets.some((s) => s.members > 1)`).
  - Remove page: the "Chuyển cho người khác" text from the glossary.
- [ ] **Step 1: Implement** the four screens.
- [ ] **Step 2: Run** `npm run typecheck && npm run build` — Expected: PASS.
- [ ] **Step 3: Check in the browser**, light and dark: rows, detail, unbalanced Draft → "Chốt khoản chi" opens step 2, Home card and Statistics show your part, private sheet screens unchanged.
- [ ] **Step 4: Tick the spec tasks** done so far in `specs/006-splits.md` and commit `feat(client): show shares on rows, detail and statistics`.

### Task 7: Acceptance check

- [ ] **Step 1:** After deploy, walk every acceptance criterion of `specs/006-splits.md` on the deployed site, light and dark; fix the spec first if it turns out wrong.
- [ ] **Step 2:** Tick the remaining spec items, set `Status: done`, commit `docs(specs): tick 006 splitting tasks`.

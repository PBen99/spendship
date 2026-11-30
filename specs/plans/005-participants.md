# 005 Participants Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Name-only participants on a sheet ("Chung" sheets), a payer on every expense, a "Thành viên" page to add and remove people, and the payer shown on rows, detail and history.

**Architecture:** Migration `0003` adds `participants` and `expenses.paid_by`, backfilling one owner participant per existing sheet. Pure rules (name check, duplicate rule, kind label, `paidBy` in expense validation and history) go into `server/src/shared/` and are unit-tested. A new route module `server/src/routes/participants.ts` owns list / add / remove; `sheets.ts` creates participants with a sheet and reports `members`; `expenses.ts` resolves and validates the payer. The client adds a "Thành viên" page and a remove page, a people section on "Sổ mới", an options menu on the sheet, payer chips on the expense form and payer text on rows and detail.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers, D1 (SQLite), vitest with the `node:sqlite` shim, React 19 + Vite.

**Spec:** `specs/005-participants.md` (read it first, with `specs/ui-copy-vi.md` section "Participants (spec 005)"; the plan does not repeat copy or design deviations). Open questions are taken at the spec's defaults: totals keep counting shared expenses in full; the sheet's ⋯ button becomes a menu ("Sửa sổ", "Thành viên").

## Global Constraints

- VND-only and Vietnamese-only: every user-visible string verbatim from `specs/ui-copy-vi.md`; no fixed help text under fields; money only through `formatMoney`.
- No new dependencies. Server code stays Workers-runtime (nothing Node-only in `server/src`).
- Never edit `0001`/`0002`; schema changes live in `server/migrations/0003_participants.sql`. Ids `crypto.randomUUID()`, times epoch ms.
- Owner-only access as in spec 002: a sheet, participant or expense of another user, or a missing one, answers `404 {"error":"not_found"}` for every method (reuse `loadOwnedSheet`, `notFound` from `lib/json.ts`). Every new endpoint sits behind `requireUser`; writes keep the existing `originCheck`.
- Validation errors answer `400 {"errors": {field: message}}` so `fieldErrors()` works unchanged.
- Only Ready expenses count in totals; a shared expense counts in full (no per-person shares in this spec).
- Private sheets, their expenses, totals and statistics behave exactly as before; all existing tests keep passing.
- `npm run typecheck`, `npm test` and `npm run build` pass at the end of every task.

## Review Focus

1. **Name collisions that look different** — " huy ", "HUY" and "Huy" clash with an active "Huy", "Hùng" and "Hung" do not, and a removed "Huy" frees the name (Task 2 test `names clash without regard to case`, Task 3 test `add refuses duplicates and the 21st person`).
2. **Duplicates and limits inside one create request** — `participants: ["An", "an"]`, 20 names (21 with the owner), blank entries: `400` naming the entry, nothing created (Task 3 test `create with people validates the whole list`).
3. **Foreign or stale payers** — a `paidBy` from another sheet, another user, a removed participant or a non-string is `400 paidBy`; PATCH without `paidBy` keeps a removed payer untouched (Task 4 tests `payer must be active in the sheet`, `edit keeps a removed payer`).
4. **Bad move targets** — `moveTo` naming the person being removed, a removed participant or one from another sheet is `400`; removing the owner is `409` (Task 4 test `remove with move validates the target`).
5. **Existing data after the migration** — every pre-existing sheet gets exactly one owner participant and every pre-existing expense is paid by it; a sheet created without people has `members: 1` and "Riêng tư" (Task 1 test `backfills owners and payers`).

---

### Task 1: Migration `0003_participants.sql`

**Files:**
- Create: `server/migrations/0003_participants.sql`
- Modify: `server/test/d1-sqlite.ts` (export `dbUpTo(lastFile: string)` that applies migrations up to and including a file, for the backfill test), `server/test/client.ts` (`insertExpense` sets `paid_by` to the sheet's owner participant)
- Test: `server/test/migrations.test.ts`

**Interfaces:**
- Produces: tables/columns `participants(id TEXT PK, sheet_id TEXT NOT NULL → sheets ON DELETE CASCADE, name TEXT NOT NULL, user_id TEXT NULL → users ON DELETE CASCADE, created_at INTEGER NOT NULL, removed_at INTEGER NULL)`, index `participants_sheet(sheet_id, removed_at)`, `expenses.paid_by TEXT NULL REFERENCES participants(id)`.
- Backfill SQL: `INSERT INTO participants SELECT lower(hex(randomblob(16))), s.id, u.display_name, s.owner_id, s.created_at, NULL FROM sheets s JOIN users u ON u.id = s.owner_id;` then `UPDATE expenses SET paid_by = (SELECT p.id FROM participants p WHERE p.sheet_id = expenses.sheet_id AND p.user_id IS NOT NULL);` (ids need not look like UUIDs; only uniqueness matters).

- [ ] **Step 1: Write the failing test** `backfills owners and payers` in `server/test/migrations.test.ts`: `dbUpTo("0002_sheets.sql")`, insert one user, two sheets, three expenses with raw SQL, then exec `0003_participants.sql` and assert: each sheet has exactly one participant with `user_id` = owner and `name` = the display name, `removed_at` NULL; every expense's `paid_by` is its sheet's owner participant.
- [ ] **Step 2: Run** `npm run test -w server -- test/migrations.test.ts` — Expected: FAIL (file or table missing).
- [ ] **Step 3: Write the migration and `dbUpTo`**; update `insertExpense` in `server/test/client.ts` to look up `SELECT id FROM participants WHERE sheet_id = ? AND user_id IS NOT NULL` and insert it as `paid_by`.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS (old tests unaffected). Then `npm run db:migrate:local -w server` — Expected: `0003_participants.sql ✅`.
- [ ] **Step 5: Commit** `feat(server): participants table and expense payer migration`.

### Task 2: Shared participant and payer rules

**Files:**
- Create: `server/src/shared/participants.ts`
- Modify: `server/src/shared/expense.ts`, `server/src/shared/types.ts`
- Test: `server/test/participants-rules.test.ts`, extend `server/test/expense-rules.test.ts`

**Interfaces:**
- Produces (`participants.ts`):
  - `MAX_PARTICIPANTS = 20`
  - `sameName(a: string, b: string): boolean` — trimmed, `toLowerCase()` equal (diacritics significant).
  - `checkParticipantName(name: string, taken: readonly string[], count: number): string | null` — messages exactly: empty → "Nhập tên thành viên.", > 30 code points → "Tối đa 30 ký tự.", clash → `` `${name.trim()} đã có trong danh sách. Thêm họ hoặc biệt danh để phân biệt.` ``, `count >= MAX_PARTICIPANTS` → "Một sổ có tối đa 20 thành viên." (`count` = active participants incl. owner).
  - `sheetKindLabel(members: number): string` — `members <= 1` → "Riêng tư", else `` `Chung · ${members} thành viên` ``.
  - `PAYER_MESSAGE = "Chọn người trả."`
- Produces (`expense.ts`): `ExpenseFields` gains `paidBy: string | null`; `validateExpenseBody` reads `body.paidBy` (absent/null → null, non-empty string → it, anything else → `errors.paidBy = PAYER_MESSAGE`); `changedFields` pushes `"payer"` when `paidBy` differs; `FIELD_LABELS.payer = "người trả"`.
- Produces (`types.ts`): `Sheet.members: number`; `Expense.paidBy: string | null`; `ExpenseDetail.payer: { name: string; isOwner: boolean } | null` and `ExpenseDetail.sheetMembers: number`; `type Participant = { id: string; name: string; isOwner: boolean; removed: boolean; paidCount: number }`.

- [ ] **Step 1: Write the failing tests:**

```ts
it("names clash without regard to case", () => {
  expect(checkParticipantName(" huy ", ["Huy"], 2)).toBe("huy đã có trong danh sách. Thêm họ hoặc biệt danh để phân biệt.");
  expect(checkParticipantName("HUY", ["Huy"], 2)).not.toBeNull();
  expect(checkParticipantName("Hùng", ["Hung"], 2)).toBeNull();
  expect(checkParticipantName("  ", [], 1)).toBe("Nhập tên thành viên.");
  expect(checkParticipantName("a".repeat(31), [], 1)).toBe("Tối đa 30 ký tự.");
  expect(checkParticipantName("An", [], 20)).toBe("Một sổ có tối đa 20 thành viên.");
});
it("kind label", () => {
  expect(sheetKindLabel(1)).toBe("Riêng tư");
  expect(sheetKindLabel(4)).toBe("Chung · 4 thành viên");
});
// expense-rules.test.ts
it("payer in validation and history", () => {
  const ok = validateExpenseBody({ amount: 1, item: "x", category: "food", spentOn: "2026-11-10", paidBy: "p1" }, "ready");
  expect(ok.ok && ok.value.paidBy).toBe("p1");
  expect(validateExpenseBody({ amount: 1, item: "x", category: "food", spentOn: "2026-11-10", paidBy: 5 }, "ready"))
    .toMatchObject({ ok: false, errors: { paidBy: "Chọn người trả." } });
  expect(changedFields(fields({ paidBy: "a" }), fields({ paidBy: "b" }))).toEqual(["payer"]);
  expect(historyText("edited", "payer")).toBe("Đã sửa người trả");
});
```

(`fields(over)` is a local helper building an `ExpenseFields` with defaults.)
- [ ] **Step 2: Run** `npm run test -w server -- test/participants-rules.test.ts test/expense-rules.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the Produces lists. Update `fieldsOf` in `routes/expenses.ts` and the client's `toFields` only as far as typecheck needs (`paidBy: r.paid_by` / `paidBy: null`); behaviour comes in Tasks 4 and 7.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): participant name rules and expense payer field`.

### Task 3: Server — sheets with people and the participants list/add

**Files:**
- Create: `server/src/routes/participants.ts` (mounted in `server/src/index.ts` with `app.route("/api", participants)` after `expenses`)
- Modify: `server/src/routes/sheets.ts`
- Test: `server/test/participants.test.ts`, extend `server/test/sheets.test.ts`

**Interfaces:**
- Consumes: Task 2 rules and types; `loadOwnedSheet`, `touchSheet`, `notFound`.
- Produces:
  - `sheets.ts`: `export function ownerParticipant(db, sheetId): Promise<string>` (owner participant id); `POST /api/sheets` accepts `participants?: string[]` — validates each with `checkParticipantName(name, earlierAcceptedNames + owner display name, 1 + accepted.length)`; on the first problem answers `400 {"errors":{"participants": message}}` and writes nothing; otherwise one batch inserts the sheet, the owner participant (`user_id` = owner, name = `c.var.user.displayName`) and the names. `members` on every `Sheet` (POST, GET list, GET one, PATCH) via `(SELECT COUNT(*) FROM participants p WHERE p.sheet_id = s.id AND p.removed_at IS NULL)`.
  - `participants.ts`: `participants.use("/sheets/:id/participants", requireUser)` is already covered by `sheets.use("/sheets/*")` — register only `participants.use("/participants/*", requireUser)`.
    - `GET /sheets/:id/participants` → `{ participants: Participant[] }`: active first, owner first, then by `created_at`; `paidCount` = expenses with `paid_by` = id (any status); removed ones included with `removed: true`.
    - `POST /sheets/:id/participants` `{ name }` → `201 { participant }`, `400 {"errors":{"name": message}}` (taken = active names incl. owner display name); bumps `activity_at`.

- [ ] **Step 1: Write the failing tests:** `create with people validates the whole list` (`["An","an"]` → 400 participants message for "an", no sheet row; 20 names → 400 limit; `["An","Huy"]` → 201, `members: 3`, GET participants lists owner + An + Huy), `private sheet has one member` (no `participants` → `members: 1`), `add refuses duplicates and the 21st person` (" huy " after "Huy" → 400; after removing Huy via raw SQL `removed_at` the name is accepted; fill to 20 then 21st → 400), `participants are owner-only` (other user GET/POST → 404, no session → 401).
- [ ] **Step 2: Run** `npm run test -w server -- test/participants.test.ts test/sheets.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): sheets with participants`.

### Task 4: Server — payer on expenses and removing participants

**Files:**
- Modify: `server/src/routes/expenses.ts`, `server/src/routes/participants.ts`
- Test: extend `server/test/expenses.test.ts`, `server/test/participants.test.ts`

**Interfaces:**
- Consumes: `ownerParticipant`, Task 2 fields.
- Produces:
  - `expenses.ts`: `ExpenseRow.paid_by`; `toExpense` adds `paidBy`; `async function resolvePayer(db, sheetId, requested: string | null, fallback: string): Promise<string | null>` — `requested === null` → `fallback`; else the id if it is an active participant of `sheetId`, otherwise `null` (caller answers `400 {"errors":{"paidBy": PAYER_MESSAGE}}`). Create: fallback = owner participant. PATCH: `requested === null` → keep `row.paid_by` (no validation, may be removed); otherwise validate. `updateExpense` writes `paid_by`; `changedFields` now includes payer. `GET /expenses/:id` adds `payer: { name, isOwner }` (join participants) and `sheetMembers` (active participants of its sheet).
  - `participants.ts`: `DELETE /participants/:id[?moveTo=<id>]` — load participant joined to an owned sheet (else 404); owner → `409 {"error":"owner"}`. No `moveTo`: `paidCount === 0` → delete row; else `UPDATE participants SET removed_at = now`. With `moveTo`: target must be active, in the same sheet, not the same id, else `400 {"errors":{"moveTo": PAYER_MESSAGE}}`; one batch: `UPDATE expenses SET paid_by = target, updated_at = now WHERE paid_by = id`, an `edited`/`payer` event per moved expense (`INSERT … SELECT` from expenses), delete the participant, `touchSheet`. All paths bump `activity_at`. Answers `204`.

- [ ] **Step 1: Write the failing tests:** `payer must be active in the sheet` (create with another sheet's participant / removed participant / `paidBy: 5` → 400 `paidBy`; no `paidBy` → owner participant; valid participant → stored and returned), `edit keeps a removed payer` (expense paid by Huy, Huy removed with keep, PATCH item only → 200, `paidBy` unchanged, history "edited" detail `item`; PATCH `paidBy: huy` → 400), `payer change is history` (PATCH `paidBy: an` → event detail contains `payer`), `remove without expenses deletes` (204, row gone), `remove with keep hides` (204, `removed: true`, still payer of old expense), `remove with move validates the target` (moveTo self / removed / other sheet → 400; owner id → 409; valid → expenses moved, each has a `payer` edit event, participant row gone), `other users get 404` (DELETE, PATCH with their ids).
- [ ] **Step 2: Run** the two test files — Expected: FAIL.
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): expense payer and participant removal`.

### Task 5: Client — people on "Sổ mới" and sheet kind on lists

**Files:**
- Create: `client/src/participants.tsx` (UI pieces shared by Tasks 5–7)
- Modify: `client/src/pages/SheetForm.tsx`, `client/src/components.tsx` (`SheetRow` uses `sheetKindLabel(sheet.members)`), `client/src/styles.css`

**Interfaces:**
- Produces (`participants.tsx`):
  - `Avatar({ name, index, size? })` — initials via `initials()` from components.tsx, background from a fixed palette by `index` (design: `#5b5bd6` owner, then `#0f7b6c`, `#b2472f`, `#8a3fa0`).
  - `AvatarStack({ names, href, label })` — overlapping avatars linking to `href`, `aria-label` = label ("Thành viên").
  - `NameAdder({ id, label, placeholder, taken, count, onAdd(name) })` — `Field` + "Thêm" button; Enter in the field adds; runs `checkParticipantName` and shows its message as the field error; clears on success.
- [ ] **Step 1:** "Sổ mới" (create mode only) renders "Ai tham gia?", the count "‹N› thành viên", the intro, the owner row "Bạn" (no remove), each added name with a remove button (`aria-label` "Xóa ‹tên›"), and `NameAdder`; "Tạo sổ" sends `participants`. A `participants` field error from the API shows under the adder. Edit mode is unchanged.
- [ ] **Step 2:** `SheetRow` sub-line = `sheetKindLabel(sheet.members)`.
- [ ] **Step 3: Verify** `npm run typecheck && npm run build`; on `wrangler dev`, create a sheet with "An", "huy", "Huy" (third refused with the message), land on the sheet, see "Chung · 3 thành viên" on Home and the sheets list; a sheet without people shows "Riêng tư". Light and dark, 375 px.
- [ ] **Step 4: Commit** `feat(client): add people when creating a sheet`.

### Task 6: Client — sheet menu, members page and removal

**Files:**
- Create: `client/src/pages/People.tsx` (`People`, `RemovePerson`)
- Modify: `client/src/pages/SheetDetail.tsx`, `client/src/App.tsx` (routes `/sheets/:id/people`, `/sheets/:id/people/:pid/remove`), `client/src/styles.css`

**Interfaces:**
- Consumes: Task 3/4 endpoints, `Participant`, `participants.tsx`, `useDismiss`, `ConfirmDialog`, `LoadFailed`, `NotFound`.
- Produces: `payerName(p: Participant | undefined): string` in `participants.tsx` ("Bạn" for the owner, the name otherwise, "" if unknown) — used by Tasks 6 and 7.
- [ ] **Step 1: Sheet page.** The ⋯ button (`aria-label` "Tùy chọn sổ") opens a menu with "Sửa sổ" (`/sheets/:id/edit`) and "Thành viên" (`/sheets/:id/people`). When `sheet.members > 1`: fetch `/api/sheets/:id/participants`, show `AvatarStack` under the title linking to the members page, and prefix each row's sub-line with `` `${payerName(p)} trả` `` (`"An trả · Ăn uống"`, Draft `"An trả · chưa tính"`).
- [ ] **Step 2: Members page.** Title "Thành viên", back to the sheet, sub-line "‹sheet› · ‹N› thành viên", `NameAdder` ("Thêm thành viên theo tên", placeholder "Tên") posting to the API (API field errors shown the same way), owner row (user's display name + " (bạn)", username, badge "Chủ sổ"), then active participants (avatar, name, "Chỉ có tên" badge, "Trong ‹n› khoản chi" / "Chưa có trong khoản chi nào", "Xóa"). "Xóa" on `paidCount === 0` opens `ConfirmDialog` (texts from the glossary) and DELETEs; otherwise navigates to the remove page.
- [ ] **Step 3: Remove page.** Title "Xóa ‹tên›?", sub-line "Đã trả ‹n› khoản chi", two radio cards (keep default, move), "Chuyển cho" `<select>` of the other active participants (owner as "‹first name› (bạn)"), buttons "Hủy" and "Xóa ‹tên›" / "Chuyển cho ‹tên› và xóa"; DELETE with or without `moveTo`, then back to the members page.
- [ ] **Step 4: Verify** typecheck/build; on `wrangler dev`: menu opens and closes (outside click, Escape); add/remove flows each way; removing the last participant turns the sheet "Riêng tư"; another user's sheet id in `/sheets/:id/people` shows "Không tìm thấy". Light and dark, 375 px.
- [ ] **Step 5: Commit** `feat(client): members page and removing participants`.

### Task 7: Client — payer on the expense form and detail

**Files:**
- Modify: `client/src/pages/ExpenseForm.tsx`, `client/src/pages/ExpenseDetail.tsx`, `client/src/styles.css`

**Interfaces:**
- Consumes: `Participant`, `payerName`, `Avatar`, `Expense.paidBy`, `ExpenseDetail.payer`.
- [ ] **Step 1: Form.** When the chosen sheet has `members > 1`, fetch its participants and render "Người trả" (`role="group"`, `aria-label` "Người trả") with one `aria-pressed` chip per active participant (avatar + `payerName`), default the owner on create and `expense.paidBy` on edit (a removed payer stays selected and shown, but is not offered to others). Title "Khoản chi chung mới" for a new expense on a shared sheet. `paidBy` goes into the body; a `paidBy` API error shows under the chips. Switching the sheet picker to another sheet resets the payer to that sheet's owner.
- [ ] **Step 2: Detail.** When `sheetMembers > 1` or the payer is not the owner, show a "Người trả" row (`"Bạn"` for the owner, else the name) after "Danh mục"; History renders "Đã sửa người trả" through `historyText`.
- [ ] **Step 3: Verify** typecheck/build; on `wrangler dev`: add a shared expense paid by An → row "An trả · …", detail "Người trả An"; edit to Bạn → history line; a private sheet's form shows no payer chips and saves as before. Light and dark, 375 px.
- [ ] **Step 4: Commit** `feat(client): choose who paid a shared expense`.

### Task 8: Spec bookkeeping

**Files:** Modify `specs/005-participants.md`.
- [ ] **Step 1:** Tick the tasks whose acceptance criteria hold (all but the deployed-site check), set `Status: in progress`, and resolve the two open questions as implemented (defaults).
- [ ] **Step 2:** `npm run typecheck && npm test && npm run build` — Expected: pass.
- [ ] **Step 3: Commit** `docs(specs): tick 005 participants tasks`.

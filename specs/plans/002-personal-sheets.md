# 002 Personal Sheets & Expenses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Private sheets with expenses (Draft / Ready / Void), month totals per currency, and the Home, Sheets, Sheet, Expense form and Expense detail screens.

**Architecture:** Pure rules (money, categories, status, dates, API types) live in `server/src/shared/`, import nothing Workers- or DOM-specific, are unit-tested by the server's vitest, and are imported by the client through a `@shared` alias. The Hono app gets a `requireUser` middleware plus two route modules (`sheets.ts`, `expenses.ts`) over a new D1 migration. The client keeps its own tiny router (extended with `:param` patterns) and adds one page file per screen.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers, D1 (SQLite), vitest with the `node:sqlite` shim, React 19 + Vite 8.

**Spec:** `specs/002-personal-sheets.md` (read it first; the plan does not repeat its copy or design deviations).

## Global Constraints

- No new runtime dependencies on either side; server code must run on Workers (no Node-only APIs outside `server/test/`).
- Never edit `server/migrations/0001_accounts.sql`; new schema goes in `0002_sheets.sql`. Times are epoch ms, ids `crypto.randomUUID()`.
- Every write passes the existing `originCheck`; every new endpoint requires a session (`401 {"error":"unauthenticated"}` otherwise).
- A sheet or expense of another user, or a missing one, answers `404 {"error":"not_found"}` for every method.
- Validation errors answer `400 {"errors": {field: message}}`, matching spec 001, so the client's `fieldErrors()` works unchanged. Illegal status changes answer `409 {"error":"invalid_transition"}`.
- Amounts travel and are stored as integer minor units; only `server/src/shared/money.ts` converts to and from text.
- Only Ready expenses enter any total. Totals are `Partial<Record<Currency, number>>` and are never converted.
- UI copy is exactly the spec's / design's; no fixed help text under fields; no phone status bar; hidden elements per the spec's "Design deviations".
- `npm run typecheck`, `npm test` and `npm run build` must pass at the end of every task.

## Review Focus

1. **Ambiguous amount text** — `1,234` in EUR is one thousand two hundred thirty-four, `36,5` is 36.50, `1.234,56` is 1234.56; a person typing in either convention gets the right number (Task 1 test `parses both decimal conventions`).
2. **Month edges** — an expense on the 31st or the 1st lands in its own month, and stepping back from January reaches December of the previous year (Task 2 test `month arithmetic crosses years`, Task 3 test `month totals use spent_on boundaries`).
3. **Badly typed API bodies** — `amount: "100"`, `amount: 36.5`, `category: "pizza"`, `spentOn: "2026-02-30"` are `400` with field errors, never a `500` or a stored row (Task 4 test `rejects malformed bodies`).
4. **Repeated or stale status requests** — asking for the status the expense already has, or a move the table forbids, is `409` and adds no history line (Task 4 test `same-status request is refused`).
5. **Changing currencies** — changing a sheet's currency leaves existing expenses and their totals untouched; changing an expense's currency moves its amount to the other currency's total (Task 3 test `sheet currency change keeps expenses`, Task 4 test `currency edit moves the total`).

---

### Task 1: Shared money module and `@shared` alias

**Files:**
- Create: `server/src/shared/money.ts`
- Test: `server/test/money.test.ts`
- Modify: `client/vite.config.ts` (alias `@shared` → `../server/src/shared`), `client/tsconfig.json` (`"baseUrl": "."`, `"paths": { "@shared/*": ["../server/src/shared/*"] }`)

**Interfaces:**
- Produces:
  - `CURRENCY_CODES: readonly ["VND", "EUR", "USD"]`, `type Currency`, `DECIMALS: Record<Currency, 0 | 2>`, `isCurrency(v: unknown): v is Currency`
  - `MAX_MINOR = 999_999_999_999`
  - `parseAmount(text: string, currency: Currency): { ok: true; minor: number } | { ok: false; error: string }`
  - `formatAmount(minor: number, currency: Currency): string` ("4,280,000", "36.50") and `formatMoney(minor, currency)` ("VND 4,280,000")
  - `type Totals = Partial<Record<Currency, number>>`, `type Counts = Partial<Record<Currency, number>>`
  - `sumReady(rows: { status: string; amount: number | null; currency: Currency }[]): Totals`
  - `headlineCurrency(counts: Counts): Currency | null` (most expenses, ties by `CURRENCY_CODES` order)
  - `otherCurrencies(totals: Totals, main: Currency): { currency: Currency; minor: number }[]` (non-zero, list order)
  - `otherCurrenciesLine(others): string` ("" / "+ EUR 36.50 in another currency" / "+ EUR 36.50, USD 12.00 in other currencies")
  - `percentChange(current: number, previous: number): string` ("—" when previous is 0, "−8%" with U+2212, "+12%", "0%"; rounded to whole percent)

- [ ] **Step 1: Write the failing tests** in `server/test/money.test.ts`:

```ts
it("parses both decimal conventions", () => {
  expect(parseAmount("36.5", "EUR")).toEqual({ ok: true, minor: 3650 });
  expect(parseAmount("36,5", "EUR")).toEqual({ ok: true, minor: 3650 });
  expect(parseAmount("1,234", "EUR")).toEqual({ ok: true, minor: 123400 });
  expect(parseAmount("1.234,56", "EUR")).toEqual({ ok: true, minor: 123456 });
  expect(parseAmount("1,234.56", "USD")).toEqual({ ok: true, minor: 123456 });
  expect(parseAmount(" 4.280.000 ", "VND")).toEqual({ ok: true, minor: 4280000 });
});
it("refuses bad amounts", () => {
  expect(parseAmount("1.5", "VND")).toEqual({ ok: false, error: "VND has no decimals." });
  expect(parseAmount("0", "EUR")).toEqual({ ok: false, error: "Enter an amount above 0." });
  expect(parseAmount("", "VND")).toEqual({ ok: false, error: "Enter an amount above 0." });
  expect(parseAmount("1.234", "USD")).toEqual({ ok: true, minor: 123400 }); // 3 digits = grouping
  expect(parseAmount("1.2.3", "USD").ok).toBe(false);
  expect(parseAmount("abc", "USD").ok).toBe(false);
  expect(parseAmount("10000000000000", "VND")).toEqual({ ok: false, error: "Amount is too large." });
});
it("formats", () => {
  expect(formatMoney(4280000, "VND")).toBe("VND 4,280,000");
  expect(formatMoney(3650, "EUR")).toBe("EUR 36.50");
  expect(formatAmount(5, "USD")).toBe("0.05");
});
it("sums only ready, per currency", () => {
  expect(sumReady([
    { status: "ready", amount: 100, currency: "VND" },
    { status: "draft", amount: 50, currency: "VND" },
    { status: "void", amount: 70, currency: "EUR" },
    { status: "ready", amount: 3650, currency: "EUR" },
  ])).toEqual({ VND: 100, EUR: 3650 });
});
it("picks the headline and the rest", () => {
  expect(headlineCurrency({ EUR: 2, VND: 2 })).toBe("VND");
  expect(headlineCurrency({})).toBeNull();
  expect(otherCurrenciesLine(otherCurrencies({ VND: 1, EUR: 3650 }, "VND"))).toBe("+ EUR 36.50 in another currency");
  expect(otherCurrenciesLine(otherCurrencies({ VND: 1, EUR: 3650, USD: 1200 }, "VND")))
    .toBe("+ EUR 36.50, USD 12.00 in other currencies");
  expect(percentChange(92, 100)).toBe("−8%");
  expect(percentChange(5, 0)).toBe("—");
});
```

- [ ] **Step 2: Run** `npm run test -w server -- test/money.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `server/src/shared/money.ts`.** Parsing rule: strip spaces; allow only digits, `.` and `,`; a single separator followed by exactly 1–2 trailing digits is the decimal mark (error "VND has no decimals." for VND); every other separator must be followed by exactly 3 digits (grouping), else "Enter a valid amount."; zero/empty → "Enter an amount above 0."; above `MAX_MINOR` → "Amount is too large.". Format with integer math (no `toFixed` on floats) and `,` grouping.
- [ ] **Step 4: Run** `npm run test -w server -- test/money.test.ts` — Expected: PASS.
- [ ] **Step 5: Wire the alias**, add `import { formatMoney } from "@shared/money";` to nothing yet but confirm with `npm run typecheck && npm run build` — Expected: both pass (import it temporarily in `client/src/pages/Home.tsx` to prove the alias resolves, then keep or remove).
- [ ] **Step 6: Commit** `feat(shared): money module with minor units and per-currency totals`.

### Task 2: Shared expense rules, dates and API types

**Files:**
- Create: `server/src/shared/expense.ts`, `server/src/shared/dates.ts`, `server/src/shared/types.ts`
- Test: `server/test/expense-rules.test.ts`

**Interfaces:**
- Consumes: `Currency`, `isCurrency`, `MAX_MINOR`, `Totals`, `Counts` from Task 1.
- Produces (`expense.ts`):
  - `CATEGORY_KEYS = ["food","groceries","transport","home","stay","fun","shopping","health","other"] as const`, `type Category`, `CATEGORY_LABELS: Record<Category, string>` ("Food" … "Other"), `isCategory(v): v is Category`
  - `type Status = "draft" | "ready" | "void"`, `TRANSITIONS: Record<Status, readonly Status[]>` (draft→ready,void; ready→draft,void; void→draft,ready)
  - `type ExpenseFields = { amount: number | null; currency: Currency; item: string | null; category: Category | null; spentOn: string; note: string | null }`
  - `missingForReady(f: ExpenseFields): ("amount" | "item" | "category")[]`
  - `READY_MESSAGES = { amount: "Enter an amount above 0.", item: 'Add a short name, for example "Lunch".', category: "Pick a category so it shows up in statistics." }`
  - `validateExpenseBody(body: Record<string, unknown>, target: Status): { ok: true; value: ExpenseFields } | { ok: false; errors: Record<string, string> }` — body uses `amount` (integer minor or null), `currency`, `item`, `category`, `spentOn`, `note`; trims strings, empty → null; item > 80 → "Use at most 80 characters."; note > 500 → "Use at most 500 characters."; bad date → `spentOn`: "Enter a valid date."; bad currency → "Pick a currency."; non-integer / ≤0 / > MAX amount → `amount`: "Enter an amount above 0."; unknown category → `category`: READY_MESSAGES.category; `target === "ready"` adds the missing-field messages; `target === "draft"` with neither amount nor item → `form`: "Add an amount or an item to save a draft."
  - `checkSheetName(name: string): string | null` ("Enter a name." / "Use at most 50 characters.", counted in code points)
  - `changedFields(before: ExpenseFields, after: ExpenseFields): string[]` in order `amount, currency, item, date, category, note`
  - `type EventKind = "created_draft" | "created_ready" | "edited" | "marked_ready" | "back_to_draft" | "voided" | "restored_draft" | "restored_ready"`, `transitionKind(from: Status, to: Status): EventKind`
  - `historyText(kind: EventKind, detail: string | null): string` ("Created as draft", "Edited amount, category", "Marked as ready", "Moved back to draft", "Voided", "Restored as draft", "Restored as ready"; `detail` is the comma-joined field list)
- Produces (`dates.ts`): `isDate(s: unknown): s is string` (real calendar date, 2000-01-01..2100-12-31), `isMonth(s: unknown): s is string` (`YYYY-MM`), `monthStart(m): string`, `nextMonth(m): string`, `prevMonth(m): string`, `monthOf(date: string): string`, `localToday(now?: Date): string`, `monthName(m): string` ("November"), `dayLabel(date: string, today: string): string` ("Today · 4 Nov", "Mon · 3 Nov", other year "Mon · 3 Nov 2025"), `longDate(date): string` ("Mon, 3 Nov 2026"), `eventTime(ms: number, now?: Date): string` ("Today · 9:41", "3 Nov · 18:20"). All computed with UTC date parts of `YYYY-MM-DD` strings except `localToday`/`eventTime`, which use local time.
- Produces (`types.ts`): `Sheet = { id; name; currency: Currency; activityAt: number; totals: Totals }`, `Expense = { id; sheetId; status: Status; amount: number | null; currency: Currency; item: string | null; category: Category | null; spentOn: string; note: string | null; createdAt: number; updatedAt: number }`, `ExpenseEvent = { kind: EventKind; detail: string | null; at: number }`, `ExpenseDetail = Expense & { sheetName: string; history: ExpenseEvent[] }`, `MonthSummary = { totals: Totals; counts: Counts }`, `Summary = { month: MonthSummary; previous: MonthSummary }`.

- [ ] **Step 1: Write the failing tests**, including:

```ts
it("month arithmetic crosses years", () => {
  expect(prevMonth("2026-01")).toBe("2025-12");
  expect(nextMonth("2026-12")).toBe("2027-01");
  expect(isDate("2026-02-30")).toBe(false);
  expect(isDate("2028-02-29")).toBe(true);
  expect(dayLabel("2026-11-04", "2026-11-04")).toBe("Today · 4 Nov");
  expect(dayLabel("2026-11-03", "2026-11-04")).toBe("Mon · 3 Nov");
});
it("validates a ready expense", () => {
  const r = validateExpenseBody({ currency: "VND", spentOn: "2026-11-29" }, "ready");
  expect(r).toEqual({ ok: false, errors: {
    amount: "Enter an amount above 0.", item: 'Add a short name, for example "Lunch".',
    category: "Pick a category so it shows up in statistics." } });
});
it("lets a draft miss fields but not everything", () => {
  expect(validateExpenseBody({ currency: "VND", spentOn: "2026-11-29", item: "Taxi" }, "draft").ok).toBe(true);
  expect(validateExpenseBody({ currency: "VND", spentOn: "2026-11-29" }, "draft"))
    .toEqual({ ok: false, errors: { form: "Add an amount or an item to save a draft." } });
});
it("rejects wrong types", () => {
  for (const amount of ["100", 36.5, -1, 1e13]) {
    expect(validateExpenseBody({ amount, currency: "EUR", spentOn: "2026-11-29", item: "x", category: "food" }, "ready").ok).toBe(false);
  }
});
it("knows the transitions and history text", () => {
  expect(TRANSITIONS.void).toEqual(["draft", "ready"]);
  expect(transitionKind("void", "ready")).toBe("restored_ready");
  expect(historyText("edited", "amount,category")).toBe("Edited amount, category");
});
```

- [ ] **Step 2: Run** `npm run test -w server -- test/expense-rules.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the three files with the signatures above.
- [ ] **Step 4: Run** the test file — Expected: PASS; `npm run typecheck` passes.
- [ ] **Step 5: Commit** `feat(shared): expense status, categories, dates and API types`.

### Task 3: Migration, `requireUser` and the sheets API

**Files:**
- Create: `server/migrations/0002_sheets.sql`, `server/src/middleware/require-user.ts`, `server/src/routes/sheets.ts`
- Modify: `server/src/env.ts` (`AppEnv = { Bindings: Bindings; Variables: { user: UserRow } }`), `server/src/index.ts` (mount `sheets` at `/api`), `server/src/routes/auth.ts` (move `readJson` to `server/src/lib/json.ts` and import it from both), `server/test/client.ts`
- Test: `server/test/sheets.test.ts`

**Interfaces:**
- Consumes: `checkSheetName`, `isCurrency`, `isMonth`, `monthStart`, `nextMonth` (Tasks 1–2); `getSessionUser` (spec 001).
- Produces:
  - Tables exactly as in the spec's "Data model and API", with `REFERENCES … ON DELETE CASCADE`, `CHECK (status IN ('draft','ready','void'))`, `CHECK (amount IS NULL OR amount > 0)`, indexes `sheets_owner_activity(owner_id, activity_at)`, `expenses_sheet_day(sheet_id, spent_on)`, `expense_events_expense(expense_id, at)`.
  - `requireUser`: Hono middleware; sets `c.var.user` or answers 401.
  - `loadOwnedSheet(c: AppContext, id: string): Promise<SheetRow | null>` exported from `sheets.ts` for Task 4.
  - `touchSheet(db: D1Database, sheetId: string, now: number): D1PreparedStatement` (sets `activity_at`) for Task 4's batches.
  - `readyTotals(db, where SQL fragment + binds)` helper is internal; endpoints: `GET /api/sheets?month=` → `{ sheets: Sheet[] }` (activity desc), `POST /api/sheets` `{ name, currency }` → `201 { sheet }`, `GET /api/sheets/:id?month=` → `{ sheet }`, `PATCH /api/sheets/:id` `{ name?, currency? }` → `{ sheet }`. Missing/invalid `month` → `400 {"error":"bad_month"}`. Totals come from `SELECT currency, SUM(amount) … WHERE status='ready' AND spent_on >= monthStart(m) AND spent_on < monthStart(nextMonth(m)) GROUP BY currency`.
  - Test helpers in `server/test/client.ts`: `makeClient(extraEnv = {}, origin = ORIGIN, db = freshDb())` (lets two clients share one database) and `signedIn(username = "linh.tran", db?): Promise<Client>` (signs up `validSignup` with that username and no email).

- [ ] **Step 1: Write the failing tests** in `server/test/sheets.test.ts`: `creates and lists a sheet` (201, then list contains it with `totals: {}`); `validates name and currency` (`{ name: "" }` → 400 `errors.name` "Enter a name.", 51 chars → "Use at most 50 characters.", `currency: "GBP"` → `errors.currency` "Pick a currency."); `requires a session` (401 without cookie); `other users get 404` (second client on the same db: GET and PATCH answer 404); `orders by activity` (newer sheet first; PATCH of the older one brings it to the top); `month totals use spent_on boundaries` (insert ready rows directly via `client.sqlite` on `2026-10-31`, `2026-11-01`, `2026-11-30`, `2026-12-01` plus one draft; `?month=2026-11` totals equal the two November ready amounts only); `sheet currency change keeps expenses` (PATCH currency EUR; the VND total stays `{ VND: … }`).
- [ ] **Step 2: Run** `npm run test -w server -- test/sheets.test.ts` — Expected: FAIL.
- [ ] **Step 3: Write the migration** and apply it locally: `npm run db:migrate:local -w server` — Expected: "0002_sheets.sql" applied.
- [ ] **Step 4: Implement** `requireUser`, `lib/json.ts`, `routes/sheets.ts`, the env type change and the mount.
- [ ] **Step 5: Run** `npm test && npm run typecheck` — Expected: all pass, including the existing auth and google tests.
- [ ] **Step 6: Commit** `feat(server): sheets table and API with month totals`.

### Task 4: Expenses API with status rules and history

**Files:**
- Create: `server/src/routes/expenses.ts`
- Modify: `server/src/index.ts` (mount at `/api`)
- Test: `server/test/expenses.test.ts`

**Interfaces:**
- Consumes: `loadOwnedSheet`, `touchSheet`, `requireUser`, `readJson` (Task 3); `validateExpenseBody`, `missingForReady`, `TRANSITIONS`, `transitionKind`, `changedFields`, `isMonth` (Task 2).
- Produces:
  - `GET /api/sheets/:id/expenses?month=` → `{ expenses: Expense[] }` ordered `spent_on DESC, created_at DESC`, all statuses.
  - `POST /api/sheets/:id/expenses` body `ExpenseFields` (currency defaults to the sheet's) + `status: "draft" | "ready"` → `201 { expense }`; history `created_draft` / `created_ready`.
  - `GET /api/expenses/:id` → `{ expense: ExpenseDetail }` (history newest first).
  - `PATCH /api/expenses/:id` body `ExpenseFields` + optional `status: "ready"`: validated against the target status (`ready` if the expense is Ready or `status: "ready"` is sent, else `draft`). A Void expense without `status: "ready"` → 409 `invalid_transition`. Writes an `edited` event (detail = `changedFields(...).join(",")`, skipped when nothing changed), then a `marked_ready` / `restored_ready` event if the status changed → `{ expense }`.
  - `POST /api/expenses/:id/status` `{ to }`: `to` not in `TRANSITIONS[current]` → 409; `to === "ready"` with `missingForReady` non-empty → `400 { errors }` with `READY_MESSAGES`; otherwise one event of `transitionKind(from, to)` → `{ expense }`.
  - Every write runs in one `DB.batch([...])` together with `touchSheet`.

- [ ] **Step 1: Write the failing tests**: `creates ready and draft` (amounts stored as given minor units; history lines); `rejects malformed bodies` (`amount: "100"`, `36.5`, `category: "pizza"`, `spentOn: "2026-02-30"`, unknown sheet id → 400 / 404, and `SELECT COUNT(*) FROM expenses` stays 0); `walks the status table` (one `it.each` over all six allowed moves plus the three forbidden ones draft→draft, ready→ready, void→void returning 409); `same-status request is refused` (409 and the history length is unchanged); `incomplete cannot become ready` (draft with only an item: status `to: "ready"` → 400 with `amount` and `category` errors; PATCH with the missing fields and `status: "ready"` → Ready with history "Edited amount, category" then "Marked as ready"); `void is not editable` (PATCH without status → 409; with all fields and `status: "ready"` → Ready, history `restored_ready`); `ready edit must stay complete` (PATCH a Ready expense with `item: ""` → 400); `currency edit moves the total` (`GET /api/sheets?month=` totals move from VND to EUR); `other users get 404` on every expense endpoint; `month filter` on the list endpoint.
- [ ] **Step 2: Run** `npm run test -w server -- test/expenses.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `routes/expenses.ts`. Ownership of an expense is checked by joining `sheets.owner_id = c.var.user.id`.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): expenses API with draft, ready, void and history`.

### Task 5: Month summary endpoint

**Files:**
- Modify: `server/src/routes/sheets.ts` (add `GET /api/summary?month=`)
- Test: `server/test/sheets.test.ts` (new `describe("summary")`)

**Interfaces:**
- Produces: `GET /api/summary?month=YYYY-MM` → `Summary` (`{ month: { totals, counts }, previous: { totals, counts } }`, Ready only, across all of the user's sheets).

- [ ] **Step 1: Write the failing tests**: `summary counts ready only across sheets` (two sheets, ready VND + ready EUR + draft + void → `month.totals` `{ VND, EUR }`, `counts` `{ VND: 1, EUR: 1 }`); `summary includes the previous month` (an October ready row appears in `previous` for `month=2026-11`); `summary ignores other users`; `bad month is 400`.
- [ ] **Step 2: Run** — Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): month summary across sheets`.

### Task 6: Client shell — routes with params, data hook, navigation, sheet form and sheets list

**Files:**
- Modify: `client/src/router.tsx` (add `matchRoute`), `client/src/App.tsx`, `client/src/api.ts`, `client/src/components.tsx`, `client/src/styles.css`
- Create: `client/src/pages/SheetForm.tsx`, `client/src/pages/SheetList.tsx`, `client/src/categoryIcons.tsx`

**Interfaces:**
- Produces:
  - `matchRoute(path: string, pattern: string): Record<string, string> | null` (`"/sheets/:id"` style); `App.tsx` routes: `/` Home, `/sheets` SheetList, `/sheets/new` SheetForm, `/sheets/:id` SheetDetail, `/sheets/:id/edit` SheetForm, `/sheets/:id/expenses/new` ExpenseForm, `/expenses/:id` ExpenseDetailPage, `/expenses/:id/edit` ExpenseForm. Pages receive `params: Record<string, string>` as a prop. Routes are matched in the listed order, so `/sheets/new` wins over `/sheets/:id`. Unknown signed-in paths still redirect to `/`.
  - `useApi<T>(path: string | null): { data: T | null; error: ApiError | null; loading: boolean; reload(): void }` in `api.ts`; a 404 renders a shared `NotFound` component ("This sheet or expense does not exist." with a link Home).
  - `BottomNav({ current: "home" | "sheets" })` (Home and Sheets only), `MonthCard`, `CategoryIcon({ category })` mapping each `Category` to its own SVG in `categoryIcons.tsx`, and new icon names `plus`, `search`, `more`, `chevronLeft`, `chevronRight`, `edit`, `calendar`, `note` in `components.tsx`.
  - SheetForm: create (`POST /api/sheets`, then `navigate("/sheets/" + id, { replace: true })`) and edit (`PATCH`, then back); currency as a VND / EUR / USD segmented control; button "Create sheet" / "Save changes".
  - SheetList: `GET /api/sheets?month=<current>`, client-side name filter, each row amount `formatMoney(totals[sheet.currency] ?? 0, sheet.currency)` + "this month", "+ other currencies" when others exist, count heading "N sheet(s)", "New sheet" button.

- [ ] **Step 1: Implement** the router, hook, components and the two pages.
- [ ] **Step 2: Verify** `npm run typecheck && npm run build` — Expected: pass.
- [ ] **Step 3: Manual check** with `npm run dev:server` and `npm run dev:client`: create a sheet, see validation on an empty name, rename it, filter the list, open a foreign id (`/sheets/does-not-exist`) → NotFound. Light and dark.
- [ ] **Step 4: Commit** `feat(client): sheet form, sheets list, navigation and routing with params`.

### Task 7: Client Home

**Files:**
- Modify: `client/src/pages/Home.tsx`, `client/src/styles.css`

**Interfaces:**
- Consumes: `GET /api/summary?month=`, `GET /api/sheets?month=`, `headlineCurrency`, `otherCurrencies`, `otherCurrenciesLine`, `percentChange`, `monthName`, `prevMonth`, `localToday`, `monthOf` (Tasks 1–2, 5, 6).
- Produces: Home as specified — avatar button opening a menu with "Sign out" (moved from the placeholder), card "Spent in ‹Month›", Ready count, "vs. ‹Prev month›" from `percentChange(month.totals[h] ?? 0, previous.totals[h] ?? 0)`; quick actions Add expense (→ `/sheets/<top sheet>/expenses/new`, or `/sheets/new` when none) and New sheet; "Your sheets" with the first 3 and "See all"; the empty state with "Create a sheet" and the card copy "VND 0" / "Your monthly total shows here once you add an expense."

- [ ] **Step 1: Implement.** **Step 2: Verify** `npm run typecheck && npm run build`.
- [ ] **Step 3: Manual check**: empty account shows the empty state; after Task 9 exists, recheck the card with VND + EUR expenses.
- [ ] **Step 4: Commit** `feat(client): home with month card and your sheets`.

### Task 8: Client sheet detail

**Files:**
- Create: `client/src/pages/SheetDetail.tsx`
- Modify: `client/src/styles.css`

**Interfaces:**
- Consumes: `GET /api/sheets/:id?month=`, `GET /api/sheets/:id/expenses?month=`, `sumReady`, `otherCurrencies`, `dayLabel`, `monthName`, `prevMonth`, `nextMonth`, `CATEGORY_LABELS`, `CategoryIcon`.
- Produces: month held in the query string (`?month=2026-10`, default current month) so Back keeps it; total card "‹Month› total · ready only" with ‹ › arrows; chips "All" + categories present in the month; search on item and note (case-insensitive); list and total both computed from the filtered rows; day groups; Draft badge + "‹Category› · not counted"; Void badge, muted and struck through; row → `/expenses/:id`; ⋯ → `/sheets/:id/edit`; "Add expense" button; empty state "No expenses yet" / "Add your first expense." / "Add first expense" when the sheet has no expense in the shown month and no filter is active.

- [ ] **Step 1: Implement.** **Step 2: Verify** `npm run typecheck && npm run build`.
- [ ] **Step 3: Manual check** (with data from Task 9): grouping, month stepping across a year, chip + search changing the total.
- [ ] **Step 4: Commit** `feat(client): sheet detail with month total, day groups and filters`.

### Task 9: Client add / edit expense form

**Files:**
- Create: `client/src/pages/ExpenseForm.tsx`
- Modify: `client/src/styles.css`

**Interfaces:**
- Consumes: `parseAmount`, `formatAmount`, `READY_MESSAGES`, `CATEGORY_KEYS`, `CATEGORY_LABELS`, `localToday`, `fieldErrors`, the expense endpoints (Task 4), `GET /api/sheets?month=` for the sheet picker.
- Produces: new mode (`/sheets/:id/expenses/new`) and edit mode (`/expenses/:id/edit`, `?ready=1` shows the ready errors at once). Client-side checks mirror the server: amount via `parseAmount` (its error under the amount), item and category via `READY_MESSAGES`; summary "‹N› field(s) need attention. You can still save it as a draft." Buttons: new and Draft → "Save draft" + "Save expense"; Ready → "Save changes"; Void (only reachable with `?ready=1`) → "Save expense". The amount label reads "Amount in ‹CUR›"; switching currency re-parses the typed text. Sheet picker only in new mode. Buttons are disabled while a request is in flight. After saving: new → the sheet page; edit → the expense detail (replace).

- [ ] **Step 1: Implement.** **Step 2: Verify** `npm run typecheck && npm run build`.
- [ ] **Step 3: Manual check**: empty Save expense shows three errors + summary and saves nothing; Save draft with only an item works; "36,5" EUR saves as EUR 36.50; "1.5" VND shows "VND has no decimals."; double-tapping Save creates one expense.
- [ ] **Step 4: Commit** `feat(client): add and edit expense form with validation`.

### Task 10: Client expense detail

**Files:**
- Create: `client/src/pages/ExpenseDetail.tsx`
- Modify: `client/src/styles.css`

**Interfaces:**
- Consumes: `GET /api/expenses/:id`, `POST /api/expenses/:id/status`, `TRANSITIONS`, `missingForReady`, `historyText`, `eventTime`, `longDate`, `formatMoney`, `CATEGORY_LABELS`, `CategoryIcon`.
- Produces: header with Back (to the sheet) and Edit (hidden for Void); item, amount (struck for Void), status badge, banner copy from the spec ("Ready: counted in the ‹Month of spentOn› total and statistics."); rows Category, Date, Sheet, Created by "You", Notes ("—" when empty); History newest first; the two buttons per the spec's status table. "Mark as ready" / "Restore as ready" on an incomplete expense navigates to `/expenses/:id/edit?ready=1` instead of calling the API.

- [ ] **Step 1: Implement.** **Step 2: Verify** `npm run typecheck && npm run build && npm test`.
- [ ] **Step 3: Manual check**: every row of the status table, history lines with time, Void restore paths.
- [ ] **Step 4: Commit** `feat(client): expense detail with status changes and history`.

### Task 11: Acceptance pass

**Files:**
- Modify: `specs/002-personal-sheets.md` (tick tasks and acceptance criteria that hold)

- [ ] **Step 1:** Run `npm run typecheck && npm test && npm run build` — Expected: all pass.
- [ ] **Step 2:** Walk every acceptance criterion locally in light and dark against the row-002 canvas screens and the spec's deviation list; fix what fails in the owning task's files.
- [ ] **Step 3:** Tick the spec's tasks that are done (leave the "deployed site" check for after merge), commit `docs(specs): tick 002 tasks`.

# 003 Statistics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Thống kê" page showing one month's Ready spending by category (total, SVG donut, category list with bars), for all sheets or one sheet, with an empty state and a draft hint.

**Architecture:** Pure rules (month chips, shares, percent, donut geometry, hint and label copy, the `Stats` response type) go into `server/src/shared/` and are unit-tested by the server's vitest; the client imports them through `@shared`. One new Hono route module `server/src/routes/stats.ts` answers `GET /api/stats` with two grouped queries over `expenses` joined to `sheets`, reusing `loadOwnedSheet` from `routes/sheets.ts`. The client adds one page `client/src/pages/Stats.tsx`, the `/stats` route, a third bottom-nav tab, a Home quick action, and lets the sheet detail read `category` from its URL.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers, D1 (SQLite), vitest with the `node:sqlite` shim, React 19 + Vite.

**Spec:** `specs/003-statistics.md` (read it first, with `specs/ui-copy-vi.md` section "Statistics (spec 003)"; the plan does not repeat copy or design deviations).

## Global Constraints

- VND only: queries add `e.currency = 'VND'`; amounts in the API are plain integers of đồng; display only through `formatMoney` from `@shared/money` ("3.150.000 ₫").
- Only `status = 'ready'` counts in the total, chart and list; Draft only feeds the hint; Void never appears.
- Month bounds exactly as spec 002: `spent_on >= monthStart(m) AND spent_on < monthStart(nextMonth(m))`.
- Every user-visible string comes verbatim from `specs/ui-copy-vi.md`; no fixed help text; no phone status bar; no back arrow on Statistics.
- No new dependencies on either side. The donut is inline SVG (`<circle>` segments with `stroke-dasharray`), no chart library.
- No migration; never edit files in `server/migrations/`.
- `GET /api/stats` requires a session (`401 {"error":"unauthenticated"}`), answers `400 {"error":"bad_month"}` for a missing/malformed month and `404 {"error":"not_found"}` for any `sheet` that is not the caller's (missing, empty, other user's). It is a GET, so the existing `originCheck` stays untouched and still guards writes.
- `npm run typecheck`, `npm test` and `npm run build` pass at the end of every task.

## Review Focus

1. **Month edges and year wrap** — an expense on `2026-11-30` counts in November and one on `2026-12-01` does not; in January the chips run from February of the previous year (Task 1 test `recent months cross the year`, Task 2 test `month bounds`).
2. **Odd `month` / `sheet` in the URL** — `?month=2030-01`, `?month=2024-01` or `?month=abc` show the current month; `?sheet=` (empty) or another user's id is `404`, never all sheets (Task 1 test `statsMonth falls back to current`, Task 2 test `empty or foreign sheet is 404`).
3. **Drafts without amounts** — two Drafts with only an item give count 2, amount 0 and the hint without a bracket; a single Draft gives its `onlyId` (Task 1 test `draft hint copy`, Task 2 test `drafts count, sum and onlyId`).
4. **Equal amounts** — two categories with the same amount sort by category list order (food before home), so the centre label is stable between reloads (Task 2 test `sort order`).
5. **A tiny category next to a large one** — 1 ₫ against 10.000.000 ₫ still draws a visible segment with no negative dash length, and percent rounds per category ("100%" for the large one) (Task 1 test `donut segments`).

---

### Task 1: Shared statistics helpers

**Files:**
- Create: `server/src/shared/stats.ts`
- Modify: `server/src/shared/dates.ts` (add month-chip helpers), `server/src/shared/types.ts` (add `Stats`)
- Test: `server/test/stats-rules.test.ts`

**Interfaces:**
- Consumes: `CATEGORY_KEYS`, `CATEGORY_LABELS`, `type Category` (`shared/expense`); `formatMoney` (`shared/money`); `prevMonth`, `monthName` (`shared/dates`).
- Produces:
  - `dates.ts`: `recentMonths(current: string, n = 12): string[]` (oldest first, ends with `current`); `chipLabel(m: string): string` ("Th11"); `statsMonth(asked: string | null, current: string): string` (asked if it is one of `recentMonths(current)`, else `current`).
  - `types.ts`: `type StatsCategory = { category: Category; amount: number; count: number }`; `type Stats = { month: string; total: number; categories: StatsCategory[]; drafts: { count: number; amount: number; onlyId: string | null } }`.
  - `stats.ts`:
    - `sortCategories(rows: StatsCategory[]): StatsCategory[]` — amount desc, then `CATEGORY_KEYS` order.
    - `share(amount: number, total: number): number` — 0…1, `0` when total is 0.
    - `wholePercent(amount: number, total: number): string` — `Math.round(share*100)` + "%".
    - `DONUT_GAP = 1.5`, `DONUT_MIN = 0.5`; `donutSegments(categories: StatsCategory[], total: number): { category: Category; length: number; offset: number }[]` on a circumference of 100 (r = 15.9155): `length = max(share*100 − gap, DONUT_MIN)` where gap is `DONUT_GAP` only when there are ≥ 2 categories; `offset = −(sum of exact shares*100 before it)`.
    - `draftHint(d: { count: number; amount: number }): string` — "‹N› khoản nháp (‹formatMoney›) đang chờ. Hãy chốt để xem ở đây.", bracket dropped when `amount === 0`.
    - `chartLabel(month: string, total: number, top: StatsCategory): string` — "Chi tiêu tháng 11: 3.150.000 ₫, nhiều nhất là Ăn uống (42%)".

- [ ] **Step 1: Write the failing tests** in `server/test/stats-rules.test.ts`:

```ts
it("recent months cross the year", () => {
  expect(recentMonths("2026-11")).toHaveLength(12);
  expect(recentMonths("2026-11")[0]).toBe("2025-12");
  expect(recentMonths("2026-01").slice(0, 2)).toEqual(["2025-02", "2025-03"]);
  expect(recentMonths("2026-01").at(-1)).toBe("2026-01");
  expect(chipLabel("2026-07")).toBe("Th7");
});
it("statsMonth falls back to current", () => {
  expect(statsMonth("2026-03", "2026-11")).toBe("2026-03");
  for (const bad of [null, "", "abc", "2030-01", "2024-01", "2026-13"]) expect(statsMonth(bad, "2026-11")).toBe("2026-11");
});
it("sort order", () => {
  const rows = [
    { category: "home", amount: 500, count: 1 },
    { category: "food", amount: 500, count: 2 },
    { category: "fun", amount: 900, count: 1 },
  ] as StatsCategory[];
  expect(sortCategories(rows).map((r) => r.category)).toEqual(["fun", "food", "home"]);
});
it("shares and percent", () => {
  expect(share(1323000, 3150000)).toBeCloseTo(0.42);
  expect(share(5, 0)).toBe(0);
  expect(wholePercent(1323000, 3150000)).toBe("42%");
  expect(wholePercent(10_000_000, 10_000_001)).toBe("100%");
});
it("donut segments", () => {
  const segs = donutSegments([{ category: "food", amount: 10_000_000, count: 1 }, { category: "other", amount: 1, count: 1 }], 10_000_001);
  expect(segs[0]!.category).toBe("food");
  expect(segs[0]!.offset).toBeCloseTo(0, 6);
  expect(segs[0]!.length).toBeCloseTo(100 - 1.5, 3);
  expect(segs[1]!.length).toBe(0.5);
  expect(segs[1]!.offset).toBeCloseTo(-100, 3);
  const one = donutSegments([{ category: "food", amount: 7, count: 1 }], 7);
  expect(one).toHaveLength(1);
  expect(one[0]!.length).toBe(100);
  expect(one[0]!.offset).toBeCloseTo(0, 6);
});
it("draft hint copy", () => {
  expect(draftHint({ count: 1, amount: 180000 })).toBe("1 khoản nháp (180.000 ₫) đang chờ. Hãy chốt để xem ở đây.");
  expect(draftHint({ count: 2, amount: 0 })).toBe("2 khoản nháp đang chờ. Hãy chốt để xem ở đây.");
});
it("chart label", () => {
  expect(chartLabel("2026-11", 3150000, { category: "food", amount: 1323000, count: 12 }))
    .toBe("Chi tiêu tháng 11: 3.150.000 ₫, nhiều nhất là Ăn uống (42%)");
});
```

- [ ] **Step 2: Run** `npm run test -w server -- test/stats-rules.test.ts` — Expected: FAIL, module/exports not found.
- [ ] **Step 3: Implement** the Produces list above in `dates.ts`, `types.ts` and `stats.ts` (pure TypeScript, no runtime-specific imports, same header comment as `money.ts`).
- [ ] **Step 4: Run** `npm run test -w server -- test/stats-rules.test.ts` — Expected: PASS; then `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(shared): statistics helpers for months, shares and donut`.

### Task 2: `GET /api/stats`

**Files:**
- Create: `server/src/routes/stats.ts`, `server/test/stats.test.ts`
- Modify: `server/src/index.ts` (`app.route("/api", stats)` after `sheets`)

**Interfaces:**
- Consumes: `requireUser`; `loadOwnedSheet(c, id)` from `routes/sheets.ts`; `isMonth`, `monthStart`, `nextMonth`; `sortCategories`; `type Stats`.
- Produces: `export const stats = new Hono<AppEnv>()` with `stats.use("/stats", requireUser)` and `GET /stats` answering a `Stats` body as in the spec.

Query plan: if `sheet` is present (even empty) → `loadOwnedSheet`, `404` when null, and add `AND s.id = ?`. Categories: `SELECT e.category, SUM(e.amount) AS amount, COUNT(*) AS n … WHERE s.owner_id = ? [AND s.id = ?] AND e.status = 'ready' AND e.currency = 'VND' AND <month bounds> GROUP BY e.category`; `total` is the sum of the rows. Drafts: `SELECT COUNT(*) AS n, COALESCE(SUM(e.amount), 0) AS amount, MIN(e.id) AS id … AND e.status = 'draft' AND <month bounds>`; `onlyId = n === 1 ? id : null`. Run both with `Promise.all`.

- [ ] **Step 1: Write the failing tests** in `server/test/stats.test.ts`. Use a local `insert(client, sheetId, { status, amount, category, spentOn, currency? })` that writes straight into `expenses` via `client.sqlite.db` (as `insertExpense` in `sheets.test.ts`, but taking `created_by` from the sheet's `owner_id`), and `create(client, name)` posting `/api/sheets`. Tests:

```ts
it("counts ready only, by category", async () => {
  // sheet A: ready food 1323000, ready home 724500, draft food 180000 (no other drafts), void fun 99
  const body = await (await client.get("/api/stats?month=2026-11")).json();
  expect(body).toEqual({
    month: "2026-11", total: 2047500,
    categories: [{ category: "food", amount: 1323000, count: 1 }, { category: "home", amount: 724500, count: 1 }],
    drafts: { count: 1, amount: 180000, onlyId: draftId },
  });
});
it("matches the Home summary total", async () => {
  // same data; /api/summary?month=2026-11 → month.totals.VND equals stats.total
});
it("month bounds", async () => {
  // ready on 2026-10-31, 2026-11-01, 2026-11-30, 2026-12-01 → November total = the two November amounts
});
it("one sheet vs all", async () => {
  // sheets A and B with ready food 100 and 200 → all: 300; ?sheet=A: 100; drafts scoped likewise
});
it("sort order", async () => {
  // ready home 500, food 500, fun 900 → ["fun","food","home"]
});
it("drafts count, sum and onlyId", async () => {
  // two drafts with amount null → { count: 2, amount: 0, onlyId: null }; empty month → { count: 0, amount: 0, onlyId: null }
});
it("rejects bad months", async () => {
  for (const q of ["", "?month=", "?month=2026-13", "?month=2026-1", "?month=abc"])
    expect(await (await client.get(`/api/stats${q}`)).json()).toEqual({ error: "bad_month" }); // and status 400
});
it("empty or foreign sheet is 404", async () => {
  // other user's sheet id, "?sheet=", "?sheet=nope" → 404 {"error":"not_found"}; owner's own id → 200
});
it("requires a session", async () => {
  // makeClient().get("/api/stats?month=2026-11") → 401 {"error":"unauthenticated"}
});
it("other users' expenses never count", async () => {
  // two users on one freshDb, each with a ready expense → each sees only their own total
});
```

Write each commented body out with concrete inserts and `expect`s.
- [ ] **Step 2: Run** `npm run test -w server -- test/stats.test.ts` — Expected: FAIL (404 from the router for `/api/stats`).
- [ ] **Step 3: Implement** `server/src/routes/stats.ts` per the query plan and mount it in `index.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: all suites PASS.
- [ ] **Step 5: Commit** `feat(server): GET /api/stats with Ready totals per category`.

### Task 3: Sheet detail reads `category` from its URL

**Files:**
- Modify: `client/src/pages/SheetDetail.tsx`

**Interfaces:**
- Consumes: `isCategory` from `@shared/expense`; `useLocation`, `navigate` from `../router`.
- Produces: `/sheets/<id>?month=YYYY-MM&category=<key>` opens with that chip selected; Task 4 links to it.

- [ ] **Step 1: Replace the `picked` state with the URL.** `picked = isCategory(search.get("category")) ? that : null`. Chip clicks call `navigate(href, { replace: true })` with `month` kept and `category` set or removed; `step(to)` drops `category` (as it resets `picked` today). The existing `present.includes(picked)` check keeps an unused category showing "Tất cả".
- [ ] **Step 2: Verify** `npm run typecheck && npm run build` — Expected: pass. Then in the app on :8787 (`npm run dev:server` after `npm run build`; unregister the service worker), open `/sheets/<id>?month=<m>&category=food`: the "Ăn uống" chip is pressed and the list/total show only food; `&category=pizza` shows "Tất cả"; tapping chips updates the URL without adding history entries.
- [ ] **Step 3: Commit** `feat(client): sheet detail keeps the category filter in the URL`.

### Task 4: Statistics page, tab and Home quick action

**Files:**
- Create: `client/src/pages/Stats.tsx`
- Modify: `client/src/App.tsx` (route `["/stats", Stats]`), `client/src/components.tsx` (`IconName` `"stats"` with the design's paths `M12 3v9h9` and `M20.5 15A9 9 0 1 1 9 3.5`; `BottomNav` `current: "home" | "sheets" | "stats"` with a third item `{ key: "stats", href: "/stats", label: "Thống kê", icon: "stats" }`), `client/src/pages/Home.tsx` (third quick action "Thống kê" → `/stats`), `client/src/styles.css`

**Interfaces:**
- Consumes: Task 1 (`recentMonths`, `chipLabel`, `statsMonth`, `monthTitle`, `share`, `wholePercent`, `donutSegments`, `chartLabel`, `type Stats`), Task 2 (`GET /api/stats`), Task 3 (category URL), `useApi`, `NotFound`, `LoadError`-style retry, `CATEGORY_LABELS`, `formatMoney`.
- Produces: `export function Stats(): JSX.Element` and an internal `Donut({ categories, total, label }: { categories: StatsCategory[]; total: number; label: string | null })` (`label === null` draws the empty dashed ring); Task 5 fills in the empty branch.

- [ ] **Step 1: Styles.** In `:root` and the dark block of `styles.css` add `--cat-food`, `--cat-groceries`, `--cat-transport`, `--cat-home`, `--cat-stay`, `--cat-fun`, `--cat-shopping`, `--cat-health`, `--cat-other`. Light values for food `#0066ff`, home `#e77fb0`, transport `#3cc3a2`, fun `#f2a33a`, other `#9b7bf0` (from the design); pick the other four and all dark values so each has ≥ 3:1 contrast against `--bg`/`--surface` and neighbours differ in hue. `.quick-actions` becomes `repeat(3, …)`. Add classes for the month chip row (reuse `.chips-scroll` + `.chip`), the centred summary (`.stats-sum`), the 190 px donut with its centre overlay (`.donut`), and list rows with a 6 px bar (`.cat-row`, `.cat-bar`), sized as in `design/canvas/Statistics.dc.html`.
- [ ] **Step 2: Nav, icon, quick action, route** as listed under Files. Home shows the quick action only in the branch that already has sheets.
- [ ] **Step 3: The page.** `month = statsMonth(search.get("month"), monthOf(localToday()))`; `sheet = search.get("sheet")` (`null` = all). Fetch `/api/stats?month=…[&sheet=…]` and `/api/sheets?month=…` (menu names and order). A `404` on stats → `<NotFound />`; other errors → "Không tải được thống kê." with "Thử lại" reloading both. Layout top to bottom:
  - Header: empty 44 px cell, `<h1>Thống kê</h1>`, a menu button `aria-label="Chọn sổ"` (sheets icon) opening a `.menu` with "Tất cả sổ" and every sheet, the current one `aria-checked` (`role="menuitemradio"`); outside click and Escape close it as in `AvatarMenu`.
  - Chips: `role="group" aria-label="Tháng"`, one `.chip` per `recentMonths`, `aria-pressed` on the chosen one; on mount and on month change, `scrollIntoView({ inline: "center", block: "nearest" })` the pressed chip.
  - Summary: "‹Tất cả sổ | sheet name› · ‹monthTitle(month)›" and `formatMoney(total)`.
  - `Donut`: `<svg viewBox="0 0 42 42" role="img" aria-label={chartLabel(...)}>`, `<g transform="rotate(-90 21 21)">`, one `<circle r="15.9155" stroke="var(--cat-<key>)" stroke-dasharray="{length} {100 − length}" stroke-dashoffset="{offset}" stroke-linecap="round">` per segment; centre overlay `wholePercent(top)` and its label.
  - List: one row per category (dot, `CATEGORY_LABELS`, `formatMoney(amount)`, bar `width: share*100%`). With a sheet chosen, the row is a `Link` to `/sheets/<id>?month=<m>&category=<key>`; with all sheets a plain `div`.
  - Note "Chỉ tính khoản đã chốt."; `<BottomNav current="stats" />`.
  - Every scope or month change uses `navigate(…)` (push, so Back steps through choices) and keeps the other parameter.
  - While `total === 0` render a placeholder for Task 5 (the empty ring and "0 ₫" already come from `Donut` with `label = null`).
- [ ] **Step 4: Verify** `npm run typecheck && npm test && npm run build`. Then on :8787 with seed data across two sheets: the totals match Home's card (all sheets) and the sheet detail (one sheet); segments and bars match the shares; chips and the menu update numbers and survive Back and reload; `?sheet=<other user's id>` shows "Không tìm thấy"; check light and dark (`resize_window` colorScheme) and a 375 px width without horizontal scroll.
- [ ] **Step 5: Commit** `feat(client): statistics page with month chips, sheet menu and donut`.

### Task 5: Empty month state

**Files:**
- Modify: `client/src/pages/Stats.tsx`, `client/src/styles.css`

**Interfaces:**
- Consumes: `draftHint`, `Stats.drafts`, `monthName`, the sheets list fetched in Task 4.

- [ ] **Step 1: Empty branch** (`total === 0`): summary "0 ₫"; `Donut` with `label = null` (one dashed `var(--line)` ring, `aria-hidden`, centre "—" / "Chưa có dữ liệu"); `<h2>Không có khoản đã chốt trong ‹monthName›</h2>` and "Thống kê chỉ tính khoản đã chốt. Khoản nháp không được tính."; when `drafts.count > 0` the warning-coloured hint with `draftHint(drafts)` — a `Link` to `/expenses/<onlyId>` with a chevron when `onlyId` is set, a plain `div` otherwise; then a primary "Thêm khoản chi" button: `/sheets/<sheet>/expenses/new` when a sheet is chosen, else the first sheet of `/api/sheets` (most recent activity), else `/sheets/new`. No note line in this state.
- [ ] **Step 2: Verify** `npm run typecheck && npm run build`. On :8787: a month with one draft shows the linked hint with its amount; two drafts without amounts show "2 khoản nháp đang chờ…" as plain text; a month with only Void shows no hint; a new user with no sheets sees the empty state, the menu with only "Tất cả sổ", and "Thêm khoản chi" opening "Sổ mới". Light and dark.
- [ ] **Step 3: Commit** `feat(client): statistics empty state with the draft hint`.

### Task 6: Spec bookkeeping

**Files:**
- Modify: `specs/003-statistics.md`

- [ ] **Step 1:** Tick each task in the spec whose acceptance criteria now hold (all but the manual check on the deployed site), set `Status: in progress`.
- [ ] **Step 2:** Run `npm run typecheck && npm test && npm run build` once more — Expected: all pass.
- [ ] **Step 3: Commit** `docs(specs): tick 003 statistics tasks`. The deployed-site check and `Status: done` happen after the PR is merged.

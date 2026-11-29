# 003 – Statistics

Status: in progress

## Goal
The user wants to see where their money went in a month: how much they spent in total and how
it splits across categories, for all their sheets together or for one sheet. Only Ready expenses
count, exactly as in the totals of spec 002, so the numbers on Home, a sheet and Statistics
always agree.

The app is Vietnamese-only and VND-only; UI copy is quoted in Vietnamese and follows
`specs/ui-copy-vi.md` (section "Statistics (spec 003)").

Design reference: row `003` in `design/canvas/` (screens Thống kê and Thống kê · không có dữ
liệu).

## Behaviour
- **Opening Statistics.** A new "Thống kê" tab in the bottom navigation (after "Sổ"; "Cài đặt"
  comes later), and a "Thống kê" quick action on Home (after "Sổ mới"; "Thanh toán" comes with
  spec 007), open the Statistics page on the current month for all sheets. Home shows quick
  actions only when the user has sheets, so with no sheets the tab is the way in.
- **Month.** A row of month chips ("Th7", "Th8" … "Th11") shows the last 12 months, ending with
  the current month, which is selected first; the row scrolls sideways and starts scrolled to the
  current month. Picking a chip shows that month. The chosen month is kept in the URL
  (`/stats?month=2026-11`) so Back and reload keep it. A missing or malformed month, or one
  outside the 12 chips, shows the current month.
- **Scope.** The header button "Chọn sổ" opens a menu of "Tất cả sổ" (default) and each of the
  user's sheets (most recent activity first), with the current choice marked. The scope is kept
  in the URL (`&sheet=<id>`). A sheet id in the URL that is not one of the user's sheets shows
  the "Không tìm thấy" page, like a sheet link.
- **Summary card.** "‹Tất cả sổ or sheet name› · Tháng ‹n›" and the month's Ready total
  ("3.150.000 ₫").
- **Donut chart.** One ring split by category, each category in its own colour, largest first,
  clockwise from the top. The centre shows the largest category's share in whole percent ("42%")
  and its name ("Ăn uống"). The chart is drawn as inline SVG; it has an accessible name that
  states the total and the top category, and the list below carries the full data.
- **Category list.** Every category with Ready expenses in that month and scope, largest amount
  first (ties: category list order from spec 002): colour dot, name, amount, and a bar whose
  length is the category's share of the month total. When the scope is one sheet, tapping a row
  opens that sheet on that month with the category chip already selected
  (`/sheets/<id>?month=2026-11&category=food`); with "Tất cả sổ" rows are not links. For this the
  sheet detail of spec 002 reads an optional `category` from its URL (an unknown category, or
  one not used that month, selects "Tất cả").
- **Note.** Under the list: "Chỉ tính khoản đã chốt."
- **Empty month.** When the month has no Ready expense in the scope: the card shows "0 ₫", the
  ring is drawn dashed in the line colour, the centre shows "—" and "Chưa có dữ liệu", then
  "Không có khoản đã chốt trong tháng ‹n›" and "Thống kê chỉ tính khoản đã chốt. Khoản nháp
  không được tính." If that month has Draft expenses in the scope, a hint follows:
  "‹N› khoản nháp (‹sum›) đang chờ. Hãy chốt để xem ở đây." — the bracket is left out when none
  of those drafts has an amount. The hint links to that draft's detail when there is exactly one,
  and is plain text otherwise. A "Thêm khoản chi" button opens the add-expense form like the Home
  quick action (the chosen sheet when the scope is one sheet).
- **No sheets at all.** The page shows the empty month state without the draft hint; "Chọn sổ"
  offers only "Tất cả sổ"; "Thêm khoản chi" opens "Sổ mới" as on Home.
- **Load error.** If the statistics cannot be loaded: "Không tải được thống kê." with "Thử lại".

### Rules
- Counted: Ready expenses only, by `spent_on` inside the month (same bounds as spec 002), in the
  user's own sheets (all of them, or the one chosen). Draft and Void never count.
- The draft hint counts every Draft of the month in the scope; its sum adds only the Drafts that
  have an amount.
- Percentages are rounded to whole numbers on their own. Bars and chart segments use the exact
  share, not the rounded one.
- Category colours: a fixed colour per category key, defined as CSS theme tokens with a light
  and a dark value, readable against the page in both themes and distinguishable from their
  neighbours. Food, Home, Transport, Fun and Other take the design's colours.
- Access: the `sheet` filter must be one of the user's sheets; another user's or a missing sheet
  answers `404`, like every sheet route.
- No new tables; statistics are computed from `expenses` on each request.

## Acceptance criteria
- [ ] The "Thống kê" tab and the Home quick action open the current month for all sheets.
- [ ] The total equals the sum of Ready expenses of that month and scope, and equals the matching
      total on Home (all sheets) or on the sheet detail (one sheet).
- [ ] Draft and Void expenses never appear in the total, the chart or the list.
- [ ] The list is sorted by amount, shows each category's amount, and the bars and chart segments
      are proportional to the shares; the centre shows the largest category and its rounded share.
- [ ] Picking a month chip or a sheet updates every number; both survive Back and reload.
- [ ] With one sheet chosen, tapping a category row opens that sheet on the same month with only
      that category's expenses listed; with "Tất cả sổ" the rows are not links.
- [ ] An empty month shows the empty state; the draft hint appears only when that month has
      drafts, with the right count and sum, and links to the draft when there is exactly one.
- [ ] Another user's sheet id in the URL or API answers `404` ("Không tìm thấy" in the app); a
      missing or malformed month answers `400` from the API.
- [ ] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme, except the deviations below.

### Design deviations
- No phone status bar; no fixed help text.
- The header back arrow is left out: Statistics is a tab, so the bottom navigation is the way out.
  The title stays centred, with "Chọn sổ" on the right.
- The pending-sync part of the note and of the empty-state text is not shown until spec 004.
- The bottom navigation shows "Trang chủ", "Sổ" and "Thống kê"; "Cài đặt" arrives with spec 012.
  Home shows "Thêm khoản chi", "Sổ mới" and "Thống kê"; "Thanh toán" arrives with spec 007.
- The design's chips show five months; the app shows twelve in a scrollable row.
- The design's list leaves out its smallest category; the app lists every category in the chart.
- The chart's accessible name states the total and the top category instead of every share,
  since the list already reads out each category.

## Out of scope
- Comparisons between months, trends over several months, yearly views, budgets.
- Statistics per person or per split (after 005–007).
- Exporting data, custom date ranges, filtering by status.

## Data model and API
No migration.
- `GET /api/stats?month=YYYY-MM[&sheet=<id>]` (session required) →
  `{ "month": "2026-11", "total": 3150000, "categories": [{ "category": "food", "amount": 1323000,
  "count": 12 }, …], "drafts": { "count": 1, "amount": 180000, "onlyId": "<id or null>" } }`.
  Categories are sorted by amount, then by category list order. Amounts are plain VND numbers,
  counted over `currency = 'VND'` rows: unlike the totals of spec 002 they do not keep the
  per-currency shape, because a chart over several currencies would need conversion anyway.
  `400 {"error":"bad_month"}` for a missing or malformed month; `404 {"error":"not_found"}` for a
  sheet that is not the user's.
- One grouped query for the categories and one for the drafts, both joined to `sheets` on
  `owner_id`.

## Tasks
- [x] Server: `GET /api/stats` with tests (Ready only, month bounds, one sheet vs all, sort order,
      drafts count/sum/onlyId, `400`, `401`, `404` for another user's sheet).
- [x] Shared: share and whole-percent helpers and the stats response type, with unit tests.
- [x] Client: category colour tokens (light and dark) and a stats icon; "Thống kê" tab in the
      bottom navigation and the Home quick action; route `/stats`.
- [x] Client: sheet detail reads `category` from its URL.
- [x] Client: Statistics page — month chips, sheet menu, summary card, SVG donut, category list
      with bars and links, note, load error.
- [x] Client: empty state with the draft hint and "Thêm khoản chi".
- [x] Glossary: this spec's terms are in `specs/ui-copy-vi.md`.
- [ ] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

## Open questions
- None blocking.

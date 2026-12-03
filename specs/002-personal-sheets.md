# 002 – Personal sheets & expenses

Status: done

## Goal
A signed-in user can keep their own spending: create private sheets, add expenses to them, see
what they spent this month, and keep unfinished entries as drafts that do not count yet. This
replaces the empty placeholder home from spec 001 and decides how money is stored for every
later spec.

The app is Vietnamese-only and VND-only. UI copy is quoted in Vietnamese and follows
`specs/ui-copy-vi.md`, which also holds the date and money formats.

Design reference: row `002` in `design/canvas/` (screens Home, Home · no sheets yet, Sheets list,
Sheet detail, Sheet · no expenses, Add expense · missing fields, Expense detail). The create-sheet
page follows the top part of `NewSheetPeople.dc.html` (row 005) without the people and sharing
sections. `AddExpense.dc.html` (offline) belongs to spec 004.

## Behaviour
- **Home.** Shows the greeting, a "Chi tiêu tháng ‹n›" card and "Sổ của bạn" (the 3 sheets with
  the most recent activity, with "Xem tất cả"). Quick actions: "Thêm khoản chi" and "Sổ mới".
  - The card shows the Ready total of the current month across all the user's sheets. Under it:
    the number of Ready expenses this month ("Khoản đã chốt"), and "So với tháng ‹n−1›" as the
    change in whole percent ("—" when last month had no Ready expense).
  - With no sheets: the "Chưa có sổ nào" state with a "Tạo sổ" button; the card shows "0 ₫" and
    "Tổng chi tiêu tháng sẽ hiện ở đây khi bạn thêm khoản chi."
  - "Thêm khoản chi" opens the form without a sheet: the picker under the amount reads "Chưa chọn
    sổ" and may be used to choose one. With no sheets the empty Home offers "Tạo sổ" instead.
- **Sheets list.** All the user's sheets, most recent activity first, each with its name,
  "Riêng tư" and this month's Ready total. A search field filters the list by name as the user
  types. A "Sổ mới" button opens the create page.
- **Create a sheet.** Name only. After "Tạo sổ" the user lands on the new, empty sheet. The sheet
  options button (⋯) on a sheet opens the same form to rename it.
- **Sheet detail.** Shows one month at a time, the current month first. A total card shows that
  month's Ready total ("Tổng tháng ‹n› · chỉ khoản đã chốt") and arrows to step to the previous
  or next month. Expenses of the month are listed newest date first, grouped by day
  ("Hôm nay · 4/11", "T3 · 3/11"); within a day the newest created comes first. Each row shows
  the category icon, item, category and amount; a Nháp row has the Nháp badge and "· chưa tính",
  an Đã hủy row the Đã hủy badge and muted, struck-through text. Category chips ("Tất cả" plus the
  categories used in that month) and the "Tìm theo nội dung hoặc ghi chú" field filter the list and
  the total together. Tapping a row opens the expense detail. With no expenses in the current
  month: "Chưa có khoản chi nào" and "Thêm khoản chi đầu tiên"; another empty month shows
  "Không có khoản chi nào trong tháng ‹n›."
- **Add an expense.** Amount in ₫, item ("Nội dung"), date (default today), category and an
  optional note. "Lưu khoản chi" saves it as Ready; "Lưu nháp" saves it as Draft. If "Lưu khoản
  chi" finds problems, each field shows its message, the top shows "Có ‹N› mục cần sửa. Bạn vẫn
  có thể lưu nháp.", and nothing is saved.
  - Opened from a sheet, the form belongs to that sheet; the sheet name under the amount is a
    picker to choose another sheet.
  - **"Chọn sổ" step.** While the form has no sheet (opened from Home or from Statistics for all
    sheets, and none picked), "Lưu khoản chi" and "Lưu nháp" first check the fields as usual and
    then open "Chọn sổ" instead of saving: the sheets the user may add to (most recent activity
    first) under "Khoản chi sẽ được lưu vào sổ bạn chọn.", and a "Sổ mới" button. Nothing is saved
    until a sheet is chosen; "Quay lại" returns to the form with its values.
    - Choosing a sheet saves the expense there (Ready or Draft, as asked) and opens that sheet.
      On a shared sheet "Lưu khoản chi" continues with "Chia tiền" (spec 006) with "Bạn" as the
      payer, and "Lưu nháp" saves the Draft with "Bạn" as the payer and the default split.
    - "Sổ mới" asks for "Tên sổ" in a dialog ("Hủy" / "Tạo sổ", the name rules of the sheet form),
      creates a private sheet and saves the expense in it.
    - If saving fails, the step stays open with the message and the chosen sheet stays picked.
- **Expense detail.** Item, amount, status badge and a banner explaining the status; category,
  date, sheet, "Người tạo: Bạn" and notes; a "Lịch sử" list (newest first); and two buttons whose
  meaning depends on the status (table below). An edit button opens the form for Draft and Ready
  expenses; a Void expense must be restored before it can be edited.
- **Edit an expense.** Same form, filled in. A Draft offers "Lưu nháp" and "Lưu khoản chi" (the
  latter makes it Ready); a Ready expense offers one "Lưu thay đổi" button and stays Ready, so it
  must stay complete.

### Money
- The app handles VND only. Amounts are stored as whole numbers of đồng (VND has no minor unit),
  never as floating point. The `currency` columns stay in the data model, always `VND`, so more
  currencies can come back later without reshaping data; the UI never offers a currency choice
  and the API refuses any other value ("Chỉ hỗ trợ VND.").
- The amount must be above 0 and at most 12 digits. Input accepts digits with or without `.`
  grouping (`48000`, `48.000`); a decimal part is an error ("Số tiền không có phần lẻ.").
  Display: grouped with `.`, then `₫` ("4.280.000 ₫").

### Status
| From | Allowed | Buttons on the detail page |
|---|---|---|
| Nháp (Draft) | → Ready (only if complete), → Void | "Hủy khoản chi", "Chốt khoản chi" |
| Đã chốt (Ready) | → Draft, → Void | "Hủy khoản chi", "Chuyển về nháp" |
| Đã hủy (Void) | → Draft, or delete permanently | "Xóa vĩnh viễn", "Chuyển về nháp" |

- **Only Ready expenses count** in any total (Home, sheets list, sheet detail, and statistics in
  spec 003). Draft and Void never count.
- *Complete* means: amount above 0, an item and a category. A Draft may miss any of these but
  needs at least an amount or an item. "Chốt khoản chi" on an incomplete expense opens the edit
  form with the missing fields marked; "Lưu khoản chi" there saves the changes and makes it Ready
  in one step. A Void expense never reaches the form: it goes back to Draft first.
- **Delete permanently** ("Xóa vĩnh viễn") exists only for a Void expense. It first asks for
  confirmation in a dialog ("Xóa vĩnh viễn khoản chi này?" / "Khoản chi và lịch sử của nó sẽ bị
  xóa và không thể khôi phục." / buttons "Xóa" and "Giữ lại"). Confirming removes the expense and
  its history for good and returns to the sheet on the expense's month. Draft and Ready expenses
  cannot be deleted; they are voided first.
- Banners: Nháp "Nháp: chưa tính vào tổng và thống kê cho đến khi bạn chốt."; Đã chốt "Đã chốt:
  được tính vào tổng tháng ‹n› và thống kê."; Đã hủy "Đã hủy: không được tính. Chuyển về nháp để
  dùng lại, hoặc xóa vĩnh viễn."
- History records: "Tạo dạng nháp" / "Tạo và chốt", "Đã sửa ‹changed fields›", "Đã chốt",
  "Chuyển về nháp", "Đã hủy", "Khôi phục về nháp", each with date and time. (A deleted expense
  leaves no history.)

### Categories
- A fixed built-in list for the MVP, stored as a stable key, each with its own icon:
  Ăn uống (`food`), Đi chợ (`groceries`), Đi lại (`transport`), Nhà cửa (`home`),
  Lưu trú (`stay`), Giải trí (`fun`), Mua sắm (`shopping`), Sức khỏe (`health`), Khác (`other`).
  User-defined categories are not part of the MVP; the key leaves room to add them later.

### Rules
- Sheet name: 1–50 characters after trimming. Item: 1–80 characters. Note: up to 500 characters.
- Date: a calendar date (`YYYY-MM-DD`, no time, no time zone). "Today" and "this month" are the
  user's local date on the device; the client sends the month it means, so the server never
  guesses a time zone.
- Access: in this spec a sheet and its expenses are visible to and changeable by their owner
  only. Any other user, or a sheet or expense that does not exist, gets `404` (the same answer, so
  ids reveal nothing). All write requests go through the `Origin` check from spec 001.
- Sheets are never deleted in this spec (deleting a sheet is spec 015). An expense is deleted only from Void, after confirmation.

## Acceptance criteria
- [x] A user with no sheets sees the empty Home; after creating a sheet with a name they land on
      its empty page, and it appears on Home and in the sheets list.
- [x] Creating or renaming a sheet with an empty or over-long name shows a message next to the
      field and saves nothing.
- [x] "Lưu khoản chi" with a missing amount, item or category saves nothing and shows the message
      for each field plus the summary; "Lưu nháp" with the same input saves a Draft.
- [x] "Thêm khoản chi" on Home opens the form with no sheet picked; "Lưu khoản chi" and "Lưu nháp"
      then open "Chọn sổ" and save nothing until a sheet is chosen or created there; a sheet
      picked in the form beforehand skips the step.
- [x] `48.000` and `48000` are both stored as `48000` and shown as "48.000 ₫"; `1,5`, `1.5` and `0`
      are refused; the API refuses any currency other than VND.
- [x] Only Ready expenses count: adding a Draft or voiding a Ready expense leaves (or makes) the
      Home card, the sheets list and the sheet total equal to the sum of Ready expenses only.
- [x] Every transition in the status table works from the detail page, an incomplete expense
      cannot become Ready (also refused by the API), and a Void expense cannot be edited.
- [x] "Xóa vĩnh viễn" on a Void expense asks for confirmation; "Giữ lại" changes nothing,
      "Xóa" removes the expense and its history; the API refuses to delete a Draft or Ready
      expense and another user's expense.
- [x] Each create, edit and status change adds the matching History line with date and time;
      an edit names the changed fields.
- [x] The sheet detail groups expenses by day, steps between months, and the category chips and
      search filter both the list and the total.
- [x] The Home card shows the month total, the Ready count and the change against last month as
      described; "—" when last month has nothing to compare.
- [x] Another user's sheet or expense id answers `404` for reading and for every change.
- [x] Every screen and every message is in Vietnamese as in `specs/ui-copy-vi.md` and matches its
      `design/canvas` counterpart in layout and copy, in light and dark theme, except the
      deviations listed below.
- [x] The new tables are created by a new D1 migration, applied locally and in the deploy
      pipeline as in spec 001.

### Design deviations
- Fixed help lines under fields are left out; only error messages appear there. The phone status
  bar is not drawn.
- Not shown until their spec exists: Synced / Pending sync pill, "Chờ đồng bộ" count on the Home
  card, pending badges and the pending chip, the offline note under the sheets list and the
  offline sentence in Sheet · no expenses (004); Statistics quick action and tab (003); Settle up
  quick action and owed / owe amounts (007); the invitation link and the username tip (009);
  notifications bell (010); Home search button; Settings tab (012); the "split with friends" card
  and the Private / Shared tabs on the sheets list (005).
- Sheet · no expenses says "Thêm khoản chi đầu tiên của bạn." instead of the offline sentence, and
  shows no floating add button. Home · no sheets only mentions a private sheet, since sheets are
  private in this spec.
- The Add expense form also has "Ghi chú (không bắt buộc)", taken from `AddExpense.dc.html`.
- The sheet total card gets previous / next month arrows; the design shows only the current month.
- The bottom navigation shows "Trang chủ" and "Sổ" only. "Đăng xuất" moves from the placeholder
  home into a menu on the Home avatar until Settings exists.
- The category chips in the design use a few sample names; the app uses the fixed list above.

## Out of scope
- Statistics (003); offline saving, Pending sync and the offline banner (004).
- Other people on a sheet, shared sheets, splits, balances, settle up (005–007); read-only links,
  invites and roles (008, 009); notifications (010).
- Deleting a sheet, archiving sheets, user-defined categories, other currencies,
  other languages, receipts or photos, recurring expenses, search across months.

## Data model and API
Migration `server/migrations/0002_sheets.sql` (ids are random UUID strings, times epoch ms as in
0001, so spec 004 can let the client create ids):
- `sheets(id, owner_id → users, name, currency, created_at, activity_at)`; `currency` is always
  `VND`; `activity_at` is bumped on any change to the sheet or its expenses and sorts Home and the
  sheets list.
- `expenses(id, sheet_id → sheets, created_by → users, status CHECK IN ('draft','ready','void'),
  amount INTEGER NULL, currency, item NULL, category NULL, spent_on TEXT, note NULL, created_at,
  updated_at)`, index on `(sheet_id, spent_on)`; `currency` is always `VND`.
- `expense_events(id INTEGER PRIMARY KEY, expense_id → expenses, user_id → users, kind, detail,
  at)`, index on `(expense_id, at)`; `detail` holds the changed field names of an edit.

Endpoints (all require a session; `month` is `YYYY-MM`). Totals keep the per-currency shape
(`{ "VND": 777000 }`) so the API does not change if more currencies return:
- `GET /api/summary?month=` — Ready totals and Ready count for the month and the month before.
- `GET /api/sheets?month=` — the user's sheets with that month's Ready totals.
- `POST /api/sheets`, `GET /api/sheets/:id[?month=]`, `PATCH /api/sheets/:id` — create, read,
  rename. `currency` is optional and may only be `VND`.
- `GET /api/sheets/:id/expenses?month=` — that month's expenses of the sheet (all statuses); the
  client derives the filtered totals from it.
- `POST /api/sheets/:id/expenses` — create, with `status` `draft` or `ready`.
- `GET /api/expenses/:id` — the expense with its sheet name and history.
- `PATCH /api/expenses/:id` — edit fields (refused for Void, and for Ready if it would become
  incomplete).
- `POST /api/expenses/:id/status` — `{ to }`, following the status table.
- `DELETE /api/expenses/:id` — only for a Void expense (`409 invalid_transition` otherwise);
  removes the expense and its events in one batch, bumps the sheet's `activity_at`, answers `204`.

## Tasks
- [x] Shared money module (parse input, format for display, sums) with unit tests; categories
      list with keys and icons.
- [x] Migration `0002_sheets.sql` (`sheets`, `expenses`, `expense_events`); check it applies on
      the `node:sqlite` test shim and locally.
- [x] Server: sheet endpoints (create, list with month totals, read, update) with owner checks and
      tests, including the `404` for other users.
- [x] Server: expense create, read, edit and status endpoints with validation, the status rules,
      history events and `activity_at`, with tests for every row of the status table.
- [x] Server: `GET /api/summary` with tests (only Ready counts, previous month).
- [x] Client: bottom navigation, avatar menu with sign out, new / edit sheet page, sheets list
      with search.
- [x] Client: Home with the month card, "Sổ của bạn" and the empty state.
- [x] Client: sheet detail (month stepping, day groups, category chips, search, total, empty state).
- [x] Client: add / edit expense form with field errors and summary, sheet picker, the three
      save buttons.
- [x] Client: "Thêm khoản chi" on Home and Statistics (all sheets) opens the form without a
      sheet (`/expenses/new`); the "Chọn sổ" step with "Sổ mới" before saving.
- [x] Client: expense detail with status buttons, banners and history.
- [x] VND only and Vietnamese UI: money module and API limited to VND, every message and screen in
      Vietnamese per `specs/ui-copy-vi.md`, currency choices removed, tests updated.
- [x] Void expenses: "Xóa vĩnh viễn" with confirmation and `DELETE /api/expenses/:id`; Void
      only goes back to Draft (no Void → Ready); tests.
- [x] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

## Open questions
- None.

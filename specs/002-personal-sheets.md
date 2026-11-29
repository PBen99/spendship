# 002 – Personal sheets & expenses

Status: in progress

## Goal
A signed-in user can keep their own spending: create private sheets, add expenses to them, see
what they spent this month, and keep unfinished entries as drafts that do not count yet. This
replaces the empty placeholder home from spec 001 and decides how money is stored for every
later spec.

Design reference: row `002` in `design/canvas/` (screens Home, Home · no sheets yet, Sheets list,
Sheet detail, Sheet · no expenses, Add expense · missing fields, Expense detail). The create-sheet
page follows the top part of `NewSheetPeople.dc.html` (row 005) without the people and sharing
sections. `AddExpense.dc.html` (offline) belongs to spec 004.

## Behaviour
- **Home.** Shows the greeting, a "Spent in ‹month›" card and "Your sheets" (the 3 sheets with the
  most recent activity, with "See all"). Quick actions: Add expense and New sheet.
  - The card shows the Ready total of the current month across all the user's sheets. The headline
    is the currency with the most Ready expenses this month (ties: order of the currency list
    below); every other currency is listed on the line below ("+ EUR 36.50 in another currency",
    "+ EUR 36.50, USD 12.00 in other currencies"). Under it: the number of Ready expenses this
    month, and "vs. ‹last month›" as the change of the headline currency in whole percent ("—" when
    last month had no Ready expense in that currency).
  - With no sheets: the "No sheets yet" state with a "Create a sheet" button; the card shows
    "VND 0" and "Your monthly total shows here once you add an expense."
  - Add expense opens the form for the sheet with the most recent activity; the sheet name under
    the amount is a picker to choose another sheet. With no sheets it opens New sheet instead.
- **Sheets list.** All the user's sheets, most recent activity first, each with its name,
  "Private" and this month's Ready total in the sheet's currency ("+ other currencies" under it
  when there are any). A search field filters the list by name as the user types. A "New sheet"
  button opens the create page.
- **Create a sheet.** Name and currency (VND / EUR / USD, default VND). After "Create sheet" the
  user lands on the new, empty sheet. The sheet options button (⋯) on a sheet opens the same form
  to rename it or change its currency; the currency only sets the default for new expenses.
- **Sheet detail.** Shows one month at a time, the current month first. A total card shows that
  month's Ready total ("‹Month› total · ready only") in the sheet currency, other currencies on a
  second line, and arrows to step to the previous or next month. Expenses of the month are listed
  newest date first, grouped by day ("Today · 4 Nov", "Tue · 3 Nov"); within a day the newest
  created comes first. Each row shows the category icon, item, category and amount; a Draft row
  has the Draft badge and "· not counted", a Void row the Void badge and muted, struck-through
  text. Category chips ("All" plus the categories used in that month) and the "Search item or
  note" field filter the list and the total together. Tapping a row opens the expense detail.
  With no expenses at all: "No expenses yet" and "Add first expense".
- **Add an expense.** Amount (with a currency button, default the sheet currency), item, date
  (default today), category and an optional note. "Save expense" saves it as Ready; "Save draft"
  saves it as Draft. If Save expense finds problems, each field shows its message, the top shows
  "‹N› field(s) need attention. You can still save it as a draft.", and nothing is saved.
- **Expense detail.** Item, amount, status badge and a banner explaining the status; category,
  date, sheet, "Created by: You" and notes; a History list (newest first); and two buttons whose
  meaning depends on the status (table below). An edit button opens the form for Draft and Ready
  expenses; a Void expense must be restored before it can be edited.
- **Edit an expense.** Same form, filled in. A Draft offers "Save draft" and "Save expense" (the
  latter makes it Ready); a Ready expense offers one "Save changes" button and stays Ready, so it
  must stay complete.

### Money and currencies
- Amounts are stored as integers in the currency's minor unit, never as floating point: VND has
  0 decimals, EUR and USD have 2 (EUR 36.50 is stored as `3650`). Supported currencies: **VND,
  EUR, USD**, kept in one shared list with their decimals; adding one later is a change to that
  list only.
- One currency per expense. Totals are always per currency and never converted; a place that has
  room for one number shows one currency and lists the others separately.
- The amount must be above 0 and at most 12 digits in minor units. Input accepts digits, grouping
  separators and, for 2-decimal currencies, up to 2 decimals with `.` or `,`. Decimals on a VND
  amount are an error ("VND has no decimals."). Display: currency code, then the number grouped
  in thousands, with the currency's decimals ("VND 4,280,000", "EUR 36.50").

### Status
| From | Allowed | Buttons on the detail page |
|---|---|---|
| Draft | → Ready (only if complete), → Void | "Void", "Mark as ready" |
| Ready | → Draft, → Void | "Void", "Back to draft" |
| Void | → Draft, → Ready (only if complete) | "Back to draft", "Restore as ready" |

- **Only Ready expenses count** in any total (Home, sheets list, sheet detail, and statistics in
  spec 003). Draft and Void never count.
- *Complete* means: amount above 0, an item and a category. A Draft may miss any of these but
  needs at least an amount or an item. "Mark as ready" / "Restore as ready" on an incomplete
  expense opens the edit form with the missing fields marked; "Save expense" there saves the
  changes and makes it Ready in one step (for a Void expense this is the restore, so it is the one
  way a Void expense reaches the form).
- Banners: Draft "Draft: not counted in totals or statistics until you mark it ready."; Ready
  "Ready: counted in the ‹month› total and statistics."; Void "Void: kept for the record, never
  counted. Restore it to use it again."
- History records: "Created as draft" / "Created as ready", "Edited ‹changed fields›", "Marked as
  ready", "Moved back to draft", "Voided", "Restored as draft", "Restored as ready", each with
  date and time.

### Categories
- A fixed built-in list for the MVP, stored as a stable key, each with its own icon:
  Food (`food`), Groceries (`groceries`), Transport (`transport`), Home (`home`), Stay (`stay`),
  Fun (`fun`), Shopping (`shopping`), Health (`health`), Other (`other`). User-defined categories
  are not part of the MVP; the key leaves room to add them later.

### Rules
- Sheet name: 1–50 characters after trimming. Item: 1–80 characters. Note: up to 500 characters.
- Date: a calendar date (`YYYY-MM-DD`, no time, no time zone). "Today" and "this month" are the
  user's local date on the device; the client sends the month it means, so the server never
  guesses a time zone.
- Access: in this spec a sheet and its expenses are visible to and changeable by their owner
  only. Any other user, or a sheet or expense that does not exist, gets `404` (the same answer, so
  ids reveal nothing). All write requests go through the `Origin` check from spec 001.
- Nothing is deleted in this spec: an expense is voided instead, and sheets stay.

## Acceptance criteria
- [ ] A user with no sheets sees the empty Home; after creating a sheet with a name and currency
      they land on its empty page, and it appears on Home and in the sheets list.
- [ ] Creating or renaming a sheet with an empty or over-long name shows a message next to the
      field and saves nothing.
- [ ] "Save expense" with a missing amount, item or category saves nothing and shows the message
      for each field plus the summary; "Save draft" with the same input saves a Draft.
- [ ] An amount of `36.5` in EUR is stored as `3650` and shown as "EUR 36.50"; `1.5` in VND is
      refused; `0` is refused in every currency.
- [ ] Only Ready expenses count: adding a Draft or voiding a Ready expense leaves (or makes) the
      Home card, the sheets list and the sheet total equal to the sum of Ready expenses only.
- [ ] Totals in different currencies are shown separately and never added together.
- [ ] Every transition in the status table works from the detail page, an incomplete expense
      cannot become Ready (also refused by the API), and a Void expense cannot be edited.
- [ ] Each create, edit and status change adds the matching History line with date and time;
      an edit names the changed fields.
- [ ] The sheet detail groups expenses by day, steps between months, and the category chips and
      search filter both the list and the total.
- [ ] The Home card shows the headline currency, the other currencies, the Ready count and the
      change against last month as described; "—" when last month has nothing to compare.
- [ ] Another user's sheet or expense id answers `404` for reading and for every change.
- [ ] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme, except the deviations listed below.
- [ ] The new tables are created by a new D1 migration, applied locally and in the deploy
      pipeline as in spec 001.

### Design deviations
- Fixed help lines under fields are left out; only error messages appear there. The phone status
  bar is not drawn.
- Not shown until their spec exists: Synced / Pending sync pill, "Pending sync" count on the Home
  card, pending badges and the "1 pending" chip, the offline note under the sheets list and the
  offline sentence in Sheet · no expenses (004); Statistics quick action and tab (003); Settle up
  quick action and owed / owe amounts (007); "I have an invitation" and the username tip (009);
  notifications bell (010); Home search button; Settings tab (012); the "Splitting with friends?"
  card and the Private / Shared tabs on the sheets list (005).
- Sheet · no expenses says "Add your first expense." instead of the offline sentence, and shows no
  floating Add expense button. Home · no sheets drops "or a shared one for a trip or home" from its
  text, since sheets are private in this spec.
- The Add expense form also has "Notes (optional)", taken from `AddExpense.dc.html`.
- The sheet total card gets previous / next month arrows; the design shows only the current month.
- The bottom navigation shows Home and Sheets only. Sign out moves from the placeholder home into
  a menu on the Home avatar until Settings exists.
- The category chips in the design use a few sample names; the app uses the fixed list above.

## Out of scope
- Statistics (003); offline saving, Pending sync and the offline banner (004).
- Other people on a sheet, shared sheets, splits, balances, settle up (005–007); read-only links,
  invites and roles (008, 009); notifications (010).
- Deleting a sheet or an expense, archiving sheets, user-defined categories, currency conversion,
  receipts or photos, recurring expenses, search across months.
- Preferences such as a default currency for new sheets (012).

## Data model and API
Migration `server/migrations/0002_sheets.sql` (ids are random UUID strings, times epoch ms as in
0001, so spec 004 can let the client create ids):
- `sheets(id, owner_id → users, name, currency, created_at, activity_at)`; `activity_at` is bumped
  on any change to the sheet or its expenses and sorts Home and the sheets list.
- `expenses(id, sheet_id → sheets, created_by → users, status CHECK IN ('draft','ready','void'),
  amount INTEGER NULL, currency, item NULL, category NULL, spent_on TEXT, note NULL, created_at,
  updated_at)`, index on `(sheet_id, spent_on)`.
- `expense_events(id INTEGER PRIMARY KEY, expense_id → expenses, user_id → users, kind, detail,
  at)`, index on `(expense_id, at)`; `detail` holds the changed field names of an edit.

Endpoints (all require a session; `month` is `YYYY-MM`):
- `GET /api/summary?month=` — Ready totals per currency and Ready count for the month and the
  month before.
- `GET /api/sheets?month=` — the user's sheets with that month's Ready totals per currency.
- `POST /api/sheets`, `GET /api/sheets/:id`, `PATCH /api/sheets/:id` — create, read, rename /
  change currency.
- `GET /api/sheets/:id/expenses?month=` — that month's expenses of the sheet (all statuses); the
  client derives the filtered totals from it.
- `POST /api/sheets/:id/expenses` — create, with `status` `draft` or `ready`.
- `GET /api/expenses/:id` — the expense with its sheet name and history.
- `PATCH /api/expenses/:id` — edit fields (refused for Void, and for Ready if it would become
  incomplete).
- `POST /api/expenses/:id/status` — `{ to }`, following the status table.

## Tasks
- [x] Shared money module (currency list with decimals, parse input to minor units, format for
      display, per-currency sums) with unit tests; categories list with keys and icons.
- [x] Migration `0002_sheets.sql` (`sheets`, `expenses`, `expense_events`); check it applies on
      the `node:sqlite` test shim and locally.
- [x] Server: sheet endpoints (create, list with month totals, read, update) with owner checks and
      tests, including the `404` for other users.
- [x] Server: expense create, read, edit and status endpoints with validation, the status rules,
      history events and `activity_at`, with tests for every row of the status table.
- [x] Server: `GET /api/summary` with tests (only Ready counts, per currency, previous month).
- [x] Client: bottom navigation (Home, Sheets), avatar menu with Sign out, New sheet / edit sheet
      page, sheets list with search.
- [x] Client: Home with the month card, "Your sheets" and the empty state.
- [x] Client: sheet detail (month stepping, day groups, category chips, search, total, empty state).
- [x] Client: add / edit expense form with field errors and summary, sheet picker, Save draft /
      Save expense / Save changes.
- [x] Client: expense detail with status buttons, banners and history.
- [ ] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

## Open questions
- None.

# 020 – Recurring expenses

Status: done

## Goal
Rent, electricity and water, phone plans and subscriptions come back every day, month or year,
and they are the expenses people forget to write down. The owner of a sheet can now set such an
expense once. Spendship adds it to the sheet on each due date. When the amount changes every time
(electricity, water), the owner leaves it empty: on the due date Spendship adds a Draft and sends
a notification asking for the amount.

No design screen exists. The page reuses the layout of "Thành viên", and the form reuses the
expense form of spec 002 and the split steps of spec 006.

Depends on spec 019 being merged: its migration `0011_friends.sql` rebuilds `notifications`, and
this spec rebuilds it again.

## Behaviour

### Who
- Only the owner of a sheet (spec 009) sees and manages its recurring expenses. "Người chỉnh sửa"
  and "Người xem" do not see the menu item, and the API answers them `404`.
- Every expense created from a rule has the owner as its creator (`created_by`), so a Draft
  created from it is the owner's Draft (spec 009: drafts are seen only by their creator).

### Where
- The sheet options menu ("Tùy chọn sổ") gets a third item, "Khoản chi định kỳ", after "Sửa sổ"
  and "Thành viên". It opens the page "Khoản chi định kỳ" (`/sheets/:id/recurring`, page level 2)
  with the sheet's name as its sub-line.
- The page lists the sheet's rules, the ones with the nearest next date first and paused ones
  last. Each row shows:
  - the item and the category icon;
  - the schedule: "Hàng ngày", "Hàng tháng · ngày 5", "Hàng năm · 15/3";
  - the amount, or "Điền khi đến hạn" when it has none;
  - "Lần tới: T6 · 5/12", or the badge "Đã tạm dừng".
- Tapping a row opens "Sửa khoản định kỳ". The button "Thêm khoản định kỳ" opens "Khoản định kỳ
  mới".
- Empty page: "Chưa có khoản chi định kỳ" / "Tiền nhà, điện nước, gói cước… sẽ tự được thêm vào
  sổ khi đến hạn."
- The page and the form need the connection. Offline, the page shows "Cần kết nối mạng để sửa
  khoản định kỳ." and nothing can be changed.

### The form
- Fields:
  - **"Số tiền"**: optional, with the money rules of spec 002. Hint under it: "Để trống nếu mỗi
    lần một khác. Bạn sẽ được nhắc điền khi đến hạn."
  - **"Nội dung"** and **"Danh mục"**: required, with spec 002's messages ('Nhập tên ngắn, ví dụ
    "Ăn trưa".' and "Chọn danh mục để khoản chi hiện trong thống kê."). They make every created
    expense complete except for its amount.
  - **"Ghi chú"**: optional.
  - **"Lặp lại"**: "Hàng ngày", "Hàng tháng" or "Hàng năm". The default is "Hàng tháng".
  - **"Bắt đầu từ"**: a date, default today, not before today ("Ngày bắt đầu không được trước hôm
    nay."). It is the first due date and sets the day of the month or of the year.
  - **"Kết thúc"**: "Không kết thúc" (default) or "Vào ngày", which opens "Đến ngày": a date after
    the start ("Ngày kết thúc phải sau ngày bắt đầu."). The last expense is the one due on or before
    that date.
- On a shared sheet the form also has "Người trả" (default "Bạn") and a split, as in spec 006:
  - With an amount: saving opens spec 006's "Chia tiền" step ("Chia đều" or "Chia theo mục"; the
    exact split must add up to the amount), and "Lưu cách chia" saves the rule.
  - Without an amount: only "Chia đều", among the members ticked in the form under "Chia tiền". The
    line "Khoản chưa có số tiền chỉ chia đều được." explains why. The list opens and closes as the
    amount is emptied or filled.
  - A private sheet has neither field.
- With "Hàng tháng" and a start day of 29, 30 or 31, the line "Tháng nào không có ngày ‹n› sẽ dùng
  ngày cuối tháng." shows under "Bắt đầu từ". With "Hàng năm" on 29/2: "Năm không nhuận sẽ dùng
  ngày 28/2."
- Buttons: "Tạo khoản định kỳ" (new) or "Lưu thay đổi" (edit). Editing also offers "Tạm dừng" /
  "Tiếp tục" and "Xóa". A paused rule shows a banner: "Khoản định kỳ đang tạm dừng.", or "Hãy sửa
  người trả và cách chia trước khi tiếp tục." when it paused by itself.

### Due dates
- Dates are days in Vietnam (`Asia/Ho_Chi_Minh`, UTC+7).
- Daily: every day from the start. Monthly: the start's day of the month, or the month's last
  day when it has fewer days. Yearly: the start's day and month; 29/2 becomes 28/2 in other years.
- Spendship adds the due expenses once a day at 08:00 Vietnam time, so pushes do not arrive at
  night. An expense due today and created at 08:00 has today's date.
- If a run is missed (an outage), the next run adds every missed date, each with its own date.
  A date is never added twice for the same rule.

### What is created
- **With an amount:** a Ready expense with the rule's item, category, note, amount, payer and
  split, dated on the due date.
- **Without an amount:** a Draft with the same values and no amount, split equally among the
  ticked members once the amount is filled in.
- Its history starts with "Tự tạo từ khoản định kỳ". On the sheet list and the expense detail it
  carries a small repeat icon, labelled "Khoản chi định kỳ", while its rule exists.
- From then on it is an ordinary expense: it can be edited, moved to Draft, voided or deleted
  (spec 002). That changes neither the rule nor the next dates.

### Notifications
This spec adds three kinds to spec 010. They are the only kinds about something nobody did by
hand: they go to the owner although the rule is theirs. They are pushed like every other kind
(a push from the daily run needs `APP_ORIGIN`, below).

| Kind | When | Title | Sub-line | Opens |
|---|---|---|---|---|
| `recurring` | a Ready expense was added | "Đã thêm ‹nội dung› định kỳ" | "‹số tiền› · ‹sổ›" | the expense |
| `recurring_due` | a Draft without amount was added | "Đến hạn ‹nội dung›: hãy điền số tiền" | "Khoản nháp · ‹sổ›" | the Draft's edit form (`?ready=1`), amount focused |
| `recurring_paused` | a rule paused by itself (below) | "Đã tạm dừng ‹nội dung› định kỳ" | "‹tên› không còn trong sổ · ‹sổ›" | "Sửa khoản định kỳ" |

- When a run adds several dates of one rule, the owner gets one notification for the newest.
- In the "Thông báo" list the first two show the repeat icon, the third the warning icon.
- Members with a share or who paid also get spec 010's `expense` notification ("‹tên chủ sổ› đã
  thêm ‹nội dung›") when the expense becomes Ready: at once for a rule with an amount, and when
  the owner saves the Draft as Ready for one without.

### Pause, resume, edit, delete
- "Tạm dừng" stops new expenses; the row shows "Đã tạm dừng". "Tiếp tục" picks up at the next due
  date from today. Dates missed while paused are not added.
- A rule pauses by itself when its payer or a member in its split is removed from the sheet
  (`removed_at`, spec 005), and the owner gets the notification above. "Tiếp tục" is refused with
  "Hãy sửa người trả và cách chia trước khi tiếp tục." until the rule no longer names a removed
  member. A member who only leaves ("Rời sổ", spec 009) stays a name-only participant and pauses
  nothing.
- Edits apply from the next due date. Expenses already created keep their values. Changing
  "Bắt đầu từ" or "Lặp lại" recomputes the next date from the new start.
- "Xóa" asks "Xóa khoản định kỳ ‹nội dung›?" / "Các khoản chi đã tạo vẫn ở lại trong sổ. Sẽ không
  có khoản mới." with "Xóa" (danger) and "Giữ lại". Created expenses stay and lose the repeat
  icon; their history line stays.
- A rule whose end date has passed stays in the list as "Đã kết thúc" until it is deleted.
- Deleting the sheet deletes its rules.

## Acceptance criteria
- [x] Only the owner sees "Khoản chi định kỳ" in "Tùy chọn sổ"; an editor, a viewer and a
      stranger get `404` from every recurring API.
- [x] The form checks item, category, start and end dates and, on a shared sheet, the split; a
      rule without amount only allows "Chia đều".
- [x] Due dates: daily; monthly on 31 gives 30/4, 28/2 (29/2 in a leap year) and 31/5; yearly
      on 29/2 gives 28/2 in other years. Tested in Vietnam days, including a run at 00:30 UTC+7.
- [x] A run adds a Ready expense for a rule with an amount and a Draft without amount for one
      without, dated on the due date, created by the owner, with the rule's payer and split, and
      the history line "Tự tạo từ khoản định kỳ".
- [x] Running twice on the same day adds nothing the second time; a run after three missed days
      of a daily rule adds the three dates and sends one notification.
- [x] The owner gets the `recurring` notifications in the table, pushed, and each opens its
      target; members with a share get the `expense` notification when the expense is Ready.
- [x] "Tạm dừng" / "Tiếp tục" work without backfilling; removing the payer or a split member
      pauses the rule and notifies the owner; "Tiếp tục" is refused until it is fixed.
- [x] Editing changes only future expenses; deleting a rule keeps its expenses without the icon;
      the end date stops the rule and the row shows "Đã kết thúc".
- [x] Offline, the page shows the message and changes nothing.
- [x] Typecheck, tests and build pass.

## Out of scope
- Weekly schedules (added by spec 021), "every N days/months" schedules, several days per month, working days only.
- Rules for anyone but the owner, and showing rules to members.
- Creating a rule from the expense form ("Lặp lại" while adding an expense) or from an existing
  expense.
- Reminders before the due date, and reminders for drafts that stay unfilled.
- Backfilling dates before today, or dates missed while paused.
- A different time than 08:00 (added by spec 021), or per-user time zones.

## Data model and API
- Migration `0012_recurring.sql`:
  - `recurring_rules`: `id`, `sheet_id` (cascade), `item`, `category`, `amount` (NULL = filled in
    on the due date), `note`, `paid_by` (participant), `split_method`, `frequency` (`daily`,
    `monthly`, `yearly`), `start_on`, `end_on` (NULL), `next_on`, `paused_at`, `pause_reason`
    (`manual`, `member_removed`), `created_at`, `updated_at`. Index on (`next_on`) for active rules.
  - `recurring_rule_shares`: `rule_id` (cascade), `participant_id`, `amount` (NULL for an equal
    split); primary key (`rule_id`, `participant_id`).
  - `recurring_runs`: `rule_id` (cascade), `due_on`, `expense_id`, primary key (`rule_id`,
    `due_on`): the guard against adding a date twice.
  - `expenses.recurring_rule_id` → `recurring_rules(id) ON DELETE SET NULL`, for the icon.
  - `notifications` rebuilt once more with `recurring`, `recurring_due` and `recurring_paused` added
    to the `kind` check.
  - `recurring_rule_shares.participant_id` cascades and `recurring_rules.paid_by` is set to NULL
    when a participant row is deleted (spec 005's merge), after the rule has been paused.
- The owner of the rule is the sheet's owner; rules store no user.
- API, all owner-only and through the `Origin` check:
  - `GET /api/sheets/:id/recurring`, `POST /api/sheets/:id/recurring`, `GET /api/recurring/:id`,
    `PATCH /api/recurring/:id` (all fields, or `{ paused: true|false }` alone; resuming a rule that
    names a removed member answers `409` with `errors.form`), `DELETE /api/recurring/:id`.
  - Expense JSON gets `recurring: true` while its rule exists.
- Scheduling: a Cron Trigger in `wrangler.jsonc` (`"triggers": { "crons": ["0 1 * * *"] }`, 01:00
  UTC = 08:00 in Vietnam) calls a `scheduled` handler exported next to the Hono app. It takes the
  active rules with `next_on` on or before today (Vietnam), and per rule writes in one D1 batch:
  the expenses, shares, history, `recurring_runs` rows (`INSERT OR IGNORE`), the notifications and
  the new `next_on`. Pushes go out afterwards with `ctx.waitUntil`. At most 400 dates per rule per
  run, so one broken rule cannot stall the run.
- The Worker's default export becomes `{ fetch, scheduled }`; the Hono app is the named export `app`.
- Pushes from the daily run have no request to take the app's address from: the Worker variable
  `APP_ORIGIN` (the app's `https://` address, set in `server/wrangler.jsonc`) gives it. Without it the notifications are only
  stored, not pushed.
- Removing a participant (spec 005) pauses the rules that name them in the same batch.
- Local runs: `wrangler dev --test-scheduled`, then `curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=0+1+*+*+*"` (the older `/__scheduled` path is taken by the SPA assets).

## Tasks
- [x] Copy: add the texts above to `ui-copy-vi.md`.
- [x] Migration `0012_recurring.sql` and its test in `server/test/migrations.test.ts`.
- [x] Due-date function (daily, monthly, yearly; month ends; 29/2; Vietnam day), with unit tests.
- [x] Rules API (list, create, edit, pause/resume, delete) with owner-only checks and tests.
- [x] `scheduled` handler and Cron Trigger: create expenses, guard against duplicates, catch up,
      notify and push, with tests.
- [x] Pause rules when a participant is removed, with the notification.
- [x] Client: menu item, page, form (shared and private sheets), delete confirmation, offline
      state.
- [x] Client: repeat icon on expense rows and detail; the `recurring` notifications and their
      targets, including the Draft's edit form with the amount focused.
- [x] Update notes pointing here: spec 002 and 007 out of scope ("recurring"), spec 010's
      "never the user's own action" rule and its own-draft deviation.
- [x] Manual check: rules with and without amount run through `/cdn-cgi/handler/scheduled` in the
      browser (list, form, split step, notifications, Draft form, repeat icon); set `Status: done`.
      A push on a phone is left for after the first deploy with `APP_ORIGIN`.
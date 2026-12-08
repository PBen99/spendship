# 021 – Recurring expenses: weekly, time of day, clearer form

Status: done

## Goal
Spec 020's recurring expenses only repeat daily, monthly or yearly, always at 08:00, and the form
only says a past start is wrong when it is saved. People also pay weekly (a cleaner, a market day),
want the expense and its push at their own time, and should see at once that the moment they
picked has already passed. The page's main buttons were also left without their colour.

Builds on spec 020; everything not named here stays as it is there.

## Behaviour

### Buttons
- "Thêm khoản định kỳ" on the list, and "Tạo khoản định kỳ" / "Lưu thay đổi" on the form, are
  primary (green) buttons, like the "Thêm khoản chi" button of the sheet.

### Weekly
- "Lặp lại" offers "Hàng ngày", "Hàng tuần", "Hàng tháng", "Hàng năm", in that order.
- Weekly: every 7 days from the start, so on the start's day of the week.
- The row's schedule reads "Hàng tuần · Thứ Hai".

### Time of day
- The form gets **"Giờ"** next to "Bắt đầu từ": a time (hours and minutes, Vietnam time). Default
  08:00. Every due date is created at that time.
- A new rule starts today when 08:00 is still ahead, otherwise tomorrow.
- The run happens every 5 minutes instead of once a day at 08:00: an expense is added at most
  5 minutes after its time, still dated on its due date.
- The row's schedule ends with the time, without a leading zero: "Hàng ngày · 8:00",
  "Hàng tháng · ngày 5 · 19:30". The next date too: "Lần tới: T6 · 5/12 · 8:00".
- Rules from spec 020 keep 08:00.

### No moment in the past
- The start date and time together must not be before now (Vietnam). The form checks it as soon
  as the date or the time changes, not only on saving:
  - a date before today: "Ngày bắt đầu không được trước hôm nay." under "Bắt đầu từ";
  - today with a time that has passed: "Giờ này đã qua. Chọn giờ muộn hơn." under "Giờ".
- The date picker does not offer days before today. The server checks the same.
- Editing a rule whose start is already past keeps that start without a message, as in spec 020.
  Changing only its time then applies from the next due date whose time is still ahead.

### Next date
- Changing "Bắt đầu từ", "Lặp lại" or "Giờ" recomputes the next date: the first due date whose
  date and time are not before now. "Tiếp tục" does the same.

## Acceptance criteria
- [x] The list's add button and the form's save button are green (`.btn.primary`).
- [x] Weekly dates: every 7 days from the start, across month and year ends; label
      "Hàng tuần · ‹thứ›".
- [x] A rule with time 19:30 is not added by a run at 19:25 and is added by a run at 19:30 on its
      due date; missed dates are still caught up, each once.
- [x] Rules from spec 020 get 08:00 and keep their people, runs and expenses through the migration.
- [x] The API refuses a start before now with the two messages; the form shows them as soon as the
      date or time is picked.
- [x] Changing the time recomputes the next date; resuming starts at the next moment ahead.
- [x] Typecheck, tests and build pass; checked in the browser.

## Out of scope
- Several times or days per period, "every N weeks", per-user time zones.

## Data model and API
- Migration `0013_recurring_weekly_time.sql` rebuilds `recurring_rules` with `weekly` in the
  `frequency` check and `at_time TEXT NOT NULL DEFAULT '08:00'` ("HH:MM", Vietnam). Dropping the old
  table would cascade into `recurring_rule_shares`, `recurring_runs` and
  `expenses.recurring_rule_id`, so the migration copies those aside and puts them back.
- Rule JSON and bodies get `atTime` ("HH:MM"); a body without it means 08:00.
- Cron Trigger `"*/5 * * * *"`. A rule is due when `next_on` is before today, or is today with
  `at_time` not after the current time.

## Tasks
- [x] Copy in `ui-copy-vi.md`.
- [x] Migration 0013 and its test.
- [x] Weekly and time in the shared due-date and check functions, with unit tests.
- [x] API and run: `atTime`, due by time, reschedule on time change; cron every 5 minutes; tests.
- [x] Client: green buttons, "Hàng tuần", "Giờ", checks on change, default start.
- [x] Spec 020: point its out-of-scope lines (weekly, 08:00) here.
- [x] Browser check; set `Status: done`.

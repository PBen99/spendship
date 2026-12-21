# 026 – Who owes whom in a period

Status: in progress

## Goal
"Thanh toán" (spec 007) shows who owes whom over the whole life of a sheet. A long-running sheet
(a shared flat, a group that eats out every week) also wants to know who owes whom for one period
only: "tháng 11 ai nợ ai?", or "từ 1/12 tới giờ ai trả gì cho ai". This spec adds a read-only page
"Xem trước" next to "Thanh toán" that computes the balances and the fewest transfers from the
expenses (and, if chosen, the payments) dated inside a period.

UI copy follows `specs/ui-copy-vi.md` (section "Who owes whom in a period (spec 026)").

## Behaviour
- **Entry.** The shared sheet's action row (spec 007) gains "Xem trước" right after "Thanh toán":
  "Thêm", "Thành viên", "Thanh toán", "Xem trước", "Thống kê" (viewers have no "Thêm"). It opens
  `/sheets/:id/period`.
- **Period.** Chips "Tháng này" (default), "Tháng trước", "Toàn bộ" and "Tùy chọn". "Tùy chọn"
  opens (animated, spec 015) two date fields "Từ ngày" and "Đến ngày", prefilled with the period
  that was shown; both days count. An end before the start shows "Đến ngày phải từ ngày bắt đầu trở
  đi." under "Đến ngày" and keeps the last result on screen.
- **Payments as a filter.** A switch "Tính các khoản đã trả", on by default:
  - on: Ready expenses dated in the period plus payments dated in the period, so the page shows what
    is still open for that period ("còn ai nợ ai"); help "Trừ các thanh toán có ngày trong kỳ.";
  - off: Ready expenses dated in the period only, so the page shows what the period produced,
    before any payment ("phát sinh"); help "Chỉ tính khoản chi đã chốt trong kỳ.".
- **What the page shows.**
  - Title "Xem trước", sub-line "‹sheet› · ‹kỳ›" where ‹kỳ› is "Tháng 11", "Toàn bộ" or
    "1/11 – 15/11" (with the year, "1/11/2025 – 15/1/2026", when the two days are not in the current
    year); a "Tùy chọn" with only one day reads "Từ 1/11" or "Đến 15/11", with none "Toàn bộ".
  - Summary line "‹n› khoản chi · tổng ‹x›", plus " · đã trả ‹y›" when the switch is on and the
    period has payments.
  - Section "Ai trả ai": one card per suggested transfer, same title, order and colour as on
    "Thanh toán" ("Huy trả bạn", "Bạn trả Huy", "Mai trả An"), with no buttons.
  - Section "Số dư từng người": every participant with a balance that is not 0 in the period,
    "+ ‹x› sẽ nhận" / "− ‹x› cần trả", with the sub-line "Đã chi ‹x› · Phần ‹y›" and, when the switch
    is on and they are not 0, " · Đã trả ‹z›" / " · Đã nhận ‹z›".
  - With no Ready expense and no counted payment in the period: "Không có khoản chi trong kỳ này." /
    "Chọn kỳ khác để xem." With some, but every balance 0: "Không ai nợ ai trong kỳ này."
  - A note at the bottom: "Chỉ để xem. Ghi nhận thanh toán ở trang Thanh toán." with the link
    "Mở Thanh toán".
- **State in the address.** The period and the switch live in the URL (`?p=this|last|all|custom`,
  `from`, `to`, `paid=0`), so back navigation and a reload keep them.
- Fresh numbers when coming back to the tab follow spec 007.

### Rules
- A period's balance of a person is computed like spec 007's balance, counting only Ready expenses
  with `spent_on` in the period and, when payments count, only payments with `paid_on` in the
  period. Each expense and each payment adds up to 0 across people, so a period's balances add up
  to 0 and `fewestTransfers` applies unchanged.
- "Tháng này" and "Tháng trước" are calendar months of the device's local date. "Toàn bộ" has no
  bounds; with payments on it equals "Thanh toán".
- The page is read-only: no "Đánh dấu đã trả", "Mã QR" or "Tôi đã trả". Payment limits stay on the
  whole-sheet balance (spec 007).
- Access is the balances' access: anyone who can read the sheet (owner, editor, viewer; spec 009),
  `404` otherwise.

## Acceptance criteria
- [ ] With expenses in November and December, "Tháng 11" shows only November's expenses in the
      balances and transfers; the balances add up to 0.
- [ ] A payment dated in December does not change November; with the switch off, November's and
      December's payments are both ignored; with it on, December's payment reduces December's debt.
- [ ] Drafts and Void expenses never count; another sheet's expenses and payments never count.
- [ ] "Toàn bộ" with payments on shows the same transfers as "Thanh toán".
- [ ] "Tùy chọn" counts both end days; an end before the start shows the field message and the API
      answers `400`; a bad date answers `400`.
- [ ] The page has no record, QR or claim buttons; "Mở Thanh toán" opens "Thanh toán".
- [ ] "Xem trước" appears after "Thanh toán" on a shared sheet for owner, editor and viewer; the
      period and switch survive a reload.
- [ ] The "Tùy chọn" fields open and close animated; reduced motion turns it off; light and dark
      themes look right; the five actions fit a 375 px wide screen.

## Out of scope
- The guest page of a read-only link (spec 008); sharing a period summary ("Chia sẻ tóm tắt").
- Recording a payment against a period, or tying payments to expenses.
- Filtering by category or person; periods across sheets.

## Data model and API
No migration (`expenses_sheet_day` and `payments (sheet_id, paid_on)` indexes already exist).

`GET /api/sheets/:id/balances` takes optional query parameters:
- `from`, `to`: `YYYY-MM-DD`, both inclusive, either may be absent (open-ended). A bad date answers
  `400 {"errors":{"from"|"to":"Nhập ngày hợp lệ."}}`; `to` before `from` answers
  `400 {"errors":{"to":"Đến ngày phải từ ngày bắt đầu trở đi."}}`.
- `payments=0`: leave payments out (`sent` and `received` are 0, `payments` is empty).
- The response keeps its shape; `total`, `balances` and `payments` are those of the period, and it
  adds `expenseCount` (Ready expenses counted). Without parameters it is unchanged apart from
  `expenseCount`.

Shared code: `participantBalances(db, where, binds, period?)` filters its sums by the period;
`parseBalancePeriod(query)` in `server/src/shared/balances.ts` validates the parameters (unit
tests).

## Tasks
- [x] Glossary: this spec's terms in `specs/ui-copy-vi.md`.
- [x] Shared: `parseBalancePeriod`; unit tests.
- [x] Server: period and `payments=0` on the balances endpoint, `expenseCount`; tests incl. the
      acceptance cases, `400` and `404`.
- [x] Client: "Xem trước" page (chips, "Tùy chọn" fields, switch, transfers, balances, empty
      states, URL state) and the fifth action on the shared sheet.
- [ ] Manual check in the browser, light and dark, 375 px; set `Status: done` after review.

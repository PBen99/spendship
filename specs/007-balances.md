# 007 – Balances and settling up

Status: in progress

## Goal
Once a shared sheet records who paid (005) and who shares each expense (006), the people on it
want to know who owes whom and to settle with as few bank transfers as possible. This spec
computes each person's balance in a sheet from its Ready expenses, turns the balances into the
smallest set of transfers ("Mai trả Linh 300.000 ₫"), shows the owner's balance on Home, the
sheets list and the shared sheet, lets the owner record a payment (in full or in part) and undo
it, and lets the owner save a bank account so the others can pay by scanning a VietQR code or by
reading the share summary pasted into a chat. It also adds the balance parts of the participant
pages that 005 and 006 left out.

Balances belong to one sheet: debts in one sheet never offset debts in another.

The owner is still the only person who reads or changes a sheet (spec 005). UI copy follows
`specs/ui-copy-vi.md` (section "Balances and settling up (spec 007)").

Design reference: row `007` in `design/canvas/` (screens Settle up, Record payment, Share
summary; the row note lists Payment info as a missing screen, specified here) and, from rows
`002` and `005`, Home, Sheets list, Shared sheet, People and Remove a participant for the
balance parts those specs left out.

## Behaviour
- **Balance of a person in a sheet.** What they paid for Ready expenses, minus their parts of
  Ready expenses, plus payments they made, minus payments they received. Positive means the
  others owe them ("sẽ nhận"), negative means they owe ("cần trả"), zero means they are done. The
  balances of a sheet always add up to 0.
- **Fewest transfers.** From the balances, the app suggests who pays whom so that everyone ends at
  0 with the fewest transfers. A suggested transfer can be between two people who never shared an
  expense (Mai pays the owner although she only shared with An). The suggestion is recomputed
  whenever an expense or a payment changes, so it is a plan, not a record.
- **The owner's balance.** Positive reads "Bạn sẽ nhận", negative "Bạn nợ", zero "Đã thanh toán
  xong".
- **Shared sheet page.** Above the month view of spec 002 sits a balance card ("Số dư của bạn ·
  Chủ sổ", the participant avatars that open "Thành viên", the balance as "+ 450.000 ₫" /
  "− 120.000 ₫" / "0 ₫" with its label, and "Tổng chuyến đi ‹x›": the whole Ready total of the
  sheet, all months). Under it a row of actions: "Thêm" (new expense), "Thành viên", "Thanh toán"
  and "Thống kê" (Statistics scoped to this sheet, spec 003).
- **Home and the sheets list.** A shared sheet's row shows the owner's balance instead of the
  month total: "+ 450.000 ₫" with "bạn sẽ nhận" (green) or "− 120.000 ₫" with "bạn nợ" (red).
  When the balance is 0 the row keeps the month total and "tháng này" as before. Private sheets
  are unchanged. Home gains the quick action "Thanh toán" when at least one shared sheet has a
  balance that is not 0 for someone: with one such sheet it opens that sheet's "Thanh toán"; with
  several it opens a list "Chọn sổ" of those sheets with the owner's balance on each.
- **"Thanh toán" page.** Title "Thanh toán", sub-line "‹sheet› · ‹n› khoản cần chuyển" (or
  "‹sheet› · đã thanh toán xong").
  - One card per suggested transfer: transfers to the owner first, then from the owner, then
    between others ("Giữa các thành viên khác"), each group largest first. The card reads
    "‹A› trả bạn" / "Bạn trả ‹B›" / "‹A› trả ‹B›" with the amount (green when the owner receives,
    red when the owner pays, neutral otherwise) and the buttons "Chi tiết" and "Đánh dấu đã trả".
    A card where the owner receives also has "Mã QR" when the owner has payment info.
  - "Chi tiết" expands the card: for each of the two people, "Đã chi ‹x›", "Phần của ‹tên› ‹x›",
    "Đã trả ‹x›" / "Đã nhận ‹x›" (payments) and "Số dư ‹±x›".
  - "Mã QR" opens a dialog with a VietQR code for that amount and the transfer note
    "‹sheet› ‹A›", the bank and the masked account ("Vietcombank •••• 4821"), so the owner can
    show it to the payer or save it.
  - Section "Số dư từng người": every participant with a balance that is not 0 (removed ones
    included), "+ ‹x› sẽ nhận" or "− ‹x› cần trả", so the transfers can be checked.
  - With nothing to transfer: "Đã thanh toán xong" / "Không ai nợ ai trong sổ này."
  - Card "Thông tin thanh toán của bạn": with payment info, a VietQR code without an amount,
    "‹ngân hàng› •••• ‹4 số cuối›. Thành viên có thể quét mã này để trả bạn." and the link
    "Sửa thông tin thanh toán"; without it, "Thêm tài khoản ngân hàng để thành viên quét mã trả
    bạn." and the link "Thêm thông tin thanh toán".
  - A header button "Chia sẻ tóm tắt" opens the summary.
  - Section "Lịch sử": the five newest payments ("‹A› đã trả ‹B›", "Bạn đã trả ‹B›", "‹A› đã trả
    bạn"; "‹ngày› · Chuyển khoản" or "· Tiền mặt"; amount) and "Xem tất cả" when there are more,
    which lists every payment newest first. Tapping a payment opens a dialog with its details
    (and note) and "Hoàn tác thanh toán"; confirming deletes it and the balances are recomputed.
- **"Ghi nhận thanh toán".** Opened from "Đánh dấu đã trả". Header "‹A› trả bạn" (or "Bạn trả
  ‹B›", "‹A› trả ‹B›") with "‹sheet› · khoản cần chuyển" and the suggested amount. Fields:
  "Số tiền đã nhận (₫)" (prefilled with the suggested amount; "Số tiền đã trả (₫)" when the owner
  is not the receiver) with the button "Đủ số tiền"; "Trả bằng cách nào?" ("Chuyển khoản" /
  "Tiền mặt", default "Chuyển khoản"); "Ngày" (today); "Ghi chú (không bắt buộc)". The help line
  under the amount reads "Đã thanh toán đủ khoản này.", or for less "Thanh toán một phần. Còn
  ‹x› ₫ cần chuyển." The note reads "Bạn có thể hoàn tác khoản này trong Lịch sử."
  "Xác nhận thanh toán" saves it and goes back to "Thanh toán".
- **Payment info ("Thông tin thanh toán").** One bank account per user, used on every sheet the
  user owns. Reached from the "Thanh toán" card and from the account menu on the Home avatar
  (until Settings, spec 012, takes it over). Fields: "Ngân hàng" (a searchable list of the banks
  that support VietQR, e.g. "Vietcombank", "MBBank"), "Số tài khoản" and "Tên chủ tài khoản"
  (shown in capitals without accents, as banks show it). A live preview of the QR code sits under
  the fields. Buttons "Lưu" and, when info exists, "Xóa thông tin thanh toán" (confirmation
  "Xóa thông tin thanh toán?" / "Mã QR sẽ không còn hiện trong Thanh toán và bản tóm tắt." /
  "Xóa" / "Giữ lại").
- **Share summary ("Chia sẻ tóm tắt").** Intro "Dành cho người chưa có tài khoản. Dán vào bất kỳ
  cuộc trò chuyện nào." A switch "Kèm mã QR thanh toán" ("‹ngân hàng› •••• ‹4 số cuối›"), on by
  default, shown only when the owner has payment info. A preview ("Xem trước tin nhắn") of the
  text: first line "‹sheet› · tổng ‹x›", one line per suggested transfer "• ‹A› trả ‹B› ‹x›" (the
  owner by display name), or "• Đã thanh toán xong"; with the switch on, a last line
  "Chuyển khoản: ‹ngân hàng› · ‹số tài khoản› · ‹TÊN CHỦ TÀI KHOẢN›" and the QR image under the
  preview. Buttons "Sao chép nội dung" (then "Đã sao chép ✓") and "Chia sẻ…" (the device share
  sheet, shown only when the browser has one; it attaches the QR image when the switch is on and
  the browser can share files).
- **Participants (changes to specs 005 and 006).**
  - "Thành viên": each other participant's sub-line adds their balance:
    "Trong 3 khoản chi · cần trả 300.000 ₫" or "· sẽ nhận 120.000 ₫"; nothing when it is 0.
  - "Xóa ‹tên›?": the sub-line adds the same text. "Giữ ‹tên› trong các khoản chi cũ" reads
    "… Số dư và lịch sử được giữ nguyên.": a removed person keeps their balance, and transfers to
    or from them stay on "Thanh toán" until settled. "Chuyển phần của ‹tên› cho người khác"
    (renamed from "Chuyển cho người khác") reads "Dùng khi thêm nhầm ‹tên›. Số dư sẽ được tính
    lại." and also moves their payments to the chosen person; a payment that would then go from a
    person to themselves is deleted.
  - Someone who has no expense but appears in a payment counts as someone with expenses: they can
    be kept or moved, not deleted outright.

- **Fresh numbers when coming back.** Balances and transfers are computed from what the server
  has when a page loads. When the user comes back to the app's tab or window (it becomes visible
  or gets focus again), every page that shows loaded data fetches it again in the background, at
  most once every 5 seconds, and replaces what is shown only when the new data arrives; a failed
  refresh keeps the page as it was, with no error. The expense edit form and the payment info form
  do not refresh, so they never change what the user is typing. There is no refresh button.

### Rules
- Balances are per sheet and count only Ready expenses. Drafts (balanced or not) and Void
  expenses do not count. Balances are computed on read, never stored.
- Fewest transfers: take the people whose balance is not 0, split them into as many groups as
  possible whose balances add up to 0 (a group of k people needs k − 1 transfers), then inside
  each group repeatedly let the person who owes most pay the person owed most. Ties follow sheet
  order (owner first, then by the time they were added), so the same balances always give the
  same transfers. A sheet has at most 20 participants (spec 005), which keeps the search small.
- A payment has a sheet, a payer and a receiver (two different participants of that sheet, active
  or removed), an amount (whole đồng, > 0, the same input rules as an expense amount), a method
  (`bank` or `cash`), a date and an optional note (≤ 500 characters). Its amount may not exceed
  what the payer owes nor what the receiver is owed at the time it is saved ("Nhiều hơn số cần
  chuyển (‹x› ₫).").
- Payments are not spending: totals, the month card and Statistics ignore them (spec 006 rules
  unchanged).
- A sheet has balances to show while it is shared or while anyone's balance in it is not 0 (a
  person removed with "Giữ" can still owe after the sheet becomes private again). Otherwise it is
  a private sheet: no balance card, no "Thanh toán", and a payment is impossible since it has only
  one participant.
- Payment info: bank from the VietQR bank list, account number 6–19 digits, account name 1–50
  characters, stored in capitals without accents (A–Z, digits and spaces). The account number is
  shown masked ("•••• 4821") everywhere except the payment info form, the QR code and a summary
  sent with the switch on.
- The VietQR code follows the NAPAS VietQR format (EMVCo merchant-presented QR: bank BIN, account
  number, "transfer to account" service, VND, optional amount and transfer note, CRC). It is built
  by app code and drawn in the browser; no outside service sees the account or the amounts.
  Transfer notes are cut to 25 characters without accents.
- Access is unchanged: owner only, `404` otherwise, writes through the `Origin` check. Payment
  info is readable and writable only by its user.

## Acceptance criteria
- [ ] With Ready expenses on a shared sheet, "Số dư từng người" shows each person's balance and the
      balances add up to 0; Drafts and Void expenses do not change them; another sheet's
      expenses and payments never do.
- [ ] The suggested transfers bring every balance to 0 with the fewest transfers (balances
      +4 / +3 / −3 / −2 / −2 give 3 transfers, where paying the largest debt first gives 4) and
      are the same on every load.
- [ ] The shared sheet card, Home and the sheets list show the owner's balance with the right sign
      and label; a shared sheet at 0 and every private sheet show the month total as before.
- [ ] Recording a full payment removes that transfer; a partial one leaves the rest and shows the
      "Thanh toán một phần" help; more than allowed, 0 or a bad amount is refused by the form and
      by the API.
- [ ] Undoing a payment from "Lịch sử" restores the balances; editing or voiding an expense after a
      payment recomputes them and the transfers.
- [ ] Payment info can be added, changed and removed; bad input shows the field messages; the
      QR code scans in a Vietnamese banking app to the right bank, account and (on "Mã QR") amount
      and note.
- [ ] "Chia sẻ tóm tắt" produces the text above, with or without the bank line and QR, and copies
      it; "Chia sẻ…" shows only where the browser supports sharing.
- [ ] "Thành viên" and "Xóa ‹tên›?" show each person's balance; "Chuyển phần của ‹tên›…" moves
      their parts and payments and balances are recomputed; "Giữ" keeps their balance on
      "Thanh toán".
- [ ] Home shows "Thanh toán" only when a shared sheet is not settled, going straight to the sheet
      or to "Chọn sổ".
- [ ] Totals and Statistics are unchanged by payments; private sheets behave exactly as before.
- [ ] Another user's sheet, payment or payment info answers `404`; a payment to the same person or
      with a participant of another sheet is refused; balances of people removed with "Giữ" stay
      on "Thanh toán" even after the sheet becomes private again.
- [ ] After a change made in another tab, coming back to a tab showing "Thanh toán", a sheet or
      Home shows the new numbers without reloading; coming back while offline keeps the page as
      it was; the expense edit and payment info forms keep what was typed.
- [ ] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme, except the deviations below.

### Design deviations
- No phone status bar.
- "Thanh toán": cards read "‹A› trả ‹B›" (a suggested transfer) instead of "‹A› nợ ‹B›", and
  "Từ 3 khoản chi" is dropped, since a transfer no longer comes from particular expenses; the
  section "Số dư từng người" and the "Mã QR" button are added; transfers between other
  participants also get "Chi tiết" and "Đánh dấu đã trả"; the history sub-line names the method
  ("1/11 · Chuyển khoản").
- "Ghi nhận thanh toán": no "‹A› sẽ nhận được thông báo." (notifications are not built); the
  header and labels follow who pays whom.
- "Chia sẻ tóm tắt": no "Kèm liên kết chỉ xem", "Liên kết hết hạn", "Xem trước những gì họ thấy"
  or "Thu hồi liên kết" (008).
- "Thông tin thanh toán" has no design screen; it uses the form layout of "Sửa sổ".
- Shared sheet: "Trạng thái · Đang mở" is not shown (no closing a sheet); "Thêm" opens the shared
  expense form; the "Lọc" button stays the search and chips of spec 002.
- "Thành viên": the sub-line shows the person's balance in the sheet ("cần trả" / "sẽ nhận")
  instead of "nợ bạn"; the hint "Hãy gửi bản tóm tắt từ Thanh toán, hoặc liên kết mời …" is not
  shown (invites are 009).
- Remove page: the sub-line reads "cần trả" / "sẽ nhận" instead of "nợ bạn"; no "Xóa hẳn ‹tên›
  và phần của ‹tên›" option (see Out of scope).

## Out of scope
- Offsetting balances across sheets; debts in other currencies.
- Several bank accounts, a different account per sheet, e-wallets (MoMo, ZaloPay), checking the
  account with the bank, or noticing incoming transfers automatically.
- Payment info for participants other than the owner (they have no account until 009).
- Read-only links in the summary (008); notifications (later); participants recording their own
  payments (009).
- Closing or archiving a sheet ("Trạng thái"), reminders, recurring payments.
- "Xóa hẳn ‹tên› và phần của ‹tên›": removing a person's parts would unbalance Ready expenses;
  "Chuyển phần …" covers the mistaken-person case.
- Editing a payment (undo it and record it again).

## Data model and API
Migration `server/migrations/0005_payments.sql`:
- `payments(id, sheet_id → sheets ON DELETE CASCADE, from_participant → participants,
  to_participant → participants, amount INTEGER NOT NULL CHECK (amount > 0), method TEXT NOT NULL
  CHECK (method IN ('bank','cash')), paid_on TEXT NOT NULL, note TEXT, created_by → users,
  created_at INTEGER NOT NULL, CHECK (from_participant <> to_participant))`, indexes on
  `(sheet_id, paid_on)`, `from_participant` and `to_participant`.
- `payment_info(user_id PRIMARY KEY → users ON DELETE CASCADE, bank_bin TEXT NOT NULL,
  account_number TEXT NOT NULL, account_name TEXT NOT NULL, updated_at INTEGER NOT NULL)`.
- No stored balances; nothing to backfill.

Shared code in `server/src/shared/`:
- `fewestTransfers(balances)` (balances in sheet order) → `[{ from, to, amount }]` and
  `paymentLimit(fromBalance, toBalance)`; unit tests for determinism, the fewest-transfers cases
  and the limit. The client runs `fewestTransfers` (the search over groups grows as 2^n and should
  not spend a Worker's CPU time); the server computes balances in SQL and only needs the limit.
- `vietqrPayload({ bin, accountNumber, amount?, note? })` with CRC16-CCITT, and the VietQR bank
  list (`bin`, short name), copied from the NAPAS list with its source and date noted in the file;
  unit tests against known payloads.
- The client draws the QR with a small QR library from npm (checked to build with Vite; no
  network calls).

Endpoints (session required, owner only, `404` otherwise):
- `GET /api/sheets/:id/balances` → `{ total, balances: [{ participant: { id, name, isOwner,
  removed, position }, paid, share, sent, received, balance }], payments: [{ id, from, to, amount,
  method, paidOn, note, createdAt }] }` (balances in sheet order, payments newest first).
- `POST /api/sheets/:id/payments` `{ from, to, amount, method, paidOn, note? }` → `201 { payment }`;
  `400 {"errors":{…}}` per field (`amount`: the input messages of spec 002 or "Nhiều hơn số cần
  chuyển (‹x› ₫)."; `from` / `to`: "Chọn người trong sổ."; `method`: "Chọn cách trả.";
  `paidOn`: "Nhập ngày hợp lệ."; `note`: "Tối đa 500 ký tự."). Bumps the sheet's `activity_at`.
- `DELETE /api/payments/:id` → `204`. Bumps the sheet's `activity_at`.
- `GET /api/sheets` and `GET /api/sheets/:id` add `myBalance` (number) and `settled` (every
  balance in the sheet is 0) per sheet; `GET /api/summary` adds `unsettledSheets: [sheetId…]` for
  the Home action.
- `GET /api/sheets/:id/participants` adds `balance` and `paymentCount` per participant;
  `expenseCount` still counts expenses only ("Trong ‹n› khoản chi").
- `DELETE /api/participants/:id?moveTo=<id>` also moves payments as described above.
- `GET /api/me/payment-info` → `{ paymentInfo: { bankBin, bankName, accountNumber, accountName } |
  null }`; `PUT` the same fields → `200`; `400 {"errors":{…}}` with "Chọn ngân hàng.",
  "Số tài khoản gồm 6–19 chữ số.", "Nhập tên chủ tài khoản.", "Tối đa 50 ký tự."; `DELETE` →
  `204`.

## Tasks
- [x] Glossary: this spec's terms in `specs/ui-copy-vi.md`.
- [x] Migration `0005_payments.sql`; applies on the test shim and locally.
- [x] Shared: `fewestTransfers`, `paymentLimit`, payment validation, types; unit tests.
- [x] Shared: `vietqrPayload`, the bank list, payment info validation; unit tests.
- [x] Server: balances endpoint, payments create / delete, `myBalance` on sheets and summary,
      participant `balance`, removal moving payments; tests incl. refusals and `404`.
- [x] Server: payment info endpoints; tests incl. another user's info.
- [x] Client: balance card and actions on the shared sheet; balances on Home and the sheets
      list; Home "Thanh toán" and "Chọn sổ".
- [x] Client: "Thanh toán" page (transfers, "Chi tiết", "Mã QR", "Số dư từng người", history,
      "Xem tất cả", undo dialog) and "Ghi nhận thanh toán".
- [x] Client: "Thông tin thanh toán" page and its entries; the QR card on "Thanh toán".
- [x] Client: "Chia sẻ tóm tắt"; balance text on "Thành viên" and the remove page.
- [x] Client: `useApi` fetches again in the background when the tab comes back (at most every
      5 s, keeping the old data on failure); the two forms opt out.
- [ ] Manual check of every acceptance criterion on the deployed site, light and dark, including
      scanning a QR code with a banking app; set `Status: done`.

## Open questions
Resolved:
- Balances are per sheet and settled with the fewest transfers, not pair by pair.
- Payment info and VietQR are part of this spec.
- The owner records every payment, including one between two other participants, since they
  cannot sign in until 009.
- A payment may not exceed what is owed; an overpayment is not recorded.

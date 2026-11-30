# 005 – Participants (name only)

Status: draft

## Goal
A trip, a household or a dinner involves several people, and the sheet owner wants to record who
paid for what. This spec lets the owner add people to a sheet by name only (nobody else needs an
account), turning it into a shared sheet ("Chung"), pick who paid when adding an expense, and
remove a person who was added by mistake or left the group. Splitting an expense between people
(006), balances and settling up (007), and giving other people access (008, 009) build on it.

The owner is still the only person who can open or change the sheet: participants are names, not
users. The app is Vietnamese-only and VND-only; UI copy follows `specs/ui-copy-vi.md` (section
"Participants (spec 005)").

Design reference: row `005` in `design/canvas/` (screens New sheet · add people by name, People ·
invite optional, Remove a participant, Shared sheet, Add shared expense).

## Behaviour
- **New sheet with people.** "Sổ mới" gains an "Ai tham gia?" section under "Tên sổ": the owner
  is listed first as "Bạn" and cannot be removed; "Thêm thành viên" (placeholder "Tên, ví dụ
  Tuấn") with a "Thêm" button (or Enter) adds a name to the list, each with a remove button
  ("Xóa ‹tên›"). The count reads "‹N› thành viên" and includes the owner. "Tạo sổ" creates the
  sheet with everyone in the list. With nobody added, the sheet is private as in spec 002.
- **Shared sheet.** A sheet with at least one participant besides the owner is "Chung". The
  sheets list and Home show "Chung · ‹N› thành viên" instead of "Riêng tư". The sheet page is the
  sheet detail of spec 002 (month stepping, chips, search, month total) plus a row of participant
  avatars under the title that opens "Thành viên"; each expense row's sub-line starts with
  "‹người trả› trả" ("Bạn trả", "An trả").
- **Members page ("Thành viên").** Reached from the avatars on a shared sheet and from the sheet
  options menu (⋯) of any sheet, so a private sheet can become shared later. It shows
  "‹sheet› · ‹N› thành viên", the field "Thêm thành viên theo tên" with "Thêm", the owner row
  ("‹display name› (bạn)", username, badge "Chủ sổ"), then the other participants, each with a
  "Chỉ có tên" badge, a sub-line "Trong ‹n› khoản chi" (or "Chưa có trong khoản chi nào") counting
  the expenses they paid, and a "Xóa" button.
- **Add a shared expense.** On a shared sheet the expense form is titled "Khoản chi chung mới"
  and gains "Người trả": one chip per active participant (avatar and name, the owner as "Bạn"),
  defaulting to "Bạn". Everything else is the form of spec 002 ("Lưu nháp", "Lưu khoản chi",
  field errors, sheet picker). The edit form, expense detail ("Người trả" row) and History
  ("Đã sửa người trả") include the payer.
- **Remove a participant.**
  - Someone who paid no expense: a confirmation "Xóa ‹tên›?" with "Xóa" and "Giữ lại" removes
    them for good.
  - Someone who paid expenses: the "Xóa ‹tên›?" page offers two choices.
    "Giữ ‹tên› trong các khoản chi cũ" (default) hides them from "Người trả" and from the members
    list, and keeps them as the payer of their existing expenses. "Chuyển cho người khác" asks
    "Chuyển cho" (any other active participant, "‹tên› (bạn)" for the owner) and makes that person
    the payer of all their expenses, then removes them. The button reads "Xóa ‹tên›" or
    "Chuyển cho ‹tên› và xóa"; "Hủy" goes back.
  - When the last participant besides the owner is removed, the sheet becomes private again.

### Rules
- Participant name: 1–30 characters after trimming. Within one sheet, active names are unique
  without regard to case ("Huy" and "huy" clash): "‹tên› đã có trong danh sách. Thêm họ hoặc
  biệt danh để phân biệt." A sheet has at most 20 participants, the owner included.
- Every sheet has an owner participant linked to the owner's account; its name follows the
  owner's display name. Participants are never shared between sheets.
- Every expense has a payer, an active participant of its sheet at the time it is saved. Expenses
  of a private sheet are paid by the owner. A removed participant ("kept") stays the payer of old
  expenses, shown with their name; editing such an expense keeps them unless the owner picks an
  active participant.
- *Complete* (spec 002) now also needs a payer; the API fills in the owner when `paidBy` is
  missing, so private sheets behave exactly as before.
- Totals and statistics are unchanged: a Ready expense counts in full in its sheet, on Home and in
  Statistics, whoever paid it. Per-person shares arrive with 006 and 007.
- Access is unchanged from spec 002: only the owner reads or changes a sheet, its participants and
  its expenses; anything else answers `404`. Writes go through the `Origin` check.

## Acceptance criteria
- [ ] Creating a sheet with names in "Ai tham gia?" creates a shared sheet whose members page lists
      the owner and those names; creating it with nobody added gives a private sheet as before.
- [ ] Adding an empty, over-long or duplicate name (any case) shows the message and adds nothing,
      on "Sổ mới" and on "Thành viên"; a 21st participant is refused.
- [ ] The sheets list and Home show "Chung · ‹N› thành viên" for shared sheets and "Riêng tư" for
      private ones; the shared sheet page shows the avatars and "‹người trả› trả" on each row.
- [ ] A shared expense records the chosen payer; it shows on the row, the detail and in History
      when changed; a payer from another sheet or a removed participant is refused by the API.
- [ ] Removing someone who paid nothing deletes them after confirmation; "Giữ" hides them from new
      expenses and keeps old ones unchanged; "Chuyển cho" moves all their expenses to the chosen
      person and removes them; the owner cannot be removed.
- [ ] Private sheets, their expenses, totals and statistics behave exactly as in specs 002 and 003.
- [ ] Another user's sheet or participant id answers `404` for reading and every change.
- [ ] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme, except the deviations below.

### Design deviations
- No phone status bar; no fixed help text (the add-name help line is dropped; only its duplicate
  error stays).
- "Sổ mới": the intro reads "Chỉ cần tên. Không ai cần có tài khoản." without the invite sentence;
  the "Chia sẻ quyền truy cập" switch and its note are not shown until spec 009.
- "Thành viên": no "Có tài khoản" section, roles, "Gửi liên kết mời", "Đã gửi lời mời",
  "Xem trước liên kết" or the note about invite links and the summary (008, 009); the owner row
  sits on its own; sub-lines leave out "nợ bạn …" (007).
- Remove page: no "Xóa hẳn ‹tên› và phần của ‹tên›" option and no balance text (007);
  "Chuyển cho người khác" moves who paid, since shares arrive with 006, so its texts say so
  (see the glossary).
- Shared sheet: the page keeps the month view of spec 002; the balance card ("Số dư của bạn",
  "Bạn sẽ nhận"), trip total, "Trạng thái · Đang mở", the "Thanh toán" and "Thống kê" actions,
  "· 4 người", "phần của bạn" and "chưa chia đủ" are not shown until 006 and 007.
- Add shared expense: no "bước 1/2" and no "Tiếp: chia tiền" (006); the payer chips show every
  active participant (wrapping), and the form keeps the note field and both save buttons of 002.
- Home and the sheets list leave out owed / owe amounts (007).

## Out of scope
- Splitting an expense, shares, "phần của bạn" (006); balances, settling up, removing someone
  with a balance (007); read-only links (008); accounts for participants, invites, roles,
  claiming a spot (009); offline saving (004); sync conflicts (011).
- Renaming a participant, reordering, avatars colours chosen by the user, participant photos.
- Changing what totals and statistics count for shared sheets (revisit with 006/007).

## Data model and API
Migration `server/migrations/0003_participants.sql`:
- `participants(id, sheet_id → sheets ON DELETE CASCADE, name, user_id NULL → users,
  created_at, removed_at NULL)`, index on `(sheet_id, removed_at)`. `user_id` is set only for the
  owner participant.
- `expenses.paid_by → participants` (nullable column, as SQLite cannot add a NOT NULL foreign
  key); the API always sets it.
- Backfill: one owner participant per existing sheet (name = the owner's display name) and
  `paid_by` = that participant for every existing expense.

Endpoints (session required, owner only, `404` otherwise):
- `POST /api/sheets` accepts `participants: string[]` (names, owner excluded) and creates them in
  the same batch; `400 {"errors":{"participants": "..."}}` names the first bad entry.
- `GET /api/sheets` and `GET /api/sheets/:id` add `members: number` (active participants, owner
  included) so lists can show "Chung · ‹N› thành viên".
- `GET /api/sheets/:id/participants` → `{ participants: [{ id, name, isOwner, removed, paidCount }] }`
  (active first, owner first; removed ones included so old payers can be named).
- `POST /api/sheets/:id/participants` `{ name }` → `201 { participant }`; `400` for a bad or
  duplicate name or the 20-person limit.
- `DELETE /api/participants/:id[?moveTo=<id>]`: without `moveTo`, deletes a participant with no
  expenses or marks one with expenses as removed; with `moveTo` (an active participant of the same
  sheet), reassigns their expenses, writes "Đã sửa người trả" history on each, then deletes them.
  `409 {"error":"owner"}` for the owner participant. Bumps the sheet's `activity_at`.
- Expenses: `paidBy` in create and PATCH bodies; `paidBy` in every expense response, and
  `payer: { name, isOwner }` plus `sheetMembers` on `GET /api/expenses/:id`; `400`
  `{"errors":{"paidBy":"Chọn người trả."}}` for a participant that is not active in that sheet.

## Tasks
- [ ] Migration `0003_participants.sql` with the backfill; applies on the test shim and locally.
- [ ] Shared: participant name check and duplicate rule; `paidBy` in expense validation and
      `changedFields`; types (`Participant`, `members`, `paidBy`); unit tests.
- [ ] Server: participants endpoints, `participants` on sheet create, `members` on sheet reads,
      `paidBy` on expenses, removal with keep / move; tests incl. `404` for other users and the
      owner `409`.
- [ ] Client: "Ai tham gia?" on "Sổ mới"; "Chung · ‹N› thành viên" on Home and the sheets list.
- [ ] Client: "Thành viên" page (add, list, remove dialog and remove page) and its entries
      (avatars on a shared sheet, sheet options menu).
- [ ] Client: payer chips on the expense form, "‹người trả› trả" on rows, "Người trả" on the
      detail, History text.
- [ ] Glossary: this spec's terms in `specs/ui-copy-vi.md`.
- [ ] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

## Open questions
- Should Home and Statistics keep counting a shared expense in full, or switch to the owner's
  share once 006 exists? This spec keeps "in full"; 006/007 decide.
- The sheet options button (⋯) opens the rename form today; this spec turns it into a small menu
  ("Sửa sổ", "Thành viên"). Fine, or should "Thành viên" live elsewhere on a private sheet?

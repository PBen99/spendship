# 006 – Splitting

Status: draft

## Goal
On a shared sheet one person pays, but the expense belongs to several people. This spec lets the
owner say who shares each expense and how much each person's part is: split equally ("Chia đều")
or by amount per person ("Chia theo mục"). Shares must add up to the amount before an expense can
be Ready. Once shares exist, Home and Statistics count only the user's own part ("phần của bạn"),
so they show what the user really spent; the sheet keeps showing the whole sheet's total.
Balances and settling up (007) build on these shares.

The owner is still the only person who reads or changes a sheet (spec 005). UI copy follows
`specs/ui-copy-vi.md` (section "Splitting (spec 006)").

Design reference: row `006` in `design/canvas/` (screens Split, Itemized split · not balanced) and,
from row `005`, Add shared expense and Shared sheet for the parts 005 left out.

## Behaviour
- **Two steps on a shared sheet.** On a shared sheet the expense form (new and edit) is step 1:
  sub-line "‹sheet› · bước 1/2", the fields of specs 002 and 005, and the buttons "Lưu nháp" (for
  a new expense or a Draft) and "Tiếp: chia tiền", which replaces "Lưu khoản chi" /
  "Lưu thay đổi". "Tiếp: chia tiền" needs a complete expense (spec 002) and opens step 2 with the
  form's values; going back keeps them. Nothing is saved until "Lưu nháp" or "Lưu cách chia".
  Private sheets keep the one-step form of spec 002.
- **"Chia tiền" (step 2).** Header card: "‹item› · ‹payer› trả" and the amount. A switch
  "Chia đều" / "Chia theo mục". A summary "Tổng", "Đã chia", "Còn lại" (or "Thừa" when the parts
  are over the amount), green when balanced and red otherwise. "Lưu cách chia" saves the expense
  with its split as Ready (a new expense, a Draft, or a Ready one being edited) and is disabled
  until the split is balanced.
  - *Chia đều*: list "Thành viên" with "Đã chọn ‹n›/‹N›"; each person has a checkbox ("Gồm An")
    and their part, "—" when unchecked. Parts are the amount divided by the number of people,
    rounded down to whole đồng; the leftover đồng go one each to the first chosen people in sheet
    order (the owner first, then by the time they were added). When there is a leftover, the note
    reads "Phần dư ‹r› ₫ được chuyển cho thành viên đầu tiên theo thứ tự trong sổ." At least one
    person must be chosen.
  - *Chia theo mục*: list "Số tiền mỗi người" with an amount field (₫) per person, same input
    rules as the expense amount but 0 is allowed. Switching from equal fills the fields with the
    equal parts. A message under the summary: balanced "Đã cân. Toàn bộ số tiền đã được chia.";
    under "‹x› ₫ chưa được chia. Các phần phải bằng tổng thì mới lưu được." with the button
    "Gán phần còn lại cho tôi" (adds the rest to the owner's part); over "Các phần vượt tổng ‹x› ₫.
    Hãy giảm một hoặc nhiều khoản."
- **Default split.** A new shared expense starts split equally between every active participant.
  "Lưu nháp" at step 1 saves the split as it stands (the default for a new expense).
- **Sheet page.** Each row's sub-line on a shared sheet reads "‹payer› trả · ‹n› người" and, under
  the amount, "phần của bạn ‹x›" ("phần của bạn 0 ₫" when the owner has no part). A Draft whose
  split is not balanced reads "‹payer› trả · chưa chia đủ" with "chưa tính" under the amount. The
  month total stays the whole Ready total of the sheet.
- **Expense detail.** On a shared sheet a section "Cách chia" shows "Chia đều · ‹n› người" or
  "Chia theo mục · ‹n› người", one row per person with a part above 0 (owner "Bạn") and, when the
  split is not balanced, "‹x› ₫ chưa được chia." History shows "Đã sửa cách chia".
- **Status.** "Chốt khoản chi" on a Draft whose split is not balanced opens step 2 with the
  message. Moving a Ready expense back to Draft or to Void keeps its split.
- **Changing the amount.** With "Chia đều" the parts are recomputed for the same people. With
  "Chia theo mục" the parts stay as they are; step 2 then shows the difference, so a Ready expense
  can only be saved once it is balanced again, and "Lưu nháp" keeps a Draft unbalanced.
- **Home and Statistics count your part.** The Home month card ("Chi tiêu tháng ‹m›", "Khoản đã
  chốt", "So với tháng ‹m-1›") and Statistics (totals, categories, the draft hint) add the owner's
  part of each expense instead of its amount; an expense in which the owner has no part does not
  count and is not counted. On a private sheet the owner's part is the whole amount, so nothing
  changes there. Statistics gains the note "Sổ chung chỉ tính phần của bạn." next to "Chỉ tính
  khoản đã chốt." The sheets list and the sheet rows on Home keep the whole sheet total.
- **Participants (changes to spec 005).** "Trong ‹n› khoản chi" on "Thành viên" counts the
  expenses a person paid or has a part in. "Xóa ‹tên›?" treats someone with a part like someone
  who paid, and its sub-line "Đã trả ‹n› khoản chi" becomes "Trong ‹n› khoản chi" (the same
  count):
  - "Giữ ‹tên› trong các khoản chi cũ" keeps their parts; they are no longer offered on new
    expenses. When an expense that includes them is edited, they still appear in step 2 (they can
    be unchecked or set to 0, but not added back once removed from that expense).
  - "Chuyển cho người khác" also adds their parts to the chosen person's part in each expense (the
    text becomes "Các khoản ‹tên› đã trả và phần của ‹tên› sẽ chuyển cho người được chọn."). An
    equal split that already included that person becomes "Chia theo mục" with the merged
    amounts; each changed expense gets "Đã sửa cách chia" (and "Đã sửa người trả" as before).

### Rules
- Every expense with an amount has a split: a method (`equal` or `exact`) and a part per included
  participant, each a whole number of đồng ≥ 0. A split is *balanced* when the parts add up to the
  amount. An expense without an amount (a Draft) has no parts.
- *Complete* (spec 002) now also needs a balanced split. A Draft may be unbalanced.
- Included participants belong to the expense's sheet. New people must be active; a removed person
  may stay in an expense that already includes them.
- On a private sheet the split is always the owner alone, equal; the API ignores any other split.
- "Your part" means the part of the owner participant (spec 005, `user_id` = the user).
- Totals that count your part: the Home month card and everything in Statistics. Totals that count
  the whole amount: the sheet's month total, the sheets list and the sheet rows on Home.
- Adding a participant to a sheet does not change existing expenses.
- Access is unchanged: owner only, `404` otherwise, writes through the `Origin` check.

## Acceptance criteria
- [ ] On a shared sheet a new expense goes "Tiếp: chia tiền" → "Chia tiền" → "Lưu cách chia" and
      is saved Ready with the chosen split; "Lưu nháp" at step 1 saves a Draft split equally
      between all active participants.
- [ ] "Chia đều" of 100.000 ₫ between 3 people gives 33.334 / 33.333 / 33.333 ₫, the extra đồng to
      the first chosen person in sheet order, and shows the leftover note; choosing nobody blocks
      saving.
- [ ] "Chia theo mục" blocks "Lưu cách chia" while parts are under or over the amount and shows the
      matching message; "Gán phần còn lại cho tôi" balances it; the API refuses an unbalanced
      split for a Ready expense and "Chốt khoản chi" on an unbalanced Draft.
- [ ] Changing the amount re-divides an equal split and leaves an exact split unbalanced until it is
      fixed; an unbalanced Draft shows "chưa chia đủ" on its row and the difference on its detail.
- [ ] Shared sheet rows show "‹payer› trả · ‹n› người" and "phần của bạn ‹x›"; the detail shows
      "Cách chia" and History shows "Đã sửa cách chia" when the split changes.
- [ ] Home month card and Statistics count only the owner's part of shared expenses and skip
      expenses where the owner has no part; the sheet total and sheets list still show whole
      amounts; private sheets show exactly what they showed before.
- [ ] Removing a participant with parts: "Giữ" keeps their parts; "Chuyển cho" adds them to the
      chosen person's parts (equal splits that already had that person become exact); the parts
      of every affected expense stay balanced.
- [ ] A split naming a participant of another sheet, or a removed participant not already in that
      expense, is refused; another user's expense answers `404`.
- [ ] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme, except the deviations below.

### Design deviations
- No phone status bar.
- "Chia tiền": the owner's row reads "‹display name› (bạn)"; "Đã chọn ‹n›/‹N›" counts the people
  listed for that expense; "Lưu cách chia" is one button (the design repeats it on the error
  screen); the leftover note only appears when there is a leftover and gives its amount.
- Add shared expense: keeps the note field of spec 002 and the payer chips of spec 005 (wrapping).
- Shared sheet: the balance card ("Số dư của bạn", "Bạn sẽ nhận"), "Tổng chuyến đi", "Trạng thái ·
  Đang mở" and the "Thanh toán" / "Thống kê" actions still wait for 007; the "Lọc" button is the
  search and chips of spec 002.

## Out of scope
- Balances, who owes whom, settling up, removing someone with a balance (007).
- Splitting by percentage or by shares ("2 phần"), splitting one receipt into line items,
  per-person notes, saving a default split per sheet.
- Splits on private sheets, beyond the implicit owner-only split.
- Changing the sheet total or the sheets list to show your part.

## Data model and API
Migration `server/migrations/0004_splits.sql`:
- `expenses.split_method TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal','exact'))`.
- `expense_shares(expense_id → expenses ON DELETE CASCADE, participant_id → participants,
  amount INTEGER NOT NULL CHECK (amount >= 0), PRIMARY KEY (expense_id, participant_id))`, index
  on `participant_id`.
- Backfill, for every expense with an amount: on a private sheet the owner participant gets the
  whole amount; on a shared sheet the amount is split equally between the sheet's active
  participants, leftover by the rule above.

Shared code: `splitEqually(amount, participantIdsInSheetOrder)` and the balance check live in
`server/src/shared/` so the client and the server compute the same parts.

Endpoints (session required, owner only, `404` otherwise):
- Expense create and PATCH accept `split`: `{ method: "equal", participants: [id, …] }` or
  `{ method: "exact", shares: [{ participantId, amount }, …] }`. The server computes equal parts.
  Missing on create: equal between all active participants. Missing on PATCH with a new amount:
  an equal split is recomputed for the same people, an exact one is kept as is.
- `400 {"errors":{"split":"…"}}` for: nobody chosen ("Chọn ít nhất một người."), a participant
  not allowed in this expense ("Chọn người trong sổ."), a bad amount, or an unbalanced split on a
  Ready expense or a status change to Ready ("Các phần phải bằng tổng.").
- Every expense response adds `myShare` (number, `null` without an amount) and `balanced`; list
  rows add `shareCount`; `GET /api/expenses/:id` adds `split: { method, shares: [{ participantId,
  name, isOwner, removed, amount }] }`.
- `GET /api/summary` and `GET /api/stats` sum `myShare` (join on the owner's `expense_shares` row)
  instead of `amount`; sheet totals in `GET /api/sheets` and `GET /api/sheets/:id` stay whole.
- `GET /api/sheets/:id/participants`: `paidCount` becomes `expenseCount` (paid or has a part).
- `DELETE /api/participants/:id?moveTo=<id>` also moves parts as described above; without
  `moveTo`, a participant with a part counts as one with expenses (marked removed, not deleted).
- History: field name `split` ("cách chia") in `changedFields`.

## Tasks
- [x] Glossary: this spec's terms in `specs/ui-copy-vi.md`.
- [x] Migration `0004_splits.sql` with the backfill; applies on the test shim and locally.
- [x] Shared: `splitEqually`, balance check, split validation, `split` in `changedFields`, types;
      unit tests incl. the leftover rule.
- [x] Server: `split` on expense create / PATCH / status, `myShare` / `balanced` / `shareCount`
      in responses, `split` on the detail; tests incl. refusals and `404`.
- [x] Server: summary and stats on the owner's part; participant `expenseCount`, removal moving
      parts; tests showing private sheets are unchanged.
- [x] Client: step 1 / step 2 flow on shared sheets and the "Chia tiền" page (equal, exact,
      messages, "Gán phần còn lại cho tôi").
- [x] Client: shared rows ("‹n› người", "phần của bạn", "chưa chia đủ"), "Cách chia" on the
      detail, History text, the Statistics note, the remove page text.
- [ ] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

## Open questions
Resolved:
- Home and Statistics count your part of a shared expense; the sheet page and the sheets list keep
  the whole amount.
- Parts are stored as amounts per person (`expense_shares`), not computed on read.

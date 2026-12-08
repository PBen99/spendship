# 011 – Offline edits and sync conflicts

Status: done

## Goal
Spec 004 lets the user add expenses offline, but an expense the server already has can only be
changed online. Spec 009 lets several people change the same expense, and the last save silently
wins. This spec closes both gaps: the user can also change saved expenses offline, and when their
change meets a change someone else made in the meantime, nothing is overwritten. The app asks
which version to keep: theirs, the other one, or both.

Designs: `SyncConflict.dc.html` ("Xử lý xung đột"), and the "Trạng thái đồng bộ" row of
`Settings.dc.html`, which opens it.

## Behaviour

### Editing saved expenses offline
- Offline, "Sửa" on a Draft or Ready expense opens its form as online (spec 002, split step of spec
  006 with the participants kept on the device), with this note above the amount: "Bạn đang ngoại
  tuyến. Thay đổi được lưu trên thiết bị này và sẽ đồng bộ khi có mạng lại." Saving keeps the
  change on the device and goes back to the expense, as after an online save.
- Online, a save that fails for lack of a connection is kept the same way instead of an error.
- Only changes through the form are kept ("Lưu thay đổi", "Lưu nháp", "Lưu khoản chi", including a
  Draft that becomes Ready). The status actions of spec 002 ("Hủy khoản chi", "Chốt khoản chi",
  "Chuyển về nháp", "Xóa vĩnh viễn") stay online-only.
- To open offline, the device keeps the details of every expense of the current month of every
  sheet (next to what spec 004 keeps), fetching only the ones whose kept copy is missing or older
  than the list says. Older months' expenses open offline when the user opened them before.
- Viewers still cannot edit; Void expenses still are not editable.

### Pending changes
- A change kept on the device is **pending**, like a new expense of spec 004. In its sheet it takes
  the place of the saved expense, shows the changed values, the badge "Chờ đồng bộ" and the
  sub-line "‹danh mục› · sửa trên thiết bị này". It counts in the month chip, Home's "Chờ đồng bộ"
  count, Settings and the sign-out confirmation like a pending new expense.
- Totals, balances and statistics keep counting the saved version until the change syncs (the
  Statistics preview of spec 004 stays about new expenses only).
- Tapping it opens the form with the changed values. Saving again replaces the change. "Bỏ thay
  đổi" removes it (confirm "Bỏ thay đổi này?" / "Thay đổi chưa được đồng bộ sẽ bị xóa khỏi thiết
  bị này. Khoản chi giữ nguyên như đã đồng bộ." with "Bỏ" and "Giữ lại").
- The expense's own page says above its details: "Bạn có thay đổi chưa đồng bộ cho khoản chi
  này." with a link "Xem thay đổi" to the form; once the change is refused: "Thay đổi của bạn cho
  khoản chi này không đồng bộ được." with the same link.

### Syncing a change
- Pending changes sync with pending new expenses, oldest first, on the same triggers (spec 004).
- Each change carries the version it was made on. The server applies it only if the expense still
  is that version. Then the change becomes the saved expense, with an "edited" line in its history.
- If the server refuses it for another reason, it is "Không đồng bộ được" as in spec 004, with the
  server's field message, otherwise "Khoản chi hoặc sổ này không còn." (`404`, only "Bỏ thay
  đổi"), "Bạn không còn quyền sửa khoản chi trong sổ này." (`403`) or the generic failure text.

### Conflicts
- If the expense changed on the server since the version the change was made on, the change is a
  **conflict**: it stays on the device, is not sent again, and its row shows the badge "Xung đột"
  and opens "Xử lý xung đột". Other pending items keep syncing.
- The same applies online: every form save carries the version it was opened on. If someone else
  saved first, the user's change is kept on the device as a conflict and "Xử lý xung đột" opens
  straight away. Two saves racing on the server can no longer both go through.
- "Xử lý xung đột" (`/expenses/:id/conflict`):
  - Intro: "Bạn và ‹tên› cùng sửa "‹nội dung›" khi bạn đang ngoại tuyến. Hãy chọn phiên bản cần
    giữ. Sẽ không mất gì cho đến khi bạn quyết định." Without "khi bạn đang ngoại tuyến" when the
    change was saved online. ‹tên› is whoever made the newest change in the history; if that was
    the user on another device: "Khoản chi "‹nội dung›" đã được sửa trên thiết bị khác. …".
  - Under it: "‹sổ› · ‹người trả› trả · ‹n› người" (shared sheet), or the sheet name alone.
  - Three choices, as cards, "Bản của ‹tên›" picked first:
    - "Bản của bạn" · "thiết bị này · ‹d/m, hh:mm›" (when it was saved): the amount, then "Phần của
      bạn ‹số tiền›" (shared sheets) and "không có ghi chú" or "ghi chú: "‹ghi chú›"".
    - "Bản của ‹tên›" (or "Bản đã đồng bộ") · "đã đồng bộ · ‹d/m, hh:mm›" (its last change): the
      same lines, and the difference to the user's amount ("+150.000" / "−150.000") when it differs.
    - "Giữ cả hai": "Lưu bản của bạn thành một nháp riêng để so sánh sau. Khoản nháp không được
      tính."
  - When the item or the date differ, each version card adds a line "‹nội dung› · ‹d/m›".
  - The button names the choice: "Giữ bản của bạn", "Giữ bản của ‹tên›" / "Giữ bản đã đồng bộ",
    "Giữ cả hai".
  - "Giữ bản của bạn": the change is made again on the newest version and syncs (it can meet a
    new conflict). Not offered when the other version is Void: its card says "Khoản chi đã bị hủy
    nên không giữ được bản của bạn." and is disabled, and the other card shows the badge "Đã hủy"
    instead of the difference and the user's part.
  - "Giữ bản của ‹tên›": the change is removed; the expense stays as it is.
  - "Giữ cả hai": the expense stays as it is, and the user's version becomes a new Draft in the
    same sheet (same fields, payer and split), pending until it syncs.
  - Each choice goes back to the expense ("Giữ cả hai": to the sheet). Choices work offline too;
    what they send waits like any pending item.
  - If the expense is gone when the conflict is loaded, the change is refused as above (`404`).
- Settings' "Trạng thái đồng bộ" says "‹n› xung đột cần xử lý" while there are conflicts and then
  opens the oldest one.

## Acceptance criteria
- [x] Offline, a Draft and a Ready expense of the current month can be edited (with a split on a
      shared sheet), even when they were never opened; the form shows the offline note.
- [x] A pending change replaces the expense's row with "Chờ đồng bộ" and the changed values; totals
      still count the saved version; the counts of spec 004 include it; it can be edited again or
      removed with "Bỏ thay đổi".
- [x] Back online, a pending change to an unchanged expense syncs by itself and the history shows
      the edit.
- [x] If someone else changed the expense meanwhile, the change shows "Xung đột"; "Xử lý xung đột"
      shows both versions as designed; each of the three choices does what it says; the others
      still sync.
- [x] Online, saving a form opened before someone else's save opens "Xử lý xung đột" instead of
      overwriting.
- [x] `PATCH /api/expenses/:id` with `baseUpdatedAt` answers `409 {"error":"conflict"}` when the
      expense changed since; without it, a write racing another one answers `409` and writes
      nothing (no split rows either).
- [x] Settings shows "‹n› xung đột cần xử lý" and opens the oldest conflict.
- [x] Matches `SyncConflict.dc.html` in layout and copy, light and dark (deviations below).
- [x] Typecheck, tests and build pass.

## Deviations from the design
- "An sẽ được thông báo về lựa chọn của bạn." came later with spec 010. No
  "Bản còn lại vẫn nằm trong lịch sử khoản chi.": history keeps which fields changed, not values.

## Out of scope
- Status actions and deleting offline; offline changes to sheets, members, payments or settings.
- Merging field by field; conflicts on payments or participants.
- Telling the other person about the choice (built in spec 010 for "Giữ bản của bạn").

## Data model and API
- No migration. `PATCH /api/expenses/:id` accepts an optional `baseUpdatedAt` (the `updatedAt` the
  change was made on). If the expense's `updated_at` differs, it answers `409 {"error":"conflict"}`
  and writes nothing. The update itself is guarded by the `updated_at` it read, and the split
  writes and history lines of the batch run only when that update went through.
- The client keeps a pending change next to pending new expenses: the saved version it was made on
  (the expense detail), the form body, whether it was saved offline, and the server's version once
  it is a conflict.

## Tasks
- [x] Server: `baseUpdatedAt`, guarded update and split writes, with tests.
- [x] Client sync: pending changes (store, PATCH with version, conflict, refusals); keep the current
      month's expense details on the device.
- [x] Form: open offline from the kept detail, save changes on the device, offline note, "Bỏ thay
      đổi"; online conflict opens the conflict screen.
- [x] Sheet rows, expense page note, Settings status.
- [x] "Xử lý xung đột" screen and its three choices.
- [x] Copy in `ui-copy-vi.md`; update spec 004 and 009 notes that pointed here.
- [x] Manual check in the browser (two users, one offline); set `Status: done`.

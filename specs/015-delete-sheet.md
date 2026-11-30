# 015 – Delete a sheet

Status: done

## Goal
Spec 002 never deleted sheets, so a sheet made by mistake or for testing stays on Home and in
the sheets list forever. The owner can now delete a sheet they no longer need, together with
everything in it.

No design screen exists; the button and the confirmation reuse the layout of "Sửa sổ" and the
expense delete confirmation of spec 002.

## Behaviour
- On "Sửa sổ" the owner sees two buttons at the bottom: "Xóa sổ" (danger, secondary) and
  "Lưu thay đổi". "Sổ mới" is unchanged.
- "Xóa sổ" opens a confirmation: title "Xóa sổ ‹tên sổ›?", text "Mọi khoản chi, thành viên và
  thanh toán trong sổ sẽ bị xóa và không thể khôi phục.", buttons "Xóa" (danger) and "Giữ lại"
  (focused).
- "Xóa" deletes the sheet and takes the user to the sheets list ("Sổ"), replacing the history
  entry so Back does not return to the deleted sheet's form. "Giữ lại" closes the dialog.
- Deleting removes the sheet's expenses (all statuses), their history and shares, its
  participants and its payments. Home, the sheets list, the month summary and statistics no
  longer count any of it. Other sheets are not touched.
- A sheet with open balances can still be deleted; the confirmation text already says payments
  are lost.
- If the request fails, the dialog closes and the form shows the usual error alert; nothing is
  deleted.

### Rules
- Only the owner can delete a sheet. Anyone else, or a sheet that does not exist, gets `404`.
- `DELETE /api/sheets/:id` → `204`, through the `Origin` check of spec 001. Related rows go
  through the `ON DELETE CASCADE` foreign keys of the existing migrations.

## Acceptance criteria
- [x] `DELETE /api/sheets/:id` by the owner answers `204` and removes the sheet, its expenses,
      expense history, shares, participants and payments; another sheet of the same owner keeps
      all of its rows.
- [x] Another user, an unknown id, and a request without a session get `404` / `404` / `401`,
      and nothing is deleted.
- [x] After deleting, the sheet is gone from `GET /api/sheets` and the month summary no longer
      counts its expenses.
- [x] "Sửa sổ" shows "Xóa sổ"; the confirmation reads as above; "Giữ lại" keeps the sheet;
      "Xóa" lands on "Sổ" without the sheet.

## Out of scope
- Archiving or closing a sheet, undo or a trash bin, deleting several sheets at once.
- Deleting from the sheets list (swipe or a row menu) or from "Tùy chọn sổ".
- What other people with access see once sheets are shared with accounts (009).

## Tasks
- [x] Copy: add the button and confirmation texts to `ui-copy-vi.md`.
- [x] Server: `DELETE /api/sheets/:id` with tests.
- [x] Client: "Xóa sổ" button and confirmation on "Sửa sổ".
- [x] Check in the browser; set `Status: done`.

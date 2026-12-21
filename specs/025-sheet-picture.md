# 025 – Sheet picture

Status: in progress

## Goal
Every sheet shows the same grey person icon, so a list of sheets is hard to scan. This spec lets the
owner give a sheet its own picture (a trip photo, the flat, the team), the same way spec 018 lets a
user set their profile picture.

## Behaviour
- **Where it is changed.** "Sửa sổ" (owner only, spec 009) gets the sheet picture at the top, above
  "Tên sổ": 96 px, round, with the small camera badge of the Profile page. Tapping it (or the text
  button "Đổi ảnh sổ" below it) opens the device's photo picker (`accept="image/*"`).
  - The picked image is cropped, resized and encoded exactly as a profile picture (spec 018): a
    centred square, 256 × 256 px, WebP (JPEG where WebP cannot be encoded), at most 100 KB. A file
    that cannot be read shows "Không đọc được ảnh này. Hãy chọn ảnh khác."
  - It is uploaded at once, apart from "Lưu thay đổi": while uploading the badge shows a spinner; on
    success "Đã cập nhật ảnh sổ." appears; on failure the old picture stays and the usual failure
    text appears. Leaving with "Quay lại" keeps the new picture.
  - With a picture set, a second text button "Xóa ảnh" asks "Xóa ảnh sổ?" ("Sổ sẽ dùng lại biểu
    tượng mặc định.", buttons "Xóa" / "Giữ lại") and then removes it.
  - Offline: the picture buttons are disabled with the hint "Cần kết nối mạng để đổi ảnh."
  - "Sổ mới" has no picture yet: the sheet needs to exist first; the owner adds one from "Sửa sổ".
- **Where it shows.** In place of the default icon on every sheet row (Home, "Sổ", the sheet picker
  of "Thêm khoản chi", the settle-up sheet chooser), for every member of the sheet. Without a
  picture the row keeps today's icon.
- **Sheet page header.** With a picture, the sheet page's title shows it at 28 px, round, just
  before the sheet name, both centred together. Without a picture the title is the name alone, as
  before. The screen-reader name of the title stays the sheet name. The picture is decorative (the sheet name is always next to
  it) and is cached by the service worker so it still shows offline once loaded.
- Deleting a sheet deletes its picture.

### Server
- `Sheet` (in every sheet answer) adds `pictureUrl`: `/api/sheets/‹id›/picture/‹version›`, or
  `null`.
- `PUT /api/sheets/:id/picture`: owner only (403 for other members, 404 for anyone outside the
  sheet). Body is the image bytes, with the same limits and checks as `PUT /api/me/avatar` (at most
  100 KB, WebP or JPEG by magic bytes; 413 / 415). Answers the new `pictureUrl`. Changing the
  picture does not move the sheet's `activity_at`.
- `DELETE /api/sheets/:id/picture`: owner only; 204.
- `GET /api/sheets/:id/picture/:version`: any member of the sheet; 404 for anyone else and for an
  old version. `Cache-Control: private, max-age=31536000, immutable`, as for avatars.
- All writes are signed-in and same-origin only.
- Storage: table `sheet_pictures(sheet_id PRIMARY KEY → sheets ON DELETE CASCADE, type, version,
  data)`, kept apart from `sheets` for the same reason as `avatars` (spec 018); `pictureUrl` comes
  from `sheet_id` and `version` only.

## Acceptance criteria
- [x] The owner picks a photo on "Sửa sổ"; it uploads as a square of at most 100 KB, shows on that
      page and on the sheet's row on Home and "Sổ", and survives a reload.
- [x] Another member sees the picture on their sheet rows; someone outside the sheet gets 404 for
      its URL (tests).
- [x] An editor or viewer cannot change or remove the picture (403); a visitor without a session gets
      401; another origin gets 403 (tests).
- [x] The server refuses a body over 100 KB and a body that is not WebP or JPEG (tests).
- [x] A new upload changes `pictureUrl`, and the old URL answers 404 (tests).
- [x] "Xóa ảnh" (after confirming) brings back the default icon everywhere.
- [x] Deleting the sheet deletes its picture (test).
- [x] With a picture, the sheet page header shows it before the name; without one, only the name.
- [ ] All new copy is in `ui-copy-vi.md`; light and dark themes look right on a phone.
- [x] Typecheck, tests and build pass.

## Out of scope
- A picture on "Sổ mới", or choosing an emoji or colour instead of a photo.
- Notifications, or the read-only link (spec 008), whose
  visitors have no session.
- Letting editors change the picture.
- Cropping by hand.

## Tasks
- [x] Copy in `ui-copy-vi.md`.
- [x] Migration `0016_sheet_pictures.sql`; `pictureUrl` on `Sheet`; `PUT`/`DELETE`/`GET` picture
      routes; tests.
- [x] Client: `SheetPicture` in sheet rows; picture block on "Sửa sổ"; service worker cache rule.
- [x] Client: the picture in the sheet page header.
- [ ] Manual check on a phone in light and dark; set `Status: done`.

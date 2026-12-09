# 018 – Profile and settings pickers

Status: in progress

## Goal
Settings (spec 012) shows who is signed in but does not let the user change anything about
themselves. This spec adds a "Hồ sơ" page where the user can set a profile picture and change
their display name and username. It also replaces two awkward controls: the theme row, which
cycles on every tap, becomes a picker that opens and closes like the buddy's personality list
(spec 016), and the bank list on "Thông tin thanh toán", which is always fully shown, becomes a
dropdown that closes once a bank is picked.

## Behaviour

### Profile ("Hồ sơ")
- **Opening it.** The account card at the top of Settings becomes a link (chevron on the right,
  screen-reader label "Hồ sơ") to `/settings/profile` (page level 1, spec 015). The page title is
  "Hồ sơ"; "Quay lại" returns to Settings.
- **Avatar.** At the top of the page, the avatar at 96 px with a small camera badge. Tapping it (or
  the text button "Đổi ảnh đại diện" below it) opens the device's photo picker (`accept="image/*"`;
  on phones this also offers the camera).
  - The client crops the picked image to a centred square, resizes it to 256 × 256 px and encodes it
    as WebP (JPEG where the browser cannot encode WebP), at most 100 KB. The original never leaves
    the device. A file that cannot be read as an image shows "Không đọc được ảnh này. Hãy chọn ảnh
    khác."
  - The new picture is uploaded at once (no separate save): while uploading the avatar shows a
    spinner; on success the message "Đã cập nhật ảnh đại diện." appears and the picture shows
    everywhere at once; on failure the old avatar stays and the usual failure text appears.
  - With a picture set, a second text button "Xóa ảnh" asks "Xóa ảnh đại diện?" ("Ảnh sẽ được thay
    bằng chữ cái đầu tên của bạn.", buttons "Xóa" / "Giữ lại") and then removes it; the avatar goes
    back to the initials.
  - **Where the picture shows:** the Settings account card, the Profile page and the Home avatar.
    Everywhere else (participants, members, notifications) keeps initials for now.
  - Offline: the avatar buttons are disabled with the hint "Cần kết nối mạng để đổi ảnh." The
    picture is cached by the service worker so it still shows offline once loaded.
- **Personal info.** Below the avatar, a form with:
  - "Tên hiển thị", same rules and messages as sign-up (spec 001).
  - "Tên người dùng", same rules as sign-up, with the live availability check from the Google
    username page ("@… dùng được." / "@… đã có người dùng."); the user's current username counts as
    available. A hint under the field: "Bạn bè dùng tên này để mời bạn vào sổ."
  - The email (if any) shown read-only as a sub-line "Email: ‹email›", not editable here.
  - Button "Lưu thay đổi", enabled only when something changed. On success: "Đã lưu hồ sơ." and the
    new name and username show at once in the account card and wherever the app shows the user's
    own name. The owner participant's name follows the display name, as spec 005 already says,
    except in a sheet where another active participant already has that name (ignoring case): there
    it keeps the old name.
  - Changing the username does not sign the user out; the old username becomes free for others at
    once. Signing in uses the new username from then on.
- **Ai tìm thấy bạn.** Spec 019 adds this section after the fields, above "Lưu thay đổi" (public / unlisted / private); it is saved by that button like the fields.

### Theme picker
- The "Giao diện" row in "Chung" keeps its icon, label and current value ("Sáng", "Tối" or "Theo
  hệ thống") on the right, now with a chevron. Tapping the row opens a radio group ("Giao diện")
  right below it, in the same style as the buddy's personality list: one option per theme, each with
  its icon, the current one highlighted. The chevron turns up while open.
- Picking an option applies the theme to the whole app at once, stores it as before (key
  `spendship-theme`), and closes the list. Tapping the row again, or pressing Escape, closes it
  without a change.
- **Smooth open and close.** The theme list, and the buddy's personality list in "Chung" (spec 016)
  when the "Trợ lý vui vẻ" switch is turned on or off, unfold and fold: the height grows or shrinks
  and the options fade and slide in by a few pixels, in about 250 ms; the chevron turns with them.
  The rows below move smoothly, never jump. A folded list cannot be reached with Tab or by screen
  readers. With reduced motion on, they open and close at once. The bank dropdown's panel unrolls from the field down
  and rolls back up the same way when it closes.
- The row's screen-reader label is "Giao diện: ‹hiện tại›" with `aria-expanded`; arrow keys move
  between options and Enter or Space picks one. Opening moves focus to the current option; closing
  returns focus to the row.
- Everything else about themes from spec 012 (default "Theo hệ thống", no flash on load, storage
  blocked) is unchanged.

### Bank dropdown on "Thông tin thanh toán"
- The "Ngân hàng" field becomes a single closed control showing the picked bank's name, or the
  placeholder "Chọn ngân hàng" when none is picked, with a chevron.
- Tapping it opens a dropdown panel under the field with the search box "Tìm ngân hàng" (focused
  at once) and the bank list filtered as today (name contains the text, or BIN starts with it).
  No match shows "Không tìm thấy ngân hàng.".
- Picking a bank puts its name in the field, clears the search, closes the panel and clears the
  field's error. Tapping outside the panel, tapping the field again or pressing Escape closes it
  without a change.
- Keyboard and screen readers follow the combobox pattern: the field has `aria-expanded`, Up/Down
  move through the filtered list, Enter picks, focus returns to the field after closing.
- The panel scrolls inside itself (at most about six rows high), so the account fields below stay
  where they are.

### Server
- `GET /api/me` (and the sign-in answer) adds `avatarUrl` (`null` with no picture).
- `PUT /api/me/avatar`: body is the image bytes (`image/webp` or `image/jpeg`, at most 100 KB,
  checked by size and by the file's magic bytes). Stores it and answers the new `avatarUrl`.
  `DELETE /api/me/avatar` removes it.
- `GET /api/avatars/:userId/:version`: serves the picture to any signed-in user, with
  `Cache-Control: private, max-age=31536000, immutable`; the `version` in the URL changes with each
  upload, so a new picture is never hidden by the cache.
- `PATCH /api/me/profile` with `displayName` and/or `username`, validated like sign-up; a taken
  username answers the field error "@… đã có người dùng.". The username check ignores case, as
  sign-up does.
- All writes are signed-in and same-origin only, like the other `/api/me` routes.
- Storage: D1, in a table of its own so that queries on `users` (run on almost every request)
  never load picture bytes: `avatars(user_id PRIMARY KEY → users ON DELETE CASCADE, type TEXT NOT
  NULL, version INTEGER NOT NULL, data BLOB NOT NULL)`. `avatarUrl` in `/api/me` comes from
  `user_id` and `version` only, never from `data`. A 100 KB picture fits well within D1's value
  limit, and versioned URLs cached as immutable keep reads low, so no R2 bucket is needed. If
  pictures ever grow (originals, receipts) or users reach tens of thousands, only this table moves
  to R2.

## Acceptance criteria
- [x] The account card in Settings opens "Hồ sơ" and "Quay lại" returns to Settings.
- [x] Picking a photo uploads a square picture of at most 100 KB; it shows on the Profile page, in
      the Settings account card and on the Home avatar, and survives a reload.
- [x] "Xóa ảnh" (after confirming) brings back the initials everywhere.
- [x] The server refuses a body over 100 KB, a body that is not WebP or JPEG, and a request from
      another origin or without a session (tests).
- [x] A new upload changes the avatar URL, so the old picture is never shown from cache.
- [x] Display name and username can be changed with the sign-up rules; a taken username shows the
      field error, and the user's own username counts as available (tests).
- [x] After changing the username the user stays signed in and can sign in again with the new
      username, not the old one.
- [x] The theme row opens a list of three themes, picking one applies it at once, stores it and
      closes the list; Escape or tapping the row closes it without a change; keyboard works.
- [x] The bank field is closed by default and shows the picked bank; opening it shows the search
      and list, picking a bank fills the field and closes the panel; outside tap and Escape close it
      without a change; keyboard works.
- [x] The theme list, the personality list and the bank dropdown open and close smoothly, with no jump in the rows
      below; a folded list is out of the Tab order; reduced motion turns the animation off.
- [ ] All new copy is in `ui-copy-vi.md`; light and dark themes look right on a phone.
- [x] Typecheck, tests and build pass.

## Out of scope
- Changing the email: it is used for password reset (013) and Google linking (014), so a change
  needs email verification, which the app does not have yet.
- Showing other people's pictures on participants, members, invites and notifications.
- Using the Google profile picture automatically.
- Cropping or zooming the picture by hand; the centred square crop is the only option.
- Deleting the account.

## Tasks
- [x] Copy: Profile, theme picker and bank dropdown texts in `ui-copy-vi.md`.
- [x] Migration `0010_avatars.sql` (the `avatars` table); `avatarUrl` in `/api/auth/me`; avatar `PUT`/`DELETE`/`GET`
      routes; `PATCH /api/me/profile`; tests.
- [x] Client: shared `Avatar` component (picture or initials) used by Settings, Home and Profile;
      image crop/resize/encode helper; `/settings/profile` page, route and level in `App.tsx`.
- [x] Client: theme picker in Settings, reusing the personality list's styles.
- [x] Client: bank combobox in `PaymentInfo.tsx`.
- [x] Update spec 012 (theme row behaviour, account card link) to point at this spec.
- [ ] Manual check on a phone in light and dark; set `Status: done`.

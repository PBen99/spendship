# 012 – Settings

Status: in progress

## Goal
Account actions are hidden in a menu on the Home avatar, and the app always follows the device's
light or dark mode. A "Cài đặt" tab gives the user one obvious place to see which account they are
signed in with, pick a theme, change their password, edit their payment info and sign out.

Design reference: Settings in row `012` of `design/canvas/` (`Settings.dc.html`).

## Behaviour
- **Opening Settings.** A fourth tab "Cài đặt" in the bottom navigation, after "Thống kê", at
  `/settings` (page level 0 for transitions, spec 015). The page title is "Cài đặt".
- **Account card.** At the top: the initials avatar, the display name and a sub-line
  "‹tên người dùng› · tài khoản cục bộ" for a password account or "‹tên người dùng› · tài khoản
  Google" for a Google account.
- **"Chung" section: theme.** A row "Giao diện" shows the current choice: "Sáng", "Tối" or
  "Theo hệ thống". Tapping it moves to the next one in that order (as in the design); its label
  for screen readers is "Giao diện: ‹hiện tại›. Chạm để chuyển sang ‹tiếp theo›." The change
  applies at once to the whole app. The choice is kept on this device only (browser storage,
  key `spendship-theme`); with no stored choice, or when storage is unavailable, the app uses
  "Theo hệ thống", which is today's behaviour. "Theo hệ thống" follows the device when it switches
  between light and dark while the app is open. The stored theme is applied before the first
  paint, so a dark-theme user never sees a light flash on load.
- **"Tài khoản" section.**
  - "Đổi mật khẩu" (password accounts only) opens `/settings/password` (level 1): fields
    "Mật khẩu hiện tại", "Mật khẩu mới" (at least 8, at most 200 characters, the sign-up rules),
    button "Đổi mật khẩu". A wrong current password shows "Mật khẩu hiện tại không đúng." under
    that field and counts towards the normal sign-in pause (spec 001), so the form cannot be used
    to guess a password. On success the user stays signed in on this device, every other session
    of theirs ends, and the app goes back to Settings with the message "Đã đổi mật khẩu."
  - "Thông tin thanh toán" opens the existing `/payment-info` page (spec 007), which goes back to
    Settings when opened from there.
  - "Đăng xuất" signs out, as the avatar menu does today.
- **Home avatar.** The account menu on the Home avatar ("Menu tài khoản") goes away; the avatar
  becomes a link to Settings (label "Cài đặt").

### Design deviations
- The "Ngoại tuyến & đồng bộ" section ("Trạng thái đồng bộ", "Sổ trên thiết bị này") is not shown
  until spec 004.
- The account card's Google sub-line and the change-password page are not drawn in the design;
  they reuse the card and form styles of Settings and Sign up.
- The phone status bar is not drawn.

## Acceptance criteria
- [x] The bottom navigation shows "Trang chủ", "Sổ", "Thống kê", "Cài đặt" on every tab page, and
      "Cài đặt" is marked current on `/settings`.
- [ ] Settings shows the account card with the right sub-line for a password and a Google account.
- [x] Tapping "Giao diện" cycles Sáng → Tối → Theo hệ thống; the whole app switches at once, and
      the choice survives a reload on the same device.
- [x] With "Theo hệ thống", switching the device between light and dark switches the app.
- [ ] Reloading with "Tối" stored shows no light flash.
- [ ] With storage blocked, Settings still works and the theme falls back to "Theo hệ thống".
- [x] "Đổi mật khẩu" is shown only to password accounts. A wrong current password is refused and
      counts towards the sign-in pause; a correct one changes the password, keeps this session and
      ends every other session of the user (their old cookies no longer work).
- [x] The change-password endpoint refuses a Google-only account, a new password shorter than 8 or
      longer than 200 characters, and a request from another origin.
- [x] "Thông tin thanh toán" and "Đăng xuất" work from Settings; the Home avatar opens Settings and
      no longer shows a menu.
- [ ] Settings matches `Settings.dc.html` in layout and copy, in light and dark theme, apart from
      the deviations above.
- [x] Typecheck, tests and build pass.

## Out of scope
- Sync status and on-device sheets (004); notification settings (010).
- Linking Google or setting a password on a Google account (014); password reset by email (013).
- Changing display name, username or email; deleting the account.
- Storing the theme on the server or syncing it across devices.
- Default currency and language: the app is VND-only and Vietnamese.

## Tasks
- [x] Copy: add the Settings section to `ui-copy-vi.md`.
- [x] Theme: dark tokens under `[data-theme="dark"]` on `<html>` (replacing the
      `prefers-color-scheme` rule, since `data-theme` is always set); a tiny inline script in `client/index.html` that
      applies the stored theme before paint; a `theme` module (read, store, cycle, listen to the
      media query) wrapped in try/catch.
- [x] Server: `POST /api/auth/password` (current + new password, rate-limited through the sign-in
      pause, ends the user's other sessions), with tests.
- [x] Client: `/settings` page, `/settings/password` page, "Cài đặt" in `BottomNav`, routes and
      levels in `App.tsx`, back target for `/payment-info`, Home avatar as a link.
- [ ] Manual check in light, dark and system themes on a phone; set `Status: done`.

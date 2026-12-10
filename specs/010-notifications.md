# 010 – Notifications

Status: in progress

## Goal
In a shared sheet, people learn about each other's changes only when they open the sheet. A
claim sent with "Tôi đã trả" (specs 008 and 009) waits until the receiver happens to look, and
several screens still drop their "‹tên› sẽ nhận được thông báo" lines. This spec adds a
"Thông báo" screen with what others did that concerns the user, an unread count on Home, and Web
Push, so that the phone shows these notifications even while the app is closed.

Designs: `Notifications.dc.html` ("Thông báo"), the bell on `Home.dc.html`, and the lines about
notifications in `RecordPayment.dc.html`, `GuestView.dc.html` and `SyncConflict.dc.html`.

## Behaviour

### What creates a notification
A notification goes to a user who has an account, about something **another** person did. It is
never about the user's own action (except spec 020's recurring kinds, which nobody does by hand). It goes only to someone who is still a member of the sheet
(spec 009), and never in a personal sheet with no other members.

| Kind | When | Who receives it | Title | Sub-line |
|---|---|---|---|---|
| `expense` | someone saves a new Ready expense, or a Draft becomes Ready | every member with a share in it or who paid it | "‹tên› đã thêm ‹nội dung›" | "Phần của bạn ‹số tiền› · ‹sổ›" (or "Bạn đã trả · ‹sổ›" with no share) |
| `claim` | a member (009) or the read-only link (008) sends "Tôi đã trả" | the receiver of the claim | "‹tên› báo đã trả bạn ‹số tiền›" | "Xác nhận để tất toán số dư · ‹sổ›" |
| `payment` | someone records a payment where the user pays or receives | the payer and the receiver, apart from whoever recorded it | "‹tên› đã trả bạn ‹số tiền›" (receiver) / "Bạn đã trả ‹tên› ‹số tiền›" (payer) | "Thanh toán · ‹sổ›" |
| `joined` | someone accepts an invite | the owner | "‹tên› đã tham gia ‹sổ›" | "Vai trò: ‹Người chỉnh sửa / Người xem›" |
| `kept` | someone resolves a conflict with "Giữ bản của bạn" (spec 011) on an expense another person changed | the person whose version was replaced (the newest change in the history before it) | "‹tên› đã giữ bản của mình cho ‹nội dung›" | "‹số tiền› · ‹sổ›" |

- Spec 019 adds `friend_request` and `friend_accepted`, which belong to no sheet (see there).
- Spec 022 adds `sheet_invite`, sent to a friend invited into a sheet before they are a member.
- ‹tên› is the person's name in that sheet (their participant name). From the read-only link it
  is the name of the spot that made the claim.
- ‹nội dung› is the expense's item. An expense with no item shows "Không tên".
- A notification keeps the values it had when it was made. A later edit or Void of the expense
  does not change it.
- Editing a Ready expense and the status actions ("Hủy", "Chuyển về nháp", "Xóa vĩnh viễn")
  create no notification. Neither does saving a Draft: drafts are seen only by their creator
  (spec 009), so nobody else could open it.
- Each sync conflict kept on this device (spec 011) also shows in the list, with the warning
  tone: "‹nội dung› có 2 phiên bản" / "Chọn phiên bản cần giữ · ‹sổ›". It is not a server
  notification, is never pushed, and goes away once the conflict is resolved.

### The "Thông báo" screen (`/notifications`, page level 1)
- The bell on Home, at the right of the greeting, opens it. Its label is "Thông báo". With unread items it
  shows a count (99+ above 99), and its label becomes "Thông báo, ‹n› chưa đọc".
- The screen has a back button, the title "Thông báo", a settings button ("Cài đặt thông báo",
  to Settings), the tabs "Tất cả" and "Chưa đọc"
  ("Chưa đọc (‹n›)" while there are unread items), and the link "Đánh dấu đã đọc hết" while
  there are unread items.
- Items come in the groups "Hôm nay", "Hôm qua" and "Trước đó" (by the device's day), newest
  first. Local conflicts come first in "Hôm nay", with the time they were saved.
- Each item shows an icon for its kind, the title, the sub-line, and when it happened: "hh:mm"
  today, the weekday ("T2"…"CN") within the last 7 days, otherwise "d/m". An unread item is
  bold, sits on a card with a border, and its label starts with "Chưa đọc: ".
- Tapping an item marks it read and opens its target:
  - `expense`: the expense.
  - `claim`: "Thanh toán" of the sheet (spec 007), where the claim is confirmed.
  - `payment`: "Thanh toán" of the sheet.
  - `joined`: "Thành viên" of the sheet.
  - `kept`: the expense.
  - A conflict: "Xử lý xung đột".
  - If the sheet is gone or the user is no longer a member, the target page shows its usual
    "not found" state.
- Empty state (or "Chưa đọc" with nothing unread): "Bạn đã xem hết" / "Khoản chi mới, thanh toán
  và lỗi đồng bộ sẽ hiện ở đây."
- The list shows the last 90 days, at most 100 items. Older notifications are deleted.
- Offline, the screen shows the list the device kept from its last load. Marking read needs the
  connection: offline the item opens and stays unread.

### Web Push
- Settings gets a "Thông báo" section with a switch "Thông báo đẩy" and the sub-line "Trên thiết
  bị này". It is off until the user turns it on. Turning it on asks the browser for permission,
  as the direct result of that tap: iOS allows the question only after a tap. Notifications are
  never asked for on load.
- Push is set per device. A user can have several devices, and every one with the switch on gets
  every push. Signing out turns the switch off on that device and removes its subscription.
- Every server notification is also pushed to the receiver's devices:
  - The push title is the notification's title, and its body is the sub-line.
  - Tapping the push opens the app at the item's target and marks the item read.
  - Pushes about the same expense, claim or payment replace each other (same tag), so repeated
    edits do not pile up.
- A push is always shown, even with the app open: browsers end subscriptions that get pushes
  without a visible notification. An open app also refreshes the bell and the list at once.
- States of the switch:
  - Permission denied in the browser: the switch is off and disabled, with the sub-line "Bạn đã
    chặn thông báo. Hãy bật lại trong cài đặt của trình duyệt."
  - iPhone/iPad in Safari, not added to the home screen: the switch is disabled, with the
    sub-line "Trên iPhone, hãy thêm Spendship vào Màn hình chính để nhận thông báo."
  - A browser without Web Push: the switch is disabled, with the sub-line "Trình duyệt này không
    hỗ trợ thông báo đẩy."
- A push that the push service answers with `404` or `410` removes that subscription. Other
  failures are ignored: the notification is still in the list.

### Lines that become true
- "Ghi nhận thanh toán" shows "‹A› sẽ nhận được thông báo." (or "‹A› và ‹B› …" when the owner
  records a payment between two other members) before its note "Bạn có thể hoàn tác khoản này
  trong Lịch sử." (spec 007), for the people in the payment who have an account.
- On the read-only link, right after "Tôi đã trả" is sent, a line under "Đã báo trả …" says "Cảm
  ơn bạn. ‹chủ sổ› sẽ nhận được thông báo và xác nhận khoản thanh toán."
- "Xử lý xung đột" shows "‹tên› sẽ được thông báo về lựa chọn của bạn." under the cards while
  "Giữ bản của bạn" is picked and ‹tên› is another person.

## Acceptance criteria
- [x] Each kind in the table is created for the right receivers, never for the person who acted,
      never for a removed member, and never in a personal sheet.
- [x] Home's bell shows the unread count and opens "Thông báo"; the tabs, groups, times, unread
      style, "Đánh dấu đã đọc hết" and the empty state match the design.
- [x] Tapping an item marks it read and opens its target. A local sync conflict shows first and
      opens "Xử lý xung đột".
- [ ] Turning on "Thông báo đẩy" asks for permission and saves a subscription. A push arrives
      with the app closed, and tapping it opens the target. Turning it off, or signing out,
      removes the subscription.
- [x] A subscription answered with `410` is deleted. A failed push does not fail the request that
      caused it.
- [ ] The denied, iPhone-not-installed and unsupported states show their sub-lines.
- [ ] "Ghi nhận thanh toán", the read-only link's claim message and "Xử lý xung đột" show their
      notification lines.
- [x] Notifications older than 90 days are deleted, and the list returns at most 100.
- [ ] Matches `Notifications.dc.html` in layout and copy, light and dark (deviations below).
- [x] Typecheck, tests and build pass.

## Deviations from the design
- The design's draft notifications are not built. "Huy đã lưu Taxi sân bay dạng nháp" would
  point at a draft nobody else may see (spec 009).
- The design's own-draft reminder ("Cà phê hạt vẫn là nháp" / "Chưa tính · Chi tiêu cá nhân")
  is not built. It is not about another person, and it would need a scheduled job. Spec 020 adds
  that job for recurring expenses only.
- The design's `payment` example is between two other people ("An đã trả Huy"). Here a payment
  notifies only the two people in it.
- Settings has no notification row in its design. The section reuses the "Chung" row style with
  a switch.

## Out of scope
- Email or SMS notifications, and a daily digest.
- Per-kind or per-sheet notification settings, and quiet hours.
- The app icon badge (`setAppBadge`).
- Notifications for edits, Void or delete, for members removed or role changes, or for read-only
  link visits.
- Telling the receiver when their claim is confirmed or dismissed.
- Background sync of pending items from a push (spec 004).

## Data model and API
- Migration `0009_notifications.sql`:
  - `notifications`: `id`, `user_id`, `kind`, `sheet_id`, `target_id` (the expense, payment or
    claim id, or NULL), `title`, `sub`, `tag`, `created_at` and `read_at`.
    - Title and sub-line are stored as the text the user sees, so the values stay as they were.
    - Indexes: (`user_id`, `created_at`), and unread by user.
  - `push_subscriptions`: `endpoint` (primary key), `user_id`, `p256dh`, `auth` and `created_at`.
    The rows are deleted with their user.
- Notifications are written in the same batch as the action that causes them, so they exist only
  if the action went through. Pushes are sent after the response with `executionCtx.waitUntil`.
- API:
  - `GET /api/notifications`: `{ items, unread }`, newest first. Home's bell reads the count from
    here too, so it refreshes with the list (when the app comes back to the front, and on a push).
  - `POST /api/notifications/read`: marks read either `{ ids }` or `{ all: true }`.
  - `GET /api/push/key`: the VAPID public key.
  - `PUT /api/push/subscription` and `DELETE /api/push/subscription`, with the browser's
    subscription JSON and the endpoint. Settings sends the subscription again on each visit
    while push is on, in case the server dropped it.
  - `PATCH /api/expenses/:id` accepts `kept: true`, sent with a change after "Giữ bản của bạn".
- Web Push uses `@pushforge/builder`: VAPID and payload encryption with Web Crypto, no
  dependencies, made for Workers.
  - The VAPID key pair is in the Worker secrets `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. The
    subject is the app's own `https://` origin.
  - Local dev uses a key pair in `.dev.vars`, which is not committed.
- The service worker gets `push` and `notificationclick` handlers. The file is added through the
  Workbox `importScripts` of `vite-plugin-pwa`, and the generated service worker stays as it is.
  `navigateFallbackDenylist` keeps `/api/`.

## Tasks
- [x] Migration, notification writes in expense, payment, claim, invite and conflict paths, with
      tests per kind and receiver.
- [x] Notifications API (list with the unread count, read) and the 90-day cleanup, with tests.
- [x] Push: VAPID secrets, subscription API, sending after the response, removing gone
      subscriptions, with tests (push service mocked).
- [x] Service worker push and click handlers.
- [x] Home bell and the "Thông báo" screen, with local conflicts.
- [x] Settings "Thông báo đẩy" switch and its states; sign-out removes the subscription.
- [x] Notification lines in "Ghi nhận thanh toán", the read-only link and "Xử lý xung đột".
- [x] Copy in `ui-copy-vi.md`; update notes in specs 004, 007, 008, 009, 011 and 012 that point
      here.
- [ ] Manual check: two users in the browser, and a push on an iPhone with the app on the home
      screen; set `Status: done`.

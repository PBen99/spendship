# 008 – Read-only link

Status: done

## Goal
People in a shared sheet usually have no Spendship account (spec 005), so today they only see
what the owner pastes into a chat (the summary of spec 007). With a read-only link, anyone the
owner sends it to can open the sheet in a browser without signing in, pick their own name, and
see what they owe, how to pay, and which expenses their share comes from. When they have paid
the owner, they can say so with one tap, and the owner confirms it.

Design reference: "30 · Read-only link (no account)" (`GuestView.dc.html`) in row `008`, and the
link part of "29 · Share summary" (`ShareSummary.dc.html`) in row `007` of `design/canvas/`.

## Behaviour

### Creating and managing the link (owner)
- Only on shared sheets, in "Chia sẻ tóm tắt" (spec 007), below "Kèm mã QR thanh toán":
  - A switch "Kèm liên kết chỉ xem" with the sub-line "Mở được mà không cần tài khoản". It is off
    while the sheet has no active link. Turning it on creates the link; the summary text then
    ends with the line "Xem mọi khoản chi: ‹URL›". Turning it off only removes that line; the
    link keeps working.
  - With an active link: "Liên kết hết hạn" with the choices "sau 7 ngày", "sau 30 ngày"
    (default for a new link) and "khi sổ đã thanh toán xong" (offered only while the sheet is not
    settled). Changing the choice applies from that moment ("sau 7 ngày" = 7 days from now).
    Under it "Hết hạn ‹ngày›" or "Hết hạn khi sổ đã thanh toán xong".
  - "Xem trước những gì họ thấy" opens the guest page in the app.
  - "Thu hồi liên kết" (danger) asks "Thu hồi liên kết?" / "Ai có liên kết sẽ không mở được sổ
    nữa." with "Thu hồi" and "Giữ lại". After revoking, the switch is off; turning it on again
    creates a new link with a new address. The old address never works again.
- One active link per sheet. A link that expired or was revoked counts as no link.
- The "Kèm mã QR thanh toán" switch also decides whether the guest page shows the owner's
  payment details (below). Its value is saved on the link whenever it changes while a link exists.
- "Thành viên": while a link is active, each name-only participant's row gets "Xem trước liên
  kết", which opens the guest page with that person already picked.

### The guest page
- Address `/view/‹token›`, works signed in or signed out, in light and dark theme (following the
  device, or the theme stored by spec 012). The token is 128 random bits, base64url.
- Header: "SPENDSHIP", the chip "Chỉ xem", the sheet name, and "‹tên chủ sổ› chia sẻ · cập nhật
  ‹thời điểm›" (the sheet's last activity: "hôm nay 9:12", "hôm qua 18:20" or "3/11 18:20").
- "Bạn là ai?": one chip per participant except the owner, removed participants included only
  while they have a balance that is not 0. The choice is remembered on this device for this link.
  With no choice yet the page shows "Chọn tên của bạn để xem phần của bạn." under the chips.
- For the chosen person, a card with their position, from the suggested transfers of spec 007:
  - They pay one person: "Bạn nợ ‹tên›" and the amount; when that person is not the owner, the
    line "‹tên› ‹x› · hỏi ‹tên› để biết chi tiết" follows.
  - They pay several people: "Bạn nợ tổng cộng" and the total, then one line per transfer:
    "‹tên› ‹x›" for the owner (with the payment hint below) and "‹tên› ‹x› · hỏi ‹tên› để biết
    chi tiết" for others.
  - They receive: "Bạn sẽ nhận" and the amount, "‹tên› trả bạn ‹x›" per transfer.
  - Nothing to pay or receive: "Bạn không nợ ai" with "Sổ này đã cân bằng với bạn."
- Payment hint for a transfer to the owner, only when the owner has payment info and the link
  has the QR switch on: "Chuyển khoản đến ‹ngân hàng› •••• ‹4 số cuối›", a VietQR code with the
  amount and the note "‹sổ› ‹tên›" (as the "Mã QR" of spec 007), and "Quét mã QR trong ứng dụng
  ngân hàng". Otherwise no bank details at all.
- **"Tôi đã trả ‹tên chủ sổ›"**, shown when the person has a transfer to the owner:
  - It asks "Báo đã trả ‹x› cho ‹tên chủ sổ›?" with "Đã trả" and "Chưa". "Đã trả" sends a claim
    for that amount (the suggested transfer to the owner, computed on the page as on "Thanh toán").
  - The button is then replaced by "Đã báo trả ‹x› · chờ ‹tên chủ sổ› xác nhận." The page keeps
    showing the debt until the owner confirms, since nothing is recorded before that.
  - A person has at most one open claim per sheet; claiming again replaces the amount.
- "Khoản chi của ‹tên›": the Ready expenses in which the person has a part, newest first, each
  with the item, "‹người trả› trả" ("Bạn trả" when it is them) and their part. Nothing when there
  are none: "Chưa có khoản chi nào có phần của ‹tên›."
- A card at the bottom: "Muốn tự thêm khoản chi?" / "Tạo tài khoản miễn phí và giữ lại lịch sử
  của bạn." linking to "Đăng ký" (spec 001). Signing up does not attach the person to the sheet
  (that is spec 009).
- The page refreshes when it regains focus, like the pages of spec 007.
- An unknown, revoked or expired link shows "Liên kết không còn dùng được" / "Liên kết đã hết hạn
  hoặc đã bị thu hồi. Hãy hỏi người gửi để lấy liên kết mới." The page never says which.
- The guest page never shows notes, history, other sheets, the owner's username or email, the
  bank details when the QR switch is off, drafts or voided expenses.

### Confirming a claim (owner)
- "Thanh toán" (spec 007) gets a section "Chờ xác nhận" above the transfers while there are open
  claims: "‹tên› báo đã trả bạn ‹x›" with "‹thời điểm›" and the buttons "Xác nhận" and "Bỏ qua".
  - "Xác nhận" opens "Ghi nhận thanh toán" prefilled with the claimed amount, "Chuyển khoản" and
    the claim's date. Saving the payment closes the claim. Going back leaves it open.
  - "Bỏ qua" asks "Bỏ qua báo trả của ‹tên›?" / "Không có khoản thanh toán nào được ghi." with
    "Bỏ qua" and "Giữ lại", then closes the claim. The guest page shows the button again.
- A claim closes by itself when the person can no longer pay the owner anything (spec 007's
  payment limit between them is 0, for example the owner recorded the payment another way). Claims
  never change balances on their own.
- The shared sheet card and Home show nothing extra (notifications are spec 010).

### Rules
- `share_links`: token (primary key), sheet id (`ON DELETE CASCADE`), created at, the expiry choice
  (`7d` / `30d` / `settled`), expires at (null for `settled`), show payment info (boolean), revoked
  at. The token is stored as it is, because the owner must be able to copy the
  link again; it only grants what the guest page shows.
- `payment_claims`: id, sheet id (`ON DELETE CASCADE`), participant id, amount, created at,
  closed at, how it closed (`confirmed` / `dismissed` / `settled` / `replaced`). At most one open
  claim per participant; a new claim closes the open one as `replaced`.
- A link is active when it is not revoked, not past its expiry, and, for "khi sổ đã thanh toán
  xong", the sheet is not settled. The first time a settle-type link is found settled it is
  marked revoked, so it stays dead if the sheet becomes unsettled again.
- Owner endpoints (session, owner only, `404` otherwise): `GET /api/sheets/:id/link`,
  `POST /api/sheets/:id/link` (creates or returns the active link), `PATCH /api/sheets/:id/link`
  (expiry, show payment info), `DELETE /api/sheets/:id/link` (revoke);
  `GET /api/sheets/:id/claims` (open claims) and `POST /api/sheets/:id/claims/:claimId/dismiss`;
  `POST /api/sheets/:id/payments` (spec 007) takes an optional `claimId` to close the claim it
  confirms.
- Guest endpoints (no session needed, a session is ignored): `GET /api/view/:token` answers the
  page data or `404`. Like the owner's app, it sends each participant's balance and the page works
  out the transfers itself (spec 007 keeps the fewest-transfers search off the Worker).
  `POST /api/view/:token/claims` with `{ participantId, amount }` answers `201`, `404` (inactive
  link, unknown participant), `409` (the payment limit between the person and the owner is 0) or
  `400` (an amount that is not a whole number above 0, or above that limit). Claims go through the `Origin` check of spec 001; at most 20 claims per
  sheet per day (Vietnam time), `429` after that.
- Guest answers carry `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; the guest page
  sets `<meta name="robots" content="noindex">`.
- The new tables come in the next free D1 migration number.

### Design deviations
- No phone status bar.
- The expiry choice reads "khi sổ đã thanh toán xong" instead of "khi chuyến đi đã thanh toán
  xong": not every sheet is a trip.
- The guest list shows Ready expenses only; the design's draft row ("nháp, chưa tính") is left
  out, since drafts may be incomplete.
- After "Tôi đã trả", the text reads "Đã báo trả ‹x› · chờ ‹tên chủ sổ› xác nhận." instead of
  "Linh sẽ nhận được thông báo …", and a confirmation step is added before sending. Spec 010 adds
  the notification line under it right after sending.
- Nobody is picked on a first visit; the design's preselected person only happens through
  "Xem trước liên kết" (removed from "Thành viên" by spec 009; the page still accepts `?as=`).

## Acceptance criteria
- [x] Turning on "Kèm liên kết chỉ xem" creates one link and adds "Xem mọi khoản chi: ‹URL›" to
      the summary; reopening the summary shows the same link; turning the switch off keeps the
      link working.
- [x] The link opens signed out and signed in, on a phone and a computer, in light and dark theme.
- [x] Picking a name shows that person's card and expenses; the choice survives a reload;
      "Xem trước liên kết" opens the page with that person picked.
- [x] Amounts on the guest page equal the suggested transfers and parts on "Thanh toán" and the
      sheet; drafts and voided expenses never appear.
- [x] Bank details and the QR show only with payment info and the QR switch on; turning the
      switch off hides them on the guest page after a refresh.
- [x] "Tôi đã trả" creates one open claim; the owner sees it under "Chờ xác nhận"; "Xác nhận"
      records the payment and closes the claim; "Bỏ qua" closes it and the guest can claim again.
- [x] A claim for someone who cannot pay the owner anything answers `409`, an amount above the
      limit `400`; the 21st claim of a day on one sheet answers `429`.
- [x] "Sau 7 ngày" / "sau 30 ngày" stop the link at that time; "khi sổ đã thanh toán xong" stops
      it once balances are settled and it stays stopped; "Thu hồi liên kết" stops it at once and a
      new link has a new address.
- [x] An unknown, expired or revoked token shows the same message and the API answers `404`.
- [x] The guest API never returns notes, history, usernames, emails, other sheets, or bank
      details while the QR switch is off (test on the response body).
- [x] Owner endpoints answer `404` to another user and `401` without a session; deleting the
      sheet removes its link and claims.
- [x] Typecheck, tests and build pass.

## Out of scope
- Several links per sheet, links that show only one person, or a password on the link.
- Guests adding or editing expenses, recording a payment directly, or anything else that writes
  besides the claim (spec 009 gives participants accounts and roles).
- Notifying the owner of a claim (built in spec 010).
- Links for private sheets.
- Linking a guest who signs up to their participant (spec 009).

## Tasks
- [x] Copy: add the "Read-only link (spec 008)" section to `ui-copy-vi.md`.
- [x] Migration: `share_links` and `payment_claims`.
- [x] Server: owner link endpoints, guest view and claim endpoints, claims list and dismiss,
      `claimId` on payments, expiry and settle rules, daily claim limit; tests, including the
      response-body check for what the guest may see.
- [x] Client: link controls in "Chia sẻ tóm tắt", "Xem trước liên kết" on "Thành viên".
- [x] Client: the guest page at `/view/:token` (public route, person choice in storage, card,
      payment hint, claim, expense list, invalid-link page).
- [x] Client: "Chờ xác nhận" on "Thanh toán", prefilled "Ghi nhận thanh toán", "Bỏ qua".
- [x] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

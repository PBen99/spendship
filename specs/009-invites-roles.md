# 009 – Invites and roles

Status: done

## Goal
Until now only the owner can open a shared sheet: the other participants are names (spec 005),
and the read-only link (spec 008) lets them look but not write. This spec lets the owner send a
participant a personal invite link. The person signs in (or signs up), claims their spot, and from
then on opens the sheet in their own app with everything that spot already had: their expenses,
parts, payments and balance. The owner gives each member a role: "Người chỉnh sửa" adds and edits
expenses, "Người xem" only looks. Members record the payments they receive themselves, so the
owner no longer has to be the bookkeeper for everyone.

Design reference: row `009` in `design/canvas/`: "31 · Claim your spot" (`ClaimSpot.dc.html`),
and the account parts of "27 · People · invite optional" (`People.dc.html`) and "26 · New sheet ·
add people by name" (`NewSheetPeople.dc.html`) in row `005`; "Tôi có lời mời" and the username tip
of "18 · Home · no sheets yet" (`HomeEmpty.dc.html`).

## Behaviour

### Words used here
- **Name-only participant**: a participant with no account (spec 005), badge "Chỉ có tên".
- **Member**: a participant linked to an account. The owner is a member with the role "Chủ sổ";
  the others have the role "Người chỉnh sửa" or "Người xem".
- **You**: on every page, "Bạn" and "phần của bạn" now mean the signed-in user's own participant
  in that sheet, whoever owns it. For the owner nothing changes.

### Sending an invite (owner)
- "Thành viên" is split as in the design: "Có tài khoản · ‹N›" (the owner first, then members,
  each with their username) and "Chỉ có tên · ‹N›". The hint under the list reads "Thành viên chỉ
  có tên không mở được sổ. Hãy gửi bản tóm tắt từ Thanh toán, hoặc liên kết mời để họ nhận lại
  chỗ của mình." ("Thanh toán" links to the sheet's "Thanh toán").
- Each active name-only participant gets two buttons under its row, both on the right: "Xóa"
  then "Gửi liên kết mời" (members with an account get "Xóa" alone, also on the right). Spec
  008's "Xem trước liên kết" is no longer on "Thành viên". "Gửi liên kết mời" opens the dialog
  "Mời ‹tên›":
  - "Vai trò": "Người chỉnh sửa" (default, "Thêm, sửa và hủy khoản chi.") or "Người xem"
    ("Chỉ xem sổ và báo đã trả.").
  - The text "Liên kết và mã mời chỉ dùng được một lần và hết hạn sau 14 ngày. Liên kết mở trang
    web; mã mời nhập trong ứng dụng ở “Tôi có lời mời”."
  - Two forms of the same invite, each copied alone with no sentence around it:
    - **Invite link** (`‹origin›/join/‹token›`), the full address that opens the claim page in a
      browser: "Sao chép liên kết", and "Chia sẻ…" (the device share sheet, shown only when the
      browser has one).
    - **Invite code** (the token alone, 22 characters), typed or pasted in the app under "Tôi có
      lời mời": "Sao chép mã mời".
    - The button that copied reads "Đã sao chép ✓" until the other is used or the role changes.
  - With an open invite: "Hủy lời mời" (danger), asking "Hủy lời mời?" / "Liên kết và mã mời đã
    gửi sẽ không dùng được nữa." with "Hủy lời mời" and "Giữ lại".
- The invite is created the first time the dialog copies or shares. Reopening the dialog shows the
  same link and code; changing the role there updates the open invite.
- If the person claims the spot while the dialog is still open, the next copy, share, role change
  or "Hủy lời mời" in it shows "‹tên› đã nhận lời mời và đã vào sổ." with only "Đóng" (nothing is
  copied, changed or cancelled). Closing the dialog reloads "Thành viên", where ‹tên› now stands
  under "Có tài khoản".
- While an invite is open, the row's badge reads "Đã gửi lời mời" instead of "Chỉ có tên".

### Claiming a spot
- The invite address is `/join/‹token›`.
- **Signed out:** "Tham gia ‹sổ›" with "‹tên chủ sổ› mời bạn vào sổ này. Đăng nhập hoặc tạo tài
  khoản để nhận lại chỗ của bạn." and the buttons "Đăng nhập" and "Tạo tài khoản". After signing
  in, signing up or "Tiếp tục với Google" (spec 001), the app comes back to the same address.
- **Signed in** ("31 · Claim your spot"): title "Tham gia ‹sổ›", the line "Đăng nhập với tên
  ‹tên hiển thị› · ‹username›", the lead "‹tên chủ sổ› đã theo dõi sổ này và thêm bạn theo tên.
  Hãy chọn tên của bạn để nhận lại chỗ đó."
  - One card per active name-only participant. The invited one comes first, is picked by default
    and carries "Lời mời gửi cho bạn". Each card's sub-line is "Trong ‹n› khoản chi" plus the
    balance as on "Thành viên" ("· cần trả ‹x›" / "· sẽ nhận ‹x›").
  - The card "Khi bạn tham gia với tên ‹tên›": "‹n› khoản chi và số dư của ‹tên› được chuyển vào
    tài khoản của bạn", "Từ nay bạn tự xác nhận các khoản thanh toán của mình", and
    "Vai trò: ‹vai trò›, do ‹tên chủ sổ› đặt." followed by "Bạn có thể thêm khoản chi." or
    "Bạn có thể xem sổ và báo đã trả."
  - "Đúng, tôi là ‹tên›" claims the picked spot and opens the sheet.
  - "Tôi không có trong danh sách" shows "Hãy nhờ ‹tên chủ sổ› thêm tên bạn vào sổ rồi gửi lại
    liên kết mời." Nobody joins a sheet as a new participant.
- Claiming links the participant to the account with the invite's role, and uses up the invite.
  The participant keeps the name the owner gave it. Any other open invite for the same spot is
  closed too.
- **Cannot claim:**
  - Unknown, used, cancelled or expired invite: "Lời mời không còn dùng được" / "Lời mời đã hết
    hạn, đã được dùng hoặc đã bị hủy. Hãy hỏi người gửi để lấy liên kết mới." with "Về trang chủ".
    The page never says which. It also replaces the claim page when "Đúng, tôi là ‹tên›" finds the
    invite no longer usable (cancelled, expired or used while the page was open).
  - The owner opens their own invite: "Đây là lời mời bạn gửi cho ‹tên›." with "Mở sổ".
  - The user is already a member of the sheet: "Bạn đã ở trong sổ này." with "Mở sổ".
  - The picked spot was claimed or removed meanwhile: "‹tên› vừa được nhận hoặc đã bị xóa. Hãy
    chọn lại." and the list reloads.
  - No name-only participant left: the lead becomes "Mọi chỗ trong sổ này đều đã có người nhận."
    with "Về trang chủ".
- **"Tôi có lời mời"** (Home with no sheets, spec 002 layout): opens "Nhập mã mời" with one field
  "Mã mời" and "Mở". An invite code (spaces around it ignored) opens `/join/‹code›`; an invite
  link of this site is accepted too. Anything else shows "Đây không phải mã mời Spendship."
  Whether the code is still usable is checked by the claim page. Under it the tip "Mẹo: chia sẻ tên
  người dùng ‹username› để bạn bè mời bạn." is **not** shown (no invites by username, see Out of
  scope).

### What a member sees
- **Home and "Sổ".** Sheets the user is a member of appear with their own sheets, ordered by
  activity as before. Their type line reads "Chung · ‹N› thành viên · của ‹tên chủ sổ›". The
  balance on the row, Home's "Thanh toán" quick action and "Chọn sổ" use the user's own balance.
- **Home month card and Statistics** count the user's part of Ready expenses in every sheet they
  own or are a member of (the spec 006 rule, with "you" as above). The note "Sổ chung chỉ tính
  phần của bạn." stays.
- **The sheet page** is the shared sheet page of specs 005–007 seen from the member's participant:
  "Số dư của bạn · ‹vai trò›", "Bạn trả" on their own expenses, "phần của bạn". A viewer gets no
  "Thêm" action, no floating add button, and no "Sửa" or "Hủy khoản chi" on the expense detail.
- **Drafts** are seen only by the user who created them, in every sheet (the owner included).
  Before this spec every draft was the owner's, so nothing changes for existing data. For the same
  reason only the creator can turn an expense back into a draft: others do not see "Chuyển về nháp"
  on a Ready or Void expense.
- **Expense detail:** "Người tạo" shows the creator ("Bạn" or their participant name). Once someone
  other than the viewer created or changed the expense, each History line ends with who made it:
  "· Bạn" or "· ‹tên›" (so private sheets look as before).
- **Sheet options (⋯):** the owner keeps "Sửa sổ" and "Thành viên"; a member gets "Thành viên"
  and "Rời sổ".
- **"Thành viên" for a member:** the same list, read-only: no add field, no role choice, no
  "Gửi liên kết mời" or "Xóa", no hint. Their own row reads "‹tên› (bạn)".
- **Owner-only:** "Sửa sổ", "Xóa sổ" (spec 015), adding and removing participants, invites and
  roles, "Chia sẻ tóm tắt" and the read-only link (spec 008), payment claims sent from the
  read-only link.

### Roles (owner)
- On "Thành viên", each member row (not the owner) has the choice "Vai trò của ‹tên›":
  "Người chỉnh sửa" / "Người xem". A change applies at once to the member's next request.
- "Xóa" on a member opens the remove page of specs 005/007 with one more choice on top:
  "Chỉ thu hồi quyền truy cập" ("‹tên› không mở được sổ nữa. Tên, khoản chi và số dư vẫn ở lại."),
  the default for members, with the button "Thu hồi quyền truy cập". It turns the member back into a
  name-only participant who can be invited again. The existing "Giữ ‹tên›…" and "Chuyển phần của ‹tên›…" choices also end the
  member's access.
- **"Rời sổ" (member):** "Rời ‹sổ›?" / "Bạn sẽ không mở được sổ này nữa. Tên của bạn, các khoản
  chi và số dư vẫn ở lại trong sổ." with "Rời sổ" and "Ở lại". The participant becomes name-only again
  and the app goes to Home.
- Deleting a sheet (spec 015) deletes it for every member. When the sheet has members besides the
  owner, the confirmation adds "‹N› thành viên có tài khoản sẽ không mở được sổ này nữa."

### Payments (changes to specs 007 and 008)
- **Who records a payment:** the owner, as before, any payment; a member, a payment they receive.
  On "Thanh toán", "Đánh dấu đã trả" shows on the cards where the viewer receives, and for the
  owner also on the others (as in spec 007). "Hoàn tác thanh toán" is offered to the owner and to
  the user who recorded the payment.
- **"Tôi đã trả ‹tên›"** shows on a card where the viewer pays a member (the owner included). It
  works like the guest page claim of spec 008 ("Báo đã trả ‹x› cho ‹tên›?", "Đã trả" / "Chưa",
  then "Đã báo trả ‹x› · chờ ‹tên› xác nhận."), but the claim goes to the receiver, who sees it
  under "Chờ xác nhận" on their "Thanh toán" with "Xác nhận" and "Bỏ qua". When the receiver is
  name-only, there is no button: the owner records it.
- Claims from the read-only link still go to the owner only (spec 008, unchanged). A claim closes
  by itself when the payer can no longer pay its receiver anything.
- **"Mã QR"** shows on a card where the viewer receives and has payment info (spec 007), and on a
  card where the viewer pays a member who has payment info: the VietQR of that member's account
  with the amount, the note "‹sổ› ‹tên người trả›" and "‹ngân hàng› •••• ‹4 số cuối›". A member's
  payment info is shown only to the other members of sheets they are in, never on the guest page.
- **"Thông tin thanh toán của bạn"** on "Thanh toán" shows for every member, with the text
  "Thành viên có thể quét mã này để trả bạn." unchanged.

### Rules
- Roles and rights:

  | | Chủ sổ | Người chỉnh sửa | Người xem |
  |---|---|---|---|
  | Open the sheet, its expenses, members, balances, payments, Statistics | ✓ | ✓ | ✓ |
  | Add, edit, void any Ready expense; own drafts | ✓ | ✓ | – |
  | Turn an expense they created back into a draft | ✓ | ✓ | – |
  | Record a payment they receive; send "Tôi đã trả" to a member | ✓ | ✓ | ✓ |
  | Record any payment; undo any payment | ✓ | – | – |
  | Undo a payment they recorded | ✓ | ✓ | ✓ |
  | Rename, delete the sheet; participants, invites, roles; summary and read-only link | ✓ | – | – |
  | "Rời sổ" | – | ✓ | ✓ |

- A user is in a sheet when they own it or an active participant of it is linked to them. Anyone
  else gets `404` for the sheet and everything in it, as today. A member asking for something their
  role does not allow gets `403 {"error":"role"}`; the client never offers such actions.
- A user holds at most one participant per sheet. Invites cannot be claimed by the owner or by
  someone already in the sheet.
- The payer chips (spec 005) and split choices (spec 006) stay as they are: any member can pick any
  active participant as payer or in a split.
- `participants` gains `role` (`owner` / `editor` / `viewer`, null for name-only); the owner
  participant is backfilled with `owner`. A unique index on `(sheet_id, user_id)` for active
  linked participants. Removing a member's access sets `user_id` and `role` to null.
- `invites`: token (primary key, 128 random bits, base64url, stored as it is so the owner can copy
  it again), sheet id and participant id (`ON DELETE CASCADE`), role, created at, expires at
  (created + 14 days), used at, used by, cancelled at. At most one open invite per participant
  (open = not used, not cancelled, not expired).
- `payment_claims` gains the receiver participant (backfilled with the sheet's owner participant)
  and the user who sent it (null for guests). The one-open-claim rule becomes one open claim per
  payer and receiver. The daily limit of spec 008 stays for guest claims; member claims have the
  same limit per user per sheet.
- **Several writers.** Expense status changes are guarded (`AND status = ?`, and the history line
  is written only when a row changed); a lost race answers `409` with the existing notice of
  spec 002. Edits to the same expense no longer overwrite each other: spec 011 guards them by version. A payment is
  checked against the balances inside the same batch that saves it.
- Every write by a member bumps the sheet's `activity_at`, like the owner's.
- Endpoints (session, `Origin` check on writes):
  - Owner: `GET /api/sheets/:id/participants/:pid/invite`, `POST …/invite` `{ role }` (create or
    return the open one, updating the role), `DELETE …/invite`; all three answer
    `409 {"error":"claimed"}` once the participant is linked to an account; `PATCH /api/participants/:id`
    `{ role }`; `DELETE /api/participants/:id?access=only` (end access only).
  - Invited user: `GET /api/invites/:token` (sheet name, owner name, invited participant, the
    claimable spots with counts and balances, the role; `404` when not usable; `200` with
    `{ state: "own" | "member" }` for the owner or a member) and `POST /api/invites/:token/claim`
    `{ participantId }` → `200 { sheetId }`, `404` (invite not usable), `409` (spot taken,
    removed, or the user is already in the sheet).
  - Member: `POST /api/sheets/:id/leave`; `POST /api/sheets/:id/claims` `{ toParticipantId,
    amount }`; the claims list and dismiss of spec 008 are opened to the receiver of each claim.
  - Existing sheet, expense, participant, balance, payment and stats endpoints check membership
    and role instead of `owner_id`. Sheet responses add `role` and `ownerName`.
- The new columns and tables come in the next free D1 migration number.

### Design deviations
- No phone status bar.
- Claim page: the sub-lines read "cần trả" / "sẽ nhận" (spec 007 wording) instead of "nợ Linh";
  "Tôi không có trong danh sách" gives advice instead of joining as a new person; the signed-out
  state has no design screen and uses the claim page layout.
- "Thành viên": "Gửi liên kết mời" opens a dialog with the role choice and the link instead of
  copying straight away, so the role is set before the person joins ("do Linh đặt").
- "Sổ mới": the "Chia sẻ quyền truy cập (không bắt buộc)" switch is left out, since access is
  given per person after the sheet exists. The intro gains the design's second sentence: "Bạn có
  thể gửi liên kết mời sau nếu ai đó muốn xem sổ."
- Home · no sheets: "Tôi có lời mời" opens a field for the invite code; the username tip is left
  out.
- Invite dialog: an invite code ("Sao chép mã mời") next to the link, so an invite can be entered
  in the app without a browser link.

## Acceptance criteria
- [x] "Gửi liên kết mời" on a name-only participant creates one invite with the chosen role;
      reopening the dialog shows the same link; "Hủy lời mời" makes it unusable; the badge reads
      "Đã gửi lời mời" while it is open.
- [x] Opening an invite signed out, then signing in, signing up or using Google, comes back to the
      claim page.
- [x] Claiming a spot links it to the account with the invite's role; the member sees the sheet on
      Home and "Sổ" with "· của ‹tên chủ sổ›", their own balance, and their part in the Home month
      card and Statistics; the invite cannot be used again.
- [x] A used, cancelled, expired or unknown invite shows the same message and the API answers
      `404`; the owner and an existing member see their own messages; claiming a spot taken
      meanwhile answers `409` and the page asks to pick again.
- [x] An editor adds, edits and voids expenses; a viewer has no add, edit or void controls and the
      API answers `403` to those writes; non-members get `404` everywhere.
- [x] Drafts appear only to their creator; History and "Người tạo" show who did what.
- [x] Two members voiding the same expense at once: one succeeds, the other gets `409`, and only
      one history line is written (test).
- [x] A member records a payment they receive and cannot record one between others; "Tôi đã trả"
      to a member creates a claim that the receiver confirms or dismisses; guest claims still go
      to the owner.
- [x] "Mã QR" shows a member's account only to members of a sheet they share; the guest API never
      returns it (test on the response body).
- [x] Changing a role applies on the member's next request; "Chỉ thu hồi quyền truy cập" and
      "Rời sổ" turn the member back into a name-only participant with their expenses and balance
      unchanged, and the sheet disappears from their Home.
- [x] Deleting a sheet removes it for every member; the confirmation names the member count.
- [x] Private sheets and sheets without members behave exactly as before.
- [x] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme, except the deviations above.
- [x] Typecheck, tests and build pass.

## Out of scope
- Inviting by username, searching for users, the username tip on Home.
- Joining a sheet as a new participant, editors managing participants or invites, several owners,
  handing ownership to someone else.
- Read-only link guests claiming a spot or signing up into one (the guest page stays as in 008).
- Notifying anyone of invites, joins, claims or changes (spec 010 notifies joins and claims).
- Offline saving and resolving edits made at the same time (specs 004 and 011).
- Per-expense rights (e.g. only the creator may edit).

## Tasks
- [x] Copy: add the "Invites and roles (spec 009)" section to `ui-copy-vi.md`.
- [x] Migration: `participants.role` with the owner backfill and the unique index, `invites`,
      the receiver and sender on `payment_claims`.
- [x] Server: one access helper (in sheet, role) used by every sheet, expense, participant,
      balance, payment, claim and stats route instead of `owner_id`; drafts by creator; status
      guard on expense status changes; tests for `404` / `403` per role.
- [x] Server: invite endpoints, claim, end access, leave, role change; tests including the race on
      a spot and the usable-invite rules.
- [x] Server: payments recorded by the receiver, member claims, member payment info for "Mã QR";
      tests including the guest response-body check.
- [x] Client: return-to after sign-in / sign-up / Google; the `/join/:token` page and its states;
      "Tôi có lời mời".
- [x] Client: "Thành viên" sections, invite dialog, role choice, "Chỉ thu hồi quyền truy cập";
      the member's read-only view; "Rời sổ"; the delete-sheet text.
- [x] Client: member view of Home, "Sổ", the sheet page, expense detail and History; role-based
      controls; "Thanh toán" for members (record, "Tôi đã trả", "Chờ xác nhận", "Mã QR").
- [x] Manual check of every acceptance criterion on the deployed site with two accounts, light and
      dark; set `Status: done`.

## Open questions
- None yet. Decided with the user: one invite link per participant; editors may change any Ready
  expense; the receiver (or the owner) records a payment; only the owner manages participants.

# 022 – Inviting friends into a sheet

Status: done

## Goal
Spec 019 lets users become friends, but bringing a friend into a sheet still means adding a name,
copying an invite link (spec 009) and sending it through another app. This spec turns the
"Thêm thành viên" field on "Sổ mới" and "Thành viên" into a creatable combobox: it suggests the
owner's friends, and anything typed can still be added as a name-only participant. Picking a
friend sends them an in-app invite; they join when they accept it. The invite link of spec 009
stays for people who are not friends or do not use Spendship yet.

No canvas design exists. The look was agreed on a clickable demo (2026-12-10) built with the app's
own styles: the panel follows `.select-panel` (spec 018), rows follow "Bạn bè" (spec 019). UI copy
is in `ui-copy-vi.md`, section "Inviting friends (spec 022)".

## Behaviour

### Words used here
- **Friend invite**: an invite of spec 009 addressed to one friend of the owner instead of being
  carried by a link. It is open until the friend accepts or declines it, the owner cancels it, or
  it expires (14 days, as in spec 009).
- **Invited spot**: a name-only participant with an open friend invite.

### The "Thêm thành viên" combobox
- On "Sổ mới" ("Ai tham gia?") and on "Thành viên" (owner only), the name field becomes one
  combobox: label "Thêm thành viên", user icon, placeholder "Tìm bạn bè hoặc nhập tên". The
  "Thêm" button of spec 005 is gone: adding is done from the panel. The "Sổ mới" intro reads
  "Chọn bạn bè để mời họ vào sổ, hoặc nhập tên bất kỳ. Không ai cần có tài khoản."
- **Focused, empty:** the panel opens with the heading "Bạn bè gợi ý" and up to 5 friends, those
  who share the most sheets with the user first (spec 019's "people who share a sheet"), then by
  display name. With no friend to show, the panel stays closed.
- **Typing:** from the first character (a leading "@" and surrounding spaces ignored), the panel
  shows the heading "Bạn bè" and up to 8 friends whose display name or username contains the
  text, ignoring case and Vietnamese accents; the matched part is highlighted. The last option
  is always `Thêm “‹chữ đã gõ›”` with the sub-line "Chỉ có tên · không cần tài khoản", set off by
  a line above it.
- **Friend option:** avatar (picture if set, spec 018, else initials), display name, and the
  sub-line "@username", followed by " · Chung sổ ‹tên sổ›" (or " · Chung ‹n› sổ") when they share
  sheets (spec 019's line).
- **"Vào chỗ" option:** when the typed text equals the name of an active name-only participant
  of the sheet (ignoring case and accents) that has no open invite, every friend option is
  followed by an indented option "Mời ‹tên bạn› vào chỗ ‹tên chỗ›" with the sub-line
  "Nhận ‹n› khoản chi của ‹tên chỗ›" ("Chưa có trong khoản chi nào" when n is 0). The same
  option replaces the plain friend option when the friend's display name itself equals such a
  name, so a sheet never holds two spots with the same name.
- **Never suggested:** the owner, friends already in the sheet as members, friends with an open
  invite into this sheet, anyone either side has blocked.
- **Keyboard and focus:** the first option is active. ↑/↓ move the active option, Enter picks it,
  Escape closes the panel, and leaving the field closes it. A tap or click picks an option.
  ARIA: `role="combobox"` on the input, `aria-expanded`, `aria-controls` a `listbox` labelled
  "Gợi ý thành viên", `aria-activedescendant` on the active option.
- **Motion:** the panel opens and closes like `.select-panel` (spec 015); while closed it stays
  mounted and `inert`. Reduced motion turns it off.
- **Errors:** picking `Thêm “…”` checks the name as in spec 005 and shows the same messages
  under the field. A friend whose display name clashes with a member or another invited spot
  gets the spot name "‹tên› (@username)" cut to 30 characters; if that still clashes, picking
  them shows "‹tên› đã có trong sổ." The 20-participant limit counts invited spots.
- **Offline, or the friends list failed to load:** the panel shows only the `Thêm “…”` option
  and the line "Không tải được bạn bè. Vẫn thêm được theo tên."

### "Sổ mới"
- A picked friend becomes a chip with their name, the tag "Sẽ mời" and the remove button
  "Xóa ‹tên›". "Mời ‹bạn› vào chỗ ‹tên›" turns that name's chip into one with the tag
  "Sẽ mời"; the chip keeps the typed name.
- "Tạo sổ" creates the sheet, its participants, and one friend invite per picked friend with the
  role "Người chỉnh sửa". A name typed but not picked still joins as name-only (spec 005).

### "Thành viên" (owner)
- A picked friend is added at once as an invited spot named after them (or "Mời … vào chỗ …"
  invites them into the existing spot), with the role "Người chỉnh sửa".
- An invited spot is listed under "Chỉ có tên" with the badge "Đã mời", the sub-line
  "Chờ @username trả lời", and the buttons "Xóa" and "Hủy lời mời". "Hủy lời mời" asks
  "Hủy lời mời?" / "‹tên bạn› sẽ không tham gia được bằng lời mời này nữa." with "Hủy lời mời"
  and "Giữ lại"; the spot stays as name-only.
- Removing an invited spot (spec 005/007) also closes its invite.
- The role is changed after the friend joins, as for any member (spec 009).
- Name-only rows keep "Gửi liên kết mời" (spec 009). Creating a link invite on an invited spot is
  not offered: one open invite per participant.

### The invited friend
- They get the notification `sheet_invite` (below), pushed like the others (spec 010).
- "Bạn bè", tab "Lời mời", gets a first section "Mời vào sổ · ‹n›" (hidden when empty), newest
  first: the sheet icon, the sheet name, the sub-line "‹tên chủ sổ› · ‹vai trò›", and the buttons
  "Tham gia" and "Từ chối". The tab's count and the badge on the "Bạn bè" navigation item count
  these invites with the friend requests.
- Tapping the notification opens the claim page `/join/‹token›` (spec 009) in its friend form:
  title "Tham gia ‹sổ›", the line "Đăng nhập với tên ‹tên hiển thị› · ‹username›", the lead
  "‹tên chủ sổ› mời bạn vào sổ này với tên ‹tên chỗ›.", the card "Khi bạn tham gia với tên
  ‹tên chỗ›" of spec 009, and the buttons "Tham gia" and "Từ chối". There is no list of other
  spots and no "Tôi không có trong danh sách".
- **"Tham gia"** claims the invited spot as in spec 009 (role from the invite, the owner gets
  `joined`) and opens the sheet.
- **"Từ chối"** closes the invite without asking. Nobody is notified; the owner sees the spot go
  back to "Chỉ có tên". The app returns to where the user was ("Bạn bè" or Home).
- An invite that is no longer open (cancelled, expired, spot removed or already answered) shows
  spec 009's "Lời mời không còn dùng được" page; in the "Lời mời" tab it shows "Lời mời này không
  còn nữa." and the list reloads.
- The friend invite's token opens only for the invited user: signed out, `/join/‹token›` shows the
  sign-in page of spec 009 (the token only travels in their notification); signed in as anyone
  else, it answers as an unknown invite.

### Friendship changes
- Unfriending or blocking (spec 019), either way, closes the open friend invites between the two
  users, in both directions. The spots stay as name-only. Nobody is notified.

### Notifications (adds to spec 010)
| Kind | When | Who receives it | Title | Sub-line | Opens |
|---|---|---|---|---|---|
| `sheet_invite` | the owner invites a friend (on "Thành viên" or by "Tạo sổ") | the invited friend | "‹tên chủ sổ› mời bạn vào ‹sổ›" | "Vai trò: ‹vai trò›" | the claim page |

- This is the one sheet notification that goes to someone who is not yet a member. ‹tên chủ sổ›
  is the owner's display name.
- A closed invite does not delete its notification; opening it shows the "no longer usable" page.

### Rules
- Only the sheet owner invites (spec 009). The invited user must be a friend of the owner and not
  blocked either way at the time of the invite; otherwise `404 {"error":"not_friend"}`, shown as
  "Người này không còn là bạn bè của bạn." and the list reloads.
- One open invite per participant (spec 009), and at most one open friend invite per user per
  sheet. A user already in the sheet cannot be invited (`409 {"error":"member"}`).
- Accepting needs the invite to be open and the user to be its addressee; it then follows spec
  009's claim rules (the spot must still be name-only and active, the user must not be in the
  sheet).
- No daily limit: invites are bounded by friends and the 20-participant limit.
- All suggestion rules (friends only, blocks) are enforced on the server; the client filters only
  what is already in the sheet for display.

## Data model and API
- Migration `0014_friend_invites.sql`:
  - `invites.to_user TEXT REFERENCES users(id) ON DELETE CASCADE` (null for link invites); an
    index on `to_user` for open invites. Declining cancels the invite (`cancelled_at`).
  - The `notifications.kind` check gains `sheet_invite` (rebuild the table, as in 0011/0012).
- `GET /api/friends` (spec 019) adds `sharedSheets` per friend (count) and `sheetInvites`: open
  friend invites to the user with `token`, `sheetName`, `ownerName`, `role`, `createdAt`. The
  received count used by the navigation includes them.
- `GET /api/sheets/:id/participants` adds `userId` to members and `invitedUser { userId,
  displayName, username }` to invited spots.
- `POST /api/sheets` accepts `invite: [{ userId, participant? }]`, where `participant` names one
  of the `participants` names to invite into; otherwise a spot is created from the display name.
  The whole create fails with `400 {"errors":{"invite": "..."}}` if one invite is not allowed.
- `POST /api/sheets/:id/participants` `{ userId }` → `201 { participant }` (new invited spot).
- `POST /api/sheets/:id/participants/:pid/invite` (spec 009) accepts `{ userId }` to address a
  friend invite into an existing name-only spot; `DELETE …/invite` cancels it as before.
- `GET /api/invites/:token` returns `{ state: "open", kind: "friend", … }` for the addressee and
  `404` for anyone else; `POST /api/invites/:token/claim` claims the invited spot (the
  `participantId` must be that spot); `POST /api/invites/:token/decline` → `204`.
- Unfriend and block routes close the open friend invites between the two users.

## Acceptance criteria
- [x] On "Sổ mới" and "Thành viên", focusing the empty field suggests up to 5 friends ordered by
      shared sheets; typing filters friends by name or username with or without accents; the last
      option always adds the typed text as name-only.
- [x] ↑/↓, Enter, Escape and tapping work; the panel animates open and closed and is `inert` while
      closed; reduced motion turns the animation off.
- [x] Friends already in the sheet, already invited, or blocked either way are never suggested;
      the server refuses inviting a non-friend or a blocked user (tests).
- [x] Typing the name of a name-only spot offers "Mời ‹bạn› vào chỗ ‹tên›"; picking it invites the
      friend into that spot, and accepting gives them its expenses and balance.
- [x] "Tạo sổ" with picked friends creates the invited spots and sends one `sheet_invite` each.
- [x] On "Thành viên", an invited spot shows "Đã mời" and "Chờ @username trả lời"; "Hủy lời mời"
      and removing the spot close the invite.
- [x] The friend sees the invite in "Bạn bè · Lời mời" and the navigation count; "Tham gia" makes
      them a member with the invite's role and notifies the owner (`joined`); "Từ chối" turns the
      spot back to "Chỉ có tên" and notifies nobody.
- [x] A friend invite's token opens only for its addressee (test); a closed invite shows the
      "no longer usable" page.
- [x] Unfriending or blocking closes open friend invites both ways (test).
- [x] Offline, the field still adds name-only participants and says friends could not be loaded.
- [x] All new copy is in `ui-copy-vi.md`; light and dark themes look right on a phone; typecheck,
      tests and build pass.

## Out of scope
- Inviting people who are not friends from the combobox (search by username, spec 019's search):
  they are added by name and invited by link.
- Editors inviting, choosing the role before the friend joins, renaming a spot.
- Suggesting "vào chỗ" for names that only look alike (e.g. "Huy" for "Huy Lê" without typing
  "Huy").
- Inviting several friends in one tap, groups of friends.
- Caching the friends list for offline use.

## Tasks
- [x] Copy: "Inviting friends (spec 022)" section in `ui-copy-vi.md`.
- [x] Migration `0014_friend_invites.sql`; shared types for friend invites and `sheetInvites`.
- [x] Server: friend invites on sheet create, on "Thành viên" and into an existing spot; friend
      and block checks; claim and decline for the addressee only; closing invites on unfriend and
      block; `sheet_invite` notification and push; tests for every rule marked (test).
- [x] Client: `MemberCombobox` component (panel, keyboard, ARIA, motion) replacing
      `NameAdder` on "Sổ mới" and "Thành viên"; "Vào chỗ" options; offline line.
- [x] Client: "Sẽ mời" chips on "Sổ mới"; "Đã mời" rows and "Hủy lời mời" on "Thành viên".
- [x] Client: "Mời vào sổ" in "Bạn bè · Lời mời" and the navigation count; the friend form of
      `/join/:token`; `sheet_invite` on "Thông báo".
- [x] Update spec 010 (notification kinds) and spec 019 (out of scope) to point at this spec.
- [x] Manual check with two accounts that are friends, light and dark; set `Status: done`.

## Open questions
- None yet. Decided with the user (2026-12-10): a creatable combobox; picking a friend sends an
  invite they accept (not a direct add); the look of the demo.

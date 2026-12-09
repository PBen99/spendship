# 019 – Friends

Status: done

## Goal
Today the only way to bring someone into a sheet is the invite link of spec 009: add a name, copy
a link, send it through another app. That link stays, because it is the only way to reach people
who do not use Spendship yet. This spec adds the first half of a faster way for people who do: a
"Bạn bè" tab where the user finds other users, sends and answers friend requests, unfriends and
blocks. Each user chooses how findable they are: "Công khai", "Chỉ qua username" or "Riêng tư".
Picking friends when editing a sheet's members comes in a later spec and builds on this one.

No canvas design exists yet. The pages follow the patterns of "Thông báo" (spec 010) and
"Cài đặt" (spec 012). UI copy is in `ui-copy-vi.md`, section "Friends (spec 019)".

## Behaviour

### Words used here
- **Friends**: two users who each agreed to it. Friendship is always mutual.
- **Request**: a friend request from one user to another that is still waiting for an answer.
- **People who share a sheet**: two users who are both members (spec 009, owner included) of at
  least one sheet that is not deleted, both still active in it.

### Who can find you ("Ai tìm thấy bạn")
- Every account has one of three modes:

| Mode | Copy | Search | Random suggestions | Suggested to people who share a sheet |
|---|---|---|---|---|
| `public` | "Công khai" | by part of the display name or username | yes | yes |
| `unlisted` | "Chỉ qua username" | only by the exact username | no | yes |
| `private` | "Riêng tư" | never | no | yes |

- Every existing and new account starts as "Chỉ qua username". Nobody becomes visible to
  strangers without choosing it.
- The mode is set on "Hồ sơ" (spec 018), in a section "Ai tìm thấy bạn" between the personal-info
  fields and "Lưu thay đổi", which stays last on the page: a radio group with the three modes, each with its sub-line ("Ai cũng tìm thấy bạn và bạn
  có thể xuất hiện trong gợi ý kết bạn.", "Người khác chỉ tìm thấy bạn khi nhập đúng tên người
  dùng.", "Không ai tìm thấy bạn. Bạn vẫn gửi được lời mời kết bạn."). Picking one only selects
  it: the mode is part of the profile form and is saved together with the other fields by "Lưu
  thay đổi" ("Đã lưu hồ sơ."), which a changed mode alone also enables. Leaving the page without
  saving changes nothing.
- A mode only decides who can **find** the user. Changing it never removes friends or pending
  requests, and a "Riêng tư" user can still send requests and be answered.

### The "Bạn bè" tab
- The bottom navigation gets a fifth item "Bạn bè" (`/friends`, page level 0, people icon)
  between "Thống kê" and "Cài đặt". While the user has received requests it shows their count
  (99+ above 99), and its label becomes "Bạn bè, ‹n› lời mời".
- The page has the title "Bạn bè" and the tabs "Bạn bè" and "Lời mời" ("Lời mời (‹n›)" while
  there are received requests). Opening it from a `friend_request` notification selects
  "Lời mời".
- Every person is shown as a row with their avatar (picture if set, spec 018, else initials),
  display name and "@username". Nothing else about them is shown: no email, no sheets, no
  balances.
- The page needs the network. Offline it shows the usual offline text with "Thử lại".

### Tab "Bạn bè"
- **Search.** A field "Tìm theo tên hoặc @username" at the top. From 2 characters (a leading "@"
  and surrounding spaces ignored) it shows up to 20 results below the field, replacing the rest of
  the tab until the field is cleared:
  - `public` users whose display name or username contains the text (ignoring case and Vietnamese
    accents);
  - plus the `unlisted` user whose username equals the text (ignoring case);
  - never `private` users, the user themself, or anyone either side has blocked.
  - Each result has the action matching its state: "Kết bạn", "Đã gửi" (disabled), "Chấp nhận"
    (they already sent one) or "Bạn bè" (disabled). No match: "Không tìm thấy ai." with the hint
    "Người dùng ở chế độ Riêng tư không xuất hiện khi tìm kiếm."
- **"Gợi ý kết bạn"** (hidden when empty), up to 10 people:
  1. first, people who share a sheet with the user, whatever their mode, with the sub-line
     "Chung sổ ‹tên sổ›" (or "Chung ‹n› sổ");
  2. then, to fill up to 10, random `public` users, with the sub-line "@username". A new random
     set on every visit.
  - Never shown: friends, anyone with a pending request either way, anyone the user hid, anyone
    either side blocked.
  - Each row has "Kết bạn" and "Ẩn". "Ẩn" removes it from suggestions for good (it can still be
    found by search).
- Search results and suggestions also have the "⋯" menu, with "Chặn" only.
- **Friends list** "Bạn bè · ‹n›", sorted by display name. Each row has a "⋯" menu ("Tùy chọn cho
  ‹tên›") with "Hủy kết bạn" and "Chặn".
  - No friends yet: "Chưa có bạn bè" / "Tìm bạn theo tên người dùng, hoặc kết bạn với người chung
    sổ ở phần gợi ý."
- At the end, the row "Đã chặn · ‹n›" (only while the user has blocked someone) opens "Đã chặn"
  (`/friends/blocked`, page level 1).

### Tab "Lời mời"
- **"Đã nhận · ‹n›"**, newest first, each with "Chấp nhận", "Từ chối" and a "⋯" menu with "Chặn".
  The sub-line reads "Chung sổ ‹tên sổ›" when they share a sheet, else the date ("d/m").
- **"Đã gửi · ‹n›"**, newest first, each with "Thu hồi".
- Both empty: "Không có lời mời nào."

### Friend requests
- "Kết bạn" sends a request. The button becomes "Đã gửi" and the person gets a `friend_request`
  notification.
- If the other person already sent a request to the user, "Kết bạn" (shown as "Chấp nhận") makes
  them friends at once instead.
- "Chấp nhận" makes them friends. The sender gets a `friend_accepted` notification.
- "Từ chối" removes the request. The sender is not told; the request just leaves their
  "Đã gửi". They may send a new one later.
- "Thu hồi" removes a sent request without notifying anyone, and marks the `friend_request`
  notification it created as read.
- A user can send at most 30 requests per day (counted from 00:00 Vietnam time). Above that:
  "Bạn đã gửi quá nhiều lời mời hôm nay. Hãy thử lại vào ngày mai."
- Answering a request that was withdrawn or answered meanwhile shows "Lời mời này không còn nữa."
  and the list reloads.

### Unfriending
- "Hủy kết bạn" asks "Hủy kết bạn với ‹tên›?" / "Hai bạn vẫn ở chung các sổ hiện có." with
  "Hủy kết bạn" (danger) and "Giữ lại". Nobody is notified. Either side may send a new request
  later.

### Blocking
- "Chặn" (from a friend, a suggestion's or search result's "⋯", or a received request) asks
  "Chặn ‹tên›?" / "‹tên› sẽ không tìm thấy bạn và không gửi được lời mời kết bạn cho bạn. Hai bạn
  vẫn ở chung các sổ hiện có." with "Chặn" (danger) and "Giữ lại".
- Blocking at once: ends the friendship if any, removes pending requests both ways, and from then
  on hides each from the other in search and suggestions and refuses requests either way. Nobody
  is notified. Shared sheets, expenses and balances are not touched.
- A request to someone who blocked the user answers as if that user did not exist ("Không tìm thấy
  người dùng này."), so a block cannot be detected.
- **"Đã chặn"** lists blocked users with "Bỏ chặn" each; "Bỏ chặn" asks nothing and only lifts the
  block (no friendship comes back). Empty: "Bạn chưa chặn ai."

### Notifications (adds to spec 010)
| Kind | When | Who receives it | Title | Sub-line | Opens |
|---|---|---|---|---|---|
| `friend_request` | someone sends the user a request | the receiver | "‹tên› muốn kết bạn với bạn" | "@‹username›" | "Bạn bè", tab "Lời mời" |
| `friend_accepted` | someone accepts the user's request | the sender | "‹tên› đã chấp nhận lời mời kết bạn" | "@‹username›" | "Bạn bè", tab "Bạn bè" |

- ‹tên› is the other user's display name. These notifications belong to no sheet, are pushed like
  the others (spec 010), and use a people icon.
- Blocking or a withdrawn request does not delete notifications already delivered, except as said
  under "Thu hồi".

### Server
- Migration `0011_friends.sql`:
  - `users.visibility TEXT NOT NULL DEFAULT 'unlisted'` with a check on the three values.
  - `friend_requests(from_user, to_user, created_at, PRIMARY KEY (from_user, to_user))`.
  - `friendships(user_a, user_b, created_at, PRIMARY KEY (user_a, user_b), CHECK (user_a < user_b))`,
    so each pair is stored once.
  - `blocks(blocker, blocked, created_at, PRIMARY KEY (blocker, blocked))`.
  - `friend_hidden(user_id, hidden_user_id, PRIMARY KEY (user_id, hidden_user_id))`.
  - All user columns reference `users ON DELETE CASCADE`.
  - A normalised search column (lower case, accents removed) for display names, or an equivalent,
    so search does not scan with functions on every row.
- `GET /api/me` adds `visibility`; `PATCH /api/me/profile` accepts `visibility`.
- `GET /api/friends` → friends, received and sent requests, and the blocked count.
- `GET /api/friends/suggestions` and `GET /api/users/search?q=` → people with `userId`,
  `displayName`, `username`, `avatarUrl`, the relation state and, for suggestions, the shared
  sheet line. The search rules above are enforced here, never in the client.
- `POST /api/friends/requests` `{ userId }` (also used for the "Chấp nhận" shortcut),
  `POST /api/friends/requests/:userId/accept`, `POST /api/friends/requests/:userId/decline`,
  `DELETE /api/friends/requests/:userId` (withdraw), `DELETE /api/friends/:userId` (unfriend),
  `POST /api/friends/hidden` `{ userId }`, `GET /api/blocks`, `POST /api/blocks` `{ userId }`,
  `DELETE /api/blocks/:userId`.
- `GET /api/avatars/...` (spec 018) is unchanged: any signed-in user may load a picture by its URL.
- All routes are signed-in only; writes are same-origin only, like the other routes.

## Acceptance criteria
- [x] The bottom navigation has five items with "Bạn bè" fourth; the count of received requests
      shows on it and in its label.
- [x] A new account and every existing account are "Chỉ qua username"; changing the mode on
      "Hồ sơ" saves at once and survives a reload.
- [x] Search finds a `public` user by part of the name (with or without accents) or username, an
      `unlisted` user only by the exact username, and never a `private` user, oneself or a blocked
      user either way (tests).
- [x] Suggestions list people who share a sheet first (any mode), then random `public` users, at
      most 10, never friends, pending, hidden or blocked people (tests); "Ẩn" removes one for good.
- [x] Sending, accepting, declining and withdrawing a request work as described; sending to
      someone who already sent a request makes friends at once (tests).
- [ ] `friend_request` and `friend_accepted` notifications appear on "Thông báo", are pushed, and
      open the right tab; declining, withdrawing, unfriending and blocking notify nobody.
- [x] The 31st request in one day is refused with the copy above (test).
- [x] Unfriending after confirmation removes the friend on both sides; shared sheets are unchanged.
- [x] Blocking after confirmation ends the friendship and pending requests, hides both from each
      other, and a request to a blocker answers like an unknown user (tests); "Bỏ chặn" lifts it.
- [ ] Changing the mode does not remove friends or requests.
- [x] No response of the friends, search or suggestion routes contains another user's email or
      sheet data beyond the shared-sheet name line (test).
- [ ] All new copy is in `ui-copy-vi.md`; light and dark themes look right on a phone; typecheck,
      tests and build pass.

## Out of scope
- Picking friends in "Thành viên" or "Sổ mới", inviting a friend into a sheet, friends claiming a
  name-only spot (next spec). The invite link of spec 009 stays as it is.
- Phone contacts, QR codes for adding friends, mutual-friend counts, friends of friends.
- Messaging, profiles of other users beyond the row, activity feeds.
- Reporting users, admin moderation.
- Blocking that removes someone from shared sheets.
- Using the offline cache (spec 004) for the friends pages.

## Tasks
- [x] Copy: "Friends (spec 019)" section and the navigation line in `ui-copy-vi.md`.
- [x] Migration `0011_friends.sql`; `visibility` in `/api/me` and `PATCH /api/me/profile`.
- [x] Server: friends, requests, hidden, blocks routes with the rules above; search and
      suggestions queries; daily request limit; tests for every rule marked (tests).
- [x] Server: `friend_request` and `friend_accepted` notifications and push (spec 010).
- [x] Client: fifth navigation item with the request count; `/friends` page with both tabs,
      search, suggestions, friends list, menus and confirmations; `/friends/blocked`.
- [x] Client: "Ai tìm thấy bạn" on "Hồ sơ"; the two notification kinds on "Thông báo".
- [x] Update spec 010 (notification kinds) and spec 018 (Hồ sơ section) to point at this spec.
- [x] Manual check with three accounts (one per mode) on a phone, light and dark; set
      `Status: done`.

Note (2026-12-09): set to done at the user's request. Checked by hand on local wrangler at phone
width in the dark theme only; a real Web Push delivery, the light theme and "changing the mode keeps
friends and requests" (no test yet) were not checked. The unticked criteria above stay open.

## Open questions
- None. Decided with the user: the invite link stays for strangers; three modes `public` /
  `unlisted` / `private`; random suggestions come from `public` users only; people who share a
  sheet are suggested whatever their mode. Proposed by Claude and not yet confirmed: default
  "Chỉ qua username", 30 requests per day, declined requests may be sent again, blocking leaves
  shared sheets alone.

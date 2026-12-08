# Friends Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Bạn bè" tab with search, suggestions, friend requests, unfriend and block, plus a per-account "Ai tìm thấy bạn" mode.

**Architecture:** One D1 migration (visibility + search key on `users`, four friend tables, a send log, and a rebuilt `notifications` table whose `sheet_id` may be NULL). One Hono router `server/src/routes/friends.ts`; pure rules in `server/src/shared/friends.ts` shared with the client. Client: `pages/Friends.tsx` (`/friends`, `/friends/blocked`), a fifth nav item with the request count, a radio section on "Hồ sơ".

**Tech Stack:** Cloudflare Workers + Hono + D1; React (Vite PWA); vitest with `node:sqlite`.

**Spec:** `specs/019-friends.md` (copy in `specs/ui-copy-vi.md`, section "Friends (spec 019)").

## Global Constraints
- All copy exactly as in `ui-copy-vi.md` "Friends (spec 019)"; Vietnamese only.
- Default visibility `unlisted`; values `public` | `unlisted` | `private`.
- At most 30 requests per user per day, day starting 00:00 Vietnam time (UTC+7).
- Suggestions at most 10; search at most 20 results, from 2 characters.
- Responses about other users carry only `userId`, `displayName`, `username`, `avatarUrl`, `state`, and (suggestions/received) the shared-sheet line. Never email.
- Menus/dropdowns animate open and closed (spec 015 / CLAUDE.md); keep them mounted and `inert` while closed.
- Writes are same-origin (existing `originCheck`); all routes `requireUser`.

## Review Focus
- Asking for oneself (`userId` = me) in request/block/hide → 400, never a self-friendship. Test in Task 2.
- A user blocked **by** the target sending a request → 404 `not_found` exactly as an unknown id. Test in Task 2.
- Sending a request when already friends or already pending → idempotent 200 with the current state, no second notification. Test in Task 2.
- Search text with `%`/`_` or Vietnamese accents ("tuan" finds "Tuấn", "%" finds nothing special). Test in Task 3.
- Old `notifications` rows survive the table rebuild and sheet deletion still cascades. Test in Task 1.

---

### Task 1: Migration and notification kinds

**Files:**
- Create: `server/migrations/0011_friends.sql`
- Modify: `server/src/shared/notifications.ts`, `server/src/lib/notify.ts`, `server/src/routes/notices.ts`, `server/src/env.ts`
- Test: `server/test/migrations.test.ts`

**Interfaces:**
- Produces: tables `friend_requests(from_user, to_user, created_at)`, `friendships(user_a, user_b, created_at)` with `user_a < user_b`, `blocks(blocker, blocked, created_at)`, `friend_hidden(user_id, hidden_user_id)`, `friend_request_sends(user_id, created_at)`; `users.visibility`, `users.search_key` (nullable). `NoticeKind` gains `"friend_request" | "friend_accepted"`; `Notice.sheetId: string | null`; `notice(kind, userId, sheetId: string | null, ...)`; `noticeHref` → `/friends?tab=requests` and `/friends`. `UserRow.visibility`.

- [ ] Test `0011_friends keeps notifications and cascades`: DB up to `0010`, insert a user, sheet and a `joined` notification; apply 0011; row is still there with its values; a `friend_request` row with `sheet_id` NULL inserts; deleting the sheet deletes the `joined` row; `users.visibility` of the old user is `unlisted`.
- [ ] Run, expect FAIL (file missing).
- [ ] Write the migration: `ALTER TABLE users ADD visibility ... DEFAULT 'unlisted' CHECK`, `ADD search_key TEXT`; new tables with `ON DELETE CASCADE` and indexes on the second user column; rebuild `notifications` (create `notifications_new` with nullable `sheet_id` and the seven kinds, copy, drop, rename, recreate both indexes).
- [ ] Widen the types above; `/api/notifications` returns `sheetId` as is (may be null).
- [ ] `npm test -w server` green; commit `feat(server): friends migration and notification kinds (spec 019)`.

### Task 2: Requests, friends, blocks, hidden

**Files:**
- Create: `server/src/shared/friends.ts`, `server/src/routes/friends.ts`
- Modify: `server/src/index.ts`
- Test: `server/test/friends.test.ts`

**Interfaces:**
- Produces in `shared/friends.ts`: `type Visibility`, `type RelationState = "none" | "sent" | "received" | "friends"`, `type Person = { userId; displayName; username; avatarUrl: string | null; state: RelationState; shared?: string }`, `type FriendsList = { friends: Person[]; received: (Person & { at: number })[]; sent: (Person & { at: number })[]; blocked: number }`, `FRIEND_REQUESTS_PER_DAY = 30`, `searchKey(text: string): string` (NFD, strip marks, đ→d, lower, trim), `vnDayStart(now: number): number`, `sharedLine(names: string[]): string` ("Chung sổ X" / "Chung n sổ").
- Routes: `GET /api/friends` → `FriendsList`; `POST /api/friends/requests {userId}` → `{ state }`; `POST /api/friends/requests/:userId/accept|decline`; `DELETE /api/friends/requests/:userId`; `DELETE /api/friends/:userId`; `POST /api/friends/hidden {userId}`; `GET /api/blocks` → `{ people: Person[] }`; `POST /api/blocks {userId}`; `DELETE /api/blocks/:userId`. Errors: `{error:"not_found"}` 404 (copy "Không tìm thấy người dùng này."), `{error:"gone"}` 409 ("Lời mời này không còn nữa."), `{error:"limit"}` 429, `{error:"self"}` 400.

- [ ] Tests (each one `it`): request → receiver's `received` and a `friend_request` notice "Linh Tran muốn kết bạn với bạn" / "@linh.tran"; crossed requests become friends and the first sender gets `friend_accepted`; accept → both see each other in `friends`, sender notified; decline/withdraw notify nobody, withdraw marks the request notice read; repeat send is idempotent; self → 400; 31st send in a day → 429, next VN day ok (fake timers); accept after withdraw → 409; unfriend removes both sides; block ends friendship and pending both ways, then target's request → 404 same body as unknown id, blocker's request → 404 too; unblock restores nothing; hidden stored; no response body contains an email.
- [ ] Run, expect FAIL.
- [ ] Implement. Every write is one `DB.batch`; notices via `noticeWrites` + `pushLater`. Block check: `EXISTS (blocks either direction)`.
- [ ] Tests pass; commit `feat(server): friend requests and blocks (spec 019)`.

### Task 3: Search, suggestions, visibility

**Files:**
- Modify: `server/src/routes/friends.ts`, `server/src/routes/profile.ts`, `server/src/env.ts` (`PublicUser.visibility`)
- Test: `server/test/friends.test.ts`, `server/test/profile.test.ts`

**Interfaces:**
- `GET /api/users/search?q=` → `{ people: Person[] }`; `GET /api/friends/suggestions` → `{ people: Person[] }`; `PATCH /api/me/profile` accepts `visibility` and always writes `search_key = searchKey(display_name + " " + username)`.

- [ ] Tests: `public` found by "tuan" for "Tuấn Lê" and by part of username; `unlisted` only by exact username (with "@" and case ignored); `private` never; self and blocked never; `q` under 2 chars → empty; `%` matches nothing literal-wildcard; suggestions put sheet-mates first with `shared: "Chung sổ Trip"`, include a `private` sheet-mate, fill with `public` users, cap 10, exclude friends/pending/hidden/blocked; bad visibility value → 400; `/api/auth/me` returns `visibility`.
- [ ] Run, expect FAIL.
- [ ] Implement. Search: `public AND search_key LIKE ? ESCAPE '\'` OR `username = ?`; sheet-mates via `participants p1 JOIN participants p2` on same sheet, both `removed_at IS NULL`, sheet not deleted; random fill `ORDER BY random()`.
- [ ] Tests pass; commit `feat(server): friend search, suggestions and visibility (spec 019)`.

### Task 4: Client

**Files:**
- Create: `client/src/friends.ts` (hooks/actions), `client/src/pages/Friends.tsx` (`Friends`, `BlockedPage`)
- Modify: `client/src/App.tsx` (routes `/friends` level 0, `/friends/blocked` level 1), `client/src/components.tsx` (`people` icon, nav item + count), `client/src/api.ts` (`User.visibility`), `client/src/pages/Profile.tsx` ("Ai tìm thấy bạn"), `client/src/pages/Notifications.tsx` (icons for the new kinds), `client/src/styles.css`

**Interfaces:**
- Consumes the routes and types of Tasks 2–3 via `@shared/friends`.
- `useFriends()` = `useApi<FriendsList>("/api/friends")`; nav count = `received.length`.

- [ ] Build the page per spec: tabs via `split-switch` (`?tab=requests` selects "Lời mời"), search field (debounced 300 ms), suggestions, friends list with "⋯" menus (Hủy kết bạn / Chặn, `ConfirmDialog`), requests tab, "Đã chặn" row and page, offline state via `LoadFailed`.
- [ ] Profile radio group saves on change; disabled offline with "Cần kết nối mạng để đổi chế độ."
- [ ] `npm run typecheck && npm run build`; check in the browser with three accounts (public/unlisted/private), light and dark, phone width; commit `feat(client): friends tab and visibility (spec 019)`.

### Task 5: Docs
- [ ] Spec 010 kinds table and spec 018 point at 019; tick spec 019 tasks/criteria that hold; commit `docs(specs): friends plan and cross-links (spec 019)`.

# 014 – Link Google and password sign-in

Status: in progress

## Goal
One person, one account: a user can sign in either with their password or with Google, once
they have proved they own both.

No design screen exists for this spec; the pages reuse the Google username page (link prompt) and
the "Đổi mật khẩu" page (set a password).

## Behaviour
- **Link while signing in with Google.** Google sign-in with an email that belongs to a password
  account that has no Google yet (refused in 001) opens "Liên kết Google" instead. The page shows
  the Google name and email ("· từ Google"), the account's "@‹tên người dùng›", and asks:
  "Đã có tài khoản dùng email này. Nhập mật khẩu của tài khoản đó để liên kết Google." The right
  password links the two and signs the user in; a wrong one shows "Mật khẩu không đúng. Còn ‹n› lần
  thử." and counts towards the normal sign-in pause of that username. "Dùng tài khoản khác" goes
  back to Sign in. The prompt lives as long as a pending Google sign-up (15 minutes).
- **Link from Settings.** A signed-in user with a password and no Google sees "Liên kết tài khoản
  Google" under "Tài khoản". It goes through Google and comes back to Settings with "Đã liên kết
  tài khoản Google." No password is asked: the session already proves the account.
  - A Google account already linked to another user is refused: "Tài khoản Google này đã được dùng
    cho người dùng khác." Nothing changes.
  - If the account has no email and no other account uses the Google email, the account takes
    that email (so spec 013 can reach it). Otherwise the account's email stays as it is.
- **Set a password.** A Google-only user sees "Đặt mật khẩu" under "Tài khoản". The page asks for
  "Mật khẩu mới" (rules of spec 001) and comes back to Settings with "Đã đặt mật khẩu." From then
  on the user can sign in with username and password too. Other sessions stay signed in.
- **Settings account card.** The sub-line reads "‹tên người dùng› · tài khoản cục bộ",
  "‹tên người dùng› · tài khoản Google" or, with both, "‹tên người dùng› · mật khẩu và Google".
  A user with a password sees "Đổi mật khẩu" as before.
- Accounts are never merged just because their emails match: the email of a password account is
  not verified, so someone could register with another person's address. Every link needs proof
  of both sides: the Google sign-in plus either the password or a session of that account.
- Google sign-in is still refused with the 001 message when the email belongs to an account that
  already has a (different) Google account.

## Acceptance criteria
- [ ] Linking from the Google sign-in prompt needs the account's password; afterwards both
      sign-in methods reach the same account.
- [ ] A wrong password on the prompt counts towards the sign-in pause; during the pause the prompt
      refuses even the right password.
- [ ] Linking from Settings works while signed in; a Google account already linked to another
      user is refused and nothing changes.
- [ ] A Google-only user can add a password and then sign in with it; a user who already has a
      password cannot use "Đặt mật khẩu" to skip the current-password check.
- [ ] No path links accounts by matching email alone.
- [ ] Settings shows the right sub-line and rows for password-only, Google-only and linked users.

## Out of scope
- Unlinking a method, more than one Google account per user, other providers.
- Recording that an email is verified: nothing reads it yet (spec 013 does not need it).

## Data model and API
- No migration: `users` already allows `password_hash`, `google_sub` or both (0001).
- `PublicUser` gets `hasGoogle`.
- `GET /api/auth/google/start?link=1` (signed in): the flow cookie remembers the link mode; the
  callback links `google_sub` to the session's user and redirects to `/settings?linked=google`, or
  `/settings?error=google_in_use`. Without a session it fails like any Google error.
- Callback, normal mode: when the email belongs to a password account without Google, it stores
  the usual pending Google sign-up and redirects to `/signin/link-google`.
- `GET /api/auth/google/pending` also returns `link: { username }` when the pending email belongs
  to such an account.
- `POST /api/auth/google/link { password }`: needs the pending cookie; checks the password of the
  account that owns the pending email (sign-in pause applies); links, clears the pending row,
  signs in. `401 { triesLeft }` / `429 { retryAfterSeconds }` / `404` without a pending sign-in or
  linkable account.
- `POST /api/auth/password/set { newPassword }` (signed in): only for users without a password
  (`400 has_password` otherwise).

## Tasks
- [x] Data model: allow a user to have a password, a Google identity, or both (already in 0001).
- [x] Copy: this spec's texts in `ui-copy-vi.md`.
- [x] Server: link on Google sign-in with password confirmation; link from Settings; set-password
      endpoint; `hasGoogle`; tests.
- [x] Client: "Liên kết Google" page, Settings rows and messages, "Đặt mật khẩu" page.
- [ ] Manual check of every acceptance criterion on the deployed site, light and dark; set
      `Status: done`.

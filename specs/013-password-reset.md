# 013 – Password reset by email

Status: dropped

Dropped on 2026-12-04: the app will not offer password reset by email, so no sending domain or
mail provider is needed. The spec is kept for reference only; do not build from it.

## Goal
A user who forgot their password can set a new one through a link sent to the email on their
account, without help from anyone. Because email is optional at sign-up (spec 001), password
users without an email also get a way to add one in Settings, so they can recover their account
later.

Design reference: Forgot password (`ForgotPassword.dc.html`), Reset password
(`ResetPassword.dc.html`) and the "Quên mật khẩu?" link on Sign in · wrong password
(`SignInError.dc.html`) in row `001` of `design/canvas/`.

## Behaviour
- **Opening Forgot password.** A link "Quên mật khẩu?" sits under the password field on Sign in
  (also while the wrong-password error is shown). It opens `/forgot-password` (signed-out page,
  level 1 for transitions, spec 015), which goes back to Sign in. If the user typed a username on
  Sign in, the field on Forgot password starts with it.
- **Asking for a link.** Title "Quên mật khẩu?", lead "Nhập tên người dùng hoặc email của tài
  khoản. Chúng tôi sẽ gửi liên kết để bạn đặt mật khẩu mới.", one field "Tên người dùng hoặc
  email", button "Gửi liên kết đặt lại". An empty field shows "Hãy nhập tên người dùng hoặc email
  trước." and sends nothing. Input containing `@` is matched against emails (case-insensitive),
  anything else against usernames (lowercased first, as on Sign in).
- **The answer never tells whether an account exists.** After a valid request the page always
  switches to "Kiểm tra email của bạn" with "Nếu có tài khoản khớp với ‹nhập›, chúng tôi đã gửi
  liên kết đến email của tài khoản đó. Liên kết có hiệu lực trong 30 phút." This is the same for
  an unknown name, an account without email, a Google-only account and a request held back by the
  per-account limit. The server answers in the same time in every case: the email is sent after
  the response (`waitUntil`), not before.
- **Who actually gets an email.** Only an account that has both a password and an email. A
  Google-only account gets nothing (it has no password to reset); a password account without email
  cannot be reached.
- **Help on the page.** Under the form, always shown: "Đăng ký bằng Google? Tài khoản này không có
  mật khẩu để đặt lại. Hãy quay lại và chọn Tiếp tục với Google." and "Không thêm email khi đăng
  ký? Không thể đặt lại mật khẩu bằng email. Sau khi đăng nhập, hãy thêm email trong Cài đặt."
- **Sending again.** On the "Kiểm tra email" state, "Chưa nhận được? Gửi lại" repeats the request;
  afterwards it reads "Đã gửi lại. Bạn có thể gửi lại sau 60 giây." and is disabled for 60 seconds.
  "Dùng tên người dùng hoặc email khác" returns to the empty form.
- **The email.** Subject "Đặt lại mật khẩu Spendship". Body (plain text and simple HTML): greeting
  with the display name, the link, "Liên kết có hiệu lực trong 30 phút và chỉ dùng được một lần.",
  and "Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu của bạn không thay đổi." The link is
  `‹APP_URL›/reset-password#‹token›`: the token is in the fragment, so it never reaches server
  logs or a `Referer` header.
- **Setting a new password.** `/reset-password` (signed-out page, also reachable while signed in)
  first checks the token. A valid token shows title "Đặt mật khẩu mới", lead "Cho tài khoản
  ‹tên người dùng›. Bạn sẽ bị đăng xuất khỏi các thiết bị khác.", fields "Mật khẩu mới" and "Nhập
  lại mật khẩu mới" (the sign-up rules: 8–200 characters, the second must match, checked on the
  page, with the spec 001 messages) and button "Lưu và đăng nhập". Saving sets the password, ends
  every session of that user (including one this browser may hold for another account), signs
  the user in on this device, clears their sign-in pause and goes to Home with the message
  "Đã đặt mật khẩu mới."
- **A link that does not work.** An expired, used, unknown or missing token shows title "Liên kết
  không dùng được", text "Liên kết đặt lại đã hết hạn hoặc đã được dùng. Hãy yêu cầu liên kết
  mới." and a button "Yêu cầu liên kết mới" to `/forgot-password`. The same appears if the token
  stops working between opening the page and saving.
- **Adding or changing the email (password accounts).** Settings gets a row "Email" in the
  "Tài khoản" section, above "Đổi mật khẩu", showing the address or "Chưa có, cần để lấy lại mật
  khẩu". It opens `/settings/email` (level 1): fields "Email" and "Mật khẩu hiện tại", button
  "Lưu email". The email rules of spec 001 apply (valid, unique, case-insensitive). The current
  password is required, so someone using an unlocked phone cannot redirect resets to their own
  inbox; a wrong one shows "Mật khẩu hiện tại không đúng." and counts towards the sign-in pause,
  as in spec 012. On success the app returns to Settings with "Đã lưu email." Google-only accounts
  do not see the row: their email comes from Google.

### Rules
- **Token.** 256 random bits (`randomToken`); D1 stores only its SHA-256 hash, the user, the
  creation time, the expiry (30 minutes) and when it was used. A token works once. A successful
  reset deletes every reset token of that user, so older links stop working too. Changing the
  password in Settings (spec 012) or the email (this spec) also deletes the user's unused tokens.
- **Limits.** Per account: at most one email every 60 seconds and 5 in 24 hours; a request over
  the limit gets the normal answer and sends nothing. Per client (the `CF-Connecting-IP` address,
  stored only as a hash): at most 10 requests in 15 minutes, counted whether or not the account
  exists; over the limit the API answers 429 and the page shows "Bạn đã yêu cầu quá nhiều lần.
  Hãy thử lại sau ít phút." Checking and using a token are limited the same way per client.
- **Sender.** Mail goes out through a small `Mailer` interface: Resend over `fetch` in production,
  a fake that records messages in tests, and a console logger when `RESEND_API_KEY` is not set
  (local development), which prints the link. A failed send is logged without the token and does
  not change the answer.
- **Link origin.** The link is built from the `APP_URL` var, never from the request's `Host`, so a
  forged request cannot make the email point elsewhere. Locally `APP_URL` is the Vite dev origin.
- All new endpoints are state-changing `POST`s behind the existing `Origin` check. The token is
  sent in the JSON body, never in a URL.

### API
- `POST /api/auth/forgot-password` `{ identifier }` → `204` (always, for a valid request);
  `400` for an empty identifier; `429` from the per-client limit.
- `POST /api/auth/reset-password/check` `{ token }` → `200 { username }` or `410 { error:
  "invalid_token" }`.
- `POST /api/auth/reset-password` `{ token, password }` → `200 { user }` with a new session
  cookie; `410` for a bad token; `400 { errors: { password } }` for a password breaking the rules.
- `POST /api/auth/email` (signed in, password accounts) `{ email, currentPassword }` → `200
  { user }`; `400`/`409` field errors; `429` while the sign-in pause runs.

### Design deviations
- "Mở liên kết trong email" is left out: a web page cannot open the user's mail app reliably.
- Fixed help lines under the password fields ("Đủ mạnh.", "Mật khẩu khớp.", "Nhập lại đúng mật
  khẩu.") are left out, and a mismatch shows "Mật khẩu nhập lại không khớp.", as on Sign up
  (spec 001).
- The expired-link state, the no-email help line and the Settings email row and page are not drawn;
  they reuse the Reset password, Settings and change-password styles.
- The phone status bar is not drawn.

## Acceptance criteria
- [ ] "Quên mật khẩu?" appears under the password field on Sign in, with and without the error,
      matching `SignInError.dc.html`, and opens Forgot password with the typed username filled in.
- [ ] Forgot password gives the same answer, status and roughly the same response time for an
      existing password account, an unknown name, an account without email and a Google-only
      account; only the first sends an email, to the address on the account.
- [ ] Lookup works by username in any case and by email in any case.
- [ ] A second request for the same account within 60 seconds, or a 6th within 24 hours, sends no
      email and still gives the normal answer; an 11th request from one client within 15 minutes
      gets 429 and the page message.
- [ ] The email link opens Reset password with the account's username; the token is only in the
      URL fragment, and D1 holds only its hash.
- [ ] A link works once and not after 30 minutes; a used, expired or made-up token shows "Liên
      kết không dùng được" both when opening the page and when saving.
- [ ] Saving a new password signs the user in on this device, ends all their other sessions (old
      cookies no longer work), invalidates their other reset links and clears their sign-in pause;
      the old password no longer works and the new one does.
- [ ] Reset refuses a password shorter than 8 or longer than 200 characters; the page does not
      send while the two fields differ.
- [ ] A password user can add or change their email from Settings with their current password; a
      wrong password is refused and counts towards the sign-in pause; a taken or malformed email
      is refused; Google-only accounts do not see the row.
- [ ] Changing the password in Settings or the email invalidates unused reset links.
- [ ] Every new endpoint refuses a request from another origin.
- [ ] With no `RESEND_API_KEY` locally, the reset link is printed to the dev server log.
- [ ] Forgot password and Reset password match their `design/canvas` counterparts in layout and
      copy, in light and dark theme, apart from the deviations above.
- [ ] Typecheck, tests and build pass.

## Out of scope
- Changing the password while signed in (spec 012).
- Verifying an email address, at sign-up or when it is added or changed; telling the old address
  that the email changed.
- Removing the email from an account; changing username or display name.
- A reminder banner on Home for accounts without email (the Settings row and the Forgot password
  help line are the reminders for now).
- Reset by SMS or any second factor; resetting a Google account's password.

## Setup needed before starting
- A sending domain of our own (a `workers.dev` address cannot send mail).
- A Resend account: add and verify the domain (SPF, DKIM and MX records), create a send-only API
  key, and store it as the Worker secret `RESEND_API_KEY` (and in `server/.dev.vars` locally only
  if real mail is wanted there).
- `wrangler.jsonc` `vars`: `MAIL_FROM` (for example `Spendship <no-reply@‹domain›>`) and
  `APP_URL` (the production origin); `server/.dev.vars` sets `APP_URL` to the local dev origin.

## Tasks
- [ ] Copy: check the "Password reset (spec 013)" section of `ui-copy-vi.md`.
- [ ] Migration `‹next number›_password_resets.sql`: `password_resets` (token hash primary key, user id with
      `ON DELETE CASCADE`, created at, expires at, used at; index on user id) and `rate_limits`
      (key, window start, count) for the per-client limit.
- [ ] Server: `Mailer` interface with Resend, fake and console implementations; `APP_URL`,
      `MAIL_FROM`, `RESEND_API_KEY` in `Bindings`.
- [ ] Server: `forgot-password`, `reset-password/check`, `reset-password` with the limits and token
      rules above; delete unused tokens in `POST /api/auth/password`; tests (same answer for every
      case, one email only for a password account with email, limits, single use, expiry, sessions
      ended, pause cleared, origin check).
- [ ] Server: `POST /api/auth/email` with password check through the sign-in pause; tests.
- [ ] Client: "Quên mật khẩu?" link on Sign in; `/forgot-password` (form, sent state, resend
      cooldown, help lines) and `/reset-password` (check, form, invalid-link state) with routes
      and levels in `App.tsx`; success message on Home.
- [ ] Client: "Email" row in Settings and `/settings/email`.
- [ ] Update spec 001's design exception about the forgot-password link.
- [ ] Manual check on the deployed site with a real inbox, in light and dark theme; set
      `Status: done`.

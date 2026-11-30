# 001 – Accounts & sign-in

Status: in progress

## Goal
People need their own account before they can keep sheets. This spec lets someone create an
account with a username and password or with Google, sign in and stay signed in, and sign out.
Nothing else in the app exists yet: after signing in, the user lands on an empty home page that
later specs fill.

The interface is Vietnamese-only; screen and message wording follows `specs/ui-copy-vi.md`.

Design reference: row `001` in `design/canvas/` (screens Sign in, Sign in · wrong password,
Sign up, Google · pick a username). The Forgot password and Reset password screens in that row
belong to spec 013 and are not built here.

## Behaviour
- **Sign up with a password.** A visitor enters display name, username, password (twice, to
  catch typos) and, if they want, an email, and gets an account. They are signed in straight away and see the empty home page.
- **Sign in.** A user enters username and password. A wrong combination shows one generic error
  ("Tên người dùng hoặc mật khẩu không đúng.") and how many tries are left, above the form only:
  neither field is marked as wrong, so the page never hints which of the two was wrong. After 5
  failed tries in a row the username is paused for 5 minutes.
- **Google.** "Tiếp tục với Google" works on both Sign in and Sign up.
  - A returning Google user lands on the home page.
  - A first-time Google user picks a username (shown with their Google name and email) and then
    lands on the empty home page.
  - If a password account already uses the same email, Google sign-in is refused with a message
    to sign in with the password instead. The two are never merged automatically, because the
    email of a password account is not verified. Linking them on purpose comes in spec 014.
- **Sign out.** Ends the session on this device and returns to Sign in.
- **Staying signed in.** A session lasts 30 days from the last request. Opening the app while
  signed in skips the Sign in page; opening any app page while signed out goes to Sign in.

### Rules
- Username: 3–30 characters, lowercase letters, digits, `.` and `_`; unique; cannot be changed.
  Input is lowercased before it is checked.
- Email: optional (the field is labelled "Email (không bắt buộc)"). When given it must look like an
  email and be unique (case-insensitive); it is never shown to other users and not verified at
  sign-up. Its only use is password reset (spec 013), so an account without email cannot recover
  a forgotten password by itself.
- Password: at least 8 characters. Stored only as a salted slow hash (PBKDF2-SHA256, the
  strongest iteration count Workers allow), never logged.
- Display name: 1–50 characters, any script.
- Sessions: a random 256-bit token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; D1 stores
  only its hash, so a session can be ended at once by deleting its row. A new token is issued at
  every sign-in. Requests that change data must come from the app's own origin (`Origin` check).

## Acceptance criteria
- [ ] Signing up with valid data creates the account, signs the user in and shows the home page,
      with or without an email; several accounts may have no email.
- [ ] Sign up rejects a taken username, a taken email, a malformed email, an invalid username and
      a password under 8 characters, each with a message next to the field.
- [ ] Sign up does not send anything while "Nhập lại mật khẩu" differs from "Mật khẩu"; it shows
      "Mật khẩu nhập lại không khớp." next to the second field. The check is on the page only; the
      API takes the password once.
- [ ] Signing in with the right username and password reaches the home page; the username may be
      typed in any case.
- [ ] A wrong password shows the generic error with the tries left, and no message or error
      state on the username or password field; the 5th failure pauses the
      username for 5 minutes, and a correct password during the pause is still refused.
- [ ] A first-time Google sign-in asks for a username; a later one goes straight to home.
- [ ] Google sign-in with an email that belongs to a password account is refused with an
      explanation, and no account is changed.
- [ ] Sign out ends the session; the old session cookie no longer works.
- [ ] The session cookie has `HttpOnly`, `Secure` and `SameSite=Lax`; passwords and session
      tokens are stored only as hashes; a state-changing request from another origin is refused.
- [ ] Every screen matches its `design/canvas` counterpart in layout and copy, in light and
      dark theme, except that: the forgot-password link is not shown until spec 013; Sign in ·
      wrong password does not mark the password field or show a hint under it; fixed
      help lines under fields are left out (only error and availability messages appear there);
      the phone status bar is not drawn; Sign out sits on the placeholder home until Settings exists.
- [ ] Database changes are applied by D1 migrations, locally and in the deploy pipeline before
      the new Worker goes live.

## Out of scope
- Forgot / reset password by email: spec 013 (needs an email provider and a sending domain).
- Linking a Google login and a password login to one account: spec 014.
- Changing username or email, deleting an account, two-factor sign-in, email verification.
- Any sheet or expense feature; the home page is an empty placeholder.
- Offline sign-in: the app needs a connection to sign in (offline use comes in spec 004).

## Setup already done
- Google OAuth client (web) exists. Its id and secret are Worker secrets (`GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`; adjust here if they were named differently). Redirect path:
  `/api/auth/google/callback` on production and on the local dev origin.

## Tasks
- [x] D1 migrations folder, first migration (`users`, `sessions`, `login_attempts`), local apply
      script. `users` keeps the password hash and the Google id as separate optional columns, so
      spec 014 can let one account have both without reshaping the table. Add a pipeline step
      that runs `wrangler d1 migrations apply --remote` before `wrangler deploy`.
- [x] Server: password hashing, session helpers (token, hashed row, cookie set and cleared),
      `Origin` check for state-changing requests, `GET /api/me`.
- [x] Server: `POST /api/auth/signup`, `POST /api/auth/signin` (with attempt counter and pause),
      `POST /api/auth/signout`, with unit tests.
- [x] Client: routing with signed-in / signed-out guards, theme tokens from the design, Sign up,
      Sign in (including the error state) and the empty home page.
- [x] Server + client: Google sign-in (authorization code flow with PKCE and state check),
      first-time username page, refusal when the email belongs to a password account.
- [x] Vietnamese UI: every screen and server message of this spec uses the wording in
      `specs/ui-copy-vi.md` (the app is Vietnamese-only).
- [ ] Manual check of every acceptance criterion on the deployed site; set `Status: done`.

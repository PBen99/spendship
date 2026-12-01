# 013 – Password reset by email

Status: draft (deferred from 001; waiting for an email provider and a sending domain)

## Goal
A user who forgot their password can set a new one through a link sent to the email on their
account, without help from anyone.

Design reference: Forgot password and Reset password screens in row `001` of `design/canvas/`.

## Behaviour
- From Sign in (and Sign in · wrong password) the user opens "Quên mật khẩu?" and enters their
  username or email. The answer is always "Nếu có tài khoản khớp, chúng tôi đã gửi liên kết đến
  email của tài khoản đó.", whether or not the account exists.
- The email holds a link that is valid for 30 minutes and works once.
- The link opens a page to set a new password (entered twice, at least 8 characters). Saving it
  signs the user in on this device and ends all their other sessions.
- An expired or used link explains that and offers to request a new one.
- Google-only accounts have no password; the Forgot password page tells them to use Google.
- Email is optional at sign-up (spec 001), so some password accounts have none and cannot be
  reset this way. Remind those users to add an email (for example a one-time banner on Home,
  and an entry in Settings), and say so on the Forgot password page.

## Acceptance criteria
- [ ] Forgot password answers the same for existing and unknown accounts and sends one email only
      for an existing password account.
- [ ] Requests are rate-limited per account and per client so the form cannot be used to flood
      someone's inbox.
- [ ] A reset link works once and expires after 30 minutes; the reset token is stored only as a
      hash.
- [ ] Saving a new password ends every other session of that user.
- [ ] The "Quên mật khẩu?" link appears on Sign in and Sign in · wrong password, matching the
      design.

## Out of scope
- Changing the password while signed in (spec 012), email verification at sign-up.

## Setup needed before starting
- A sending domain of our own (a `workers.dev` address cannot send mail).
- A transactional email provider, for example Resend: add and verify the domain (SPF, DKIM and
  MX records), create a send-only API key, store it as the Worker secret `RESEND_API_KEY` (and in
  `server/.dev.vars` locally), and put the sender address in `wrangler.jsonc` `vars`.

## Tasks
- [ ] Migration: `password_resets` table (token hash, user, expiry, used at).
- [ ] Server: email sender behind a small interface (real provider in production, fake in tests),
      `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, with unit tests.
- [ ] Client: Forgot password and Reset password pages, and the "Quên mật khẩu?" links.
- [ ] Manual check on the deployed site with a real inbox; set `Status: done`.

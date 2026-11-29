# 014 – Link Google and password sign-in

Status: draft (deferred from 001)

## Goal
One person, one account: a user can sign in either with their password or with Google, once
they have proved they own both.

## Behaviour
- Google sign-in with an email that belongs to a password account (refused in 001) instead asks:
  "Đã có tài khoản dùng email này. Nhập mật khẩu của tài khoản đó để liên kết Google." The right
  password links the two; a wrong one counts towards the normal sign-in pause.
- A signed-in password user can link Google from Settings ("Liên kết tài khoản Google").
- A Google-only user can set a password from Settings and then sign in either way.
- After linking, the account's email counts as verified, because Google verified it.
- Accounts are never merged just because their emails match: the email of a password account is
  not verified, so someone could register with another person's address.

## Acceptance criteria
- [ ] Linking from the Google sign-in prompt needs the account's password; afterwards both
      sign-in methods reach the same account.
- [ ] Linking from Settings works while signed in; a Google account already linked to another
      user is refused.
- [ ] A Google-only user can add a password and then sign in with it.
- [ ] No path links accounts by matching email alone.

## Out of scope
- Unlinking a method, more than one Google account per user, other providers.

## Tasks
- [ ] Data model: allow a user to have a password, a Google identity, or both.
- [ ] Server: link on Google sign-in with password confirmation; link and set-password endpoints
      for signed-in users; tests.
- [ ] Client: link prompt after Google sign-in, Settings entries (needs the Settings screen).

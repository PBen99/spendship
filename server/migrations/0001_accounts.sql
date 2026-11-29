-- Spec 001: accounts, sessions, sign-in pause, pending Google sign-ups.
-- Times are Unix epoch milliseconds.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  email         TEXT UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  -- A user has a password, a Google identity, or (spec 014) both.
  password_hash TEXT,
  google_sub    TEXT UNIQUE,
  created_at    INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   INTEGER NOT NULL,
  refreshed_at INTEGER NOT NULL
);
CREATE INDEX sessions_user_id ON sessions(user_id);

-- Failed sign-ins per lowercased username, also for names that do not exist.
CREATE TABLE login_attempts (
  username     TEXT PRIMARY KEY,
  failures     INTEGER NOT NULL,
  locked_until INTEGER
);

-- A Google sign-in that still needs a username.
CREATE TABLE google_pending (
  token_hash TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL,
  email      TEXT NOT NULL,
  name       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Spec 019: friends, blocks and who can find an account. Times are Unix epoch milliseconds.

-- Who can find the account: 'public' (search by name, random suggestions), 'unlisted' (exact
-- username only) or 'private' (never). `search_key` is the display name and username in lower case
-- without Vietnamese accents, written whenever the profile is saved; only 'public' accounts are
-- searched by it.
ALTER TABLE users ADD COLUMN visibility TEXT NOT NULL DEFAULT 'unlisted'
  CHECK (visibility IN ('public', 'unlisted', 'private'));
ALTER TABLE users ADD COLUMN search_key TEXT;

CREATE TABLE friend_requests (
  from_user  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (from_user, to_user),
  CHECK (from_user <> to_user)
);
CREATE INDEX friend_requests_to ON friend_requests(to_user);

-- Each pair once, the smaller id first.
CREATE TABLE friendships (
  user_a     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX friendships_b ON friendships(user_b);

CREATE TABLE blocks (
  blocker    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker, blocked),
  CHECK (blocker <> blocked)
);
CREATE INDEX blocks_blocked ON blocks(blocked);

-- Suggestions the user removed with "Ẩn".
CREATE TABLE friend_hidden (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hidden_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, hidden_user_id)
);

-- Every request sent, kept for the daily limit even when the request is later declined or withdrawn.
CREATE TABLE friend_request_sends (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX friend_request_sends_user ON friend_request_sends(user_id, created_at);

-- Notifications about friends belong to no sheet: rebuild the table with a nullable `sheet_id` and
-- the two new kinds (SQLite cannot change a column or a CHECK in place).
CREATE TABLE notifications_new (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('expense', 'claim', 'payment', 'joined', 'kept', 'friend_request', 'friend_accepted')),
  sheet_id   TEXT REFERENCES sheets(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL,        -- the expense, payment, claim or participant; the other user for friends
  title      TEXT NOT NULL,
  sub        TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at    INTEGER
);
INSERT INTO notifications_new (id, user_id, kind, sheet_id, target_id, title, sub, created_at, read_at)
  SELECT id, user_id, kind, sheet_id, target_id, title, sub, created_at, read_at FROM notifications;
DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;
CREATE INDEX notifications_user ON notifications(user_id, created_at);
CREATE INDEX notifications_unread ON notifications(user_id) WHERE read_at IS NULL;

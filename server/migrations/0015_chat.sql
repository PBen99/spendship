-- Spec 024: expenses proposed by the chat, waiting for the user to tap "Lưu", and how many chat
-- requests each user made per day (Vietnam time), so one user cannot use up the Workers AI allowance.
-- A draft's id becomes the expense's id when it is saved; `body` is the JSON request body of
-- POST /api/sheets/:id/expenses that saving replays. Expired drafts are deleted by the next chat
-- request of their user.

CREATE TABLE chat_drafts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sheet_id   TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  state      TEXT NOT NULL CHECK (state IN ('pending', 'saved', 'dropped')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX chat_drafts_user ON chat_drafts(user_id, expires_at);

CREATE TABLE chat_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

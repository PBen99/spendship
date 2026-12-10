-- Spec 022: invites addressed to a friend instead of carried by a link. Times are Unix epoch milliseconds.

-- The friend an invite is for (NULL for link invites of spec 009), and when they declined it.
-- A declined invite is also cancelled, so "open" keeps meaning: not used, not cancelled, not expired.
ALTER TABLE invites ADD COLUMN to_user TEXT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE invites ADD COLUMN declined_at INTEGER;
CREATE INDEX invites_to_user ON invites(to_user) WHERE to_user IS NOT NULL AND used_at IS NULL AND cancelled_at IS NULL;

-- One new notification kind: rebuild the table (SQLite cannot change a CHECK in place).
CREATE TABLE notifications_new (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('expense', 'claim', 'payment', 'joined', 'kept', 'friend_request', 'friend_accepted',
                                           'recurring', 'recurring_due', 'recurring_paused', 'sheet_invite')),
  sheet_id   TEXT REFERENCES sheets(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL,        -- the expense, payment, claim, participant or rule; the other user for friends; the invite token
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

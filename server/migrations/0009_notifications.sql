-- Spec 010: notifications about what others did, and Web Push subscriptions per device.
-- Times are Unix epoch milliseconds. Title and sub-line are stored as the user sees them, so a
-- notification keeps the values it had when it was made.
CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('expense', 'claim', 'payment', 'joined', 'kept')),
  sheet_id   TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL,        -- the expense, payment or claim, or the participant who joined
  title      TEXT NOT NULL,
  sub        TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at    INTEGER
);
CREATE INDEX notifications_user ON notifications(user_id, created_at);
CREATE INDEX notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

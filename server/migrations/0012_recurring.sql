-- Spec 020: recurring expenses that the sheet's owner sets once and Spendship adds on each due date.
-- Times are Unix epoch milliseconds; dates are YYYY-MM-DD days in Vietnam.

-- `amount` NULL: the owner fills it in on the due date (a Draft is created). `next_on` is the next date
-- to create; a rule with `end_on` before `next_on` has ended.
CREATE TABLE recurring_rules (
  id           TEXT PRIMARY KEY,
  sheet_id     TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  item         TEXT NOT NULL,
  category     TEXT NOT NULL,
  amount       INTEGER CHECK (amount IS NULL OR amount > 0),
  note         TEXT,
  paid_by      TEXT REFERENCES participants(id) ON DELETE SET NULL,
  split_method TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal', 'exact')),
  frequency    TEXT NOT NULL CHECK (frequency IN ('daily', 'monthly', 'yearly')),
  start_on     TEXT NOT NULL,
  end_on       TEXT,
  next_on      TEXT NOT NULL,
  paused_at    INTEGER,
  pause_reason TEXT CHECK (pause_reason IS NULL OR pause_reason IN ('manual', 'member_removed')),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX recurring_rules_sheet ON recurring_rules(sheet_id);
CREATE INDEX recurring_rules_due ON recurring_rules(next_on) WHERE paused_at IS NULL;
CREATE INDEX recurring_rules_paid_by ON recurring_rules(paid_by);

-- Who has a part. An equal split stores the people with `amount` NULL; a private sheet stores none.
CREATE TABLE recurring_rule_shares (
  rule_id        TEXT NOT NULL REFERENCES recurring_rules(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  amount         INTEGER CHECK (amount IS NULL OR amount >= 0),
  PRIMARY KEY (rule_id, participant_id)
);
CREATE INDEX recurring_rule_shares_participant ON recurring_rule_shares(participant_id);

-- One row per created date: the guard against adding a date twice.
CREATE TABLE recurring_runs (
  rule_id    TEXT NOT NULL REFERENCES recurring_rules(id) ON DELETE CASCADE,
  due_on     TEXT NOT NULL,
  expense_id TEXT NOT NULL,
  PRIMARY KEY (rule_id, due_on)
);

-- The rule an expense came from, while it exists (the repeat icon).
ALTER TABLE expenses ADD COLUMN recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL;
CREATE INDEX expenses_recurring_rule ON expenses(recurring_rule_id);

-- Three new notification kinds: rebuild the table (SQLite cannot change a CHECK in place).
CREATE TABLE notifications_new (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('expense', 'claim', 'payment', 'joined', 'kept', 'friend_request', 'friend_accepted',
                                           'recurring', 'recurring_due', 'recurring_paused')),
  sheet_id   TEXT REFERENCES sheets(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL,        -- the expense, payment, claim, participant or rule; the other user for friends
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

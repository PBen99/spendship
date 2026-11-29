-- Spec 002: personal sheets, expenses and their history.
-- Times are Unix epoch milliseconds; amounts are integer minor units; spent_on is YYYY-MM-DD.

CREATE TABLE sheets (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  currency    TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  activity_at INTEGER NOT NULL
);
CREATE INDEX sheets_owner_activity ON sheets(owner_id, activity_at);

CREATE TABLE expenses (
  id         TEXT PRIMARY KEY,
  sheet_id   TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL CHECK (status IN ('draft','ready','void')),
  amount     INTEGER CHECK (amount IS NULL OR amount > 0),
  currency   TEXT NOT NULL,
  item       TEXT,
  category   TEXT,
  spent_on   TEXT NOT NULL,
  note       TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX expenses_sheet_day ON expenses(sheet_id, spent_on);

CREATE TABLE expense_events (
  id         INTEGER PRIMARY KEY,
  expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  detail     TEXT,
  at         INTEGER NOT NULL
);
CREATE INDEX expense_events_expense ON expense_events(expense_id, at);

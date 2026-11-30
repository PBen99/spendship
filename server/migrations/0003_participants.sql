-- Spec 005: participants (name only) and who paid each expense.
-- Times are Unix epoch milliseconds. user_id is set only for the sheet owner's participant.

CREATE TABLE participants (
  id         TEXT PRIMARY KEY,
  sheet_id   TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  removed_at INTEGER
);
CREATE INDEX participants_sheet ON participants(sheet_id, removed_at);

ALTER TABLE expenses ADD COLUMN paid_by TEXT REFERENCES participants(id);
CREATE INDEX expenses_paid_by ON expenses(paid_by);

-- Backfill: every existing sheet gets its owner as a participant, who paid all existing expenses.
INSERT INTO participants (id, sheet_id, name, user_id, created_at, removed_at)
SELECT lower(hex(randomblob(16))), s.id, u.display_name, s.owner_id, s.created_at, NULL
FROM sheets s JOIN users u ON u.id = s.owner_id;

UPDATE expenses SET paid_by = (
  SELECT p.id FROM participants p WHERE p.sheet_id = expenses.sheet_id AND p.user_id IS NOT NULL
);

-- Spec 006: splitting shared expenses equally or by amount.
-- Amounts are integer VND. An expense's shares sum to its amount once it is ready.

ALTER TABLE expenses ADD COLUMN split_method TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal', 'exact'));

CREATE TABLE expense_shares (
  expense_id     TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id),
  amount         INTEGER NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (expense_id, participant_id)
);
CREATE INDEX expense_shares_participant ON expense_shares(participant_id);

-- Backfill: split every existing expense with an amount equally among the sheet's active participants.
-- The owner (user_id set) ranks first and takes the remainder VND; a private sheet has only its owner.
INSERT INTO expense_shares (expense_id, participant_id, amount)
SELECT e.id, r.id,
       e.amount / r.n + CASE WHEN r.rank <= e.amount % r.n THEN 1 ELSE 0 END
FROM expenses e
JOIN (SELECT p.id, p.sheet_id,
             ROW_NUMBER() OVER (PARTITION BY p.sheet_id ORDER BY p.user_id IS NULL, p.created_at, p.rowid) AS rank,
             COUNT(*) OVER (PARTITION BY p.sheet_id) AS n
        FROM participants p WHERE p.removed_at IS NULL) r ON r.sheet_id = e.sheet_id
WHERE e.amount IS NOT NULL;

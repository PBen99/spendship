-- Spec 021: weekly recurring expenses and a time of day per rule ("HH:MM", Vietnam; spec 020's rules
-- keep 08:00). SQLite cannot change a CHECK in place, so `recurring_rules` is rebuilt. Dropping it
-- would cascade into its people and runs and clear `expenses.recurring_rule_id`, so those are copied
-- aside first and put back after.

CREATE TABLE recurring_shares_keep AS SELECT * FROM recurring_rule_shares;
CREATE TABLE recurring_runs_keep AS SELECT * FROM recurring_runs;
CREATE TABLE recurring_expenses_keep AS SELECT id, recurring_rule_id FROM expenses WHERE recurring_rule_id IS NOT NULL;

CREATE TABLE recurring_rules_new (
  id           TEXT PRIMARY KEY,
  sheet_id     TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  item         TEXT NOT NULL,
  category     TEXT NOT NULL,
  amount       INTEGER CHECK (amount IS NULL OR amount > 0),
  note         TEXT,
  paid_by      TEXT REFERENCES participants(id) ON DELETE SET NULL,
  split_method TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal', 'exact')),
  frequency    TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  start_on     TEXT NOT NULL,
  at_time      TEXT NOT NULL DEFAULT '08:00',
  end_on       TEXT,
  next_on      TEXT NOT NULL,
  paused_at    INTEGER,
  pause_reason TEXT CHECK (pause_reason IS NULL OR pause_reason IN ('manual', 'member_removed')),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
INSERT INTO recurring_rules_new (id, sheet_id, item, category, amount, note, paid_by, split_method, frequency, start_on, end_on,
                                 next_on, paused_at, pause_reason, created_at, updated_at)
  SELECT id, sheet_id, item, category, amount, note, paid_by, split_method, frequency, start_on, end_on,
         next_on, paused_at, pause_reason, created_at, updated_at FROM recurring_rules;
DROP TABLE recurring_rules;
ALTER TABLE recurring_rules_new RENAME TO recurring_rules;
CREATE INDEX recurring_rules_sheet ON recurring_rules(sheet_id);
CREATE INDEX recurring_rules_due ON recurring_rules(next_on) WHERE paused_at IS NULL;
CREATE INDEX recurring_rules_paid_by ON recurring_rules(paid_by);

DELETE FROM recurring_rule_shares;
INSERT INTO recurring_rule_shares SELECT * FROM recurring_shares_keep;
DELETE FROM recurring_runs;
INSERT INTO recurring_runs SELECT * FROM recurring_runs_keep;
UPDATE expenses SET recurring_rule_id = (SELECT k.recurring_rule_id FROM recurring_expenses_keep k WHERE k.id = expenses.id)
 WHERE id IN (SELECT id FROM recurring_expenses_keep);
DROP TABLE recurring_shares_keep;
DROP TABLE recurring_runs_keep;
DROP TABLE recurring_expenses_keep;

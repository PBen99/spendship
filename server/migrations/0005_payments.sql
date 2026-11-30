-- Spec 007: payments between participants of a sheet, and the owner's bank account for VietQR.
-- Balances are computed on read from Ready expenses and payments; nothing is stored or backfilled.
-- Times are Unix epoch milliseconds; amounts are integer VND; paid_on is YYYY-MM-DD.

CREATE TABLE payments (
  id               TEXT PRIMARY KEY,
  sheet_id         TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  from_participant TEXT NOT NULL REFERENCES participants(id),
  to_participant   TEXT NOT NULL REFERENCES participants(id),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  method           TEXT NOT NULL CHECK (method IN ('bank', 'cash')),
  paid_on          TEXT NOT NULL,
  note             TEXT,
  created_by       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       INTEGER NOT NULL,
  CHECK (from_participant <> to_participant)
);
CREATE INDEX payments_sheet_day ON payments(sheet_id, paid_on);
CREATE INDEX payments_from ON payments(from_participant);
CREATE INDEX payments_to ON payments(to_participant);

CREATE TABLE payment_info (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bank_bin       TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name   TEXT NOT NULL,
  updated_at     INTEGER NOT NULL
);

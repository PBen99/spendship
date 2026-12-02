-- Spec 008: read-only links to a shared sheet, and "Tôi đã trả" claims sent from them.
-- Times are Unix epoch milliseconds; amounts are integer VND.

CREATE TABLE share_links (
  token           TEXT PRIMARY KEY,
  sheet_id        TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  created_at      INTEGER NOT NULL,
  expiry          TEXT NOT NULL CHECK (expiry IN ('7d', '30d', 'settled')),  -- the owner's choice
  expires_at      INTEGER,                      -- NULL for 'settled': the link ends once the sheet is settled
  show_payment    INTEGER NOT NULL DEFAULT 1,   -- the summary's "Kèm mã QR thanh toán" switch
  revoked_at      INTEGER
);
CREATE INDEX share_links_sheet ON share_links(sheet_id);

CREATE TABLE payment_claims (
  id             TEXT PRIMARY KEY,
  sheet_id       TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  amount         INTEGER NOT NULL CHECK (amount > 0),
  created_at     INTEGER NOT NULL,
  closed_at      INTEGER,
  closed_how     TEXT CHECK (closed_how IN ('confirmed', 'dismissed', 'settled', 'replaced'))
);
-- At most one open claim per person; claiming again closes the open one as 'replaced', so every
-- claim stays a row and the daily limit counts them.
CREATE UNIQUE INDEX payment_claims_open ON payment_claims(participant_id) WHERE closed_at IS NULL;
CREATE INDEX payment_claims_sheet ON payment_claims(sheet_id, created_at);

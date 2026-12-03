-- Spec 009: members with roles, invite links, and "Tôi đã trả" claims to any member.
-- Times are Unix epoch milliseconds.

-- A participant linked to an account is a member: the owner ('owner') or someone who claimed a spot.
-- Name-only participants have neither user_id nor role.
ALTER TABLE participants ADD COLUMN role TEXT CHECK (role IN ('owner', 'editor', 'viewer'));
UPDATE participants SET role = 'owner' WHERE user_id IS NOT NULL;
-- One spot per account per sheet.
CREATE UNIQUE INDEX participants_sheet_user ON participants(sheet_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX participants_user ON participants(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE invites (
  token          TEXT PRIMARY KEY,               -- 128 random bits, base64url; kept so the owner can copy it again
  sheet_id       TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  used_at        INTEGER,
  used_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at   INTEGER
);
CREATE INDEX invites_participant ON invites(participant_id);

-- Claims now name their receiver (until now always the owner) and the member who sent them
-- (NULL for claims from the read-only link).
ALTER TABLE payment_claims ADD COLUMN to_participant TEXT REFERENCES participants(id) ON DELETE CASCADE;
ALTER TABLE payment_claims ADD COLUMN created_by TEXT REFERENCES users(id) ON DELETE CASCADE;
UPDATE payment_claims SET to_participant = (
  SELECT p.id FROM participants p WHERE p.sheet_id = payment_claims.sheet_id AND p.role = 'owner'
);
DROP INDEX payment_claims_open;
CREATE UNIQUE INDEX payment_claims_open ON payment_claims(participant_id, to_participant) WHERE closed_at IS NULL;

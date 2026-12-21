-- Spec 025: a sheet's picture. Kept out of `sheets`, as `avatars` is kept out of `users` (spec 018), so
-- sheet queries never load picture bytes. `version` changes with every upload and is part of the URL.
CREATE TABLE sheet_pictures (
  sheet_id TEXT PRIMARY KEY REFERENCES sheets(id) ON DELETE CASCADE,
  type     TEXT NOT NULL CHECK (type IN ('image/webp', 'image/jpeg')),
  version  INTEGER NOT NULL,
  data     BLOB NOT NULL
);

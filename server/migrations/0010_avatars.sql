-- Spec 018: profile pictures. Kept out of `users`, which is read on almost every request, so those
-- queries never load picture bytes. `version` changes with every upload and is part of the URL.
CREATE TABLE avatars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  type    TEXT NOT NULL CHECK (type IN ('image/webp', 'image/jpeg')),
  version INTEGER NOT NULL,
  data    BLOB NOT NULL
);

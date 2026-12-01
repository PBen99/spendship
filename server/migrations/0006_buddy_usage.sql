-- Spec 016 part B: how many AI comments ("Trợ lý vui") each user asked for per day, so one user
-- cannot use up the Workers AI allowance. `day` is the date in Vietnam time (YYYY-MM-DD).
-- Old days are never read again; they are small and left in place.

CREATE TABLE buddy_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

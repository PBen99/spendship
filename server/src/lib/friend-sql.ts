// Spec 019 rules as SQL, shared by the friends routes and friend invites (spec 022). Each fragment
// binds the signed-in user as ?1 and names the other user `u.id`.

/** The two users are friends. */
export const IS_FRIEND = "EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?1 AND f.user_b = u.id) OR (f.user_b = ?1 AND f.user_a = u.id))";

/** Not the user, and no block either way. */
export const REACHABLE = `u.id <> ?1
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ?1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = ?1))`;

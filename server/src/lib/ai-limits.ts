// Limits around Workers AI calls, shared by the buddy (spec 016) and the chat (spec 024).

/**
 * Counts one more use of a feature by the user on `day` and returns the new count. Counted before the
 * model call, so concurrent requests cannot slip past a daily limit.
 */
export function countUse(db: D1Database, table: "buddy_usage" | "chat_usage", userId: string, day: string): Promise<number | null> {
  return db
    .prepare(
      `INSERT INTO ${table} (user_id, day, count) VALUES (?, ?, 1)
       ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 RETURNING count`,
    )
    .bind(userId, day)
    .first<number>("count");
}

/** The result of `work`, or null when it fails or takes longer than `ms`; both are logged under `label`. */
export async function withDeadline<T>(work: () => Promise<T>, ms: number, label: string): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`${label}: no answer within ${ms} ms`);
      resolve(null);
    }, ms);
  });
  try {
    return await Promise.race([work(), timeout]);
  } catch (err) {
    console.warn(`${label}: failed`, err instanceof Error ? err.message : err);
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

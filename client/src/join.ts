// Invite links (spec 009): finding one in pasted text, and coming back to it after signing in.

const RETURN_KEY = "spendship-return-to";
const JOIN = /^\/join\/[A-Za-z0-9_-]{22}$/;

/**
 * The `/join/‹token›` path for what was typed under "Tôi có lời mời": an invite code (the token
 * alone) or an invite link of this site. Null for anything else (another site's link counts as none).
 */
export function joinPath(text: string): string | null {
  const code = text.trim();
  if (/^[A-Za-z0-9_-]{22}$/.test(code)) return `/join/${code}`;
  const m = /(https?:\/\/[^/\s]+)?(\/join\/[A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/.exec(code);
  if (!m) return null;
  if (m[1] && m[1] !== window.location.origin) return null;
  return m[2]!;
}

/** Remembers the claim page while the user signs in or up, also across the Google redirect. */
export function rememberReturn(path: string): void {
  try {
    window.sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // Without storage the user lands on Home and opens the link again.
  }
}

/** The claim page waiting since before the user signed in, or null. Reading does not clear it. */
export function waitingReturn(): string | null {
  try {
    const path = window.sessionStorage.getItem(RETURN_KEY);
    return path && JOIN.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** Called by the claim page once it is shown, so Home works normally again. */
export function clearReturn(): void {
  try {
    window.sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // Nothing stored.
  }
}

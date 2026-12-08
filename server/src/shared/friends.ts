// Spec 019: friends, shared by the server (rules) and the client (the "Bạn bè" tab).

/** Who can find an account: by name and in random suggestions, by exact username only, or never. */
export type Visibility = "public" | "unlisted" | "private";
export const VISIBILITIES: readonly Visibility[] = ["public", "unlisted", "private"];

/** Where the signed-in user stands with someone. */
export type RelationState = "none" | "sent" | "received" | "friends";

/** Everything the app shows about another user: never their email or anything about their sheets. */
export type Person = {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  state: RelationState;
  /** "Chung sổ ‹tên›" / "Chung ‹n› sổ" when they share a sheet with the user. */
  shared?: string;
};

export type DatedPerson = Person & { at: number };

export type FriendsList = { friends: Person[]; received: DatedPerson[]; sent: DatedPerson[]; blocked: number };

export const FRIEND_REQUESTS_PER_DAY = 30;
export const SEARCH_MIN = 2;
export const SEARCH_LIMIT = 20;
export const SUGGESTION_LIMIT = 10;

/** Lower case, no Vietnamese accents ("Tuấn Đỗ" → "tuan do"), single spaces. */
export function searchKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** The search field's text without a leading "@" and surrounding spaces. */
export function searchText(q: string): string {
  return q.trim().replace(/^@+/, "").trim();
}

/** The sub-line for someone who shares sheets with the user. */
export function sharedLine(sheetNames: readonly string[]): string | undefined {
  if (sheetNames.length === 0) return undefined;
  return sheetNames.length === 1 ? `Chung sổ ${sheetNames[0]}` : `Chung ${sheetNames.length} sổ`;
}

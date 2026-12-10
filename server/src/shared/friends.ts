// Spec 019: friends, shared by the server (rules) and the client (the "Bạn bè" tab).
import { toAscii } from "./vietqr";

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
  /** How many sheets they share with the user (friends list only; orders spec 022's suggestions). */
  sharedCount?: number;
};

/** An open invite from a friend into one of their sheets (spec 022). */
export type SheetInvite = {
  token: string;
  /** The invited spot, claimed by "Tham gia". */
  participantId: string;
  sheetName: string;
  ownerName: string;
  role: "editor" | "viewer";
  at: number;
};

export type DatedPerson = Person & { at: number };

export type FriendsList = {
  friends: Person[];
  received: DatedPerson[];
  sent: DatedPerson[];
  blocked: number;
  /** Spec 022: open invites into sheets, newest first. */
  sheetInvites: SheetInvite[];
};

export const FRIEND_REQUESTS_PER_DAY = 30;
export const SEARCH_MIN = 2;
export const SEARCH_LIMIT = 20;
export const SUGGESTION_LIMIT = 10;

/** Lower case, no Vietnamese accents or punctuation ("Tuấn Đỗ" → "tuan do"), as the search compares names. */
export function searchKey(text: string): string {
  return toAscii(text).toLowerCase();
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

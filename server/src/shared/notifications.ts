// Spec 010: notifications, shared by the server (push targets) and the client (the list).

/**
 * `friend_request` and `friend_accepted` come from spec 019 and belong to no sheet. The `recurring`
 * kinds come from spec 020: an expense added from a rule, a Draft waiting for its amount, and a rule
 * that paused by itself. `sheet_invite` (spec 022) invites a friend into a sheet; its target is the
 * invite's token.
 */
export type NoticeKind =
  | "expense"
  | "claim"
  | "payment"
  | "joined"
  | "kept"
  | "friend_request"
  | "friend_accepted"
  | "recurring"
  | "recurring_due"
  | "recurring_paused"
  | "sheet_invite";

export type Notice = {
  id: string;
  kind: NoticeKind;
  /** Null for notifications about friends (spec 019). */
  sheetId: string | null;
  /** The expense, payment or claim, the participant who joined, the rule (spec 020), or the other user (friends). */
  targetId: string;
  title: string;
  sub: string;
  createdAt: number;
  read: boolean;
};

/** Notifications are kept this long, and the list returns at most `NOTICE_LIMIT` of them. */
export const NOTICE_KEEP_MS = 90 * 24 * 60 * 60 * 1000;
export const NOTICE_LIMIT = 100;

/** The page a notification opens. */
export function noticeHref(n: Pick<Notice, "kind" | "sheetId" | "targetId">): string {
  const sheet = () => `/sheets/${encodeURIComponent(n.sheetId!)}`;
  switch (n.kind) {
    case "friend_request":
      return "/friends?tab=requests";
    case "friend_accepted":
      return "/friends";
    case "sheet_invite":
      return `/join/${encodeURIComponent(n.targetId)}`;
    case "expense":
    case "kept":
    case "recurring":
      return `/expenses/${encodeURIComponent(n.targetId)}`;
    case "recurring_due":
      return `/expenses/${encodeURIComponent(n.targetId)}/edit?ready=1`;
    case "recurring_paused":
      return `${sheet()}/recurring/${encodeURIComponent(n.targetId)}`;
    case "claim":
    case "payment":
      return `${sheet()}/settle`;
    case "joined":
      return `${sheet()}/people`;
  }
}

/** What a push carries: the service worker shows it and opens `url` on a tap. */
export type PushPayload = { id: string; title: string; body: string; tag: string; url: string };

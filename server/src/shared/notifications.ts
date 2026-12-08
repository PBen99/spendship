// Spec 010: notifications, shared by the server (push targets) and the client (the list).

export type NoticeKind = "expense" | "claim" | "payment" | "joined" | "kept";

export type Notice = {
  id: string;
  kind: NoticeKind;
  sheetId: string;
  /** The expense, payment or claim, or the participant who joined. */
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
  const sheet = `/sheets/${encodeURIComponent(n.sheetId)}`;
  switch (n.kind) {
    case "expense":
    case "kept":
      return `/expenses/${encodeURIComponent(n.targetId)}`;
    case "claim":
    case "payment":
      return `${sheet}/settle`;
    case "joined":
      return `${sheet}/people`;
  }
}

/** What a push carries: the service worker shows it and opens `url` on a tap. */
export type PushPayload = { id: string; title: string; body: string; tag: string; url: string };

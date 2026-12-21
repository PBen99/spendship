import type { Expiry } from "./share-links";
import type { Category, EventKind, Status } from "./expense";
import type { PaymentMethod } from "./balances";
import type { SplitMethod } from "./splits";
import type { Counts, Currency, Totals } from "./money";

/** A member's role in a sheet (spec 009). */
export type Role = "owner" | "editor" | "viewer";

export type Sheet = {
  id: string;
  name: string;
  currency: Currency;
  activityAt: number;
  members: number;
  totals: Totals;
  /** The signed-in user's balance in this sheet (spec 007): positive when the others owe them. */
  myBalance: number;
  /** Every balance in the sheet is 0. */
  settled: boolean;
  /** The signed-in user's role in this sheet, and the owner's display name (spec 009). */
  role: Role;
  ownerName: string;
  /** `/api/sheets/‹id›/picture/‹version›`, or null without a picture (spec 025). */
  pictureUrl: string | null;
};

export type Expense = {
  id: string;
  sheetId: string;
  status: Status;
  amount: number | null;
  currency: Currency;
  item: string | null;
  category: Category | null;
  spentOn: string;
  note: string | null;
  paidBy: string | null;
  myShare: number | null;
  shareCount: number;
  balanced: boolean;
  /** Created by a recurring rule that still exists (spec 020). */
  recurring: boolean;
  createdAt: number;
  updatedAt: number;
};

/** Someone in a sheet as the viewer sees them: their name, or "Bạn" when `isMe`. */
export type Who = { name: string; isMe: boolean };

export type ExpenseEvent = { kind: EventKind; detail: string | null; at: number; by: Who };

export type ExpenseDetail = Expense & {
  sheetName: string;
  /** The viewer's role in the expense's sheet (spec 009). */
  role: Role;
  /** The payer, named even when removed; null only for an expense without one. */
  payer: { name: string; isOwner: boolean; isMe: boolean } | null;
  /** Who created the expense; only they can move it back to draft (spec 009). */
  createdBy: Who;
  /** Active participants of the expense's sheet, owner included. */
  sheetMembers: number;
  history: ExpenseEvent[];
  split: {
    method: SplitMethod;
    shares: { participantId: string; name: string; isOwner: boolean; isMe: boolean; removed: boolean; amount: number }[];
  };
};

export type Participant = {
  id: string;
  name: string;
  isOwner: boolean;
  /** The signed-in user's own participant. */
  isMe: boolean;
  /** Members (spec 009) have a role and a username; name-only participants have neither. */
  role: Role | null;
  username: string | null;
  /** The linked account, for members (spec 022 leaves them out of the friend suggestions). */
  userId: string | null;
  /** A name-only participant with an open invite ("Đã gửi lời mời"). */
  invited: boolean;
  /** The friend an open invite is addressed to (spec 022, "Đã mời"); null for link invites. */
  invitedUser: { userId: string; displayName: string; username: string } | null;
  removed: boolean;
  expenseCount: number;
  /** Payments from or to this person (spec 007); someone in a payment is kept or moved, not deleted. */
  paymentCount: number;
  position: number;
  /** Balance in the sheet: positive when the others owe this person. */
  balance: number;
};

export type MonthSummary = { totals: Totals; counts: Counts };

export type Summary = { month: MonthSummary; previous: MonthSummary };

export type StatsCategory = { category: Category; amount: number; count: number };

export type Stats = {
  month: string;
  total: number;
  categories: StatsCategory[];
  drafts: { count: number; amount: number; onlyId: string | null };
};

export type Person = { id: string; name: string; isOwner: boolean; isMe: boolean; member: boolean; removed: boolean; position: number };

export type Balance = { participant: Person; paid: number; share: number; sent: number; received: number; balance: number };

export type Payment = {
  id: string;
  from: string;
  to: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  note: string | null;
  createdAt: number;
  /** The viewer may undo it: the owner, or whoever recorded it (spec 009). */
  canUndo: boolean;
};

/** A member's bank account for VietQR, shown only to members of sheets they share (spec 009). */
export type Account = { bankBin: string; bankName: string; accountNumber: string; accountName: string };

export type Balances = {
  total: number;
  /** Ready expenses counted: the whole sheet, or the period asked for (spec 026). */
  expenseCount: number;
  balances: Balance[];
  payments: Payment[];
  /** Bank accounts of members, by participant id. */
  accounts: Record<string, Account>;
};

export type PaymentInfo = { bankBin: string; bankName: string; accountNumber: string; accountName: string };

/** A sheet's active read-only link (spec 008). */
export type ShareLink = { token: string; expiry: Expiry; expiresAt: number | null; showPayment: boolean };

/** An open "Tôi đã trả" claim (spec 008), from `participantId` to `to` (spec 009). */
export type Claim = { id: string; participantId: string; to: string; amount: number; createdAt: number };

/** What an invite link shows (spec 009). */
export type InviteView =
  | { state: "signed_out"; sheetName: string; ownerName: string }
  | { state: "own"; sheetId: string; participantName: string }
  | { state: "member"; sheetId: string }
  | {
      state: "open";
      /** "link" (spec 009): any name-only spot may be claimed; "friend" (spec 022): only the invited one. */
      kind: "link" | "friend";
      sheetName: string;
      ownerName: string;
      role: "editor" | "viewer";
      invited: string;
      spots: { id: string; name: string; expenseCount: number; balance: number }[];
    };

/** An open invite as the owner sees it. */
export type Invite = { token: string; role: "editor" | "viewer"; expiresAt: number };

/** What the guest page of a read-only link gets (spec 008): no notes, history, accounts or drafts. */
export type GuestView = {
  sheet: { name: string; ownerName: string; activityAt: number };
  /** Every participant except removed ones who are even, owner included, in sheet order. */
  people: { id: string; name: string; isOwner: boolean; balance: number }[];
  /** Ready expenses, newest first, with each participant's part. */
  expenses: { id: string; item: string; paidBy: string | null; parts: Record<string, number> }[];
  /** The owner's bank account, only while the summary's QR switch is on. */
  payment: { bankBin: string; bankName: string; accountNumber: string } | null;
  /** Open claims by participant id. */
  claims: Record<string, { amount: number; createdAt: number }>;
};

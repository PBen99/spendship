import type { Category, EventKind, Status } from "./expense";
import type { PaymentMethod } from "./balances";
import type { SplitMethod } from "./splits";
import type { Counts, Currency, Totals } from "./money";

export type Sheet = {
  id: string;
  name: string;
  currency: Currency;
  activityAt: number;
  members: number;
  totals: Totals;
  /** The owner's balance in this sheet (spec 007): positive when the others owe the owner. */
  myBalance: number;
  /** Every balance in the sheet is 0. */
  settled: boolean;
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
  createdAt: number;
  updatedAt: number;
};

export type ExpenseEvent = { kind: EventKind; detail: string | null; at: number };

export type ExpenseDetail = Expense & {
  sheetName: string;
  /** The payer, named even when removed; null only for an expense without one. */
  payer: { name: string; isOwner: boolean } | null;
  /** Active participants of the expense's sheet, owner included. */
  sheetMembers: number;
  history: ExpenseEvent[];
  split: {
    method: SplitMethod;
    shares: { participantId: string; name: string; isOwner: boolean; removed: boolean; amount: number }[];
  };
};

export type Participant = {
  id: string;
  name: string;
  isOwner: boolean;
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

export type Person = { id: string; name: string; isOwner: boolean; removed: boolean; position: number };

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
};

export type Balances = { total: number; balances: Balance[]; payments: Payment[] };

export type PaymentInfo = { bankBin: string; bankName: string; accountNumber: string; accountName: string };

/** A sheet's active read-only link (spec 008). */
export type ShareLink = { token: string; expiresAt: number | null; expiresSettled: boolean; showPayment: boolean };

/** An open "Tôi đã trả" claim (spec 008). */
export type Claim = { id: string; participantId: string; amount: number; createdAt: number };

/** What the guest page of a read-only link gets (spec 008): no notes, history, accounts or drafts. */
export type GuestView = {
  sheet: { name: string; ownerName: string; activityAt: number };
  /** Every participant except removed ones who are even, owner included, in sheet order. */
  people: { id: string; name: string; isOwner: boolean; balance: number }[];
  /** Ready expenses, newest first, with each participant's part. */
  expenses: { id: string; item: string; paidBy: string | null; spentOn: string; parts: Record<string, number> }[];
  /** The owner's bank account, only while the summary's QR switch is on. */
  payment: { bankBin: string; bankName: string; accountNumber: string; accountName: string } | null;
  /** Open claims by participant id. */
  claims: Record<string, { amount: number; createdAt: number }>;
};

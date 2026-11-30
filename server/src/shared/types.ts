import type { Category, EventKind, Status } from "./expense";
import type { SplitMethod } from "./splits";
import type { Counts, Currency, Totals } from "./money";

export type Sheet = {
  id: string;
  name: string;
  currency: Currency;
  activityAt: number;
  members: number;
  totals: Totals;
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

export type Participant = { id: string; name: string; isOwner: boolean; removed: boolean; expenseCount: number; createdAt: number };

export type MonthSummary = { totals: Totals; counts: Counts };

export type Summary = { month: MonthSummary; previous: MonthSummary };

export type StatsCategory = { category: Category; amount: number; count: number };

export type Stats = {
  month: string;
  total: number;
  categories: StatsCategory[];
  drafts: { count: number; amount: number; onlyId: string | null };
};

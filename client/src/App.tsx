import type { ComponentType } from "react";
import { AuthProvider, useAuth } from "./auth";
import type { BuddyEvent } from "@shared/buddy-lines";
import { Buddy } from "./buddyButton";
import { GoogleUsername } from "./pages/GoogleUsername";
import { LinkGoogle } from "./pages/LinkGoogle";
import { ExpenseDetail } from "./pages/ExpenseDetail";
import { EditExpense, NewExpense } from "./pages/ExpenseForm";
import { SyncConflict } from "./pages/SyncConflict";
import { GuestView } from "./pages/GuestView";
import { Join } from "./pages/Join";
import { waitingReturn } from "./join";
import { BlockedPage, Friends } from "./pages/Friends";
import { Home } from "./pages/Home";
import { Notifications } from "./pages/Notifications";
import { PaymentInfo } from "./pages/PaymentInfo";
import { Profile } from "./pages/Profile";
import { People, RemovePerson } from "./pages/People";
import { RecordPayment } from "./pages/RecordPayment";
import { RecurringForm, RecurringList } from "./pages/Recurring";
import { SettleChooser } from "./pages/SettleChooser";
import { PasswordPage, Settings } from "./pages/Settings";
import { SettleUp } from "./pages/SettleUp";
import { BalancePeriod } from "./pages/BalancePeriod";
import { ShareSummary } from "./pages/ShareSummary";
import { SignIn } from "./pages/SignIn";
import { SignUp } from "./pages/SignUp";
import { SheetForm } from "./pages/SheetForm";
import { SheetDetail } from "./pages/SheetDetail";
import { SheetList } from "./pages/SheetList";
import { Stats } from "./pages/Stats";
import { Recovery } from "./recovery";
import { Redirect, matchRoute, setPageLevels, useLocation } from "./router";

type Params = Record<string, string>;

/** Pages that work signed in or out, without waiting for the session (spec 008). */
const PUBLIC_PAGES: [string, ComponentType<{ params: Params }>][] = [
  ["/view/:token", GuestView],
  // Spec 009: shows the sheet signed out, the claim signed in.
  ["/join/:token", Join],
];

const SIGNED_OUT_PAGES: Record<string, ComponentType> = {
  "/signin": SignIn,
  "/signup": SignUp,
  "/signup/google": GoogleUsername,
  "/signin/link-google": LinkGoogle,
};


// Matched in order, so "/sheets/new" wins over "/sheets/:id" once that route exists. The number is the
// page's level for transitions (spec 015): tabs are 0, and each page one deeper than where it is opened.
const SIGNED_IN_PAGES: [string, ComponentType<{ params: Params }>, number][] = [
  ["/", Home, 0],
  ["/sheets", SheetList, 0],
  ["/sheets/new", SheetForm, 1],
  ["/sheets/:id", SheetDetail, 1],
  ["/sheets/:id/edit", SheetForm, 2],
  ["/sheets/:id/people", People, 2],
  ["/sheets/:id/people/:pid/remove", RemovePerson, 3],
  ["/sheets/:id/recurring", RecurringList, 2],
  ["/sheets/:id/recurring/new", RecurringForm, 3],
  ["/sheets/:id/recurring/:rid", RecurringForm, 3],
  ["/sheets/:id/settle", SettleUp, 2],
  ["/sheets/:id/period", BalancePeriod, 2],
  ["/sheets/:id/settle/pay", RecordPayment, 3],
  ["/sheets/:id/settle/share", ShareSummary, 3],
  ["/settle", SettleChooser, 1],
  ["/payment-info", PaymentInfo, 1],
  ["/sheets/:id/expenses/new", NewExpense, 2],
  // No sheet yet, from Home or Statistics; before "/expenses/:id", which would take "new" for an id.
  ["/expenses/new", NewExpense, 1],
  ["/expenses/:id", ExpenseDetail, 2],
  ["/expenses/:id/edit", EditExpense, 3],
  ["/expenses/:id/conflict", SyncConflict, 3],
  ["/stats", Stats, 0],
  ["/friends", Friends, 0],
  ["/friends/blocked", BlockedPage, 1],
  ["/settings", Settings, 0],
  ["/notifications", Notifications, 1],
  ["/settings/password", PasswordPage, 1],
  ["/settings/profile", Profile, 1],
];

/** Pages the buddy may comment on after the user stays a moment (spec 016 part C). */
const BUDDY_EVENTS: Partial<Record<string, BuddyEvent>> = {
  "/sheets": "sheet",
  "/sheets/:id": "sheet",
  "/expenses/:id": "expense",
  "/stats": "stats",
};

setPageLevels((path) => SIGNED_IN_PAGES.find(([pattern]) => matchRoute(path, pattern))?.[2] ?? 0);

function Routes() {
  const { user, loading } = useAuth();
  const { path } = useLocation();

  for (const [pattern, Page] of PUBLIC_PAGES) {
    const params = matchRoute(path, pattern);
    if (params) return <Page params={params} />;
  }

  if (loading) return <div className="screen center">Đang tải…</div>;

  if (!user) {
    const Page = SIGNED_OUT_PAGES[path];
    return Page ? <Page /> : <Redirect to="/signin" />;
  }
  // Every sign-in and sign-up lands on Home; an invite opened before signing in takes over (spec 009).
  const waiting = path === "/" ? waitingReturn() : null;
  if (waiting) return <Redirect to={waiting} />;
  for (const [pattern, Page] of SIGNED_IN_PAGES) {
    const params = matchRoute(path, pattern);
    if (params) {
      return (
        <>
          <Page params={params} />
          <Buddy event={BUDDY_EVENTS[pattern] ?? null} />
        </>
      );
    }
  }
  return <Redirect to="/" />;
}

export function App() {
  return (
    <Recovery>
      <AuthProvider>
        <Routes />
      </AuthProvider>
    </Recovery>
  );
}

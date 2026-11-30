import type { ComponentType } from "react";
import { AuthProvider, useAuth } from "./auth";
import { GoogleUsername } from "./pages/GoogleUsername";
import { ExpenseDetail } from "./pages/ExpenseDetail";
import { EditExpense, NewExpense } from "./pages/ExpenseForm";
import { Home } from "./pages/Home";
import { PaymentInfo } from "./pages/PaymentInfo";
import { People, RemovePerson } from "./pages/People";
import { RecordPayment } from "./pages/RecordPayment";
import { SettleChooser } from "./pages/SettleChooser";
import { SettleUp } from "./pages/SettleUp";
import { ShareSummary } from "./pages/ShareSummary";
import { SignIn } from "./pages/SignIn";
import { SignUp } from "./pages/SignUp";
import { SheetForm } from "./pages/SheetForm";
import { SheetDetail } from "./pages/SheetDetail";
import { SheetList } from "./pages/SheetList";
import { Stats } from "./pages/Stats";
import { Redirect, matchRoute, useLocation } from "./router";

const SIGNED_OUT_PAGES: Record<string, ComponentType> = {
  "/signin": SignIn,
  "/signup": SignUp,
  "/signup/google": GoogleUsername,
};

type Params = Record<string, string>;

// Matched in order, so "/sheets/new" wins over "/sheets/:id" once that route exists.
const SIGNED_IN_PAGES: [string, ComponentType<{ params: Params }>][] = [
  ["/", Home],
  ["/sheets", SheetList],
  ["/sheets/new", SheetForm],
  ["/sheets/:id", SheetDetail],
  ["/sheets/:id/edit", SheetForm],
  ["/sheets/:id/people", People],
  ["/sheets/:id/people/:pid/remove", RemovePerson],
  ["/sheets/:id/settle", SettleUp],
  ["/sheets/:id/settle/pay", RecordPayment],
  ["/sheets/:id/settle/share", ShareSummary],
  ["/settle", SettleChooser],
  ["/payment-info", PaymentInfo],
  ["/sheets/:id/expenses/new", NewExpense],
  ["/expenses/:id", ExpenseDetail],
  ["/expenses/:id/edit", EditExpense],
  ["/stats", Stats],
];

function Routes() {
  const { user, loading } = useAuth();
  const { path } = useLocation();

  if (loading) return <div className="screen center">Đang tải…</div>;

  if (!user) {
    const Page = SIGNED_OUT_PAGES[path];
    return Page ? <Page /> : <Redirect to="/signin" />;
  }
  for (const [pattern, Page] of SIGNED_IN_PAGES) {
    const params = matchRoute(path, pattern);
    if (params) return <Page params={params} />;
  }
  return <Redirect to="/" />;
}

export function App() {
  return (
    <AuthProvider>
      <Routes />
    </AuthProvider>
  );
}

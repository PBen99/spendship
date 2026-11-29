import type { ComponentType } from "react";
import { AuthProvider, useAuth } from "./auth";
import { GoogleUsername } from "./pages/GoogleUsername";
import { Home } from "./pages/Home";
import { SignIn } from "./pages/SignIn";
import { SignUp } from "./pages/SignUp";
import { Redirect, useLocation } from "./router";

const SIGNED_OUT_PAGES: Record<string, ComponentType> = {
  "/signin": SignIn,
  "/signup": SignUp,
  "/signup/google": GoogleUsername,
};

const SIGNED_IN_PAGES: Record<string, ComponentType> = {
  "/": Home,
};

function Routes() {
  const { user, loading } = useAuth();
  const { path } = useLocation();

  if (loading) return <div className="screen center">Loading…</div>;

  if (!user) {
    const Page = SIGNED_OUT_PAGES[path];
    return Page ? <Page /> : <Redirect to="/signin" />;
  }
  const Page = SIGNED_IN_PAGES[path];
  return Page ? <Page /> : <Redirect to="/" />;
}

export function App() {
  return (
    <AuthProvider>
      <Routes />
    </AuthProvider>
  );
}

import { useState, type FormEvent } from "react";
import { api, ApiError, type User } from "../api";
import { useAuth } from "../auth";
import { Alert, Field, GoogleButton, Logo, PasswordField } from "../components";
import { Link, navigate, useLocation } from "../router";

type SignInError =
  | { kind: "invalid"; triesLeft: number }
  | { kind: "locked"; seconds: number }
  | { kind: "google_email_in_use" }
  | { kind: "google_failed" }
  | { kind: "offline" };

function messageFor(error: SignInError): string {
  switch (error.kind) {
    case "invalid":
      return `Username or password is incorrect. ${error.triesLeft} ${error.triesLeft === 1 ? "try" : "tries"} left before a 5-minute pause.`;
    case "locked": {
      const minutes = Math.max(1, Math.ceil(error.seconds / 60));
      return `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} and try again.`;
    }
    case "google_email_in_use":
      return "An account already uses this Google email. Sign in with your username and password.";
    case "google_failed":
      return "Google sign-in didn't work. Please try again.";
    case "offline":
      return "Can't reach Spendship. Check your connection and try again.";
  }
}

function initialError(search: URLSearchParams): SignInError | null {
  const code = search.get("error");
  return code === "google_email_in_use" || code === "google_failed" ? { kind: code } : null;
}

export function SignIn() {
  const { setUser } = useAuth();
  const { search } = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<SignInError | null>(() => initialError(search));
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/api/auth/signin", { method: "POST", body: { username, password } });
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError({ kind: "invalid", triesLeft: Number(err.data?.triesLeft ?? 0) });
      } else if (err instanceof ApiError && err.status === 429) {
        setError({ kind: "locked", seconds: Number(err.data?.retryAfterSeconds ?? 300) });
      } else {
        setError({ kind: "offline" });
      }
      setPasswordTouched(false);
    } finally {
      setBusy(false);
    }
  }

  const passwordInvalid = error?.kind === "invalid" && !passwordTouched;

  return (
    <form className="screen" onSubmit={submit} noValidate>
      <Logo />
      <h1 className="title">Sign in</h1>
      {error ? <Alert>{messageFor(error)}</Alert> : null}
      <Field
        id="si-user"
        label="Username"
        icon="user"
        autoComplete="username"
        autoCapitalize="none"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        help="Use your existing username."
        required
      />
      <PasswordField
        id="si-pass"
        label="Password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          setPasswordTouched(true);
        }}
        error={passwordInvalid ? "Check the password and try again." : null}
        required
      />
      <button className="btn primary" type="submit" disabled={busy || error?.kind === "locked"}>
        Sign in
      </button>
      <div className="divider">or</div>
      <GoogleButton />
      <p className="center-text">
        New to Spendship?{" "}
        <Link className="link" href="/signup">
          Create an account
        </Link>
      </p>
    </form>
  );
}

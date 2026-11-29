import { useState, type FormEvent } from "react";
import { api, fieldErrors, type FieldErrors, type User } from "../api";
import { useAuth } from "../auth";
import { Alert, Field, GoogleButton, Icon, PasswordField } from "../components";
import { Link, navigate } from "../router";

export function SignUp() {
  const { setUser } = useAuth();
  const [form, setForm] = useState({ displayName: "", username: "", email: "", password: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm({ ...form, [field]: value });
    if (errors[field]) setErrors({ ...errors, [field]: undefined });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      const res = await api<{ user: User }>("/api/auth/signup", { method: "POST", body: form });
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const passwordTooShort = form.password.length > 0 && form.password.length < 8;

  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 14 }}>
      <div className="topbar">
        <Link className="icon-btn" href="/signin" aria-label="Back to sign in">
          <Icon name="back" />
        </Link>
      </div>
      <h1 className="title" style={{ marginTop: 0 }}>
        Create account
      </h1>
      <p className="lead">Track your own spending and share sheets with friends.</p>
      {failed ? <Alert>Can't reach Spendship. Check your connection and try again.</Alert> : null}
      <Field
        id="su-name"
        label="Display name"
        icon="user"
        autoComplete="name"
        placeholder="How others see you"
        value={form.displayName}
        onChange={(e) => update("displayName", e.target.value)}
        error={errors.displayName}
      />
      <Field
        id="su-user"
        label="Username"
        icon="mail"
        autoComplete="username"
        autoCapitalize="none"
        placeholder="username"
        value={form.username}
        onChange={(e) => update("username", e.target.value)}
        error={errors.username}
        help="Friends invite you to shared sheets by this name."
      />
      <Field
        id="su-email"
        label="Email"
        icon="mail"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={form.email}
        onChange={(e) => update("email", e.target.value)}
        error={errors.email}
        help="Only used to reset your password. Never shown to others."
      />
      <PasswordField
        id="su-pass"
        label="Password"
        autoComplete="new-password"
        value={form.password}
        onChange={(e) => update("password", e.target.value)}
        error={errors.password ?? (passwordTooShort ? "Too short: use at least 8 characters." : null)}
        help="At least 8 characters."
      />
      <button className="btn primary" type="submit" disabled={busy}>
        Create account
      </button>
      <div className="divider">or</div>
      <GoogleButton />
      <p className="center-text">
        Already have an account?{" "}
        <Link className="link" href="/signin">
          Sign in
        </Link>
      </p>
    </form>
  );
}

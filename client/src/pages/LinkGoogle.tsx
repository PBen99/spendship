import { useEffect, useState, type FormEvent } from "react";
import { OFFLINE, api, ApiError, lockedText, type User } from "../api";
import { useAuth } from "../auth";
import { Alert, Icon, PasswordField, initials } from "../components";
import { Link, navigate } from "../router";

type Pending = { name: string; email: string; link?: { username: string } };

/** "Liên kết Google" (spec 014): a Google sign-in whose email belongs to a password account. */
export function LinkGoogle() {
  const { setUser } = useAuth();
  const [pending, setPending] = useState<Pending | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Pending>("/api/auth/google/pending")
      .then((p) => (p.link ? setPending(p) : navigate("/signin?error=google_email_in_use", { replace: true })))
      .catch(() => navigate("/signin?error=google_failed", { replace: true }));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/api/auth/google/link", { method: "POST", body: { password } });
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError(`Mật khẩu không đúng. Còn ${Number(err.data?.triesLeft ?? 0)} lần thử.`);
      } else if (err instanceof ApiError && err.status === 429) {
        setError(lockedText(Number(err.data?.retryAfterSeconds ?? 300)));
        setLocked(true);
      } else if (err instanceof ApiError && err.status === 409) {
        navigate("/signin?error=google_email_in_use", { replace: true });
      } else if (err instanceof ApiError && err.status === 404) {
        navigate("/signin?error=google_failed", { replace: true });
      } else {
        setError(OFFLINE);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!pending?.link) return <div className="screen center">Đang tải…</div>;

  return (
    <form className="screen" onSubmit={submit} noValidate>
      <div className="topbar">
        <Link className="icon-btn" href="/signin" aria-label="Quay lại đăng nhập">
          <Icon name="chevronLeft" />
        </Link>
      </div>
      <h1 className="title" style={{ marginTop: 0 }}>
        Liên kết Google
      </h1>
      <p className="lead">Đã có tài khoản dùng email này. Nhập mật khẩu của tài khoản đó để liên kết Google.</p>
      {error ? <Alert>{error}</Alert> : null}
      <div className="card">
        <div className="avatar" aria-hidden="true">
          {initials(pending.name)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{pending.name}</div>
          <div className="help">{pending.email} · từ Google</div>
        </div>
      </div>
      <p className="help">Tài khoản @{pending.link.username}</p>
      <input type="hidden" name="username" autoComplete="username" value={pending.link.username} />
      <PasswordField
        id="lg-pass"
        label="Mật khẩu"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      <div className="push-bottom">
        <button className="btn primary" type="submit" disabled={busy || locked || !password}>
          Liên kết và đăng nhập
        </button>
        <Link className="btn ghost" href="/signin">
          Dùng tài khoản khác
        </Link>
      </div>
    </form>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, fieldErrors, type User } from "../api";
import { useAuth } from "../auth";
import { Field, Icon } from "../components";
import { Link, navigate } from "../router";

type Pending = { name: string; email: string };
type Check = { state: "idle" | "checking" } | { state: "ok" } | { state: "bad"; reason: string };

/** A starting username from the email's local part, cleaned up to the allowed characters. */
function suggestFrom(email: string): string {
  const base = email.split("@")[0].toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 26);
  return base.length >= 3 ? base : `${base}user`;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function GoogleUsername() {
  const { setUser } = useAuth();
  const [pending, setPending] = useState<Pending | null>(null);
  const [username, setUsername] = useState("");
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Pending>("/api/auth/google/pending")
      .then((p) => {
        setPending(p);
        setUsername(suggestFrom(p.email));
      })
      .catch(() => navigate("/signin?error=google_failed", { replace: true }));
  }, []);

  // Live availability check, slightly delayed while typing.
  useEffect(() => {
    if (!username) return setCheck({ state: "idle" });
    setCheck({ state: "checking" });
    const timer = setTimeout(async () => {
      const res = await api<{ available: boolean; reason?: string }>(
        `/api/auth/username-available?u=${encodeURIComponent(username)}`,
      ).catch(() => null);
      if (!res) return setCheck({ state: "idle" });
      setCheck(res.available ? { state: "ok" } : { state: "bad", reason: res.reason ?? "Not available." });
    }, 300);
    return () => clearTimeout(timer);
  }, [username]);

  // When the name is taken, offer a few free alternatives.
  useEffect(() => {
    if (check.state !== "bad" || !pending) return setSuggestions([]);
    const base = suggestFrom(pending.email).slice(0, 24);
    const candidates = [`${base}2`, `${base}_${new Date().getFullYear() % 100}`, `${base}.${Math.floor(Math.random() * 90 + 10)}`];
    Promise.all(
      candidates.map((c) =>
        api<{ available: boolean }>(`/api/auth/username-available?u=${encodeURIComponent(c)}`)
          .then((r) => (r.available ? c : null))
          .catch(() => null),
      ),
    ).then((list) => setSuggestions(list.filter((c): c is string => c !== null)));
  }, [check.state, pending]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/api/auth/google/complete", { method: "POST", body: { username } });
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields?.username) setCheck({ state: "bad", reason: fields.username });
      else if (err instanceof ApiError && err.data?.error === "google_email_in_use") {
        navigate("/signin?error=google_email_in_use", { replace: true });
      } else navigate("/signin?error=google_failed", { replace: true });
    } finally {
      setBusy(false);
    }
  }

  if (!pending) return <div className="screen center">Loading…</div>;

  const shown = username.trim().toLowerCase();
  return (
    <form className="screen" onSubmit={submit} noValidate>
      <div className="topbar">
        <Link className="icon-btn" href="/signup" aria-label="Back">
          <Icon name="back" />
        </Link>
      </div>
      <h1 className="title" style={{ marginTop: 0 }}>
        Almost done
      </h1>
      <p className="lead">
        You signed in with Google. Pick a username so friends can find you and invite you to their sheets.
      </p>
      <div className="card">
        <div className="avatar" aria-hidden="true">
          {initials(pending.name)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{pending.name}</div>
          <div className="help">{pending.email} · from Google</div>
        </div>
        <span style={{ color: "var(--positive)" }}>
          <Icon name="check" />
        </span>
      </div>
      <Field
        id="gu-user"
        label="Username"
        icon="user"
        prefix="@"
        autoComplete="username"
        autoCapitalize="none"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        error={check.state === "bad" ? check.reason : null}
        okMessage={check.state === "ok" ? `@${shown} is available.` : null}
        help="Letters, numbers, dots and underscores. You can't change it later."
      />
      {suggestions.length ? (
        <div className="field">
          <span className="help" id="gu-sugg">
            Available
          </span>
          <div className="chips" role="group" aria-labelledby="gu-sugg">
            {suggestions.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => setUsername(s)}>
                @{s}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="push-bottom">
        <button className="btn primary" type="submit" disabled={busy || check.state !== "ok"}>
          Continue
        </button>
        <Link className="btn ghost" href="/signin">
          Use a different account
        </Link>
      </div>
    </form>
  );
}

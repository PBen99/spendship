import { useState } from "react";
import { useAuth } from "../auth";
import { Icon } from "../components";
import { navigate } from "../router";

// Empty placeholder until sheets arrive in spec 002. Sign out lives here until Settings exists.
export function Home() {
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  async function handleSignOut() {
    setBusy(true);
    try {
      await signOut();
      navigate("/signin", { replace: true });
    } finally {
      setBusy(false);
    }
  }

  const initials = user.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  return (
    <main className="screen">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div className="avatar" aria-hidden="true" style={{ width: 40, height: 40, fontSize: ".85rem" }}>
          {initials}
        </div>
        <div style={{ flex: 1 }}>
          <div className="help">Welcome</div>
          <h1 style={{ margin: 0, fontSize: "1rem", fontWeight: 600 }}>{user.displayName}</h1>
        </div>
      </div>
      <section className="empty" aria-labelledby="home-empty">
        <span
          style={{
            width: 64,
            height: 64,
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            background: "var(--primary-soft)",
            color: "var(--primary-text)",
          }}
        >
          <Icon name="sheets" size={30} />
        </span>
        <h2 id="home-empty">No sheets yet</h2>
        <p>Your sheets will appear here.</p>
      </section>
      <p className="center-text">
        Signed in as <b style={{ color: "var(--text)" }}>@{user.username}</b>
      </p>
      <div className="push-bottom">
        <button className="btn secondary" type="button" onClick={handleSignOut} disabled={busy}>
          <Icon name="logout" />
          Sign out
        </button>
      </div>
    </main>
  );
}

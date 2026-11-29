import { useEffect, useRef, useState } from "react";
import { localToday, monthName, monthOf, prevMonth } from "@shared/dates";
import { formatMoney, headlineCurrency, otherCurrencies, otherCurrenciesLine, percentChange } from "@shared/money";
import type { Sheet, Summary } from "@shared/types";
import { useApi } from "../api";
import { useAuth } from "../auth";
import { BottomNav, Icon, MonthCard, SheetRow } from "../components";
import { Link, navigate } from "../router";

function AvatarMenu({ initials, onSignOut, busy }: { initials: string; onSignOut(): void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={ref}>
      <button
        type="button"
        className="avatar avatar-btn"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {initials}
      </button>
      {open ? (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" onClick={onSignOut} disabled={busy}>
            <Icon name="logout" />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function Home() {
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const month = monthOf(localToday());
  const summary = useApi<Summary>(`/api/summary?month=${month}`);
  const sheetsRes = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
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

  const error = summary.error || sheetsRes.error;
  const ready = summary.data && sheetsRes.data;
  const sheets = sheetsRes.data?.sheets ?? [];
  const hasSheets = sheets.length > 0;
  const prev = prevMonth(month);

  let card = null;
  if (ready && summary.data) {
    const { month: cur, previous } = summary.data;
    if (!hasSheets) {
      card = (
        <MonthCard
          label="This month"
          title={`Spent in ${monthName(month)}`}
          headline="VND 0"
          sub="Your monthly total shows here once you add an expense."
        />
      );
    } else {
      const h = headlineCurrency(cur.counts);
      const shown = h ?? sheets[0]!.currency;
      const sub = h ? otherCurrenciesLine(otherCurrencies(cur.totals, h)) : "";
      const readyCount = Object.values(cur.counts).reduce((a, n) => a + (n ?? 0), 0);
      card = (
        <MonthCard
          label="This month"
          title={`Spent in ${monthName(month)}`}
          headline={formatMoney(cur.totals[shown] ?? 0, shown)}
          sub={sub}
          stats={[
            { label: "Ready expenses", value: String(readyCount) },
            { label: `vs. ${monthName(prev)}`, value: percentChange(cur.totals[shown] ?? 0, previous.totals[shown] ?? 0) },
          ]}
        />
      );
    }
  }

  const addHref = hasSheets ? `/sheets/${sheets[0]!.id}/expenses/new` : "/sheets/new";

  return (
    <main className="screen with-nav">
      <div className="home-head">
        <AvatarMenu initials={initials} onSignOut={handleSignOut} busy={busy} />
        <div className="who">
          <div className="help">{ready && !hasSheets ? "Welcome" : "Welcome back"}</div>
          <b>{user.displayName}</b>
        </div>
      </div>
      {error ? (
        <div className="empty">
          <p>Can't load your summary.</p>
          <button
            className="btn secondary"
            type="button"
            onClick={() => {
              summary.reload();
              sheetsRes.reload();
            }}
            style={{ width: "auto", padding: "0 24px" }}
          >
            Try again
          </button>
        </div>
      ) : !ready ? (
        <p className="center-text">Loading…</p>
      ) : (
        <>
          {card}
          {hasSheets ? (
            <>
              <div className="quick-actions">
                <Link href={addHref}>
                  <span>
                    <Icon name="plus" />
                  </span>
                  Add expense
                </Link>
                <Link href="/sheets/new">
                  <span>
                    <Icon name="sheets" />
                  </span>
                  New sheet
                </Link>
              </div>
              <div className="section-head">
                <h2>Your sheets</h2>
                <Link className="link" href="/sheets">
                  See all
                </Link>
              </div>
              <ul className="sheet-list home-sheets">
                {sheets.slice(0, 3).map((s) => (
                  <li key={s.id}>
                    <SheetRow sheet={s} />
                  </li>
                ))}
              </ul>
            </>
          ) : (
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
              <p>A sheet holds your expenses. Start a private one for yourself.</p>
              <Link className="btn primary" href="/sheets/new" style={{ marginTop: 8 }}>
                <Icon name="plus" />
                Create a sheet
              </Link>
            </section>
          )}
        </>
      )}
      <BottomNav current="home" />
    </main>
  );
}

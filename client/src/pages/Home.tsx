import { useEffect, useRef, useState } from "react";
import { localToday, monthName, monthOf, prevMonth } from "@shared/dates";
import { formatMoney, percentChange } from "@shared/money";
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
        aria-label="Menu tài khoản"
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
            Đăng xuất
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
          label="Tháng này"
          title={`Chi tiêu ${monthName(month)}`}
          headline={formatMoney(0)}
          sub="Tổng chi tiêu tháng sẽ hiện ở đây khi bạn thêm khoản chi."
        />
      );
    } else {
      const total = cur.totals.VND ?? 0;
      card = (
        <MonthCard
          label="Tháng này"
          title={`Chi tiêu ${monthName(month)}`}
          headline={formatMoney(total)}
          stats={[
            { label: "Khoản đã chốt", value: String(cur.counts.VND ?? 0) },
            { label: `So với ${monthName(prev)}`, value: percentChange(total, previous.totals.VND ?? 0) },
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
          <div className="help">{ready && !hasSheets ? "Chào mừng" : "Chào mừng trở lại"}</div>
          <b>{user.displayName}</b>
        </div>
      </div>
      {error ? (
        <div className="empty">
          <p>Không tải được tóm tắt của bạn.</p>
          <button
            className="btn secondary"
            type="button"
            onClick={() => {
              summary.reload();
              sheetsRes.reload();
            }}
            style={{ width: "auto", padding: "0 24px" }}
          >
            Thử lại
          </button>
        </div>
      ) : !ready ? (
        <p className="center-text">Đang tải…</p>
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
                  Thêm khoản chi
                </Link>
                <Link href="/sheets/new">
                  <span>
                    <Icon name="sheets" />
                  </span>
                  Sổ mới
                </Link>
                <Link href="/stats">
                  <span>
                    <Icon name="stats" />
                  </span>
                  Thống kê
                </Link>
              </div>
              <div className="section-head">
                <h2>Sổ của bạn</h2>
                <Link className="link" href="/sheets">
                  Xem tất cả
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
              <h2 id="home-empty">Chưa có sổ nào</h2>
              <p>Sổ dùng để ghi các khoản chi. Hãy tạo một sổ riêng cho bạn.</p>
              <Link className="btn primary" href="/sheets/new" style={{ marginTop: 8 }}>
                <Icon name="plus" />
                Tạo sổ
              </Link>
            </section>
          )}
        </>
      )}
      <BottomNav current="home" />
    </main>
  );
}

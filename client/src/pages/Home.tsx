import { useState } from "react";
import { localToday, monthName, monthOf, prevMonth } from "@shared/dates";
import { formatMoney, percentChange } from "@shared/money";
import type { Sheet, Summary } from "@shared/types";
import { useApi } from "../api";
import { useAuth } from "../auth";
import { BottomNav, Icon, LoadFailed, Loading, MonthCard, SheetRow, initials, useDismiss } from "../components";
import { Link, navigate } from "../router";

function AvatarMenu({ initials, onSignOut, busy }: { initials: string; onSignOut(): void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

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
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              navigate("/payment-info");
            }}
          >
            <Icon name="check" />
            Thông tin thanh toán
          </button>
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

  const error = summary.error || sheetsRes.error;
  const ready = sheetsRes.data && summary.data;
  const sheets = sheetsRes.data?.sheets ?? [];
  const hasSheets = sheets.length > 0;
  const total = hasSheets ? (ready?.month.totals.VND ?? 0) : 0;

  const addHref = hasSheets ? `/sheets/${sheets[0]!.id}/expenses/new` : "/sheets/new";
  const unsettled = sheets.filter((s) => !s.settled);
  const settleHref = unsettled.length === 1 ? `/sheets/${encodeURIComponent(unsettled[0]!.id)}/settle` : "/settle";

  return (
    <main className="screen with-nav">
      <div className="home-head">
        <AvatarMenu initials={initials(user.displayName)} onSignOut={handleSignOut} busy={busy} />
        <div className="who">
          <div className="help">{ready && !hasSheets ? "Chào mừng" : "Chào mừng trở lại"}</div>
          <b>{user.displayName}</b>
        </div>
      </div>
      {error ? (
        <LoadFailed
          error={error}
          text="Không tải được tóm tắt của bạn."
          onRetry={() => {
            summary.reload();
            sheetsRes.reload();
          }}
        />
      ) : !ready ? (
        <Loading />
      ) : (
        <>
          <MonthCard
            label="Tháng này"
            title={`Chi tiêu ${monthName(month)}`}
            headline={formatMoney(total)}
            sub={hasSheets ? undefined : "Tổng chi tiêu tháng sẽ hiện ở đây khi bạn thêm khoản chi."}
            stats={
              hasSheets
                ? [
                    { label: "Khoản đã chốt", value: String(ready.month.counts.VND ?? 0) },
                    { label: `So với ${monthName(prevMonth(month))}`, value: percentChange(total, ready.previous.totals.VND ?? 0) },
                  ]
                : undefined
            }
          />
          {hasSheets ? (
            <>
              <div className={`quick-actions${unsettled.length > 0 ? " four" : ""}`}>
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
                {unsettled.length > 0 ? (
                  <Link href={settleHref}>
                    <span>
                      <Icon name="check" />
                    </span>
                    Thanh toán
                  </Link>
                ) : null}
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

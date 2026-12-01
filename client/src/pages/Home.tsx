import { localToday, monthName, monthOf, prevMonth } from "@shared/dates";
import { formatMoney, percentChange } from "@shared/money";
import type { Sheet, Summary } from "@shared/types";
import { useApi } from "../api";
import { useAuth } from "../auth";
import { BottomNav, Icon, LoadFailed, Loading, MonthCard, SheetRow, initials } from "../components";
import { Link } from "../router";

export function Home() {
  const { user } = useAuth();
  const month = monthOf(localToday());
  const summary = useApi<Summary>(`/api/summary?month=${month}`);
  const sheetsRes = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  if (!user) return null;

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
        <Link className="avatar avatar-btn" href="/settings" aria-label="Cài đặt">
          {initials(user.displayName)}
        </Link>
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

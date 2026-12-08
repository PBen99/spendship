import { localToday, monthName, monthOf, prevMonth } from "@shared/dates";
import { NoticeBell } from "./Notifications";
import { formatMoney, percentChange } from "@shared/money";
import type { Sheet, Summary } from "@shared/types";
import { useApi } from "../api";
import { useAuth } from "../auth";
import { useState, type FormEvent } from "react";
import { Avatar, BottomNav, Dialog, DialogClose, Field, Icon, LoadFailed, Loading, MonthCard, SheetRow } from "../components";
import { joinPath } from "../join";
import { Link, navigate } from "../router";
import { usePending } from "../sync";

/** "Nhập mã mời" (spec 009): opens the claim page of an invite code (or invite link) from a chat. */
function PasteInvite({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  function open(e: FormEvent) {
    e.preventDefault();
    const path = joinPath(text);
    if (path) navigate(path);
    else setError("Đây không phải mã mời Spendship.");
  }
  return (
    <Dialog title="Nhập mã mời" onClose={onClose}>
      <form onSubmit={open} noValidate>
        <Field
          id="invite-code"
          label="Mã mời"
          icon="mail"
          autoComplete="off"
          autoCapitalize="none"
          value={text}
          error={error}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
        />
        <div className="dialog-actions">
          <DialogClose className="btn secondary">Hủy</DialogClose>
          <button className="btn primary" type="submit">
            Mở
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Home() {
  const { user } = useAuth();
  const month = monthOf(localToday());
  const summary = useApi<Summary>(`/api/summary?month=${month}`);
  const [pasting, setPasting] = useState(false);
  const sheetsRes = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  const waiting = usePending().length;
  if (!user) return null;

  const error = summary.error || sheetsRes.error;
  const ready = sheetsRes.data && summary.data;
  const sheets = sheetsRes.data?.sheets ?? [];
  const hasSheets = sheets.length > 0;
  const total = hasSheets ? (ready?.month.totals.VND ?? 0) : 0;

  const unsettled = sheets.filter((s) => !s.settled);
  const settleHref = unsettled.length === 1 ? `/sheets/${encodeURIComponent(unsettled[0]!.id)}/settle` : "/settle";

  return (
    <main className="screen with-nav">
      <div className="home-head">
        <Link className="avatar-btn" href="/settings" aria-label="Cài đặt">
          <Avatar name={user.displayName} url={user.avatarUrl} />
        </Link>
        <div className="who">
          <div className="help">{ready && !hasSheets ? "Chào mừng" : "Chào mừng trở lại"}</div>
          <b>{user.displayName}</b>
        </div>
        <NoticeBell />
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
            pill={hasSheets ? { text: waiting > 0 ? "Chờ đồng bộ" : "Đã đồng bộ", waiting: waiting > 0 } : undefined}
            stats={
              hasSheets
                ? [
                    { label: "Khoản đã chốt", value: String(ready.month.counts.VND ?? 0) },
                    ...(waiting > 0 ? [{ label: "Chờ đồng bộ", value: String(waiting) }] : []),
                    { label: `So với ${monthName(prevMonth(month))}`, value: percentChange(total, ready.previous.totals.VND ?? 0) },
                  ]
                : undefined
            }
          />
          {hasSheets ? (
            <>
              <div className={`quick-actions${unsettled.length > 0 ? " four" : ""}`}>
                <Link href="/expenses/new">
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
              <button className="btn outline" type="button" onClick={() => setPasting(true)}>
                <Icon name="mail" />
                Tôi có lời mời
              </button>
            </section>
          )}
        </>
      )}
      {pasting ? <PasteInvite onClose={() => setPasting(false)} /> : null}
      <BottomNav current="home" />
    </main>
  );
}

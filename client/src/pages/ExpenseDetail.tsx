import { useState } from "react";
import { eventTime, longDate, monthName, monthOf } from "@shared/dates";
import { CATEGORY_LABELS, historyText, missingForReady, type Status } from "@shared/expense";
import { formatMoney } from "@shared/money";
import type { ExpenseDetail as ExpenseDetailData } from "@shared/types";
import { ApiError, api, failureText, fieldErrors, useApi } from "../api";
import { CategoryIcon } from "../categoryIcons";
import { Alert, Icon, LoadError, NotFound, useSessionGuard } from "../components";
import { Link, navigate } from "../router";

const STATUS_LABEL: Record<Status, string> = { draft: "Nháp", ready: "Đã chốt", void: "Đã hủy" };

type Action = { label: string; to: Status };

const ACTIONS: Record<Status, { secondary: Action; primary: Action }> = {
  draft: { secondary: { label: "Hủy khoản chi", to: "void" }, primary: { label: "Chốt khoản chi", to: "ready" } },
  ready: { secondary: { label: "Hủy khoản chi", to: "void" }, primary: { label: "Chuyển về nháp", to: "draft" } },
  void: { secondary: { label: "Chuyển về nháp", to: "draft" }, primary: { label: "Khôi phục và chốt", to: "ready" } },
};

function banner(e: ExpenseDetailData): string {
  if (e.status === "draft") return "Nháp: chưa tính vào tổng và thống kê cho đến khi bạn chốt.";
  if (e.status === "ready") return `Đã chốt: được tính vào tổng ${monthName(monthOf(e.spentOn))} và thống kê.`;
  return "Đã hủy: được giữ lại để đối chiếu, không bao giờ được tính. Khôi phục để dùng lại.";
}

export function ExpenseDetail({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { data, error, reload } = useApi<{ expense: ExpenseDetailData }>(`/api/expenses/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const guard = useSessionGuard();

  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <main className="screen center">Đang tải…</main>;

  const e = data.expense;
  const muted = e.status === "void";
  const { secondary, primary } = ACTIONS[e.status];

  async function run(action: Action) {
    if (action.to === "ready" && missingForReady(e).length > 0) {
      navigate(`/expenses/${encodeURIComponent(id)}/edit?ready=1`);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await api(`/api/expenses/${encodeURIComponent(id)}/status`, { method: "POST", body: { to: action.to } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setMessage("Khoản chi đã thay đổi. Đang hiện bản mới nhất.");
      else if (guard(err)) return;
      else {
        const fields = fieldErrors(err);
        setMessage(fields ? Object.values(fields).join(" ") : failureText(err));
      }
    }
    setBusy(false);
    reload();
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={`/sheets/${encodeURIComponent(e.sheetId)}?month=${monthOf(e.spentOn)}`} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Khoản chi</h1>
        {muted ? (
          <span />
        ) : (
          <Link className="icon-btn" href={`/expenses/${encodeURIComponent(id)}/edit`} aria-label="Sửa khoản chi">
            <Icon name="edit" />
          </Link>
        )}
      </div>
      <div className="detail-head">
        <span className="detail-icon">{e.category ? <CategoryIcon category={e.category} size={26} /> : <Icon name="note" size={26} />}</span>
        <div className={`detail-item${muted ? " void" : ""}`}>{e.item ?? "Không tên"}</div>
        <div className={`detail-amount${muted ? " void" : ""}`}>{e.amount === null ? "—" : formatMoney(e.amount)}</div>
        <span className={`badge ${e.status}`}>{STATUS_LABEL[e.status]}</span>
      </div>
      {message ? <Alert>{message}</Alert> : null}
      <div className={`banner ${e.status}`} role="status">
        <Icon name="alert" />
        {banner(e)}
      </div>
      <div className="detail-card">
        <div className="detail-row">
          <span>Danh mục</span>
          <span>{e.category ? CATEGORY_LABELS[e.category] : "—"}</span>
        </div>
        <div className="detail-row">
          <span>Ngày</span>
          <span>{longDate(e.spentOn)}</span>
        </div>
        <div className="detail-row">
          <span>Sổ</span>
          <span>{e.sheetName}</span>
        </div>
        <div className="detail-row">
          <span>Người tạo</span>
          <span>Bạn</span>
        </div>
        <div className="detail-row">
          <span>Ghi chú</span>
          <span className={e.note ? undefined : "muted"}>{e.note || "—"}</span>
        </div>
      </div>
      <h2 className="section-title">Lịch sử</h2>
      <ul className="history">
        {e.history.map((h, i) => (
          <li key={i}>
            <span>{historyText(h.kind, h.detail)}</span>
            <span>{eventTime(h.at)}</span>
          </li>
        ))}
      </ul>
      <div className="form-actions" style={{ marginTop: "auto" }}>
        <button
          className={`btn secondary${secondary.to === "void" ? " danger" : ""}`}
          type="button"
          disabled={busy}
          onClick={() => run(secondary)}
        >
          {secondary.label}
        </button>
        <button className="btn primary" type="button" disabled={busy} onClick={() => run(primary)}>
          {primary.label}
        </button>
      </div>
    </main>
  );
}

import { useState } from "react";
import { eventTime, longDate, monthName, monthOf } from "@shared/dates";
import { CATEGORY_LABELS, historyText, missingForReady, type Status } from "@shared/expense";
import { formatMoney } from "@shared/money";
import type { ExpenseDetail as ExpenseDetailData } from "@shared/types";
import { ApiError, api, failureText, fieldErrors, useApi } from "../api";
import { CategoryIcon } from "../categoryIcons";
import { Alert, ConfirmDialog, Icon, RecurringMark, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { Link, navigate } from "../router";
import { isChange, usePending } from "../sync";

const STATUS_LABEL: Record<Status, string> = { draft: "Nháp", ready: "Đã chốt", void: "Đã hủy" };

type Action = { label: string; to: Status | "delete" };

const ACTIONS: Record<Status, { secondary: Action; primary: Action }> = {
  draft: { secondary: { label: "Hủy khoản chi", to: "void" }, primary: { label: "Chốt khoản chi", to: "ready" } },
  ready: { secondary: { label: "Hủy khoản chi", to: "void" }, primary: { label: "Chuyển về nháp", to: "draft" } },
  void: { secondary: { label: "Xóa vĩnh viễn", to: "delete" }, primary: { label: "Chuyển về nháp", to: "draft" } },
};

function banner(e: ExpenseDetailData): string {
  if (e.status === "draft") return "Nháp: chưa tính vào tổng và thống kê cho đến khi bạn chốt.";
  if (e.status === "ready") return `Đã chốt: được tính vào tổng ${monthName(monthOf(e.spentOn))} và thống kê.`;
  return "Đã hủy: không được tính. Chuyển về nháp để dùng lại, hoặc xóa vĩnh viễn.";
}

export function ExpenseDetail({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { data, error, reload } = useApi<{ expense: ExpenseDetailData }>(`/api/expenses/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const guard = useSessionGuard();
  // Spec 011: a change to this expense still on the device.
  const change = usePending().find((p) => p.id === id && isChange(p));

  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;

  const e = data.expense;
  const muted = e.status === "void";
  const { secondary, primary } = ACTIONS[e.status];
  // Viewers only look; only the creator may turn an expense back into a draft (spec 009).
  const canEdit = e.role !== "viewer";
  const showPrimary = primary.to !== "draft" || e.createdBy.isMe;
  const shown = e.split.shares.filter((s) => s.amount > 0);
  const sharedSplit = e.sheetMembers > 1 || e.split.shares.some((s) => !s.isMe);
  // Who made each change is told only once someone else is involved.
  const someoneElse = !e.createdBy.isMe || e.history.some((h) => !h.by.isMe);
  const who = (w: { name: string; isMe: boolean }) => (w.isMe ? "Bạn" : w.name);
  const leftover = e.amount !== null && !e.balanced ? e.amount - e.split.shares.reduce((n, s) => n + s.amount, 0) : 0;
  const backHref = `/sheets/${encodeURIComponent(e.sheetId)}?month=${monthOf(e.spentOn)}`;

  function fail(err: unknown) {
    if (err instanceof ApiError && err.status === 409) setMessage("Khoản chi đã thay đổi. Đang hiện bản mới nhất.");
    else if (guard(err)) return false;
    else {
      const fields = fieldErrors(err);
      setMessage(fields ? Object.values(fields).join(" ") : failureText(err));
    }
    return true;
  }

  /** Runs one change, then reloads the latest version; on failure shows why (or leaves on 401). `change` returns true when it left the page. */
  async function act(change: () => Promise<boolean | void>, onError?: () => void) {
    setBusy(true);
    setMessage(null);
    try {
      if (await change()) return;
    } catch (err) {
      onError?.();
      if (!fail(err)) return;
    }
    setBusy(false);
    reload();
  }

  function remove() {
    return act(
      async () => {
        await api(`/api/expenses/${encodeURIComponent(id)}`, { method: "DELETE" });
        navigate(backHref, { replace: true });
        return true;
      },
      () => setConfirming(false),
    );
  }

  async function run(action: Action) {
    if (action.to === "delete") {
      setConfirming(true);
      return;
    }
    if (action.to === "ready" && missingForReady(e).length > 0) {
      navigate(`/expenses/${encodeURIComponent(id)}/edit?ready=1`);
      return;
    }
    if (action.to === "ready" && !e.balanced) {
      navigate(`/expenses/${encodeURIComponent(id)}/edit?ready=1&split=1`);
      return;
    }
    await act(async () => {
      await api(`/api/expenses/${encodeURIComponent(id)}/status`, { method: "POST", body: { to: action.to } });
    });
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={backHref} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Khoản chi</h1>
        {muted || !canEdit ? (
          <span />
        ) : (
          <Link className="icon-btn" href={`/expenses/${encodeURIComponent(id)}/edit`} aria-label="Sửa khoản chi">
            <Icon name="edit" />
          </Link>
        )}
      </div>
      <div className="detail-head">
        <span className="detail-icon">{e.category ? <CategoryIcon category={e.category} size={26} /> : <Icon name="note" size={26} />}</span>
        <div className={`detail-item${muted ? " void" : ""}`}>
          {e.item ?? "Không tên"}
          {e.recurring ? (
            <RecurringMark size={16} />
          ) : null}
        </div>
        <div className={`detail-amount${muted ? " void" : ""}`}>{e.amount === null ? "—" : formatMoney(e.amount)}</div>
        <span className={`badge ${e.status}`}>{STATUS_LABEL[e.status]}</span>
      </div>
      {message ? <Alert>{message}</Alert> : null}
      {change ? (
        <div className={`banner ${change.error ? "refused" : "pending"}`} role="status">
          <Icon name="sync" />
          <span>
            {change.conflict
              ? "Khoản chi này có hai phiên bản."
              : change.error
                ? "Thay đổi của bạn cho khoản chi này không đồng bộ được."
                : "Bạn có thay đổi chưa đồng bộ cho khoản chi này."}{" "}
            <Link href={`/expenses/${encodeURIComponent(id)}/${change.conflict ? "conflict" : "edit"}`}>
              {change.conflict ? "Xử lý xung đột" : "Xem thay đổi"}
            </Link>
          </span>
        </div>
      ) : null}
      <div className={`banner ${e.status}`} role="status">
        <Icon name="alert" />
        {banner(e)}
      </div>
      <div className="detail-card">
        <div className="detail-row">
          <span>Danh mục</span>
          <span>{e.category ? CATEGORY_LABELS[e.category] : "—"}</span>
        </div>
        {e.sheetMembers > 1 || (e.payer && !e.payer.isMe) ? (
          <div className="detail-row">
            <span>Người trả</span>
            <span>{e.payer ? who(e.payer) : "—"}</span>
          </div>
        ) : null}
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
          <span>{who(e.createdBy)}</span>
        </div>
        <div className="detail-row">
          <span>Ghi chú</span>
          <span className={e.note ? undefined : "muted"}>{e.note || "—"}</span>
        </div>
      </div>
      {sharedSplit ? (
        <>
          <h2 className="section-title">Cách chia</h2>
          <div className="detail-card">
            <p className="split-detail-head">
              {e.split.method === "equal" ? "Chia đều" : "Chia theo mục"} · {shown.length} người
            </p>
            {shown.map((s) => (
              <div className="detail-row" key={s.participantId}>
                <span>{who(s)}</span>
                <span>{formatMoney(s.amount)}</span>
              </div>
            ))}
            {leftover > 0 ? <p className="split-detail-note">{formatMoney(leftover)} chưa được chia.</p> : null}
          </div>
        </>
      ) : null}
      <h2 className="section-title">Lịch sử</h2>
      <ul className="history">
        {e.history.map((h, i) => (
          <li key={i}>
            <span>
              {historyText(h.kind, h.detail)}
              {someoneElse ? ` · ${who(h.by)}` : ""}
            </span>
            <span>{eventTime(h.at)}</span>
          </li>
        ))}
      </ul>
      {canEdit ? (
        <div className="form-actions" style={{ marginTop: "auto" }}>
          <button
            className="btn secondary danger"
            type="button"
            disabled={busy}
            onClick={() => run(secondary)}
          >
            {secondary.label}
          </button>
          {showPrimary ? (
            <button className="btn primary" type="button" disabled={busy} onClick={() => run(primary)}>
              {primary.label}
            </button>
          ) : null}
        </div>
      ) : null}
      {confirming ? (
        <ConfirmDialog
          title="Xóa vĩnh viễn khoản chi này?"
          text="Khoản chi và lịch sử của nó sẽ bị xóa và không thể khôi phục."
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(false)}
        />
      ) : null}
    </main>
  );
}

import { useState } from "react";
import { eventTime, longDate, monthName, monthOf } from "@shared/dates";
import { CATEGORY_LABELS, historyText, missingForReady, type Status } from "@shared/expense";
import { formatMoney } from "@shared/money";
import type { ExpenseDetail as ExpenseDetailData } from "@shared/types";
import { ApiError, api, fieldErrors, useApi } from "../api";
import { CategoryIcon } from "../categoryIcons";
import { Alert, Icon, NotFound } from "../components";
import { Link, navigate } from "../router";

const OFFLINE = "Can't reach Spendship. Check your connection and try again.";
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", ready: "Ready", void: "Void" };

type Action = { label: string; to: Status };

const ACTIONS: Record<Status, { secondary: Action; primary: Action }> = {
  draft: { secondary: { label: "Void", to: "void" }, primary: { label: "Mark as ready", to: "ready" } },
  ready: { secondary: { label: "Void", to: "void" }, primary: { label: "Back to draft", to: "draft" } },
  void: { secondary: { label: "Back to draft", to: "draft" }, primary: { label: "Restore as ready", to: "ready" } },
};

function banner(e: ExpenseDetailData): string {
  if (e.status === "draft") return "Draft: not counted in totals or statistics until you mark it ready.";
  if (e.status === "ready") return `Ready: counted in the ${monthName(monthOf(e.spentOn))} total and statistics.`;
  return "Void: kept for the record, never counted. Restore it to use it again.";
}

export function ExpenseDetail({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { data, error, reload } = useApi<{ expense: ExpenseDetailData }>(`/api/expenses/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (error?.status === 404) return <NotFound />;
  if (error) {
    return (
      <main className="screen center">
        <p className="center-text">{OFFLINE}</p>
        <button className="btn secondary" type="button" onClick={reload} style={{ width: "auto", padding: "0 24px" }}>
          Try again
        </button>
      </main>
    );
  }
  if (!data) return <main className="screen center">Loading…</main>;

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
      if (err instanceof ApiError && err.status === 409) setMessage("This expense changed. Reload and try again.");
      else {
        const fields = fieldErrors(err);
        setMessage(fields ? Object.values(fields).join(" ") : OFFLINE);
      }
    }
    setBusy(false);
    reload();
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={`/sheets/${encodeURIComponent(e.sheetId)}`} aria-label="Back">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Expense</h1>
        {muted ? (
          <span />
        ) : (
          <Link className="icon-btn" href={`/expenses/${encodeURIComponent(id)}/edit`} aria-label="Edit expense">
            <Icon name="edit" />
          </Link>
        )}
      </div>
      <div className="detail-head">
        <span className="detail-icon">{e.category ? <CategoryIcon category={e.category} size={26} /> : <Icon name="note" size={26} />}</span>
        <div className={`detail-item${muted ? " void" : ""}`}>{e.item ?? "Untitled"}</div>
        <div className={`detail-amount${muted ? " void" : ""}`}>{e.amount === null ? "—" : formatMoney(e.amount, e.currency)}</div>
        <span className={`badge ${e.status}`}>{STATUS_LABEL[e.status]}</span>
      </div>
      {message ? <Alert>{message}</Alert> : null}
      <div className={`banner ${e.status}`} role="status">
        <Icon name="alert" />
        {banner(e)}
      </div>
      <div className="detail-card">
        <div className="detail-row">
          <span>Category</span>
          <span>{e.category ? CATEGORY_LABELS[e.category] : "—"}</span>
        </div>
        <div className="detail-row">
          <span>Date</span>
          <span>{longDate(e.spentOn)}</span>
        </div>
        <div className="detail-row">
          <span>Sheet</span>
          <span>{e.sheetName}</span>
        </div>
        <div className="detail-row">
          <span>Created by</span>
          <span>You</span>
        </div>
        <div className="detail-row">
          <span>Notes</span>
          <span className={e.note ? undefined : "muted"}>{e.note || "—"}</span>
        </div>
      </div>
      <h2 className="section-title">History</h2>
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

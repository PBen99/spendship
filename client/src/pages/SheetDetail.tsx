import { useState } from "react";
import { dayLabel, isMonth, localToday, monthName, monthOf, nextMonth, prevMonth } from "@shared/dates";
import { CATEGORY_KEYS, CATEGORY_LABELS, type Category } from "@shared/expense";
import { formatMoney, otherCurrencies, otherCurrenciesLine, sumReady } from "@shared/money";
import type { Expense, Sheet } from "@shared/types";
import { useApi } from "../api";
import { CategoryIcon } from "../categoryIcons";
import { BottomNav, Icon, NotFound } from "../components";
import { Link, navigate, useLocation } from "../router";

function ExpenseRow({ expense: e }: { expense: Expense }) {
  const label = e.category ? CATEGORY_LABELS[e.category] : "";
  const sub = e.status === "draft" ? (label ? `${label} · not counted` : "Not counted") : label;
  const muted = e.status === "void";
  return (
    <Link className="expense-row" href={`/expenses/${e.id}`}>
      <span className="sheet-icon">{e.category ? <CategoryIcon category={e.category} /> : <Icon name="note" />}</span>
      <div>
        <div className={`expense-item${muted ? " void" : ""}`}>
          <span>{e.item ?? "Untitled"}</span>
          {e.status === "draft" ? <span className="badge draft">Draft</span> : null}
          {muted ? <span className="badge void">Void</span> : null}
        </div>
        {sub ? <div className="sheet-sub">{sub}</div> : null}
      </div>
      <div className={`expense-amount${muted ? " void" : ""}`}>
        {e.amount === null ? "—" : formatMoney(e.amount, e.currency)}
      </div>
    </Link>
  );
}

export function SheetDetail({ params }: { params: Record<string, string> }) {
  const id = params.id!;
  const { path, search } = useLocation();
  const asked = search.get("month");
  const month = isMonth(asked) ? asked : monthOf(localToday());
  const today = localToday();

  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}?month=${month}`);
  const expRes = useApi<{ expenses: Expense[] }>(`/api/sheets/${encodeURIComponent(id)}/expenses?month=${month}`);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Category | null>(null);

  function step(to: string) {
    setPicked(null);
    navigate(`${path}?month=${to}`, { replace: true });
  }

  if (sheetRes.error?.status === 404 || expRes.error?.status === 404) return <NotFound />;

  const failed = sheetRes.error || expRes.error;
  const sheet = sheetRes.data?.sheet;
  const all = expRes.data?.expenses;

  const isCurrent = month === monthOf(today);
  const showEmpty = all !== undefined && all.length === 0 && picked === null && query.trim() === "" && isCurrent;

  let body = null;
  if (failed) {
    body = (
      <div className="empty">
        <p>Can't load this sheet.</p>
        <button
          className="btn secondary"
          type="button"
          onClick={() => {
            sheetRes.reload();
            expRes.reload();
          }}
          style={{ width: "auto", padding: "0 24px" }}
        >
          Try again
        </button>
      </div>
    );
  } else if (!sheet || !all) {
    body = <p className="center-text">Loading…</p>;
  } else {
    const present = CATEGORY_KEYS.filter((c) => all.some((e) => e.category === c));
    const category = picked && present.includes(picked) ? picked : null;
    const needle = query.trim().toLowerCase();
    const filtering = category !== null || needle !== "";
    const rows = all
      .filter((e) => category === null || e.category === category)
      .filter(
        (e) => needle === "" || (e.item ?? "").toLowerCase().includes(needle) || (e.note ?? "").toLowerCase().includes(needle),
      )
      .sort((a, b) => (a.spentOn === b.spentOn ? b.createdAt - a.createdAt : a.spentOn < b.spentOn ? 1 : -1));

    const totals = sumReady(rows);
    const total = (
      <section className="total-card" aria-label={`${monthName(month)} total`}>
        <button type="button" className="step-btn" aria-label="Previous month" onClick={() => step(prevMonth(month))}>
          <Icon name="chevronLeft" />
        </button>
        <div className="total-body">
          <div className="total-label">{monthName(month)} total · ready only</div>
          <div className="total-amount">{formatMoney(totals[sheet.currency] ?? 0, sheet.currency)}</div>
          <div className="total-label">{otherCurrenciesLine(otherCurrencies(totals, sheet.currency))}</div>
        </div>
        <button type="button" className="step-btn" aria-label="Next month" onClick={() => step(nextMonth(month))}>
          <Icon name="chevronRight" />
        </button>
      </section>
    );

    const groups: { date: string; items: Expense[] }[] = [];
    for (const e of rows) {
      const last = groups[groups.length - 1];
      if (last && last.date === e.spentOn) last.items.push(e);
      else groups.push({ date: e.spentOn, items: [e] });
    }

    body = (
      <>
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            aria-label="Search item or note"
            placeholder="Search item or note"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {present.length > 0 ? (
          <div className="chips-scroll" role="group" aria-label="Category filter">
            <button type="button" className="chip" aria-pressed={category === null} onClick={() => setPicked(null)}>
              All
            </button>
            {present.map((c) => (
              <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => setPicked(c)}>
                {CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        ) : null}
        {total}
        {all.length === 0 && !filtering && isCurrent ? (
          <section className="empty" aria-labelledby="sheet-empty">
            <span className="empty-icon">
              <Icon name="note" size={32} />
            </span>
            <h2 id="sheet-empty">No expenses yet</h2>
            <p>Add your first expense.</p>
            <Link className="btn primary" href={`/sheets/${encodeURIComponent(id)}/expenses/new`} style={{ width: "auto", padding: "0 24px", marginTop: 10 }}>
              <Icon name="plus" />
              Add first expense
            </Link>
          </section>
        ) : rows.length === 0 ? (
          <p className="center-text">{all.length === 0 && !filtering ? `No expenses in ${monthName(month)}.` : "No expenses match."}</p>
        ) : (
          <ul className="expense-list">
            {groups.flatMap((g) => [
              <li key={`d-${g.date}`} className="day-head">
                {dayLabel(g.date, today)}
              </li>,
              ...g.items.map((e) => (
                <li key={e.id}>
                  <ExpenseRow expense={e} />
                </li>
              )),
            ])}
          </ul>
        )}
      </>
    );
  }

  return (
    <main className={`screen with-nav${showEmpty ? "" : " with-fab"}`}>
      <div className="topbar">
        <Link className="icon-btn" href="/sheets" aria-label="Back">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">{sheet?.name ?? ""}</h1>
        <Link className="icon-btn" href={`/sheets/${encodeURIComponent(id)}/edit`} aria-label="Sheet options">
          <Icon name="more" />
        </Link>
      </div>
      {body}
      {showEmpty ? null : (
        <Link className="fab" href={`/sheets/${encodeURIComponent(id)}/expenses/new`}>
          <Icon name="plus" />
          Add expense
        </Link>
      )}
      <BottomNav current="sheets" />
    </main>
  );
}

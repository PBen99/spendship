import { useState } from "react";
import { localToday, monthName, monthOf } from "@shared/dates";
import { formatMoney, otherCurrencies } from "@shared/money";
import type { Sheet } from "@shared/types";
import { useApi } from "../api";
import { BottomNav, Icon } from "../components";
import { Link } from "../router";

export function SheetList() {
  const month = monthOf(localToday());
  const { data, error, loading, reload } = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  const [query, setQuery] = useState("");

  const needle = query.trim().toLowerCase();
  const sheets = (data?.sheets ?? []).filter((s) => s.name.toLowerCase().includes(needle));

  return (
    <main className="screen with-nav">
      <div className="topbar">
        <span />
        <h1 className="page-title">Sheets</h1>
      </div>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Search sheets"
          placeholder="Search sheets"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error ? (
        <div className="empty">
          <p>Can't load your sheets.</p>
          <button className="btn secondary" type="button" onClick={reload} style={{ width: "auto", padding: "0 24px" }}>
            Try again
          </button>
        </div>
      ) : loading ? (
        <p className="center-text">Loading…</p>
      ) : (
        <>
          <div className="section-head">
            <h2>{sheets.length === 1 ? "1 sheet" : `${sheets.length} sheets`}</h2>
            <span>{monthName(month)}</span>
          </div>
          <ul className="sheet-list">
            {sheets.map((s) => {
              const others = otherCurrencies(s.totals, s.currency);
              return (
                <li key={s.id}>
                  <Link className="sheet-row" href={`/sheets/${s.id}`}>
                    <span className="sheet-icon">
                      <Icon name="user" />
                    </span>
                    <div>
                      <div className="sheet-name">{s.name}</div>
                      <div className="sheet-sub">Private</div>
                    </div>
                    <div className="sheet-amount">
                      {formatMoney(s.totals[s.currency] ?? 0, s.currency)}
                      <small>this month</small>
                      {others.length > 0 ? <small>+ other currencies</small> : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Link className="fab" href="/sheets/new">
        <Icon name="plus" />
        New sheet
      </Link>
      <BottomNav current="sheets" />
    </main>
  );
}

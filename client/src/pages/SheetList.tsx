import { useState } from "react";
import { localToday, monthName, monthOf } from "@shared/dates";
import type { Sheet } from "@shared/types";
import { useApi } from "../api";
import { BottomNav, Icon, SheetRow } from "../components";
import { Link } from "../router";

export function SheetList() {
  const month = monthOf(localToday());
  const { data, error, loading, reload } = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  const [query, setQuery] = useState("");

  const needle = query.trim().toLowerCase();
  const sheets = (data?.sheets ?? []).filter((s) => s.name.toLowerCase().includes(needle));

  return (
    <main className="screen with-nav with-fab">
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
            {sheets.map((s) => (
              <li key={s.id}>
                <SheetRow sheet={s} />
              </li>
            ))}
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

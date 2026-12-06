import { useState } from "react";
import { localToday, monthOf, monthTitle } from "@shared/dates";
import type { Sheet } from "@shared/types";
import { useApi } from "../api";
import { BottomNav, Icon, LoadFailed, Loading, SheetRow } from "../components";
import { Link } from "../router";
import { useOffline } from "../device";
import { usePending } from "../sync";
import { PendingRow } from "./SheetDetail";

export function SheetList() {
  const month = monthOf(localToday());
  const { data, error, loading, reload } = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  const [query, setQuery] = useState("");
  const offline = useOffline();
  const pending = usePending();

  const needle = query.trim().toLowerCase();
  const sheets = (data?.sheets ?? []).filter((s) => s.name.toLowerCase().includes(needle));
  // Refused expenses whose sheet is gone have no sheet to show them in (spec 004).
  const mine = new Set((data?.sheets ?? []).map((s) => s.id));
  const orphans = pending.filter((p) => p.error !== null && !mine.has(p.sheetId));

  return (
    <main className="screen with-nav with-fab">
      <div className="topbar">
        <span />
        <h1 className="page-title">Sổ</h1>
      </div>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Tìm sổ"
          placeholder="Tìm sổ"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error ? (
        <LoadFailed error={error} text="Không tải được danh sách sổ." onRetry={reload} />
      ) : loading ? (
        <Loading />
      ) : (
        <>
          <div className="section-head">
            <h2>{sheets.length === 1 ? "1 sổ" : `${sheets.length} sổ`}</h2>
            <span>{monthTitle(month)}</span>
          </div>
          <ul className="sheet-list">
            {sheets.map((s) => (
              <li key={s.id}>
                <SheetRow sheet={s} />
              </li>
            ))}
          </ul>
          {/* Refused expenses of a sheet that is gone have no sheet to show them in (spec 004). */}
          {orphans.length > 0 ? (
            <ul className="expense-list">
              {orphans.map((p) => (
                <li key={p.id}>
                  <PendingRow pending={p} />
                </li>
              ))}
            </ul>
          ) : null}
          {offline ? (
            <p className="offline-note">Sổ trên thiết bị này dùng được khi ngoại tuyến. Thay đổi sẽ đồng bộ khi có mạng lại.</p>
          ) : null}
        </>
      )}
      <Link className="fab" href="/sheets/new">
        <Icon name="plus" />
        Sổ mới
      </Link>
      <BottomNav current="sheets" />
    </main>
  );
}

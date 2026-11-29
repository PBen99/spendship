import { useEffect, useRef, useState } from "react";
import { chipLabel, localToday, monthName, monthOf, monthTitle, recentMonths, statsMonth } from "@shared/dates";
import { CATEGORY_LABELS } from "@shared/expense";
import { formatMoney } from "@shared/money";
import { chartLabel, donutSegments, draftHint, share, wholePercent } from "@shared/stats";
import type { Sheet, Stats as StatsData, StatsCategory } from "@shared/types";
import { useApi } from "../api";
import { BottomNav, Icon, NotFound } from "../components";
import { Link, navigate, useLocation } from "../router";

const ALL_SHEETS = "Tất cả sổ";

// `sheet` null means "all sheets"; an empty string is a present-but-invalid id (404).
function scopeQuery(month: string, sheet: string | null): string {
  return `month=${month}${sheet !== null ? `&sheet=${encodeURIComponent(sheet)}` : ""}`;
}

function statsHref(month: string, sheet: string | null): string {
  return `/stats?${scopeQuery(month, sheet)}`;
}

/** Ring of category shares, largest first, clockwise from the top. `label === null` draws the empty dashed ring. */
function Donut({ categories, total, label }: { categories: StatsCategory[]; total: number; label: string | null }) {
  const top = categories[0];
  return (
    <div className="donut">
      <svg viewBox="0 0 42 42" role={label === null ? undefined : "img"} aria-label={label ?? undefined} aria-hidden={label === null ? true : undefined}>
        <g transform="rotate(-90 21 21)">
          {label === null || !top ? (
            <circle className="donut-empty" cx="21" cy="21" r="15.9155" />
          ) : (
            donutSegments(categories, total).map((s) => (
              <circle
                key={s.category}
                cx="21"
                cy="21"
                r="15.9155"
                stroke={`var(--cat-${s.category})`}
                strokeDasharray={`${s.length} ${100 - s.length}`}
                strokeDashoffset={s.offset}
                strokeLinecap="round"
              />
            ))
          )}
        </g>
      </svg>
      {label === null || !top ? (
        <div className="donut-centre blank">
          <b>—</b>
          <span>Chưa có dữ liệu</span>
        </div>
      ) : (
        <div className="donut-centre" aria-hidden="true">
          <b>{wholePercent(top.amount, total)}</b>
          <span>{CATEGORY_LABELS[top.category]}</span>
        </div>
      )}
    </div>
  );
}

function SheetMenu({ sheets, current, onPick }: { sheets: Sheet[]; current: string | null; onPick(id: string | null): void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const options: { id: string | null; name: string }[] = [{ id: null, name: ALL_SHEETS }, ...sheets];
  return (
    <div className="menu-wrap" ref={ref}>
      <button
        type="button"
        className="icon-btn"
        aria-label="Chọn sổ"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="sheets" />
      </button>
      {open ? (
        <div className="menu" role="menu">
          {options.map((o) => (
            <button
              key={o.id ?? ""}
              type="button"
              role="menuitemradio"
              aria-checked={o.id === current}
              onClick={() => {
                setOpen(false);
                onPick(o.id);
              }}
            >
              <span>{o.name}</span>
              {o.id === current ? <Icon name="check" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Stats() {
  const { search } = useLocation();
  const month = statsMonth(search.get("month"), monthOf(localToday()));
  const sheet = search.get("sheet");
  const months = recentMonths(monthOf(localToday()));
  const statsRes = useApi<StatsData>(`/api/stats?${scopeQuery(month, sheet)}`);
  const sheetsRes = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  const chipsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chipsRef.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [month]);

  if (statsRes.error?.status === 404) return <NotFound />;

  const sheets = sheetsRes.data?.sheets ?? [];
  const error = statsRes.error || sheetsRes.error;
  const stats = statsRes.data;
  const ready = stats && sheetsRes.data;
  const scopeName = sheet !== null ? (sheets.find((s) => s.id === sheet)?.name ?? "") : ALL_SHEETS;

  let body = null;
  if (error) {
    body = (
      <div className="empty">
        <p>Không tải được thống kê.</p>
        <button
          className="btn secondary"
          type="button"
          onClick={() => {
            statsRes.reload();
            sheetsRes.reload();
          }}
          style={{ width: "auto", padding: "0 24px" }}
        >
          Thử lại
        </button>
      </div>
    );
  } else if (!ready) {
    body = <p className="center-text">Đang tải…</p>;
  } else {
    const summary = (
      <div className="stats-sum">
        <div className="stats-sum-label">
          {scopeName} · {monthTitle(month)}
        </div>
        <div className="stats-sum-amount">{formatMoney(stats.total)}</div>
      </div>
    );
    if (stats.total === 0) {
      const addTo = sheet ?? sheets[0]?.id ?? null;
      const addHref = addTo ? `/sheets/${encodeURIComponent(addTo)}/expenses/new` : "/sheets/new";
      const { drafts } = stats;
      const hintText = draftHint(drafts);
      body = (
        <>
          {summary}
          <Donut categories={[]} total={0} label={null} />
          <div className="stats-empty-text">
            <h2>Không có khoản đã chốt trong {monthName(month)}</h2>
            <p>Thống kê chỉ tính khoản đã chốt. Khoản nháp không được tính.</p>
          </div>
          {drafts.count > 0 &&
            (drafts.onlyId ? (
              <Link className="draft-hint" href={`/expenses/${encodeURIComponent(drafts.onlyId)}`}>
                <Icon name="alert" />
                <span>{hintText}</span>
                <Icon name="chevronRight" size={16} />
              </Link>
            ) : (
              <div className="draft-hint">
                <Icon name="alert" />
                <span>{hintText}</span>
              </div>
            ))}
          <Link className="btn primary" href={addHref}>
            <Icon name="plus" />
            Thêm khoản chi
          </Link>
        </>
      );
    } else {
      body = (
        <>
          {summary}
          <Donut categories={stats.categories} total={stats.total} label={chartLabel(month, stats.total, stats.categories[0]!)} />
          <ul className="cat-list">
            {stats.categories.map((c) => {
              const content = (
                <>
                  <div className="cat-line">
                    <span>
                      <span className="cat-dot" style={{ background: `var(--cat-${c.category})` }} />
                      {CATEGORY_LABELS[c.category]}
                    </span>
                    <b>{formatMoney(c.amount)}</b>
                  </div>
                  <div className="cat-bar">
                    <span
                      style={{ width: `${share(c.amount, stats.total) * 100}%`, background: `var(--cat-${c.category})` }}
                    />
                  </div>
                </>
              );
              return (
                <li key={c.category}>
                  {sheet !== null ? (
                    <Link
                      className="cat-row"
                      href={`/sheets/${encodeURIComponent(sheet)}?month=${month}&category=${c.category}`}
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className="cat-row">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="stats-note">Chỉ tính khoản đã chốt.</p>
        </>
      );
    }
  }

  return (
    <main className="screen with-nav">
      <div className="topbar stats-head">
        <span />
        <h1 className="page-title">Thống kê</h1>
        <SheetMenu sheets={sheets} current={sheet} onPick={(id) => navigate(statsHref(month, id))} />
      </div>
      <div className="chips-scroll month-chips" role="group" aria-label="Tháng" ref={chipsRef}>
        {months.map((m) => (
          <button
            key={m}
            type="button"
            className="chip"
            aria-pressed={m === month}
            onClick={() => navigate(statsHref(m, sheet))}
          >
            {chipLabel(m)}
          </button>
        ))}
      </div>
      {body}
      <BottomNav current="stats" />
    </main>
  );
}

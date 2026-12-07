import { useEffect, useRef, useState } from "react";
import { chipLabel, localToday, monthName, monthOf, monthTitle, recentMonths, statsMonth } from "@shared/dates";
import { CATEGORY_LABELS } from "@shared/expense";
import { formatMoney } from "@shared/money";
import { chartLabel, donutSegments, draftHint, share, wholePercent } from "@shared/stats";
import type { Sheet, Stats as StatsData, StatsCategory } from "@shared/types";
import { useApi } from "../api";
import { isChange, usePending } from "../sync";
import { BottomNav, Icon, LoadFailed, Loading, NotFound, useDismiss } from "../components";
import { AnimatedMoney } from "../motion";
import { Link, navigate, useLocation } from "../router";

const ALL_SHEETS = "Tất cả sổ";

// `sheet` null means "all sheets"; an empty string is a present-but-invalid id (404).
function scopeQuery(month: string, sheet: string | null): string {
  return `month=${month}${sheet !== null ? `&sheet=${encodeURIComponent(sheet)}` : ""}`;
}

function statsHref(month: string, sheet: string | null): string {
  return `/stats?${scopeQuery(month, sheet)}`;
}

/** Dashed ring shown when the scope has no ready spending. */
function EmptyDonut() {
  return (
    <div className="donut">
      <svg viewBox="0 0 42 42" aria-hidden={true}>
        <g transform="rotate(-90 21 21)">
          <circle className="donut-empty" cx="21" cy="21" r="15.9155" />
        </g>
      </svg>
      <div className="donut-centre blank">
        <b>—</b>
        <span>Chưa có dữ liệu</span>
      </div>
    </div>
  );
}

/** Ring of category shares, largest first, clockwise from the top. `categories` is not empty. */
function Donut({ categories, total, label }: { categories: StatsCategory[]; total: number; label: string }) {
  const top = categories[0]!;
  return (
    <div className="donut">
      <svg viewBox="0 0 42 42" role="img" aria-label={label}>
        <g transform="rotate(-90 21 21)">
          {donutSegments(categories, total).map((s) => (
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
          ))}
        </g>
      </svg>
      <div className="donut-centre" aria-hidden="true">
        <b>{wholePercent(top.amount, total)}</b>
        <span>{CATEGORY_LABELS[top.category]}</span>
      </div>
    </div>
  );
}

/** Warning that drafts exist; links to the draft when there is exactly one. */
function DraftHint({ drafts }: { drafts: StatsData["drafts"] }) {
  const text = <span>{draftHint(drafts)}</span>;
  return drafts.onlyId ? (
    <Link className="draft-hint" href={`/expenses/${encodeURIComponent(drafts.onlyId)}`}>
      <Icon name="alert" />
      {text}
      <Icon name="chevronRight" size={16} />
    </Link>
  ) : (
    <div className="draft-hint">
      <Icon name="alert" />
      {text}
    </div>
  );
}

/** One category line with its share bar; a link into the sheet when `href` is given. */
function CategoryRow({ c, total, href }: { c: StatsCategory; total: number; href?: string }) {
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
        <span style={{ width: `${share(c.amount, total) * 100}%`, background: `var(--cat-${c.category})` }} />
      </div>
    </>
  );
  return href ? (
    <Link className="cat-row" href={href}>
      {content}
    </Link>
  ) : (
    <div className="cat-row">{content}</div>
  );
}

function StatsSum({ scopeName, month, total }: { scopeName: string; month: string; total: number }) {
  return (
    <div className="stats-sum">
      <div className="stats-sum-label">
        {scopeName} · {monthTitle(month)}
      </div>
      <div className="stats-sum-amount">
        <AnimatedMoney id="stats-total" value={total} />
      </div>
    </div>
  );
}

function SheetMenu({ sheets, current, onPick }: { sheets: Sheet[]; current: string | null; onPick(id: string | null): void }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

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
  const current = monthOf(localToday());
  const month = statsMonth(search.get("month"), current);
  const sheet = search.get("sheet");
  const months = recentMonths(current);
  const statsRes = useApi<StatsData>(`/api/stats?${scopeQuery(month, sheet)}`);
  // Only names and order are used here, so the current month's list serves every chip.
  const sheetsRes = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${current}`);
  const chipsRef = useRef<HTMLDivElement>(null);
  // Ready expenses still on the device (spec 004): previewed in the note, never counted.
  const waiting = usePending().filter(
    (p) => !isChange(p) && p.body.status === "ready" && monthOf(p.body.spentOn) === month && (sheet === null || p.sheetId === sheet),
  );
  const waitingSum = waiting.reduce((n, p) => n + (p.body.amount ?? 0), 0);

  useEffect(() => {
    chipsRef.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [month]);

  if (statsRes.error?.status === 404) return <NotFound />;

  const sheets = sheetsRes.data?.sheets ?? [];
  const error = statsRes.error || sheetsRes.error;
  const stats = statsRes.data;
  const scopeName = sheet !== null ? (sheets.find((s) => s.id === sheet)?.name ?? "") : ALL_SHEETS;

  let body;
  if (error) {
    body = (
      <LoadFailed
        error={error}
        text="Không tải được thống kê."
        onRetry={() => {
          statsRes.reload();
          sheetsRes.reload();
        }}
      />
    );
  } else if (!stats || !sheetsRes.data) {
    body = <Loading />;
  } else if (stats.total === 0) {
    // One sheet in scope: its form. All sheets: the form without a sheet, which asks for one on saving.
    const addHref = sheet ? `/sheets/${encodeURIComponent(sheet)}/expenses/new` : sheets.length > 0 ? "/expenses/new" : "/sheets/new";
    body = (
      <>
        <StatsSum scopeName={scopeName} month={month} total={stats.total} />
        <EmptyDonut />
        <div className="stats-empty-text">
          <h2>Không có khoản đã chốt trong {monthName(month)}</h2>
          <p>Thống kê chỉ tính khoản đã chốt. Khoản nháp và thay đổi đang chờ đồng bộ không được tính.</p>
        </div>
        {stats.drafts.count > 0 ? <DraftHint drafts={stats.drafts} /> : null}
        <Link className="btn primary" href={addHref}>
          <Icon name="plus" />
          Thêm khoản chi
        </Link>
      </>
    );
  } else {
    body = (
      <>
        <StatsSum scopeName={scopeName} month={month} total={stats.total} />
        <Donut categories={stats.categories} total={stats.total} label={chartLabel(month, stats.total, stats.categories[0]!)} />
        <ul className="cat-list">
          {stats.categories.map((c) => (
            <li key={c.category}>
              <CategoryRow
                c={c}
                total={stats.total}
                href={sheet !== null ? `/sheets/${encodeURIComponent(sheet)}?month=${month}&category=${c.category}` : undefined}
              />
            </li>
          ))}
        </ul>
        <p className="stats-note">
          Chỉ tính khoản đã chốt.{sheets.some((s) => s.members > 1) ? " Sổ chung chỉ tính phần của bạn." : ""}
          {waiting.length > 0
            ? ` Xem trước ${waiting.length} thay đổi chờ đồng bộ: ${formatMoney(waitingSum)}, chưa được tính.`
            : ""}
        </p>
      </>
    );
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

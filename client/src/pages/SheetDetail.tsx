import { useState, type ReactNode } from "react";
import { dayLabel, isMonth, localToday, monthName, monthOf, nextMonth, prevMonth } from "@shared/dates";
import { CATEGORY_KEYS, CATEGORY_LABELS, type Category, isCategory } from "@shared/expense";
import { formatMoney, sumReady } from "@shared/money";
import { ROLE_LABELS } from "@shared/invites";
import type { Balances, Expense, Participant, Role, Sheet } from "@shared/types";
import { api, failureText, useApi } from "../api";
import { balanceTone, hasBalances, myBalanceLabel, signedMoney } from "../balances";
import { CategoryIcon } from "../categoryIcons";
import { Alert, BottomNav, ConfirmDialog, Icon, RecurringMark, LoadFailed, Loading, NotFound, useDismiss, useSessionGuard } from "../components";
import { AnimatedMoney } from "../motion";
import { AvatarStack, payerName } from "../participants";
import { Link, navigate, useLocation } from "../router";
import { isChange, usePending, type PendingExpense } from "../sync";

/** Sub-line of a row: "‹payer› trả" first on a shared sheet (`payer` not empty), then category and draft note. */
function rowSub(e: Expense, payer: string): string {
  if (payer && e.amount !== null) {
    // Shared sheet with an amount: the split replaces the category text.
    const tail = e.status === "draft" && !e.balanced ? "chưa chia đủ" : `${e.shareCount} người`;
    return `${payer} trả · ${tail}`;
  }
  const label = e.category ? CATEGORY_LABELS[e.category] : "";
  const parts = [payer ? `${payer} trả` : "", label, e.status === "draft" ? "chưa tính" : ""].filter(Boolean);
  const sub = parts.join(" · ");
  // A payer name is shown as typed; only the lone draft note needs its capital ("Chưa tính").
  return payer ? sub : sub.charAt(0).toUpperCase() + sub.slice(1);
}

/** "⋯" menu of the sheet: "Sửa sổ", "Thành viên" and "Khoản chi định kỳ" for the owner; "Thành viên" and "Rời sổ" for a member (spec 009). */
function SheetOptions({ id, sheet }: { id: string; sheet: Sheet | undefined }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const guard = useSessionGuard();
  const ref = useDismiss(open, () => setOpen(false));
  const base = `/sheets/${encodeURIComponent(id)}`;
  const member = sheet !== undefined && sheet.role !== "owner";
  const items = member
    ? ([
        { label: "Thành viên", icon: "user", href: `${base}/people` },
        { label: "Rời sổ", icon: "close", href: null },
      ] as const)
    : ([
        { label: "Sửa sổ", icon: "edit", href: `${base}/edit` },
        { label: "Thành viên", icon: "user", href: `${base}/people` },
        // Spec 020: only the owner sets recurring expenses.
        { label: "Khoản chi định kỳ", icon: "repeat", href: `${base}/recurring` },
      ] as const);

  async function leave() {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/sheets/${encodeURIComponent(id)}/leave`, { method: "POST" });
      navigate("/", { replace: true });
    } catch (err) {
      setLeaving(false);
      setBusy(false);
      if (!guard(err)) setFailed(failureText(err));
    }
  }

  return (
    <div className="menu-wrap" ref={ref}>
      <button
        type="button"
        className="icon-btn"
        aria-label="Tùy chọn sổ"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
      </button>
      {open ? (
        <div className="menu end" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                if (it.href) navigate(it.href);
                else setLeaving(true);
              }}
            >
              <Icon name={it.icon} />
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
      {failed ? <Alert>{failed}</Alert> : null}
      {leaving && sheet ? (
        <ConfirmDialog
          title={`Rời ${sheet.name}?`}
          text="Bạn sẽ không mở được sổ này nữa. Tên của bạn, các khoản chi và số dư vẫn ở lại trong sổ."
          confirmLabel="Rời sổ"
          cancelLabel="Ở lại"
          busy={busy}
          onConfirm={leave}
          onCancel={() => setLeaving(false)}
        />
      ) : null}
    </div>
  );
}

type DayItem = { date: string; key: string; node: ReactNode };

/** The row layout shared by saved and pending expenses. */
function RowShell(props: {
  href: string;
  category: Category | null;
  item: string | null;
  badges: ReactNode;
  sub: string | null;
  amount: number | null;
  under?: string | null;
  muted?: boolean;
}) {
  const v = props.muted ? " void" : "";
  return (
    <Link className="expense-row" href={props.href}>
      <span className="sheet-icon">{props.category ? <CategoryIcon category={props.category} /> : <Icon name="note" />}</span>
      <div>
        <div className={`expense-item${v}`}>
          <span>{props.item ?? "Không tên"}</span>
          {props.badges}
        </div>
        {props.sub ? <div className="sheet-sub">{props.sub}</div> : null}
      </div>
      <div className={`expense-amount${v}`}>
        {props.amount === null ? "—" : formatMoney(props.amount)}
        {props.under ? <small className="expense-share">{props.under}</small> : null}
      </div>
    </Link>
  );
}

function ExpenseRow({ expense: e, payer }: { expense: Expense; payer: string }) {
  const muted = e.status === "void";
  // Under the amount on a shared sheet: your part, or "chưa tính" while the split does not add up.
  let under: string | null = null;
  if (payer && e.amount !== null && !muted) {
    if (e.status === "draft" && !e.balanced) under = "chưa tính";
    else if (e.myShare !== null) under = `phần của bạn ${formatMoney(e.myShare)}`;
  }
  const badges = (
    <>
      {e.recurring ? (
        <RecurringMark size={14} />
      ) : null}
      {e.status === "draft" ? <span className="badge draft">Nháp</span> : null}
      {muted ? <span className="badge void">Đã hủy</span> : null}
    </>
  );
  return (
    <RowShell href={`/expenses/${e.id}`} category={e.category} item={e.item} badges={badges} sub={rowSub(e, payer)} amount={e.amount} under={under} muted={muted} />
  );
}

/**
 * An expense still on this device (spec 004), or a change to a saved one (spec 011): opens its form,
 * or "Xử lý xung đột" for a conflict; counts nowhere yet.
 */
export function PendingRow({ pending: p }: { pending: PendingExpense }) {
  const category = p.body.category;
  const where = isChange(p) ? "sửa trên thiết bị này" : "lưu trên thiết bị này";
  const sub = category ? `${CATEGORY_LABELS[category]} · ${where}` : where.charAt(0).toUpperCase() + where.slice(1);
  const badge = p.conflict ? (
    <span className="badge conflict">Xung đột</span>
  ) : p.error ? (
    <span className="badge refused">Không đồng bộ được</span>
  ) : (
    <span className="badge pending">
      <Icon name="sync" size={12} />
      Chờ đồng bộ
    </span>
  );
  return <RowShell href={`/expenses/${p.id}/${p.conflict ? "conflict" : "edit"}`} category={category} item={p.body.item} badges={badge} sub={sub} amount={p.body.amount} />;
}

/** Shared sheet header (spec 007): the viewer's balance, the people, the all-time total and the actions. */
function BalanceCard({ id, sheet, names }: { id: string; sheet: Sheet; names: string[] }) {
  const base = `/sheets/${encodeURIComponent(id)}`;
  const balancesRes = useApi<Balances>(`/api/sheets/${encodeURIComponent(id)}/balances`);
  const n = sheet.myBalance;
  const actions = [
    ...(sheet.role === "viewer" ? [] : [{ label: "Thêm", icon: "plus", href: `${base}/expenses/new` } as const]),
    { label: "Thành viên", icon: "user", href: `${base}/people` },
    { label: "Thanh toán", icon: "check", href: `${base}/settle` },
    { label: "Thống kê", icon: "stats", href: `/stats?sheet=${encodeURIComponent(id)}` },
  ] as const;
  return (
    <>
      <section className="balance-card" aria-label="Số dư của bạn">
        <div className="balance-card-head">
          <span>Số dư của bạn · {ROLE_LABELS[sheet.role]}</span>
          {names.length > 0 ? <AvatarStack names={names} href={`${base}/people`} label="Thành viên" /> : null}
        </div>
        <div className={`balance-amount ${balanceTone(n)}`}>
          <AnimatedMoney id={`balance:${sheet.id}`} value={n} format={signedMoney} />
        </div>
        <div className="balance-label">{myBalanceLabel(n)}</div>
        <div className="balance-total">
          <span>Tổng chuyến đi</span>
          <b>{balancesRes.data ? <AnimatedMoney id={`trip-total:${sheet.id}`} value={balancesRes.data.total} /> : "—"}</b>
        </div>
      </section>
      <nav className={`quick-actions${actions.length === 4 ? " four" : ""}`} aria-label={sheet.name}>
        {actions.map((a) => (
          <Link key={a.label} href={a.href}>
            <span>
              <Icon name={a.icon} />
            </span>
            {a.label}
          </Link>
        ))}
      </nav>
    </>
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
  // The sheet is refetched per month; keep its last known member count meanwhile so the avatars do not
  // flicker and the participants request (whose path depends on `shared`) is not dropped and redone.
  const loaded = sheetRes.data?.sheet;
  const [known, setKnown] = useState<{ id: string; members: number; settled: boolean; role: Role } | null>(null);
  if (
    loaded &&
    (known?.id !== loaded.id || known.members !== loaded.members || known.settled !== loaded.settled || known.role !== loaded.role)
  ) {
    setKnown({ id: loaded.id, members: loaded.members, settled: loaded.settled, role: loaded.role });
  }
  // A viewer adds nothing (spec 009); until the role is known, nothing to add is offered.
  const role = loaded?.role ?? (known?.id === id ? known.role : null);
  const canAdd = role !== null && role !== "viewer";
  const members = loaded?.members ?? (known?.id === id ? known.members : 0);
  const settled = loaded?.settled ?? (known?.id === id ? known.settled : true);
  const shared = members > 1;
  const withBalances = hasBalances({ members, settled });
  const peopleRes = useApi<{ participants: Participant[] }>(shared ? `/api/sheets/${encodeURIComponent(id)}/participants` : null);
  const [query, setQuery] = useState("");
  const pendingAll = usePending();
  const waiting = pendingAll.filter((p) => p.sheetId === id && monthOf(p.body.spentOn) === month);
  // A saved expense with a change waiting shows as that change (spec 011), wherever its date moved.
  const changed = new Set(pendingAll.filter(isChange).map((p) => p.id));
  const askedCategory = search.get("category");
  const picked: Category | null = isCategory(askedCategory) ? askedCategory : null;

  function pick(next: Category | null) {
    const query = new URLSearchParams(search);
    if (next) query.set("category", next);
    else query.delete("category");
    const qs = query.toString();
    navigate(qs ? `${path}?${qs}` : path, { replace: true });
  }

  function step(to: string) {
    navigate(`${path}?month=${to}`, { replace: true });
  }

  if (sheetRes.error?.status === 404 || expRes.error?.status === 404) return <NotFound />;

  const failed = sheetRes.error || expRes.error || peopleRes.error;
  const sheet = sheetRes.data?.sheet;
  const all = expRes.data?.expenses;
  const people = shared ? (peopleRes.data?.participants ?? []) : [];
  const byId = new Map(people.map((p) => [p.id, p]));

  const isCurrent = month === monthOf(today);
  const present = all
    ? CATEGORY_KEYS.filter((c) => all.some((e) => e.category === c) || waiting.some((p) => p.body.category === c))
    : [];
  const category = picked && present.includes(picked) ? picked : null;
  const showEmpty =
    all !== undefined && all.length === 0 && waiting.length === 0 && category === null && query.trim() === "" && isCurrent;

  let body = null;
  if (failed) {
    body = (
      <LoadFailed
        error={failed}
        text="Không tải được sổ này."
        onRetry={() => {
          sheetRes.reload();
          expRes.reload();
          peopleRes.reload();
        }}
      />
    );
  } else if (!sheet || !all || (shared && !peopleRes.data)) {
    body = <Loading />;
  } else {
    const needle = query.trim().toLowerCase();
    const filtering = category !== null || needle !== "";
    const matches = (x: { category: Category | null; item: string | null; note: string | null }) =>
      (category === null || x.category === category) &&
      (needle === "" || (x.item ?? "").toLowerCase().includes(needle) || (x.note ?? "").toLowerCase().includes(needle));
    // Already newest first from the server (spent_on DESC, created_at DESC).
    const rows = all.filter(matches);
    const waitingRows = waiting.filter((p) => matches(p.body)).sort((a, b) => b.savedAt - a.savedAt);

    // Totals keep counting the saved version until a change syncs.
    const totals = sumReady(rows);
    const shownRows = rows.filter((e) => !changed.has(e.id));
    const total = (
      <section className="total-card" aria-label={`Tổng ${monthName(month)}`}>
        <button type="button" className="step-btn" aria-label="Tháng trước" onClick={() => step(prevMonth(month))}>
          <Icon name="chevronLeft" />
        </button>
        <div className="total-body">
          <div className="total-label">Tổng {monthName(month)} · chỉ khoản đã chốt</div>
          <div className="total-amount">
            <AnimatedMoney id={`month-total:${id}`} value={totals.VND ?? 0} />
          </div>
          {waiting.length > 0 ? (
            <div className="total-pending">
              <Icon name="sync" size={16} />
              {waiting.length} chờ đồng bộ
            </div>
          ) : null}
        </div>
        <button type="button" className="step-btn" aria-label="Tháng sau" onClick={() => step(nextMonth(month))}>
          <Icon name="chevronRight" />
        </button>
      </section>
    );

    // Newest day first; on a day, expenses still on the device come first (they are the newest). The
    // sort is stable, so each day keeps that order.
    const items: DayItem[] = [
      ...waitingRows.map((p) => ({ date: p.body.spentOn, key: `p-${p.id}`, node: <PendingRow pending={p} /> })),
      ...shownRows.map((e) => ({
        date: e.spentOn,
        key: e.id,
        node: <ExpenseRow expense={e} payer={shared && e.paidBy ? payerName(byId.get(e.paidBy)) : ""} />,
      })),
    ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const groups: { date: string; items: DayItem[] }[] = [];
    for (const item of items) {
      const last = groups[groups.length - 1];
      if (last?.date === item.date) last.items.push(item);
      else groups.push({ date: item.date, items: [item] });
    }

    body = (
      <>
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            aria-label="Tìm theo nội dung hoặc ghi chú"
            placeholder="Tìm theo nội dung hoặc ghi chú"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {present.length > 0 ? (
          <div className="chips-scroll" role="group" aria-label="Lọc theo danh mục">
            <button type="button" className="chip" aria-pressed={category === null} onClick={() => pick(null)}>
              Tất cả
            </button>
            {present.map((c) => (
              <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => pick(c)}>
                {CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        ) : null}
        {total}
        {all.length === 0 && waiting.length === 0 && !filtering && isCurrent ? (
          <section className="empty" aria-labelledby="sheet-empty">
            <span className="empty-icon">
              <Icon name="note" size={32} />
            </span>
            <h2 id="sheet-empty">Chưa có khoản chi nào</h2>
            {canAdd ? (
              <>
                <p>Thêm khoản chi đầu tiên của bạn. Khoản chi được lưu trên thiết bị này kể cả khi ngoại tuyến.</p>
                <Link className="btn primary inline" href={`/sheets/${encodeURIComponent(id)}/expenses/new`} style={{ marginTop: 10 }}>
                  <Icon name="plus" />
                  Thêm khoản chi đầu tiên
                </Link>
              </>
            ) : null}
          </section>
        ) : items.length === 0 ? (
          <p className="center-text">
            {all.length === 0 && waiting.length === 0 && !filtering
              ? `Không có khoản chi nào trong ${monthName(month)}.`
              : "Không có khoản chi phù hợp."}
          </p>
        ) : (
          <ul className="expense-list">
            {groups.flatMap((g) => [
              <li key={`d-${g.date}`} className="day-head">
                {dayLabel(g.date, today)}
              </li>,
              ...g.items.map((i) => <li key={i.key}>{i.node}</li>),
            ])}
          </ul>
        )}
      </>
    );
  }

  return (
    <main className={`screen with-nav${showEmpty || !canAdd ? "" : " with-fab"}`}>
      <div className="topbar">
        <Link className="icon-btn" href="/sheets" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">{sheet?.name ?? ""}</h1>
        <SheetOptions id={id} sheet={sheet} />
      </div>
      {withBalances && sheet ? (
        <BalanceCard id={id} sheet={sheet} names={people.filter((p) => !p.removed).map((p) => p.name)} />
      ) : shared && people.length > 0 ? (
        <AvatarStack
          names={people.filter((p) => !p.removed).map((p) => p.name)}
          href={`/sheets/${encodeURIComponent(id)}/people`}
          label="Thành viên"
        />
      ) : null}
      {body}
      {showEmpty || !canAdd ? null : (
        <Link className="fab" href={`/sheets/${encodeURIComponent(id)}/expenses/new`}>
          <Icon name="plus" />
          Thêm khoản chi
        </Link>
      )}
      <BottomNav current="sheets" />
    </main>
  );
}

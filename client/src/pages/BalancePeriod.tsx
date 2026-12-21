import { useRef } from "react";
import { addDays, localToday, monthOf, monthTitle, nextMonth, prevMonth, shortDate } from "@shared/dates";
import { PERIOD_MESSAGES } from "@shared/balances";
import { formatMoney } from "@shared/money";
import type { Balance, Balances, Sheet } from "@shared/types";
import { useApi } from "../api";
import { balanceNote, balanceTone, signedMoney, TransferHead, useSettleView } from "../balances";
import { Collapse, Field, Icon, LoadError, Loading, NotFound } from "../components";
import { payerName } from "../participants";
import { Link, navigate, useLocation } from "../router";

type Params = Record<string, string>;

type Preset = "this" | "last" | "all" | "custom";

const PRESETS: { key: Preset; label: string }[] = [
  { key: "this", label: "Tháng này" },
  { key: "last", label: "Tháng trước" },
  { key: "all", label: "Toàn bộ" },
  { key: "custom", label: "Tùy chọn" },
];

/** The last day of a month: the day before the next month's first day. */
const lastDay = (month: string): string => addDays(`${nextMonth(month)}-01`, -1);

/** The bounds of a preset (both days inclusive; null is open) and its label for the sub-line. */
function periodOf(preset: Preset, from: string, to: string, today: string): { from: string; to: string; label: string } {
  const month = monthOf(today);
  if (preset === "this") return { from: `${month}-01`, to: lastDay(month), label: monthTitle(month) };
  if (preset === "last") {
    const m = prevMonth(month);
    return { from: `${m}-01`, to: lastDay(m), label: monthTitle(m) };
  }
  if (preset === "all" || (from === "" && to === "")) return { from: "", to: "", label: "Toàn bộ" };
  if (from === "") return { from, to, label: `Đến ${shortDate(to, today)}` };
  if (to === "") return { from, to, label: `Từ ${shortDate(from, today)}` };
  return { from, to, label: `${shortDate(from, today)} – ${shortDate(to, today)}` };
}

/** "Xem trước" (spec 026): who owes whom from the expenses, and optionally payments, of one period. Read-only. */
export function BalancePeriod({ params }: { params: Params }) {
  const id = params.id!;
  const { path, search } = useLocation();
  const today = localToday();
  const preset = PRESETS.find((p) => p.key === search.get("p"))?.key ?? "this";
  const withPayments = search.get("paid") !== "0";
  const period = periodOf(preset, search.get("from") ?? "", search.get("to") ?? "", today);
  const orderError = period.from !== "" && period.to !== "" && period.to < period.from;

  /** Writes the period and switch to the address, so back and reload keep them. */
  function update(next: { p?: Preset; from?: string; to?: string; paid?: boolean }) {
    const v = { p: preset, from: period.from, to: period.to, paid: withPayments, ...next };
    const q = new URLSearchParams();
    if (v.p !== "this") q.set("p", v.p);
    if (v.p === "custom" && v.from) q.set("from", v.from);
    if (v.p === "custom" && v.to) q.set("to", v.to);
    if (!v.paid) q.set("paid", "0");
    const s = q.toString();
    navigate(s ? `${path}?${s}` : path, { replace: true });
  }

  const query = new URLSearchParams();
  if (period.from) query.set("from", period.from);
  if (period.to) query.set("to", period.to);
  if (!withPayments) query.set("payments", "0");
  const enc = encodeURIComponent(id);
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${enc}`);
  const balancesRes = useApi<Balances>(orderError ? null : `/api/sheets/${enc}/balances?${query.toString()}`);
  // An unfinished "Tùy chọn" keeps the last result on screen.
  const last = useRef<Balances | null>(null);
  if (balancesRes.data) last.current = balancesRes.data;
  const balances = balancesRes.data ?? last.current;

  if (sheetRes.error?.status === 404 || balancesRes.error?.status === 404) return <NotFound />;
  const error = sheetRes.error || balancesRes.error;
  if (error) return <LoadError error={error} reload={() => (sheetRes.reload(), balancesRes.reload())} />;
  if (!sheetRes.data || !balances) return <Loading full />;
  const sheet = sheetRes.data.sheet;
  const base = `/sheets/${enc}`;

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={base} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Xem trước</h1>
        <span />
      </div>
      <p className="page-sub">
        {sheet.name} · {period.label}
      </p>

      <div className="chips-scroll" role="group" aria-label="Kỳ">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            className="chip"
            aria-pressed={preset === p.key}
            onClick={() => update({ p: p.key })}
          >
            {p.label}
          </button>
        ))}
      </div>
      <Collapse open={preset === "custom"}>
        <div className="field-pair period-fields">
          <Field
            id="period-from"
            label="Từ ngày"
            icon="calendar"
            type="date"
            value={period.from}
            onChange={(e) => update({ from: e.target.value })}
          />
          <Field
            id="period-to"
            label="Đến ngày"
            icon="calendar"
            type="date"
            min={period.from || undefined}
            value={period.to}
            error={orderError ? PERIOD_MESSAGES.order : undefined}
            onChange={(e) => update({ to: e.target.value })}
          />
        </div>
      </Collapse>

      <label className="switch-row">
        <span>
          <span className="member-name">Tính các khoản đã trả</span>
          <span className="member-sub">
            {withPayments ? "Trừ các thanh toán có ngày trong kỳ." : "Chỉ tính khoản chi đã chốt trong kỳ."}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Tính các khoản đã trả"
          checked={withPayments}
          onChange={(e) => update({ paid: e.target.checked })}
        />
      </label>

      <PeriodResult balances={balances} withPayments={withPayments} />

      <p className="period-note">
        Chỉ để xem. Ghi nhận thanh toán ở trang Thanh toán.{" "}
        <Link className="link" href={`${base}/settle`}>
          Mở Thanh toán
        </Link>
      </p>
    </main>
  );
}

function PeriodResult({ balances, withPayments }: { balances: Balances; withPayments: boolean }) {
  const { people, transfers } = useSettleView(balances);
  const uneven = balances.balances.filter((b) => b.balance !== 0);
  const paidTotal = balances.payments.reduce((s, p) => s + p.amount, 0);

  if (balances.expenseCount === 0 && balances.payments.length === 0) {
    return (
      <section className="empty" aria-labelledby="period-empty">
        <span className="empty-icon">
          <Icon name="calendar" size={32} />
        </span>
        <h2 id="period-empty">Không có khoản chi trong kỳ này.</h2>
        <p>Chọn kỳ khác để xem.</p>
      </section>
    );
  }

  return (
    <>
      <p className="period-summary">
        {balances.expenseCount} khoản chi · tổng {formatMoney(balances.total)}
        {withPayments && paidTotal > 0 ? ` · đã trả ${formatMoney(paidTotal)}` : ""}
      </p>
      {transfers.length === 0 ? (
        <section className="empty" aria-labelledby="period-settled">
          <span className="empty-icon">
            <Icon name="check" size={32} />
          </span>
          <h2 id="period-settled">Không ai nợ ai trong kỳ này.</h2>
        </section>
      ) : (
        <section className="settle-section" aria-labelledby="period-transfers">
          <div className="section-head">
            <h2 id="period-transfers">Ai trả ai</h2>
          </div>
          <ul className="transfer-list">
            {transfers.map((t) => (
              <li key={`${t.from}-${t.to}`} className="transfer">
                <TransferHead people={people} t={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {uneven.length > 0 ? (
        <section className="settle-section" aria-labelledby="period-balances">
          <div className="section-head">
            <h2 id="period-balances">Số dư từng người</h2>
          </div>
          <ul className="detail-card">
            {uneven.map((b) => (
              <li key={b.participant.id} className="detail-row period-row">
                <span>
                  <span className="period-name">{payerName(b.participant)}</span>
                  <span className="member-sub">{breakdown(b, withPayments)}</span>
                </span>
                <span className={balanceTone(b.balance)}>
                  {signedMoney(b.balance)} {balanceNote(b.balance)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** "Đã chi 900.000 ₫ · Phần 400.000 ₫ · Đã trả 100.000 ₫". */
function breakdown(b: Balance, withPayments: boolean): string {
  const parts = [`Đã chi ${formatMoney(b.paid)}`, `Phần ${formatMoney(b.share)}`];
  if (withPayments && b.sent > 0) parts.push(`Đã trả ${formatMoney(b.sent)}`);
  if (withPayments && b.received > 0) parts.push(`Đã nhận ${formatMoney(b.received)}`);
  return parts.join(" · ");
}

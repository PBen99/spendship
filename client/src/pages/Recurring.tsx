// Spec 020: the owner's recurring expenses of a sheet: the list and the form.
import { useState, type FormEvent } from "react";
import { addDays, isDate, vietnamDay, vietnamTime } from "@shared/dates";
import type { Category } from "@shared/expense";
import { formatMoney, parseAmount } from "@shared/money";
import {
  DEFAULT_TIME,
  FREQUENCIES,
  FREQUENCY_LABELS,
  RECURRING_MESSAGES,
  nextLabel,
  ruleParticipants,
  scheduleLabel,
  shortMonthLine,
  startErrors,
  validateRuleBody,
  type Frequency,
  type RecurringRule,
} from "@shared/recurring";
import { SPLIT_MESSAGES, type SplitInput } from "@shared/splits";
import type { Participant, Sheet } from "@shared/types";
import { ApiError, FAILED, api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { CategoryIcon } from "../categoryIcons";
import { Alert, CategoryChips, Collapse, ConfirmDialog, Field, FieldError, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { useOffline } from "../device";
import { Avatar, PayerChips, payerName } from "../participants";
import { Link, navigate } from "../router";
import { SplitStep } from "./SplitStep";

type Params = Record<string, string>;

const sheetPath = (id: string) => `/sheets/${encodeURIComponent(id)}`;
const listPath = (id: string) => `${sheetPath(id)}/recurring`;

/** "Khoản chi định kỳ": the sheet's rules, nearest next date first; only the owner gets here. */
export function RecurringList({ params }: { params: Params }) {
  const id = params.id!;
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}`);
  const rulesRes = useApi<{ rules: RecurringRule[] }>(`/api/sheets/${encodeURIComponent(id)}/recurring`, { fresh: true });
  const offline = useOffline();

  if (sheetRes.error?.status === 404 || rulesRes.error?.status === 404) return <NotFound />;
  const error = sheetRes.error || rulesRes.error;
  const top = (
    <>
      <div className="topbar">
        <Link className="icon-btn" href={sheetPath(id)} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Khoản chi định kỳ</h1>
      </div>
      {sheetRes.data ? <p className="page-sub">{sheetRes.data.sheet.name}</p> : null}
      {offline ? <p className="offline-note">{RECURRING_MESSAGES.offline}</p> : null}
    </>
  );
  if (error && !(offline && rulesRes.data)) {
    return (
      <main className="screen">
        {top}
        <LoadError
          error={error}
          reload={() => {
            sheetRes.reload();
            rulesRes.reload();
          }}
        />
      </main>
    );
  }
  if (!sheetRes.data || !rulesRes.data) return <Loading full />;
  const rules = rulesRes.data.rules;
  const today = vietnamDay(Date.now());

  return (
    <main className="screen">
      {top}
      {rules.length === 0 ? (
        <div className="empty">
          <span className="empty-icon">
            <Icon name="repeat" size={28} />
          </span>
          <h2>Chưa có khoản chi định kỳ</h2>
          <p>Tiền nhà, điện nước, gói cước… sẽ tự được thêm vào sổ khi đến hạn.</p>
        </div>
      ) : (
        <ul className="member-list">
          {rules.map((r) => (
            <li key={r.id}>
              <Link className="member recurring-row" href={`${listPath(id)}/${encodeURIComponent(r.id)}`}>
                <span className="recurring-icon">
                  <CategoryIcon category={r.category} />
                </span>
                <div>
                  <div className="member-name">{r.item}</div>
                  <div className="member-sub">{scheduleLabel(r.frequency, r.startOn, r.atTime)}</div>
                  {r.paused || r.ended ? (
                    <span className="member-badge">{r.paused ? "Đã tạm dừng" : "Đã kết thúc"}</span>
                  ) : (
                    <div className="member-sub">{nextLabel(r.nextOn, today, r.atTime)}</div>
                  )}
                </div>
                <div className={`recurring-amount${r.amount === null ? " open" : ""}`}>
                  {r.amount === null ? "Điền khi đến hạn" : formatMoney(r.amount)}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <button className="btn primary" type="button" disabled={offline} onClick={() => navigate(`${listPath(id)}/new`)}>
        <Icon name="plus" />
        Thêm khoản định kỳ
      </button>
    </main>
  );
}

/** "Khoản định kỳ mới" / "Sửa khoản định kỳ". */
export function RecurringForm({ params }: { params: Params }) {
  const id = params.id!;
  const ruleId = params.rid ?? null;
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}`);
  const peopleRes = useApi<{ participants: Participant[] }>(`/api/sheets/${encodeURIComponent(id)}/participants`);
  const ruleRes = useApi<{ rule: RecurringRule }>(ruleId ? `/api/recurring/${encodeURIComponent(ruleId)}` : null, { fresh: true });

  const error = sheetRes.error || peopleRes.error || ruleRes.error;
  if (error?.status === 404 || (sheetRes.data && sheetRes.data.sheet.role !== "owner")) return <NotFound />;
  if (error) {
    return (
      <LoadError
        error={error}
        reload={() => {
          sheetRes.reload();
          peopleRes.reload();
          ruleRes.reload();
        }}
      />
    );
  }
  if (!sheetRes.data || !peopleRes.data || (ruleId && !ruleRes.data)) return <Loading full />;
  const people = peopleRes.data.participants.filter((p) => !p.removed).sort((a, b) => a.position - b.position);
  return <RuleEditor key={ruleId ?? "new"} sheetId={id} people={people} rule={ruleRes.data?.rule ?? null} />;
}

function RuleEditor({ sheetId, people, rule }: { sheetId: string; people: Participant[]; rule: RecurringRule | null }) {
  const guard = useSessionGuard();
  const offline = useOffline();
  const today = vietnamDay(Date.now());
  /** Now in Vietnam, read fresh: the form may stay open past a time. */
  const vietnamNow = () => ({ day: vietnamDay(Date.now()), time: vietnamTime(Date.now()) });
  const kept = rule && { startOn: rule.startOn, atTime: rule.atTime };
  const owner = people.find((p) => p.isOwner) ?? people[0];
  const shared = people.length > 1;
  const [amount, setAmount] = useState(rule?.amount ? String(rule.amount) : "");
  const [item, setItem] = useState(rule?.item ?? "");
  const [category, setCategory] = useState<Category | null>(rule?.category ?? null);
  const [note, setNote] = useState(rule?.note ?? "");
  const [frequency, setFrequency] = useState<Frequency>(rule?.frequency ?? "monthly");
  // A new rule starts at 08:00 today, or tomorrow once 08:00 has passed.
  const [startOn, setStartOn] = useState(rule?.startOn ?? (vietnamTime(Date.now()) <= DEFAULT_TIME ? today : addDays(today, 1)));
  const [atTime, setAtTime] = useState(rule?.atTime ?? DEFAULT_TIME);
  const [ends, setEnds] = useState(rule?.endOn != null);
  const [endOn, setEndOn] = useState(rule?.endOn ?? "");
  const [payer, setPayer] = useState(rule?.paidBy ?? owner?.id ?? null);
  const active = new Set(people.map((p) => p.id));
  const storedIds = ruleParticipants(rule?.split ?? null) ?? people.map((p) => p.id);
  const [chosen, setChosen] = useState<string[]>(storedIds.filter((x) => active.has(x)));
  const [splitDraft, setSplitDraft] = useState<SplitInput | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const back = listPath(sheetId);

  const clear = (...keys: string[]) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))));
  const parsedAmount = amount.trim() === "" ? null : parseAmount(amount);
  const amountValue = parsedAmount?.ok ? parsedAmount.minor : null;
  const monthLine = shortMonthLine(frequency, startOn);

  /** Says at once when the picked start date and time are before now. */
  function checkStart(date: string, time: string) {
    setErrors((e) => {
      const { startOn: _s, atTime: _t, endOn: _e, ...rest } = e;
      return isDate(date) && /^\d{2}:\d{2}$/.test(time) ? { ...rest, ...startErrors(date, time, vietnamNow(), kept) } : rest;
    });
  }

  function fail(err: unknown) {
    if (guard(err)) return;
    const fields = fieldErrors(err);
    if (fields) {
      setErrors(fields);
      if (Object.keys(fields).some((k) => k !== "split")) setStep(1);
    } else setFailed(failureText(err));
  }

  async function save(split: SplitInput | undefined) {
    setBusy(true);
    setFailed(null);
    const body = {
      amount: amountValue,
      item,
      category,
      note,
      frequency,
      startOn,
      atTime,
      endOn: ends ? endOn || null : null,
      paidBy: shared ? payer : undefined,
      split,
    };
    try {
      if (rule) await api(`/api/recurring/${encodeURIComponent(rule.id)}`, { method: "PATCH", body });
      else await api(`/api/sheets/${encodeURIComponent(sheetId)}/recurring`, { method: "POST", body });
      navigate(back, { replace: true });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    // The server's own checks, without the amount: the form parses its text itself.
    const checked = validateRuleBody({ item, category, frequency, startOn, atTime, endOn: ends ? endOn || null : null }, vietnamNow(), kept);
    const found: FieldErrors = checked.ok ? {} : { ...checked.errors };
    if (parsedAmount && !parsedAmount.ok) found.amount = parsedAmount.error;
    if (shared && amountValue === null && chosen.length === 0) found.split = SPLIT_MESSAGES.none;
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (!shared) void save(undefined);
    else if (amountValue === null) void save({ method: "equal", participants: chosen });
    else setStep(2);
  }

  async function setPaused(paused: boolean) {
    if (!rule) return;
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/recurring/${encodeURIComponent(rule.id)}`, { method: "PATCH", body: { paused } });
      navigate(back, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setFailed(fieldErrors(err)?.form ?? FAILED);
      else fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!rule) return;
    setBusy(true);
    try {
      await api(`/api/recurring/${encodeURIComponent(rule.id)}`, { method: "DELETE" });
      navigate(back, { replace: true });
    } catch (err) {
      setDeleting(false);
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  if (step === 2 && amountValue !== null) {
    const initial: SplitInput =
      splitDraft ??
      (rule?.split?.method === "exact" && rule.split.shares.every((s) => active.has(s.participantId))
        ? { method: "exact", shares: rule.split.shares }
        : { method: "equal", participants: chosen });
    return (
      <SplitStep
        amount={amountValue}
        item={item.trim()}
        payerName={payerName(people.find((p) => p.id === payer))}
        people={people}
        initial={initial}
        busy={busy}
        errors={errors}
        notice={failed ? <Alert>{failed}</Alert> : null}
        onChange={setSplitDraft}
        onBack={() => {
          setErrors({});
          setFailed(null);
          setStep(1);
        }}
        onSave={(split) => void save(split)}
      />
    );
  }

  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 14 }}>
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">{rule ? "Sửa khoản định kỳ" : "Khoản định kỳ mới"}</h1>
      </div>
      {offline ? <p className="offline-note">{RECURRING_MESSAGES.offline}</p> : null}
      {failed ? <Alert>{failed}</Alert> : null}
      {rule?.paused ? (
        <div className="banner draft" role="status">
          <Icon name="alert" />
          <span>{rule.pauseReason === "member_removed" ? RECURRING_MESSAGES.resume : "Khoản định kỳ đang tạm dừng."}</span>
        </div>
      ) : null}

      <div className="amount-block">
        <label className="sr-only" htmlFor="rc-amount">
          Số tiền (₫)
        </label>
        <div className="amount-line">
          <input
            id="rc-amount"
            className={`amount-input${errors.amount ? " invalid" : ""}`}
            inputMode="numeric"
            placeholder="0"
            autoComplete="off"
            value={amount}
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby="rc-amount-help"
            onChange={(e) => {
              setAmount(e.target.value);
              clear("amount", "split");
            }}
          />
          <span className="amount-suffix" aria-hidden="true">
            ₫
          </span>
        </div>
        {errors.amount ? (
          <FieldError id="rc-amount-help">{errors.amount}</FieldError>
        ) : (
          <p id="rc-amount-help" className="help">
            Để trống nếu mỗi lần một khác. Bạn sẽ được nhắc điền khi đến hạn.
          </p>
        )}
      </div>

      <Field
        id="rc-item"
        label="Nội dung"
        icon="list"
        placeholder="Ví dụ Tiền nhà"
        autoComplete="off"
        value={item}
        error={errors.item}
        onChange={(e) => {
          setItem(e.target.value);
          clear("item");
        }}
      />

      <CategoryChips
        id="rc-cat"
        value={category}
        error={errors.category}
        onChange={(c) => {
          setCategory(c);
          clear("category");
        }}
      />

      <div className="field">
        <span className="label" id="rc-freq">
          Lặp lại
        </span>
        <div className="chips-scroll" role="group" aria-labelledby="rc-freq">
          {FREQUENCIES.map((f) => (
            <button key={f} type="button" className="chip" aria-pressed={frequency === f} onClick={() => setFrequency(f)}>
              {FREQUENCY_LABELS[f]}
            </button>
          ))}
        </div>
        {errors.frequency ? <FieldError id="rc-freq-help">{errors.frequency}</FieldError> : null}
      </div>

      <div className="field-pair">
        <Field
          id="rc-start"
          label="Bắt đầu từ"
          icon="calendar"
          type="date"
          min={kept && kept.startOn < today ? kept.startOn : today}
          value={startOn}
          error={errors.startOn}
          onChange={(e) => {
            setStartOn(e.target.value);
            checkStart(e.target.value, atTime);
          }}
        />
        <Field
          id="rc-time"
          label="Giờ"
          icon="clock"
          type="time"
          value={atTime}
          error={errors.atTime}
          onChange={(e) => {
            setAtTime(e.target.value);
            checkStart(startOn, e.target.value);
          }}
        />
      </div>
      {monthLine ? <p className="help field-pair-help">{monthLine}</p> : null}

      <div className="field">
        <span className="label" id="rc-end">
          Kết thúc
        </span>
        <div className="chips-scroll" role="group" aria-labelledby="rc-end">
          <button type="button" className="chip" aria-pressed={!ends} onClick={() => setEnds(false)}>
            Không kết thúc
          </button>
          <button type="button" className="chip" aria-pressed={ends} onClick={() => setEnds(true)}>
            Vào ngày
          </button>
        </div>
      </div>
      <Collapse open={ends}>
        <Field
          id="rc-end-date"
          label="Đến ngày"
          icon="calendar"
          type="date"
          min={startOn}
          value={endOn}
          error={errors.endOn}
          onChange={(e) => {
            setEndOn(e.target.value);
            clear("endOn");
          }}
        />
      </Collapse>

      {shared ? (
        <PayerChips
          id="rc-payer"
          people={people}
          value={payer}
          error={errors.paidBy}
          onPick={(id) => {
            setPayer(id);
            clear("paidBy");
          }}
        />
      ) : null}

      {shared ? (
        <Collapse open={amountValue === null}>
          <div className="field">
            <span className="label">Chia tiền</span>
            <p className="help">{RECURRING_MESSAGES.equalOnly}</p>
            <ul className="split-list">
              {people.map((p, i) => {
                const on = chosen.includes(p.id);
                return (
                  <li key={p.id} className="split-row">
                    <button
                      type="button"
                      className="split-check"
                      role="checkbox"
                      aria-checked={on}
                      aria-label={`Gồm ${p.name}`}
                      onClick={() => {
                        setChosen(on ? chosen.filter((x) => x !== p.id) : people.map((x) => x.id).filter((x) => x === p.id || chosen.includes(x)));
                        clear("split");
                      }}
                    >
                      <span className="split-box" aria-hidden="true">
                        {on ? <Icon name="check" size={14} /> : null}
                      </span>
                    </button>
                    <Avatar name={p.name} index={i} size={40} />
                    <div className={`split-name${on ? "" : " off"}`}>{payerName(p)}</div>
                    <div />
                  </li>
                );
              })}
            </ul>
            {errors.split ? <FieldError id="rc-split-help">{errors.split}</FieldError> : null}
          </div>
        </Collapse>
      ) : null}

      <Field
        id="rc-note"
        label="Ghi chú (không bắt buộc)"
        icon="note"
        placeholder="Thêm ghi chú"
        autoComplete="off"
        value={note}
        error={errors.note}
        onChange={(e) => {
          setNote(e.target.value);
          clear("note");
        }}
      />

      <button className="btn primary" type="submit" disabled={busy || offline}>
        {rule ? "Lưu thay đổi" : "Tạo khoản định kỳ"}
      </button>
      {rule ? (
        <div className="form-actions">
          <button className="btn secondary" type="button" disabled={busy || offline || rule.ended} onClick={() => void setPaused(!rule.paused)}>
            {rule.paused ? "Tiếp tục" : "Tạm dừng"}
          </button>
          <button className="btn secondary danger" type="button" disabled={busy || offline} onClick={() => setDeleting(true)}>
            Xóa
          </button>
        </div>
      ) : null}
      {deleting && rule ? (
        <ConfirmDialog
          title={`Xóa khoản định kỳ ${rule.item}?`}
          text="Các khoản chi đã tạo vẫn ở lại trong sổ. Sẽ không có khoản mới."
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setDeleting(false)}
        />
      ) : null}
    </form>
  );
}

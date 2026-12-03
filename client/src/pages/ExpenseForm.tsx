import { useRef, useState, type FormEvent } from "react";
import { monthOf, localToday } from "@shared/dates";
import { CATEGORY_KEYS, CATEGORY_LABELS, validateExpenseBody, type Category } from "@shared/expense";
import { formatAmount, parseAmount } from "@shared/money";
import type { SplitInput } from "@shared/splits";
import type { Expense, ExpenseDetail, Participant, Sheet } from "@shared/types";
import { ApiError, FAILED, OFFLINE, api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import {
  Alert,
  Field,
  FieldError,
  Icon,
  LoadError,
  LoadFailed,
  Loading,
  NotFound,
  useSessionGuard,
} from "../components";
import { Avatar, payerName } from "../participants";
import { Link, Redirect, navigate, useLocation } from "../router";
import { buddyNotice, buddyReactTo } from "../buddy";
import { SplitStep } from "./SplitStep";

type Values = {
  amount: string;
  item: string;
  category: Category | null;
  spentOn: string;
  note: string;
};

/** Form values for an expense being edited, or a blank new one dated today. */
function toValues(expense?: ExpenseDetail): Values {
  return {
    amount: expense && expense.amount !== null ? formatAmount(expense.amount) : "",
    item: expense?.item ?? "",
    category: expense?.category ?? null,
    spentOn: expense?.spentOn ?? localToday(),
    note: expense?.note ?? "",
  };
}

/** Request fields from form values, plus the amount text's parse error when it does not parse. */
function toFields(v: Values) {
  const text = v.amount.trim();
  const parsed = text === "" ? null : parseAmount(text);
  return {
    fields: {
      amount: parsed?.ok ? parsed.minor : null,
      item: v.item.trim() === "" ? null : v.item.trim(),
      category: v.category,
      spentOn: v.spentOn,
      note: v.note.trim() === "" ? null : v.note.trim(),
    },
    amountError: parsed && !parsed.ok ? parsed.error : null,
  };
}

/** Runs the shared server validation; the amount text's own parse error is more specific, so it wins. */
function check(v: Values, target: "ready" | "draft"): FieldErrors {
  const { fields, amountError } = toFields(v);
  const result = validateExpenseBody(fields, target);
  const errors: FieldErrors = result.ok ? {} : { ...result.errors };
  if (amountError) {
    errors.amount = amountError;
    delete errors.form; // an amount was typed, it just does not parse
  }
  return errors;
}

export function NewExpense({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { data, error, reload } = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${monthOf(localToday())}`);
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;
  // Viewers add nothing (spec 009): their sheets are neither a target nor in the sheet picker.
  const editable = data.sheets.filter((s) => s.role !== "viewer");
  const sheet = editable.find((s) => s.id === id);
  if (!sheet) return <NotFound />;
  return <FormBody sheet={sheet} sheets={editable} wantReady={false} wantSplit={false} />;
}

export function EditExpense({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { search } = useLocation();
  const { data, error, reload } = useApi<{ expense: ExpenseDetail }>(`/api/expenses/${encodeURIComponent(id)}`);
  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;
  const wantReady = search.get("ready") === "1";
  const wantSplit = search.get("split") === "1";
  // A Void expense is not editable; it only goes back to draft or is deleted.
  if (data.expense.status === "void" || data.expense.role === "viewer") return <Redirect to={`/expenses/${id}`} />;
  return <FormBody expense={data.expense} wantReady={wantReady} wantSplit={wantSplit} />;
}

function FormBody({
  expense,
  sheet,
  sheets,
  wantReady,
  wantSplit,
}: {
  expense?: ExpenseDetail;
  sheet?: Sheet;
  sheets?: Sheet[];
  wantReady: boolean;
  wantSplit: boolean;
}) {
  const sheetId = expense?.sheetId ?? sheet?.id ?? "";
  const back = expense ? `/expenses/${expense.id}` : `/sheets/${sheetId}`;
  const canDraft = !expense || expense.status === "draft";
  const shared = (expense ? expense.sheetMembers : (sheet?.members ?? 0)) > 1;
  const primaryLabel = shared ? "Tiếp: chia tiền" : expense?.status === "ready" ? "Lưu thay đổi" : "Lưu khoản chi";
  const peopleRes = useApi<{ participants: Participant[] }>(
    shared ? `/api/sheets/${encodeURIComponent(sheetId)}/participants` : null,
  );
  // Active participants, plus this expense's current payer even when removed (kept selected, not offered elsewhere).
  const people = shared
    ? (peopleRes.data?.participants ?? []).filter((p) => !p.removed || p.id === expense?.paidBy)
    : [];
  // The picked payer belongs to one sheet; switching the sheet picker falls back to that sheet's default.
  const [picked, setPicked] = useState<{ sheetId: string; id: string } | null>(null);
  const payer =
    picked?.sheetId === sheetId ? picked.id : (expense?.paidBy ?? people.find((p) => p.isMe)?.id ?? null);

  const [initial] = useState(() => toValues(expense));
  const [amount, setAmount] = useState(initial.amount);
  const [item, setItem] = useState(initial.item);
  const [category, setCategory] = useState<Category | null>(initial.category);
  const [spentOn, setSpentOn] = useState(initial.spentOn);
  const [note, setNote] = useState(initial.note);
  const [errors, setErrors] = useState<FieldErrors>(() => (wantReady && expense ? check(initial, "ready") : {}));
  // Step 2 ("Chia tiền") opens directly only when the expense is already complete.
  const [step, setStep] = useState<1 | 2>(() =>
    shared && wantSplit && expense && Object.keys(check(initial, "ready")).length === 0 ? 2 : 1,
  );
  // The step-2 choices, kept for going back and forth; they belong to one sheet.
  const [splitDraft, setSplitDraft] = useState<{ sheetId: string; split: SplitInput } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<"offline" | "conflict" | "other" | null>(null);
  const inFlight = useRef(false);
  const guard = useSessionGuard();

  const clear = (...keys: string[]) => {
    if (keys.some((k) => errors[k])) {
      const next = { ...errors };
      for (const k of keys) delete next[k];
      setErrors(next);
    }
  };

  /** "Lưu nháp" saves the split as chosen in step 2; an equal split with nobody chosen is left out. */
  function draftSplit(): SplitInput | undefined {
    const split = splitDraft?.sheetId === sheetId ? splitDraft.split : undefined;
    return split?.method === "equal" && split.participants.length === 0 ? undefined : split;
  }

  async function save(target: "ready" | "draft", split?: SplitInput) {
    if (inFlight.current) return;
    const values: Values = { amount, item, category, spentOn, note };
    const found = check(values, target);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailed(null);
    setErrors({});
    const { fields } = toFields(values);
    // Send a payer only when one was picked and it differs from the saved one, so a removed payer is kept.
    const paidBy = payer !== null && payer !== (expense?.paidBy ?? null) ? { paidBy: payer } : {};
    try {
      if (expense) {
        const changes = { ...fields, ...paidBy, ...(split ? { split } : {}) };
        const body = target === "ready" && expense.status !== "ready" ? { ...changes, status: "ready" } : changes;
        await api<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(expense.id)}`, { method: "PATCH", body });
        navigate(`/expenses/${expense.id}`, { replace: true });
        buddyNotice("edit");
      } else {
        const res = await api<{ expense: Expense }>(`/api/sheets/${encodeURIComponent(sheetId)}/expenses`, {
          method: "POST",
          body: {
            ...fields,
            ...paidBy,
            status: target,
            ...(split ? { split } : {}),
          },
        });
        navigate(`/sheets/${encodeURIComponent(sheetId)}?month=${monthOf(res.expense.spentOn)}`, { replace: true });
        if (res.expense.status === "ready") void buddyReactTo(res.expense);
      }
    } catch (err) {
      const server = fieldErrors(err);
      if (server) {
        setErrors(server);
        // Anything but a split problem belongs to a step-1 field.
        if (Object.keys(server).some((k) => k !== "split")) setStep(1);
      } else if (guard(err)) return;
      else if (!(err instanceof ApiError) || err.status === 0) setFailed("offline");
      else setFailed(err.status === 409 ? "conflict" : "other");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!shared) {
      void save("ready");
      return;
    }
    const found = check({ amount, item, category, spentOn, note }, "ready");
    setErrors(found);
    if (Object.keys(found).length === 0) setStep(2);
  }

  const fieldKeys = Object.keys(errors).filter((k) => k !== "form" && k !== "split" && errors[k]);
  const summary = [
    fieldKeys.length > 0 ? `Có ${fieldKeys.length} mục cần sửa.${canDraft ? " Bạn vẫn có thể lưu nháp." : ""}` : null,
    errors.form ?? null,
  ]
    .filter(Boolean)
    .join(" ");
  const amountError = errors.amount;
  const picker =
    sheets && sheet ? (
      <select
        className="sheet-pick"
        aria-label="Sổ"
        value={sheet.id}
        onChange={(e) => navigate(`/sheets/${encodeURIComponent(e.target.value)}/expenses/new`, { replace: true })}
      >
        {sheets.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    ) : null;

  if (step === 2) {
    const { fields } = toFields({ amount, item, category, spentOn, note });
    const sheetPeople = peopleRes.data?.participants;
    if (peopleRes.error) return <LoadError error={peopleRes.error} reload={peopleRes.reload} />;
    if (!sheetPeople || fields.amount === null) return <Loading full />;
    const inExpense = new Set(expense?.split.shares.map((s) => s.participantId));
    // Sheet order, as the server numbers it (the order of the leftover).
    const listed = sheetPeople
      .filter((p) => !p.removed || inExpense.has(p.id))
      .sort((a, b) => a.position - b.position);
    const existing = expense?.split;
    const stored: SplitInput =
      existing && existing.shares.length > 0
        ? existing.method === "exact"
          ? {
              method: "exact",
              shares: existing.shares.map((s) => ({
                participantId: s.participantId,
                amount: s.amount,
              })),
            }
          : {
              method: "equal",
              participants: existing.shares.map((s) => s.participantId),
            }
        : {
            method: "equal",
            participants: listed.filter((p) => !p.removed).map((p) => p.id),
          };
    const initialSplit = splitDraft?.sheetId === sheetId ? splitDraft.split : stored;
    return (
      <SplitStep
        amount={fields.amount}
        item={fields.item ?? ""}
        payerName={payerName(sheetPeople.find((p) => p.id === payer))}
        people={listed}
        initial={initialSplit}
        busy={busy}
        errors={errors}
        notice={
          <>
            {failed === "offline" ? <Alert>{OFFLINE}</Alert> : null}
            {failed === "other" ? <Alert>{FAILED}</Alert> : null}
            {failed === "conflict" ? (
              <Alert>
                Khoản chi này đã thay đổi nên không sửa được lúc này. <Link href={back}>Quay lại khoản chi</Link>
              </Alert>
            ) : null}
          </>
        }
        onChange={(split) => setSplitDraft({ sheetId, split })}
        onBack={() => {
          setErrors({});
          setFailed(null);
          setStep(1);
        }}
        onSave={(split) => void save("ready", split)}
      />
    );
  }

  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 14 }}>
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">{expense ? "Sửa khoản chi" : shared ? "Khoản chi chung mới" : "Khoản chi mới"}</h1>
      </div>
      {failed === "offline" ? <Alert>{OFFLINE}</Alert> : null}
      {failed === "other" ? <Alert>{FAILED}</Alert> : null}
      {failed === "conflict" ? (
        <Alert>
          Khoản chi này đã thay đổi nên không sửa được lúc này. <Link href={back}>Quay lại khoản chi</Link>
        </Alert>
      ) : null}
      {summary ? <Alert>{summary}</Alert> : null}

      <div className="amount-block">
        <label className="sr-only" htmlFor="ex-amount">
          Số tiền (₫)
        </label>
        <div className="amount-line">
          <input
            id="ex-amount"
            className={`amount-input${amountError ? " invalid" : ""}`}
            inputMode="numeric"
            placeholder="0"
            autoComplete="off"
            value={amount}
            aria-invalid={amountError ? true : undefined}
            aria-describedby={amountError ? "ex-amount-help" : undefined}
            onChange={(e) => {
              setAmount(e.target.value);
              clear("amount", "form");
            }}
          />
          <span className="amount-suffix" aria-hidden="true">
            ₫
          </span>
        </div>
        {amountError ? <FieldError id="ex-amount-help">{amountError}</FieldError> : null}
        {sheets && sheet ? (
          shared ? (
            <div className="amount-sheet with-step">
              {picker}
              <span>· bước 1/2</span>
            </div>
          ) : (
            picker
          )
        ) : (
          <div className="amount-sheet">
            {expense?.sheetName}
            {shared ? " · bước 1/2" : ""}
          </div>
        )}
      </div>

      <Field
        id="ex-item"
        label="Nội dung"
        icon="list"
        placeholder="Bạn đã trả cho gì?"
        autoComplete="off"
        value={item}
        error={errors.item}
        onChange={(e) => {
          setItem(e.target.value);
          clear("item", "form");
        }}
      />

      <Field
        id="ex-date"
        label="Ngày"
        icon="calendar"
        type="date"
        value={spentOn}
        error={errors.spentOn}
        onChange={(e) => {
          setSpentOn(e.target.value);
          clear("spentOn");
        }}
      />

      {peopleRes.error ? (
        <div className="field">
          <span className="label" aria-hidden="true">
            Người trả
          </span>
          <LoadFailed error={peopleRes.error} text={failureText(peopleRes.error)} onRetry={peopleRes.reload} />
        </div>
      ) : people.length > 0 ? (
        <div className="field">
          <span className="label" aria-hidden="true">
            Người trả
          </span>
          <div
            className={`payer-chips${errors.paidBy ? " invalid" : ""}`}
            role="group"
            aria-label="Người trả"
            aria-describedby={errors.paidBy ? "ex-payer-help" : undefined}
          >
            {people.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className="chip payer-chip"
                aria-pressed={payer === p.id}
                onClick={() => {
                  setPicked({ sheetId, id: p.id });
                  clear("paidBy");
                }}
              >
                <Avatar name={p.name} index={i} size={28} />
                {payerName(p)}
              </button>
            ))}
          </div>
          {errors.paidBy ? <FieldError id="ex-payer-help">{errors.paidBy}</FieldError> : null}
        </div>
      ) : null}

      <div className="field">
        <span className="label" id="ex-cat">
          Danh mục
        </span>
        <div
          className={`chips-scroll chips-pad${errors.category ? " invalid" : ""}`}
          role="group"
          aria-labelledby="ex-cat"
          aria-describedby={errors.category ? "ex-cat-help" : undefined}
        >
          {CATEGORY_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              className="chip"
              aria-pressed={category === k}
              onClick={() => {
                setCategory(category === k ? null : k);
                clear("category");
              }}
            >
              {CATEGORY_LABELS[k]}
            </button>
          ))}
        </div>
        {errors.category ? <FieldError id="ex-cat-help">{errors.category}</FieldError> : null}
      </div>

      <Field
        id="ex-note"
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

      <div className={`push-bottom form-actions${canDraft ? "" : " single"}`}>
        {canDraft ? (
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void save("draft", draftSplit())}>
            Lưu nháp
          </button>
        ) : null}
        <button className="btn primary" type="submit" disabled={busy}>
          {primaryLabel}
        </button>
      </div>
    </form>
  );
}

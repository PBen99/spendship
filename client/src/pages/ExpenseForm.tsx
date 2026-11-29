import { useRef, useState, type FormEvent } from "react";
import { monthOf, localToday } from "@shared/dates";
import { CATEGORY_KEYS, CATEGORY_LABELS, validateExpenseBody, type Category } from "@shared/expense";
import { CURRENCY_CODES, formatAmount, isCurrency, parseAmount, type Currency } from "@shared/money";
import type { Expense, ExpenseDetail, Sheet } from "@shared/types";
import { ApiError, OFFLINE, api, fieldErrors, useApi, type FieldErrors } from "../api";
import { Alert, Icon, LoadError, NotFound, useSessionGuard } from "../components";
import { Link, Redirect, navigate, useLocation } from "../router";

type Values = {
  amount: string;
  currency: Currency;
  item: string;
  category: Category | null;
  spentOn: string;
  note: string;
};

/** Runs the shared server validation; the amount text's own parse error is more specific, so it wins. */
function check(v: Values, target: "ready" | "draft"): FieldErrors {
  const text = v.amount.trim();
  const parsed = text === "" ? null : parseAmount(text, v.currency);
  const result = validateExpenseBody(
    {
      amount: parsed?.ok ? parsed.minor : null,
      currency: v.currency,
      item: v.item,
      category: v.category,
      spentOn: v.spentOn,
      note: v.note,
    },
    target,
  );
  const errors: FieldErrors = result.ok ? {} : { ...result.errors };
  if (parsed && !parsed.ok) {
    errors.amount = parsed.error;
    delete errors.form; // an amount was typed, it just does not parse
  }
  return errors;
}

export function NewExpense({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { data, error, reload } = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${monthOf(localToday())}`);
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <main className="screen center">Loading…</main>;
  const sheet = data.sheets.find((s) => s.id === id);
  if (!sheet) return <NotFound />;
  return <FormBody sheet={sheet} sheets={data.sheets} wantReady={false} />;
}

export function EditExpense({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { search } = useLocation();
  const { data, error, reload } = useApi<{ expense: ExpenseDetail }>(`/api/expenses/${encodeURIComponent(id)}`);
  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <main className="screen center">Loading…</main>;
  const wantReady = search.get("ready") === "1";
  // A Void expense is only edited as part of restoring it as Ready.
  if (data.expense.status === "void" && !wantReady) return <Redirect to={`/expenses/${id}`} />;
  return <FormBody expense={data.expense} wantReady={wantReady} />;
}

function FormBody({
  expense,
  sheet,
  sheets,
  wantReady,
}: {
  expense?: ExpenseDetail;
  sheet?: Sheet;
  sheets?: Sheet[];
  wantReady: boolean;
}) {
  const sheetId = expense?.sheetId ?? sheet?.id ?? "";
  const back = expense ? `/expenses/${expense.id}` : `/sheets/${sheetId}`;
  const canDraft = !expense || expense.status === "draft";
  const primaryLabel = expense?.status === "ready" ? "Save changes" : "Save expense";

  // Until the user picks a currency in new mode, it follows the chosen sheet.
  const [picked, setPicked] = useState<Currency | null>(expense?.currency ?? null);
  const currency: Currency = picked ?? sheet?.currency ?? "VND";
  const [amount, setAmount] = useState(expense && expense.amount !== null ? formatAmount(expense.amount, expense.currency) : "");
  const [item, setItem] = useState(expense?.item ?? "");
  const [category, setCategory] = useState<Category | null>(expense?.category ?? null);
  const [spentOn, setSpentOn] = useState(expense?.spentOn ?? localToday());
  const [note, setNote] = useState(expense?.note ?? "");
  const [errors, setErrors] = useState<FieldErrors>(() =>
    wantReady && expense
      ? check(
          {
            amount: expense.amount !== null ? formatAmount(expense.amount, expense.currency) : "",
            currency: expense.currency,
            item: expense.item ?? "",
            category: expense.category,
            spentOn: expense.spentOn,
            note: expense.note ?? "",
          },
          "ready",
        )
      : {},
  );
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

  function changeCurrency(next: Currency) {
    setPicked(next);
    // Re-parse the typed text under the new currency, but only if an amount error is showing.
    if (errors.amount) {
      const parsed = parseAmount(amount, next);
      const rest = { ...errors };
      if (parsed.ok) delete rest.amount;
      else rest.amount = parsed.error;
      setErrors(rest);
    }
  }

  async function save(target: "ready" | "draft") {
    if (inFlight.current) return;
    const values: Values = { amount, currency, item, category, spentOn, note };
    const found = check(values, target);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailed(null);
    setErrors({});
    const parsed = amount.trim() === "" ? null : parseAmount(amount, currency);
    const fields = {
      amount: parsed?.ok ? parsed.minor : null,
      currency,
      item: item.trim() === "" ? null : item.trim(),
      category,
      spentOn,
      note: note.trim() === "" ? null : note.trim(),
    };
    try {
      if (expense) {
        const body = target === "ready" && expense.status !== "ready" ? { ...fields, status: "ready" } : fields;
        await api<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(expense.id)}`, { method: "PATCH", body });
        navigate(`/expenses/${expense.id}`, { replace: true });
      } else {
        const res = await api<{ expense: Expense }>(`/api/sheets/${encodeURIComponent(sheetId)}/expenses`, {
          method: "POST",
          body: { ...fields, status: target },
        });
        navigate(`/sheets/${encodeURIComponent(sheetId)}?month=${monthOf(res.expense.spentOn)}`, { replace: true });
      }
    } catch (err) {
      const server = fieldErrors(err);
      if (server) setErrors(server);
      else if (guard(err)) return;
      else if (!(err instanceof ApiError) || err.status === 0) setFailed("offline");
      else setFailed(err.status === 409 ? "conflict" : "other");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void save("ready");
  }

  const fieldKeys = Object.keys(errors).filter((k) => k !== "form" && errors[k]);
  const summary = [
    fieldKeys.length > 0
      ? `${fieldKeys.length === 1 ? "1 field needs" : `${fieldKeys.length} fields need`} attention.${canDraft ? " You can still save it as a draft." : ""}`
      : null,
    errors.form ?? null,
  ]
    .filter(Boolean)
    .join(" ");
  const amountError = errors.amount ?? errors.currency;

  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 14 }}>
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Back">
          <Icon name="back" />
        </Link>
        <h1 className="page-title">{expense ? "Edit expense" : "New expense"}</h1>
      </div>
      {failed === "offline" ? <Alert>{OFFLINE}</Alert> : null}
      {failed === "other" ? <Alert>Something went wrong. Try again.</Alert> : null}
      {failed === "conflict" ? (
        <Alert>
          This expense changed and can't be edited right now. <Link href={back}>Back to the expense</Link>
        </Alert>
      ) : null}
      {summary ? <Alert>{summary}</Alert> : null}

      <div className="amount-block">
        <span className="currency-pill">
          <select
            aria-label="Currency"
            value={currency}
            onChange={(e) => {
              if (isCurrency(e.target.value)) changeCurrency(e.target.value);
            }}
          >
            {CURRENCY_CODES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true" style={{ width: 14, height: 14 }}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
        <label className="sr-only" htmlFor="ex-amount">
          Amount in {currency}
        </label>
        <input
          id="ex-amount"
          className={`amount-input${amountError ? " invalid" : ""}`}
          inputMode={currency === "VND" ? "numeric" : "decimal"}
          placeholder="0"
          autoComplete="off"
          value={amount}
          aria-invalid={amountError ? true : undefined}
          aria-describedby={amountError ? "ex-amount-err" : undefined}
          onChange={(e) => {
            setAmount(e.target.value);
            clear("amount", "currency", "form");
          }}
        />
        {amountError ? (
          <p id="ex-amount-err" className="help error">
            {amountError}
          </p>
        ) : null}
        {sheets && sheet ? (
          <select
            className="sheet-pick"
            aria-label="Sheet"
            value={sheet.id}
            onChange={(e) => navigate(`/sheets/${encodeURIComponent(e.target.value)}/expenses/new`, { replace: true })}
          >
            {sheets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="amount-sheet">{expense?.sheetName}</div>
        )}
      </div>

      <div className="field">
        <label htmlFor="ex-item">Item</label>
        <div className={`control${errors.item ? " invalid" : ""}`}>
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h10" />
          </svg>
          <input
            id="ex-item"
            placeholder="What did you pay for?"
            autoComplete="off"
            value={item}
            aria-invalid={errors.item ? true : undefined}
            aria-describedby={errors.item ? "ex-item-err" : undefined}
            onChange={(e) => {
              setItem(e.target.value);
              clear("item", "form");
            }}
          />
        </div>
        {errors.item ? (
          <p id="ex-item-err" className="help error">
            {errors.item}
          </p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="ex-date">Date</label>
        <div className={`control${errors.spentOn ? " invalid" : ""}`}>
          <Icon name="calendar" />
          <input
            id="ex-date"
            type="date"
            value={spentOn}
            aria-invalid={errors.spentOn ? true : undefined}
            aria-describedby={errors.spentOn ? "ex-date-err" : undefined}
            onChange={(e) => {
              setSpentOn(e.target.value);
              clear("spentOn");
            }}
          />
        </div>
        {errors.spentOn ? (
          <p id="ex-date-err" className="help error">
            {errors.spentOn}
          </p>
        ) : null}
      </div>

      <div className="field">
        <span className="label" id="ex-cat">
          Category
        </span>
        <div
          className={`chips-scroll chips-pad${errors.category ? " invalid" : ""}`}
          role="group"
          aria-labelledby="ex-cat"
          aria-describedby={errors.category ? "ex-cat-err" : undefined}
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
        {errors.category ? (
          <p id="ex-cat-err" className="help error">
            {errors.category}
          </p>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="ex-note">Notes (optional)</label>
        <div className={`control${errors.note ? " invalid" : ""}`}>
          <Icon name="note" />
          <input
            id="ex-note"
            placeholder="Add a note"
            autoComplete="off"
            value={note}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={errors.note ? "ex-note-err" : undefined}
            onChange={(e) => {
              setNote(e.target.value);
              clear("note");
            }}
          />
        </div>
        {errors.note ? (
          <p id="ex-note-err" className="help error">
            {errors.note}
          </p>
        ) : null}
      </div>

      <div className={`push-bottom form-actions${canDraft ? "" : " single"}`}>
        {canDraft ? (
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void save("draft")}>
            Save draft
          </button>
        ) : null}
        <button className="btn primary" type="submit" disabled={busy}>
          {primaryLabel}
        </button>
      </div>
    </form>
  );
}

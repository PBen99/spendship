import { useRef, useState, type FormEvent } from "react";
import { monthOf, localToday } from "@shared/dates";
import { CATEGORY_KEYS, CATEGORY_LABELS, checkSheetName, validateExpenseBody, type Category } from "@shared/expense";
import { formatAmount, parseAmount } from "@shared/money";
import type { SplitInput } from "@shared/splits";
import type { Expense, ExpenseDetail, Participant, Sheet } from "@shared/types";
import { ApiError, FAILED, OFFLINE, api, failureText, fieldErrors, isNetworkFailure, remembered, useApi, type FieldErrors } from "../api";
import { useOffline } from "../device";
import {
  changeBody,
  dropPending,
  isChange,
  isConflict,
  withConflict,
  putPending,
  syncNow,
  usePending,
  type PendingBody,
  type PendingExpense,
} from "../sync";
import {
  Alert,
  ConfirmDialog,
  Dialog,
  DialogClose,
  Field,
  FieldError,
  Icon,
  LoadError,
  LoadFailed,
  Loading,
  NotFound,
  SheetRow,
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

/** Form values of an expense still on the device (spec 004). */
function pendingValues(p: PendingExpense): Values {
  return {
    amount: p.body.amount !== null ? formatAmount(p.body.amount) : "",
    item: p.body.item ?? "",
    category: p.body.category,
    spentOn: p.body.spentOn,
    note: p.body.note ?? "",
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
  const id = params.id;
  const { data, error, reload } = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${monthOf(localToday())}`);
  // Opened without a sheet ("/expenses/new"): the one picked in the form or at the "Chọn sổ" step.
  const [chosen, setChosen] = useState<Sheet | null>(null);
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;
  // Viewers add nothing (spec 009): their sheets are neither a target nor in the sheet picker.
  const editable = data.sheets.filter((s) => s.role !== "viewer");
  if (id === undefined) {
    // A sheet created at "Chọn sổ" is not in the loaded list.
    const sheets = chosen && !editable.some((s) => s.id === chosen.id) ? [chosen, ...editable] : editable;
    return <FormBody sheet={chosen ?? undefined} sheets={sheets} home onSheet={setChosen} wantReady={false} wantSplit={false} />;
  }
  const sheet = editable.find((s) => s.id === id);
  if (!sheet) return <NotFound />;
  return (
    <FormBody
      sheet={sheet}
      sheets={editable}
      onSheet={(s) => navigate(`/sheets/${encodeURIComponent(s.id)}/expenses/new`, { replace: true })}
      wantReady={false}
      wantSplit={false}
    />
  );
}

export function EditExpense({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const { search } = useLocation();
  // An expense still on the device has no server copy yet: its own form (spec 004).
  const pending = usePending().find((p) => p.id === id);
  const { data, error, reload } = useApi<{ expense: ExpenseDetail }>(
    pending ? null : `/api/expenses/${encodeURIComponent(id)}`,
    { fresh: true },
  );
  if (pending?.conflict) return <Redirect to={`/expenses/${id}/conflict`} />;
  if (pending) return <PendingEdit pending={pending} />;
  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;
  const wantReady = search.get("ready") === "1";
  const wantSplit = search.get("split") === "1";
  // A Void expense is not editable; it only goes back to draft or is deleted.
  if (data.expense.status === "void" || data.expense.role === "viewer") return <Redirect to={`/expenses/${id}`} />;
  return <FormBody expense={data.expense} wantReady={wantReady} wantSplit={wantSplit} />;
}

/** "Bỏ khoản chi" / "Bỏ thay đổi": removes an expense or a change that is still only on the device. */
function DropPending({ pending }: { pending: PendingExpense }) {
  const [asking, setAsking] = useState(false);
  const t = isChange(pending)
    ? {
        label: "Bỏ thay đổi",
        title: "Bỏ thay đổi này?",
        text: "Thay đổi chưa được đồng bộ sẽ bị xóa khỏi thiết bị này. Khoản chi giữ nguyên như đã đồng bộ.",
        back: `/expenses/${pending.id}`,
      }
    : {
        label: "Bỏ khoản chi",
        title: "Bỏ khoản chi này?",
        text: "Khoản chi chưa được đồng bộ sẽ bị xóa khỏi thiết bị này.",
        back: `/sheets/${encodeURIComponent(pending.sheetId)}?month=${monthOf(pending.body.spentOn)}`,
      };
  return (
    <>
      <button className="btn secondary danger" type="button" onClick={() => setAsking(true)}>
        {t.label}
      </button>
      {asking ? (
        <ConfirmDialog
          title={t.title}
          text={t.text}
          confirmLabel="Bỏ"
          cancelLabel="Giữ lại"
          onConfirm={() => {
            // A sheet that is gone has nothing to go back to but the sheets list.
            navigate(pending.gone ? "/sheets" : t.back, { replace: true });
            dropPending(pending.id);
          }}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </>
  );
}

/** A pending expense or change: its form, or only "Bỏ khoản chi" / "Bỏ thay đổi" once it is gone. */
function PendingEdit({ pending }: { pending: PendingExpense }) {
  const { data, error, reload } = useApi<{ sheets: Sheet[] }>(isChange(pending) ? null : `/api/sheets?month=${monthOf(localToday())}`);
  if (isChange(pending) && !pending.gone) return <FormBody expense={pending.base} pending={pending} wantReady={false} wantSplit={false} />;
  if (error && !pending.gone) return <LoadError error={error} reload={reload} />;
  if (!data && !pending.gone) return <Loading full />;
  const sheet = data?.sheets.find((s) => s.id === pending.sheetId && s.role !== "viewer");
  if (!sheet || pending.gone) {
    return (
      <main className="screen" style={{ gap: 14 }}>
        <div className="topbar">
          <Link className="icon-btn" href="/sheets" aria-label="Quay lại">
            <Icon name="chevronLeft" />
          </Link>
          <h1 className="page-title">Sửa khoản chi</h1>
        </div>
        <Alert>{pending.error ?? "Sổ hoặc khoản chi này không tồn tại."}</Alert>
        <div className="push-bottom form-actions single">
          <DropPending pending={pending} />
        </div>
      </main>
    );
  }
  return <FormBody sheet={sheet} pending={pending} wantReady={false} wantSplit={false} />;
}

/** "Sổ mới" at the "Chọn sổ" step: a private sheet from a name only, so the expense form keeps its values. */
function NewSheetDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (sheet: Sheet) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useSessionGuard();

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = checkSheetName(name);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ sheet: Sheet }>("/api/sheets", { method: "POST", body: { name: name.trim(), participants: [] } });
      onCreated(res.sheet);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setError(fields.name ?? fields.form ?? FAILED);
      else if (!guard(err)) setError(failureText(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Sổ mới" onClose={onClose}>
      <form onSubmit={create} noValidate>
        <Field
          id="ex-new-sheet"
          label="Tên sổ"
          autoComplete="off"
          value={name}
          error={error}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        <div className="dialog-actions">
          <DialogClose className="btn secondary">Hủy</DialogClose>
          <button className="btn primary" type="submit" disabled={busy}>
            Tạo sổ
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function FormBody({
  expense: given,
  pending,
  sheet,
  sheets,
  home,
  onSheet,
  wantReady,
  wantSplit,
}: {
  expense?: ExpenseDetail;
  /** An expense (spec 004) or a change to `expense` (spec 011) saved on the device and not synced yet, opened again. */
  pending?: PendingExpense;
  /** The sheet of a new expense; none yet when the form was opened without one. */
  sheet?: Sheet;
  sheets?: Sheet[];
  /** Opened from outside a sheet, so "Quay lại" goes Home. */
  home?: boolean;
  /** Another sheet was picked for a new expense. */
  onSheet?: (sheet: Sheet) => void;
  wantReady: boolean;
  wantSplit: boolean;
}) {
  // The version the form opened on (spec 011): the page may re-read the expense while the form is
  // open, but a change is made on what the user saw, so a newer save meets a conflict.
  const [expense] = useState(given);
  const sheetId = expense?.sheetId ?? sheet?.id ?? "";
  const back = expense ? `/expenses/${expense.id}` : home ? "/" : `/sheets/${sheetId}`;
  const offline = useOffline();
  // A new expense carries its id from the start, so saving it twice never makes two (spec 004).
  const [newId] = useState(() => pending?.id ?? crypto.randomUUID());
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
    picked?.sheetId === sheetId
      ? picked.id
      : (pending?.body.paidBy ?? expense?.paidBy ?? people.find((p) => p.isMe)?.id ?? null);

  const [initial] = useState(() => (pending ? pendingValues(pending) : toValues(expense)));
  const [amount, setAmount] = useState(initial.amount);
  const [item, setItem] = useState(initial.item);
  const [category, setCategory] = useState<Category | null>(initial.category);
  const [spentOn, setSpentOn] = useState(initial.spentOn);
  const [note, setNote] = useState(initial.note);
  const [errors, setErrors] = useState<FieldErrors>(() => (wantReady && expense ? check(initial, "ready") : {}));
  // Step 2 ("Chia tiền") opens directly only when the expense is already complete.
  // "sheet" is "Chọn sổ": a new expense without a sheet asks for one before it is saved.
  const [step, setStep] = useState<1 | 2 | "sheet">(() =>
    shared && wantSplit && expense && Object.keys(check(initial, "ready")).length === 0 ? 2 : 1,
  );
  // What "Chọn sổ" saves once a sheet is chosen: the button that opened it.
  const [wanted, setWanted] = useState<"ready" | "draft">("ready");
  const [creating, setCreating] = useState(false);
  // The step-2 choices, kept for going back and forth; they belong to one sheet.
  const [splitDraft, setSplitDraft] = useState<{ sheetId: string; split: SplitInput } | null>(() =>
    pending?.body.split ? { sheetId: pending.sheetId, split: pending.body.split } : null,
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

  /** "Lưu nháp" saves the split as chosen in step 2; an equal split with nobody chosen is left out. */
  function draftSplit(): SplitInput | undefined {
    const split = splitDraft?.sheetId === sheetId ? splitDraft.split : undefined;
    return split?.method === "equal" && split.participants.length === 0 ? undefined : split;
  }

  /** Saves into `to` when given (chosen at "Chọn sổ"), otherwise into the form's own sheet. */
  async function save(target: "ready" | "draft", split?: SplitInput, to?: Sheet) {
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
    const dest = to?.id ?? sheetId;
    try {
      // A shared sheet chosen at "Chọn sổ" has not loaded its people yet; the payer is "Bạn", the form's default.
      let payerId = payer;
      if (to && to.members > 1) {
        const path = `/api/sheets/${encodeURIComponent(dest)}/participants`;
        const res = await api<{ participants: Participant[] }>(path).catch((err: unknown) => {
          const kept = remembered<{ participants: Participant[] }>(path);
          if (kept && isNetworkFailure(err)) return kept;
          throw err;
        });
        payerId = res.participants.find((p) => p.isMe && !p.removed)?.id ?? null;
      }
      // Send a payer only when one was picked and it differs from the saved one, so a removed payer is kept.
      const paidBy = payerId !== null && payerId !== (expense?.paidBy ?? null) ? { paidBy: payerId } : {};
      if (expense) {
        // Spec 011: the change carries the version it was made on, so it never overwrites a newer one.
        const body: PendingBody = { ...fields, ...paidBy, status: target, ...(split ? { split } : {}) };
        const change = {
          id: expense.id,
          sheetId: expense.sheetId,
          body,
          savedAt: pending?.savedAt ?? Date.now(),
          error: null,
          gone: false,
          base: expense,
        };
        const detail = `/expenses/${expense.id}`;
        try {
          await api<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(expense.id)}`, { method: "PATCH", body: changeBody(body, expense) });
        } catch (err) {
          if (isNetworkFailure(err)) {
            // No connection: the change waits on the device.
            navigate(detail, { replace: true });
            putPending({ ...change, offline: true });
            return;
          }
          if (!isConflict(err)) throw err;
          // Someone saved first: nothing is overwritten, the user chooses.
          const kept = await withConflict({ ...change, offline: pending?.offline ?? false });
          navigate(kept.conflict ? `${detail}/conflict` : kept.error ? `${detail}/edit` : detail, { replace: true });
          putPending(kept);
          return;
        }
        navigate(detail, { replace: true });
        if (pending) {
          dropPending(pending.id);
          void syncNow();
        }
        buddyNotice("edit");
      } else {
        const body: PendingBody = { ...fields, ...paidBy, status: target, ...(split ? { split } : {}) };
        const there = `/sheets/${encodeURIComponent(dest)}?month=${monthOf(fields.spentOn)}`;
        let res: { expense: Expense };
        try {
          res = await api<{ expense: Expense }>(`/api/sheets/${encodeURIComponent(dest)}/expenses`, {
            method: "POST",
            body: { ...body, id: newId },
          });
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
          // No connection: the expense waits on the device (spec 004).
          navigate(there, { replace: true });
          putPending({ id: newId, sheetId: dest, body, savedAt: pending?.savedAt ?? Date.now(), error: null, gone: false });
          return;
        }
        navigate(there, { replace: true });
        if (pending) {
          dropPending(pending.id);
          void syncNow();
        }
        if (res.expense.status === "ready") void buddyReactTo(res.expense);
      }
    } catch (err) {
      const server = fieldErrors(err);
      if (server) {
        setErrors(server);
        // Anything but a split problem at step 2 belongs to a step-1 field.
        if (step !== 2 || Object.keys(server).some((k) => k !== "split")) setStep(1);
      } else if (guard(err)) return;
      else if (!(err instanceof ApiError) || isNetworkFailure(err)) setFailed("offline");
      else setFailed(err.status === 409 ? "conflict" : "other");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  /** No sheet yet: once the fields pass, "Chọn sổ" decides where the expense is saved. */
  function askSheet(target: "ready" | "draft") {
    const found = check({ amount, item, category, spentOn, note }, target);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setFailed(null);
    setWanted(target);
    setStep("sheet");
  }

  /** A sheet chosen (or just created) at "Chọn sổ": it becomes the form's sheet and the expense is saved there. */
  function choose(to: Sheet) {
    if (inFlight.current) return;
    onSheet?.(to);
    // A complete shared expense still needs its split.
    if (to.members > 1 && wanted === "ready") {
      setFailed(null);
      setStep(2);
    } else void save(wanted, undefined, to);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!sheetId) {
      askSheet("ready");
      return;
    }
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
    sheets && (sheet || sheets.length > 0) ? (
      <select
        className="sheet-pick"
        aria-label="Sổ"
        value={sheet?.id ?? ""}
        onChange={(e) => {
          const next = sheets.find((s) => s.id === e.target.value);
          if (next) onSheet?.(next);
        }}
      >
        {sheet ? null : (
          <option value="" disabled>
            Chưa chọn sổ
          </option>
        )}
        {sheets.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    ) : null;

  if (step === "sheet") {
    return (
      <main className="screen" style={{ gap: 14 }}>
        <div className="topbar">
          <button
            className="icon-btn"
            type="button"
            aria-label="Quay lại"
            onClick={() => {
              setFailed(null);
              setStep(1);
            }}
          >
            <Icon name="chevronLeft" />
          </button>
          <h1 className="page-title">Chọn sổ</h1>
        </div>
        {failed === "offline" ? <Alert>{OFFLINE}</Alert> : null}
        {failed === "other" || failed === "conflict" ? <Alert>{FAILED}</Alert> : null}
        <p className="lead" style={{ margin: 0 }}>
          Khoản chi sẽ được lưu vào sổ bạn chọn.
        </p>
        {sheets && sheets.length > 0 ? (
          <ul className="sheet-list">
            {sheets.map((s) => (
              <li key={s.id}>
                <SheetRow sheet={s} disabled={busy} onPick={() => choose(s)} />
              </li>
            ))}
          </ul>
        ) : null}
        <button className="btn outline" type="button" disabled={busy} onClick={() => setCreating(true)}>
          <Icon name="plus" />
          Sổ mới
        </button>
        {creating ? (
          <NewSheetDialog
            onClose={() => setCreating(false)}
            onCreated={(created) => {
              setCreating(false);
              choose(created);
            }}
          />
        ) : null}
      </main>
    );
  }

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
        <h1 className="page-title">
          {expense || pending ? "Sửa khoản chi" : shared ? "Khoản chi chung mới" : "Khoản chi mới"}
        </h1>
      </div>
      {offline ? (
        <div className="banner draft" role="status">
          <Icon name="cloudOff" />
          <span>
            Bạn đang ngoại tuyến. {expense ? "Thay đổi" : "Khoản chi"} được lưu trên thiết bị này và sẽ đồng bộ khi có mạng
            lại.
          </span>
        </div>
      ) : null}
      {pending?.error ? <Alert>{pending.error}</Alert> : null}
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
        {expense || pending ? (
          <div className="amount-sheet">
            {expense?.sheetName ?? sheet?.name}
            {shared ? " · bước 1/2" : ""}
          </div>
        ) : !picker ? (
          <div className="amount-sheet">Chưa chọn sổ</div>
        ) : shared ? (
          <div className="amount-sheet with-step">
            {picker}
            <span>· bước 1/2</span>
          </div>
        ) : (
          picker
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

      {pending ? <DropPending pending={pending} /> : null}
      <div className={`push-bottom form-actions${canDraft ? "" : " single"}`}>
        {canDraft ? (
          <button className="btn secondary" type="button" disabled={busy} onClick={() => (sheetId ? void save("draft", draftSplit()) : askSheet("draft"))}>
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

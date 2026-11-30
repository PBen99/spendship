import { useEffect, useState, type ReactNode } from "react";
import { formatAmount, formatMoney, parseAmount } from "@shared/money";
import { isBalanced, splitEqually, type SplitInput } from "@shared/splits";
import type { Participant } from "@shared/types";
import type { FieldErrors } from "../api";
import { Alert, FieldError, Icon } from "../components";
import { Avatar } from "../participants";

/** Text of an exact-mode field: empty and "0" are 0, anything else must parse like an amount. */
function partOf(text: string): { ok: true; minor: number } | { ok: false; error: string } {
  const t = text.trim();
  if (t === "" || t === "0") return { ok: true, minor: 0 };
  return parseAmount(t);
}

/**
 * Step 2 of a shared expense: who shares it and how much each person pays. `people` are in sheet
 * order; `initial` is the split the form starts from. Nothing is saved here; `onSave` hands the
 * balanced split back to the form.
 */
export function SplitStep({
  amount,
  item,
  payerName,
  people,
  initial,
  busy,
  errors,
  notice,
  onBack,
  onChange,
  onSave,
}: {
  amount: number;
  item: string;
  payerName: string;
  people: Participant[];
  initial: SplitInput;
  busy: boolean;
  errors: FieldErrors;
  notice?: ReactNode;
  onBack: () => void;
  /** Reports the current choices so the form can offer them again after going back. */
  onChange: (draft: SplitInput) => void;
  onSave: (split: SplitInput) => void;
}) {
  const [method, setMethod] = useState<"equal" | "exact">(initial.method);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    if (initial.method === "equal") return new Set(initial.participants);
    const ids = initial.shares.filter((s) => s.amount > 0).map((s) => s.participantId);
    return new Set(ids.length > 0 ? ids : people.filter((p) => !p.removed).map((p) => p.id));
  });
  const [texts, setTexts] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    const given = initial.method === "exact" ? new Map(initial.shares.map((s) => [s.participantId, s.amount])) : null;
    for (const p of people) out[p.id] = formatAmount(given?.get(p.id) ?? 0);
    return out;
  });

  const chosenIds = people.filter((p) => chosen.has(p.id)).map((p) => p.id);
  const equalShares = chosenIds.length > 0 ? splitEqually(amount, chosenIds) : [];
  const equalPart = new Map(equalShares.map((s) => [s.participantId, s.amount]));
  const leftover = chosenIds.length > 0 ? amount % chosenIds.length : 0;

  const parsed = people.map((p) => ({ p, part: partOf(texts[p.id] ?? "") }));
  const hasBadField = parsed.some((x) => !x.part.ok);
  const exactShares = parsed.map((x) => ({
    participantId: x.p.id,
    amount: x.part.ok ? x.part.minor : 0,
  }));

  const shares = method === "equal" ? equalShares : exactShares;
  const assigned = shares.reduce((sum, s) => sum + s.amount, 0);
  const delta = amount - assigned;
  const balanced = isBalanced(amount, shares);
  const canSave = !busy && balanced && !hasBadField && (method === "exact" || chosenIds.length > 0);

  const draft: SplitInput =
    method === "equal" ? { method: "equal", participants: chosenIds } : { method: "exact", shares: exactShares };
  const draftKey = JSON.stringify(draft);
  useEffect(() => {
    onChange(JSON.parse(draftKey) as SplitInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const ownerId = people.find((p) => p.isOwner)?.id;
  const label = (p: Participant) => (p.isOwner ? `${p.name} (bạn)` : p.name);
  const indexOf = (p: Participant) => people.indexOf(p);

  function pick(next: "equal" | "exact") {
    if (next === method) return;
    if (next === "exact") {
      // Start from the equal parts so the user only adjusts them.
      const out: Record<string, string> = {};
      for (const p of people) out[p.id] = formatAmount(equalPart.get(p.id) ?? 0);
      setTexts(out);
    }
    setMethod(next);
  }

  function toggle(id: string) {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  }

  function giveRestToOwner() {
    if (!ownerId) return;
    const own = parsed.find((x) => x.p.id === ownerId)?.part;
    const base = own && own.ok ? own.minor : 0;
    setTexts({ ...texts, [ownerId]: formatAmount(base + delta) });
  }

  function save() {
    if (!canSave) return;
    if (method === "equal") onSave({ method: "equal", participants: chosenIds });
    else
      onSave({
        method: "exact",
        shares: exactShares.filter((s) => s.amount > 0),
      });
  }

  let message = "Đã cân. Toàn bộ số tiền đã được chia.";
  if (delta > 0) message = `${formatMoney(delta)} chưa được chia. Các phần phải bằng tổng thì mới lưu được.`;
  if (delta < 0) message = `Các phần vượt tổng ${formatMoney(-delta)}. Hãy giảm một hoặc nhiều khoản.`;

  return (
    <div className="screen" style={{ gap: 16 }}>
      <div className="topbar">
        <button className="icon-btn" type="button" aria-label="Quay lại" onClick={onBack}>
          <Icon name="chevronLeft" />
        </button>
        <h1 className="page-title">Chia tiền</h1>
      </div>
      {notice}
      {errors.split ? <Alert>{errors.split}</Alert> : null}

      <div className="card split-head">
        <div>
          <div>
            {item} · {payerName} trả
          </div>
          <b>{formatMoney(amount)}</b>
        </div>
      </div>

      <div className="split-switch" role="group" aria-label="Cách chia">
        <button type="button" aria-pressed={method === "equal"} onClick={() => pick("equal")}>
          Chia đều
        </button>
        <button type="button" aria-pressed={method === "exact"} onClick={() => pick("exact")}>
          Chia theo mục
        </button>
      </div>

      {method === "equal" ? (
        <>
          <div className="split-list-head">
            <h2>Thành viên</h2>
            <span>
              Đã chọn {chosenIds.length}/{people.length}
            </span>
          </div>
          <ul className="split-list">
            {people.map((p) => {
              const on = chosen.has(p.id);
              return (
                <li key={p.id} className="split-row">
                  <button
                    type="button"
                    className="split-check"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`Gồm ${p.name}`}
                    onClick={() => toggle(p.id)}
                  >
                    <span className="split-box" aria-hidden="true">
                      {on ? <Icon name="check" size={14} /> : null}
                    </span>
                  </button>
                  <Avatar name={p.name} index={indexOf(p)} size={40} />
                  <div className={`split-name${on ? "" : " off"}`}>{label(p)}</div>
                  <div className={`split-part${on ? "" : " off"}`}>
                    {on ? formatMoney(equalPart.get(p.id) ?? 0) : "—"}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <div className="split-list-head">
            <h2>Số tiền mỗi người</h2>
            <span>₫</span>
          </div>
          <ul className="split-list">
            {parsed.map(({ p, part }) => {
              const bad = !part.ok;
              return (
                <li key={p.id} className="split-row exact">
                  <Avatar name={p.name} index={indexOf(p)} size={40} />
                  <div>
                    <label className="split-name" htmlFor={`sp-${p.id}`}>
                      {label(p)}
                    </label>
                  </div>
                  <div>
                    <div className={`split-amt${bad ? " invalid" : ""}`}>
                      <input
                        id={`sp-${p.id}`}
                        inputMode="numeric"
                        autoComplete="off"
                        value={texts[p.id] ?? ""}
                        aria-invalid={bad ? true : undefined}
                        aria-describedby={bad ? `sp-${p.id}-help` : undefined}
                        onChange={(e) => setTexts({ ...texts, [p.id]: e.target.value })}
                      />
                    </div>
                  </div>
                  {!part.ok ? (
                    <div style={{ gridColumn: "1 / -1" }}>
                      <FieldError id={`sp-${p.id}-help`}>{part.error}</FieldError>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className={`split-sum${balanced ? "" : " bad"}`}>
        <div>
          Tổng<b>{formatAmount(amount)}</b>
        </div>
        <div>
          Đã chia<b>{formatMoney(assigned)}</b>
        </div>
        <div>
          {delta < 0 ? "Thừa" : "Còn lại"}
          <b className={balanced ? "ok" : "bad"}>{formatMoney(Math.abs(delta))}</b>
        </div>
      </div>

      {method === "equal" && leftover > 0 ? (
        <p className="split-note">
          Phần dư {formatAmount(leftover)} ₫ được chuyển cho thành viên đầu tiên theo thứ tự trong sổ.
        </p>
      ) : null}

      {method === "exact" ? (
        <div className={`split-msg${balanced ? " ok" : ""}`} role="status">
          <Icon name={balanced ? "check" : "alert"} />
          <span>{message}</span>
          {delta > 0 && ownerId ? (
            <button type="button" onClick={giveRestToOwner}>
              Gán phần còn lại cho tôi
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="push-bottom">
        <button className="btn primary" type="button" disabled={!canSave} onClick={save}>
          Lưu cách chia
        </button>
      </div>
    </div>
  );
}

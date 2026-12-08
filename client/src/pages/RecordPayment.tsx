import { useState, type FormEvent } from "react";
import { PAYMENT_MESSAGES, paymentLimit, type PaymentMethod } from "@shared/balances";
import { localToday } from "@shared/dates";
import { formatAmount, formatMoney, parseAmount } from "@shared/money";
import type { Balance, Balances, Claim, Sheet } from "@shared/types";
import { api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { pairTitle, useSettleView, type People } from "../balances";
import { Alert, Field, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { Avatar } from "../participants";
import { Link, navigate, useLocation } from "../router";
import { useSettleData } from "./SettleUp";

type Params = Record<string, string>;

/** "Ghi nhận thanh toán": record that `from` paid `to`, prefilled with the suggested transfer. */
export function RecordPayment({ params }: { params: Params }) {
  const id = params.id!;
  const { search } = useLocation();
  const claimId = search.get("claim");
  const { data, error, notFound, reload } = useSettleData(id, false);
  // Opened from "Xác nhận" on a claim (spec 008): the claim's amount and date prefill the form.
  const claimsRes = useApi<{ claims: Claim[] }>(claimId ? `/api/sheets/${encodeURIComponent(id)}/claims` : null);
  if (notFound) return <NotFound />;
  const failure = error ?? claimsRes.error;
  if (failure) return <LoadError error={failure} reload={reload} />;
  if (!data || (claimId && !claimsRes.data)) return <Loading full />;
  const claim = claimsRes.data?.claims.find((cl) => cl.id === claimId) ?? null;
  return (
    <RecordBody
      id={id}
      sheet={data.sheet}
      balances={data.balances}
      fromId={search.get("from") ?? ""}
      toId={search.get("to") ?? ""}
      claim={claim}
    />
  );
}

type ClaimPrefill = Claim | null;

function RecordBody({
  id,
  sheet,
  balances,
  fromId,
  toId,
  claim,
}: {
  id: string;
  sheet: Sheet;
  balances: Balances;
  fromId: string;
  toId: string;
  claim: ClaimPrefill;
}) {
  const { people, transfers } = useSettleView(balances);
  const from = people.get(fromId);
  const to = people.get(toId);
  if (!from || !to || fromId === toId) return <NotFound />;
  const limit = paymentLimit(from.balance, to.balance);
  // The suggested transfer for this pair, or what may still be paid when the pair is no longer suggested.
  const owed = transfers.find((t) => t.from === fromId && t.to === toId)?.amount ?? limit;
  return <RecordForm id={id} sheet={sheet} people={people} from={from} to={to} limit={limit} owed={owed} claim={claim} />;
}

function RecordForm({
  id,
  sheet,
  people,
  from,
  to,
  limit,
  owed,
  claim,
}: {
  id: string;
  sheet: Sheet;
  people: People;
  from: Balance;
  to: Balance;
  limit: number;
  owed: number;
  claim: ClaimPrefill;
}) {
  const back = `/sheets/${encodeURIComponent(id)}/settle`;
  const guard = useSessionGuard();

  const prefill = claim?.amount ?? owed;
  const [amountText, setAmountText] = useState(prefill > 0 ? formatAmount(prefill) : "");
  const [method, setMethod] = useState<PaymentMethod>("bank");
  const [paidOn, setPaidOn] = useState(localToday(claim ? new Date(claim.createdAt) : new Date()));
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const iReceive = to.participant.isMe;
  // Spec 010: the people in the payment who have an account hear of it, apart from the user.
  const told = [from.participant, to.participant].filter((p) => p.member && !p.isMe).map((p) => p.name);
  const emptyMessage = iReceive ? "Nhập số tiền bạn đã nhận." : "Nhập số tiền đã trả.";
  const parsed = parseAmount(amountText);

  function amountProblem(): string | null {
    if (!parsed.ok) return parsed.error === PAYMENT_MESSAGES.amount ? emptyMessage : parsed.error;
    if (parsed.minor > limit) return PAYMENT_MESSAGES.over(limit);
    return null;
  }

  // Live help under the amount: full, partial, or the problem once the user typed something.
  let help: string | null = null;
  if (parsed.ok && parsed.minor <= limit) {
    help = parsed.minor >= owed ? "Đã thanh toán đủ khoản này." : `Thanh toán một phần. Còn ${formatMoney(owed - parsed.minor)} cần chuyển.`;
  }
  const liveError = errors.amount ?? (amountText.trim() !== "" ? amountProblem() : null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailed(null);
    const problem = amountProblem();
    if (problem || !parsed.ok) {
      setErrors({ amount: problem ?? emptyMessage });
      return;
    }
    setBusy(true);
    try {
      await api(`/api/sheets/${encodeURIComponent(id)}/payments`, {
        method: "POST",
        body: {
          from: from.participant.id,
          to: to.participant.id,
          amount: parsed.minor,
          method,
          paidOn,
          note,
          ...(claim ? { claimId: claim.id } : {}),
        },
      });
      navigate(back, { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else if (!guard(err)) setFailed(failureText(err));
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Ghi nhận thanh toán</h1>
      </div>
      <div className="record-head">
        <Avatar name={from.participant.name} index={from.participant.position} size={48} />
        <div className="member-name">{pairTitle(people, { from: from.participant.id, to: to.participant.id }, "trả")}</div>
        <div className="member-sub">{sheet.name} · khoản cần chuyển</div>
        <div className="detail-amount">{formatMoney(owed)}</div>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      {errors.to ? <Alert>{errors.to}</Alert> : null}
      <form className="form" onSubmit={submit} noValidate>
        <Field
          id="rp-amount"
          label={iReceive ? "Số tiền đã nhận (₫)" : "Số tiền đã trả (₫)"}
          inputMode="numeric"
          autoComplete="off"
          value={amountText}
          error={liveError}
          okMessage={liveError ? null : help}
          onChange={(e) => {
            setAmountText(e.target.value);
            if (errors.amount) setErrors({ ...errors, amount: undefined });
          }}
          trailing={
            <button type="button" className="field-action" onClick={() => setAmountText(formatAmount(owed))} disabled={owed === 0}>
              Đủ số tiền
            </button>
          }
        />
        <div className="field">
          <span className="label" id="rp-method-label">
            Trả bằng cách nào?
          </span>
          <div className="split-switch" role="group" aria-labelledby="rp-method-label">
            {(["bank", "cash"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}>
                {m === "bank" ? "Chuyển khoản" : "Tiền mặt"}
              </button>
            ))}
          </div>
          {errors.method ? <p className="help error">{errors.method}</p> : null}
        </div>
        <Field
          id="rp-date"
          label="Ngày"
          icon="calendar"
          type="date"
          value={paidOn}
          error={errors.paidOn}
          onChange={(e) => setPaidOn(e.target.value)}
        />
        <Field
          id="rp-note"
          label="Ghi chú (không bắt buộc)"
          icon="note"
          value={note}
          error={errors.note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="push-bottom">
          <p className="center-text">
            {told.length > 0 ? `${told.join(" và ")} sẽ nhận được thông báo. ` : ""}Bạn có thể hoàn tác khoản này trong Lịch sử.
          </p>
          <button className="btn primary" type="submit" disabled={busy}>
            Xác nhận thanh toán
          </button>
        </div>
      </form>
    </main>
  );
}

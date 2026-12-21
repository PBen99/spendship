import { useState } from "react";
import { METHOD_LABELS, type Transfer } from "@shared/balances";
import { localToday, shortDate, updatedTime } from "@shared/dates";
import { formatMoney } from "@shared/money";
import type { Account, Balance, Balances, Claim, Payment, PaymentInfo, Sheet } from "@shared/types";
import { maskAccount, vietqrPayload } from "@shared/vietqr";
import { api, failureText, useApi } from "../api";
import { balanceTone, pairTitle, signedMoney, transferTone, useSettleView, type People } from "../balances";
import { Alert, ConfirmDialog, Dialog, DialogClose, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { Avatar, payerName } from "../participants";
import { QrCode, ShareQrButton } from "../qr";
import { Link, useLocation } from "../router";

type Params = Record<string, string>;

const HISTORY_SIZE = 5;

/** Everything the settle-up pages need about one sheet; payment info only when `withInfo`. */
export function useSettleData(id: string, withInfo = true) {
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}`);
  const balancesRes = useApi<Balances>(`/api/sheets/${encodeURIComponent(id)}/balances`);
  const infoRes = useApi<{ paymentInfo: PaymentInfo | null }>(withInfo ? "/api/me/payment-info" : null);
  const error = sheetRes.error || balancesRes.error || infoRes.error;
  const reload = () => {
    sheetRes.reload();
    balancesRes.reload();
    infoRes.reload();
  };
  const notFound = sheetRes.error?.status === 404 || balancesRes.error?.status === 404;
  const data =
    sheetRes.data && balancesRes.data && (infoRes.data || !withInfo)
      ? { sheet: sheetRes.data.sheet, balances: balancesRes.data, info: infoRes.data?.paymentInfo ?? null }
      : null;
  return { data, error, notFound, reload };
}

/** "Thanh toán": the fewest transfers that settle the sheet, each person's balance, payment info, history. */
export function SettleUp({ params }: { params: Params }) {
  const id = params.id!;
  const { data, error, notFound, reload } = useSettleData(id);
  if (notFound) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;
  return <SettleBody id={id} sheet={data.sheet} balances={data.balances} info={data.info} reload={reload} />;
}

function SettleBody({
  id,
  sheet,
  balances,
  info,
  reload,
}: {
  id: string;
  sheet: Sheet;
  balances: Balances;
  info: PaymentInfo | null;
  reload(): void;
}) {
  const { path, search } = useLocation();
  const showAll = search.get("all") === "1";
  const guard = useSessionGuard();
  const base = `/sheets/${encodeURIComponent(id)}`;
  const { people, transfers } = useSettleView(balances);
  const uneven = balances.balances.filter((b) => b.balance !== 0);
  const today = localToday();

  const [open, setOpen] = useState<string | null>(null);
  const [qr, setQr] = useState<{ t: Transfer; account: Account | PaymentInfo } | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [undo, setUndo] = useState<Payment | null>(null);
  const claimsRes = useApi<{ claims: Claim[]; sent: Claim[] }>(`/api/sheets/${encodeURIComponent(id)}/claims`);
  const [dismiss, setDismiss] = useState<Claim | null>(null);
  const [claiming, setClaiming] = useState<Transfer | null>(null);
  const isOwner = sheet.role === "owner";
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function undoConfirmed(p: Payment) {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/payments/${encodeURIComponent(p.id)}`, { method: "DELETE" });
      setUndo(null);
      reload();
    } catch (err) {
      setUndo(null);
      if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  async function dismissConfirmed(cl: Claim) {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/sheets/${encodeURIComponent(id)}/claims/${encodeURIComponent(cl.id)}/dismiss`, { method: "POST" });
      setDismiss(null);
      claimsRes.reload();
    } catch (err) {
      setDismiss(null);
      if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  /** "Tôi đã trả ‹tên›" (spec 009): tells the receiver, who records the payment. */
  async function claimConfirmed(t: Transfer) {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/sheets/${encodeURIComponent(id)}/claims`, { method: "POST", body: { toParticipantId: t.to, amount: t.amount } });
      setClaiming(null);
      claimsRes.reload();
    } catch (err) {
      setClaiming(null);
      if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  const claims = claimsRes.data?.claims ?? [];
  const sent = claimsRes.data?.sent ?? [];
  const history = showAll ? balances.payments : balances.payments.slice(0, HISTORY_SIZE);

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={base} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Thanh toán</h1>
        {isOwner ? (
          <Link className="icon-btn" href={`${base}/settle/share`} aria-label="Chia sẻ tóm tắt">
            <Icon name="share" />
          </Link>
        ) : (
          <span />
        )}
      </div>
      <p className="page-sub">
        {sheet.name} · {transfers.length > 0 ? `${transfers.length} khoản cần chuyển` : "đã thanh toán xong"}
      </p>
      {failed ? <Alert>{failed}</Alert> : null}

      {claims.length > 0 ? (
        <section className="settle-section" aria-labelledby="settle-claims">
          <div className="section-head">
            <h2 id="settle-claims">Chờ xác nhận</h2>
          </div>
          <ul className="claim-list">
            {claims.map((cl) => {
              const who = people.get(cl.participantId)?.participant;
              const name = who?.name ?? "";
              const pay = `${base}/settle/pay?from=${encodeURIComponent(cl.participantId)}&to=${encodeURIComponent(cl.to)}&claim=${encodeURIComponent(cl.id)}`;
              return (
                <li key={cl.id} className="claim">
                  <Avatar name={name} index={who?.position ?? 1} size={40} />
                  <div>
                    <div className="member-name">
                      {name} báo đã trả bạn {formatMoney(cl.amount)}
                    </div>
                    <div className="member-sub">{updatedTime(cl.createdAt)}</div>
                  </div>
                  <div className="claim-actions">
                    <button type="button" className="btn secondary" onClick={() => setDismiss(cl)}>
                      Bỏ qua
                    </button>
                    <Link className="btn primary" href={pay}>
                      Xác nhận
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {transfers.length === 0 ? (
        <section className="empty" aria-labelledby="settle-empty">
          <span className="empty-icon">
            <Icon name="check" size={32} />
          </span>
          <h2 id="settle-empty">Đã thanh toán xong</h2>
          <p>Không ai nợ ai trong sổ này.</p>
        </section>
      ) : (
        <ul className="transfer-list">
          {transfers.map((t) => {
            const key = `${t.from}-${t.to}`;
            const from = people.get(t.from)!.participant;
            const to = people.get(t.to)!.participant;
            const tone = transferTone(people, t);
            const expanded = open === key;
            const toMe = tone === "positive";
            const fromMe = tone === "negative";
            // "Mã QR": the viewer's own account when they receive, the receiver's when the viewer pays a member.
            const account = toMe ? info : fromMe && to.member ? (balances.accounts[t.to] ?? null) : null;
            // The owner records any payment, a member the ones they receive (spec 009).
            const canRecord = isOwner || toMe;
            // A member who pays another member tells them; a name-only receiver's payment is the owner's to record.
            const canClaim = fromMe && to.member && !isOwner;
            const claim = sent.find((cl) => cl.to === t.to);
            return (
              <li key={key} className="transfer">
                <div className="transfer-head">
                  <Avatar name={from.name} index={from.position} size={40} />
                  <div>
                    <div className="member-name">{pairTitle(people, t, "trả")}</div>
                    {tone === "" ? <div className="member-sub">Giữa các thành viên khác</div> : null}
                  </div>
                  <div className={`transfer-amount ${tone}`}>{formatMoney(t.amount)}</div>
                </div>
                {expanded ? (
                  <div className="transfer-detail" id={`td-${key}`}>
                    {[people.get(t.from)!, people.get(t.to)!].map((b) => (
                      <BalanceDetail key={b.participant.id} b={b} />
                    ))}
                  </div>
                ) : null}
                <div className="transfer-actions">
                  <button
                    type="button"
                    className="btn secondary small"
                    aria-expanded={expanded}
                    aria-controls={`td-${key}`}
                    onClick={() => setOpen(expanded ? null : key)}
                  >
                    Chi tiết
                  </button>
                  {account ? (
                    <button type="button" className="btn secondary small" onClick={() => setQr({ t, account })}>
                      Mã QR
                    </button>
                  ) : null}
                  {canRecord ? (
                    <Link
                      className="btn primary small"
                      href={`${base}/settle/pay?from=${encodeURIComponent(t.from)}&to=${encodeURIComponent(t.to)}`}
                    >
                      Đánh dấu đã trả
                    </Link>
                  ) : canClaim && !claim ? (
                    <button type="button" className="btn primary small" onClick={() => setClaiming(t)}>
                      Tôi đã trả {to.name}
                    </button>
                  ) : null}
                </div>
                {canClaim && claim ? (
                  <p className="member-sub claim-sent">
                    Đã báo trả {formatMoney(claim.amount)} · chờ {to.name} xác nhận.
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {uneven.length > 0 ? (
        <section className="settle-section" aria-labelledby="settle-balances">
          <div className="section-head">
            <h2 id="settle-balances">Số dư từng người</h2>
          </div>
          <ul className="detail-card">
            {uneven.map((b) => (
              <li key={b.participant.id} className="detail-row">
                <span>{payerName(b.participant)}</span>
                <span className={balanceTone(b.balance)}>
                  {signedMoney(b.balance)} {b.balance > 0 ? "sẽ nhận" : "cần trả"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="pay-info-card">
        {info ? (
          <QrCode payload={vietqrPayload({ bin: info.bankBin, accountNumber: info.accountNumber })} label="Mã QR thanh toán" size={92} />
        ) : null}
        <div>
          <div className="member-name">Thông tin thanh toán của bạn</div>
          <div className="member-sub">
            {info
              ? `${info.bankName} ${maskAccount(info.accountNumber)}. Thành viên có thể quét mã này để trả bạn.`
              : "Thêm tài khoản ngân hàng để thành viên quét mã trả bạn."}
          </div>
          <Link className="link" href={`/payment-info?back=${encodeURIComponent(path)}`}>
            {info ? "Sửa thông tin thanh toán" : "Thêm thông tin thanh toán"}
          </Link>
          {info ? (
            <ShareQrButton
              payload={vietqrPayload({ bin: info.bankBin, accountNumber: info.accountNumber })}
              caption={[info.bankName, info.accountNumber, info.accountName]}
            />
          ) : null}
        </div>
      </section>

      {balances.payments.length > 0 ? (
        <section className="settle-section" aria-labelledby="settle-history">
          <div className="section-head">
            <h2 id="settle-history">Lịch sử</h2>
            {!showAll && balances.payments.length > HISTORY_SIZE ? (
              <Link className="link" href={`${base}/settle?all=1`}>
                Xem tất cả
              </Link>
            ) : null}
          </div>
          <ul className="history-list">
            {history.map((p) => (
              <li key={p.id}>
                <button type="button" className="history-row" onClick={() => setPayment(p)}>
                  <span className="sheet-icon">
                    <Icon name="check" />
                  </span>
                  <span>
                    <span className="member-name">{pairTitle(people, p, "đã trả")}</span>
                    <span className="member-sub">
                      {shortDate(p.paidOn, today)} · {METHOD_LABELS[p.method]}
                    </span>
                  </span>
                  <span className="transfer-amount">{formatMoney(p.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {qr ? (
        <Dialog title="Mã QR" text={`${pairTitle(people, qr.t, "trả")} ${formatMoney(qr.t.amount)}`} onClose={() => setQr(null)}>
          <div className="qr-dialog">
            <QrCode
              payload={vietqrPayload({
                bin: qr.account.bankBin,
                accountNumber: qr.account.accountNumber,
                amount: qr.t.amount,
                note: `${sheet.name} ${people.get(qr.t.from)?.participant.name ?? ""}`,
              })}
              label="Mã QR thanh toán"
              size={220}
            />
            <span className="member-sub">
              {qr.account.bankName} {maskAccount(qr.account.accountNumber)}
            </span>
          </div>
          <div className="dialog-actions">
            <DialogClose className="btn primary">Đóng</DialogClose>
          </div>
        </Dialog>
      ) : null}

      {payment ? (
        <PaymentDialog
          people={people}
          payment={payment}
          today={today}
          onUndo={() => {
            setUndo(payment);
            setPayment(null);
          }}
          onClose={() => setPayment(null)}
        />
      ) : null}

      {claiming ? (
        <Dialog
          title={`Báo đã trả ${formatMoney(claiming.amount)} cho ${people.get(claiming.to)?.participant.name ?? ""}?`}
          onClose={() => setClaiming(null)}
        >
          <div className="dialog-actions">
            <DialogClose className="btn secondary">Chưa</DialogClose>
            <button type="button" className="btn primary" disabled={busy} onClick={() => claimConfirmed(claiming)}>
              Đã trả
            </button>
          </div>
        </Dialog>
      ) : null}

      {dismiss ? (
        <ConfirmDialog
          title={`Bỏ qua báo trả của ${people.get(dismiss.participantId)?.participant.name ?? ""}?`}
          text="Không có khoản thanh toán nào được ghi."
          confirmLabel="Bỏ qua"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => dismissConfirmed(dismiss)}
          onCancel={() => setDismiss(null)}
        />
      ) : null}

      {undo ? (
        <ConfirmDialog
          title="Hoàn tác thanh toán này?"
          text="Số dư sẽ được tính lại như chưa trả."
          confirmLabel="Hoàn tác"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => undoConfirmed(undo)}
          onCancel={() => setUndo(null)}
        />
      ) : null}
    </main>
  );
}

function BalanceDetail({ b }: { b: Balance }) {
  const name = b.participant.isMe ? "bạn" : b.participant.name;
  return (
    <div className="detail-card">
      <div className="detail-row">
        <span>{payerName(b.participant)}</span>
        <span />
      </div>
      <div className="detail-row">
        <span>Đã chi</span>
        <span>{formatMoney(b.paid)}</span>
      </div>
      <div className="detail-row">
        <span>Phần của {name}</span>
        <span>{formatMoney(b.share)}</span>
      </div>
      {b.sent > 0 ? (
        <div className="detail-row">
          <span>Đã trả</span>
          <span>{formatMoney(b.sent)}</span>
        </div>
      ) : null}
      {b.received > 0 ? (
        <div className="detail-row">
          <span>Đã nhận</span>
          <span>{formatMoney(b.received)}</span>
        </div>
      ) : null}
      <div className="detail-row">
        <span>Số dư</span>
        <span className={balanceTone(b.balance)}>{signedMoney(b.balance)}</span>
      </div>
    </div>
  );
}

function PaymentDialog({
  people,
  payment: p,
  today,
  onUndo,
  onClose,
}: {
  people: People;
  payment: Payment;
  today: string;
  onUndo(): void;
  onClose(): void;
}) {
  return (
    <Dialog
      title={pairTitle(people, p, "đã trả")}
      text={`${formatMoney(p.amount)} · ${shortDate(p.paidOn, today)} · ${METHOD_LABELS[p.method]}`}
      onClose={onClose}
    >
      {p.note ? <p className="payment-note">{p.note}</p> : null}
      <div className="dialog-actions">
        {p.canUndo ? (
          <button type="button" className="btn secondary danger" onClick={onUndo}>
            Hoàn tác thanh toán
          </button>
        ) : null}
        <DialogClose className="btn primary">Đóng</DialogClose>
      </div>
    </Dialog>
  );
}

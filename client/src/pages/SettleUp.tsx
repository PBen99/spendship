import { useState } from "react";
import { METHOD_LABELS, type Transfer } from "@shared/balances";
import { localToday } from "@shared/dates";
import { formatMoney } from "@shared/money";
import type { Balance, Balances, Payment, PaymentInfo, Sheet } from "@shared/types";
import { maskAccount, vietqrPayload } from "@shared/vietqr";
import { api, failureText, useApi } from "../api";
import {
  orderTransfers,
  paymentTitle,
  peopleOf,
  shortDate,
  signedMoney,
  transferTitle,
  transferTone,
  transfersOf,
  type People,
} from "../balances";
import { Alert, ConfirmDialog, Dialog, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { Avatar } from "../participants";
import { QrCode } from "../qr";
import { Link, useLocation } from "../router";

type Params = Record<string, string>;

const HISTORY_SIZE = 5;

/** Everything the settle-up pages need about one sheet. */
export function useSettleData(id: string) {
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}`);
  const balancesRes = useApi<Balances>(`/api/sheets/${encodeURIComponent(id)}/balances`);
  const infoRes = useApi<{ paymentInfo: PaymentInfo | null }>("/api/me/payment-info");
  const error = sheetRes.error || balancesRes.error || infoRes.error;
  const reload = () => {
    sheetRes.reload();
    balancesRes.reload();
    infoRes.reload();
  };
  const notFound = sheetRes.error?.status === 404 || balancesRes.error?.status === 404;
  const data =
    sheetRes.data && balancesRes.data && infoRes.data
      ? { sheet: sheetRes.data.sheet, balances: balancesRes.data, info: infoRes.data.paymentInfo }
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
  const people = peopleOf(balances);
  const transfers = orderTransfers(people, transfersOf(balances));
  const byId = new Map(balances.balances.map((b) => [b.participant.id, b]));
  const uneven = balances.balances.filter((b) => b.balance !== 0);
  const today = localToday();

  const [open, setOpen] = useState<string | null>(null);
  const [qr, setQr] = useState<Transfer | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [undo, setUndo] = useState<Payment | null>(null);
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

  const history = showAll ? balances.payments : balances.payments.slice(0, HISTORY_SIZE);
  const backHere = encodeURIComponent(path);

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={base} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Thanh toán</h1>
        <Link className="icon-btn" href={`${base}/settle/share`} aria-label="Chia sẻ tóm tắt">
          <Icon name="share" />
        </Link>
      </div>
      <p className="page-sub">
        {sheet.name} · {transfers.length > 0 ? `${transfers.length} khoản cần chuyển` : "đã thanh toán xong"}
      </p>
      {failed ? <Alert>{failed}</Alert> : null}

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
            const from = people.get(t.from)!;
            const tone = transferTone(people, t);
            const expanded = open === key;
            const toOwner = people.get(t.to)?.isOwner === true;
            return (
              <li key={key} className="transfer">
                <div className="transfer-head">
                  <Avatar name={from.name} index={from.position} size={40} />
                  <div>
                    <div className="member-name">{transferTitle(people, t)}</div>
                    {tone === "" ? <div className="member-sub">Giữa các thành viên khác</div> : null}
                  </div>
                  <div className={`transfer-amount ${tone}`}>{formatMoney(t.amount)}</div>
                </div>
                {expanded ? (
                  <div className="transfer-detail" id={`td-${key}`}>
                    {[byId.get(t.from)!, byId.get(t.to)!].map((b) => (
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
                  {toOwner && info ? (
                    <button type="button" className="btn secondary small" onClick={() => setQr(t)}>
                      Mã QR
                    </button>
                  ) : null}
                  <Link
                    className="btn primary small"
                    href={`${base}/settle/pay?from=${encodeURIComponent(t.from)}&to=${encodeURIComponent(t.to)}`}
                  >
                    Đánh dấu đã trả
                  </Link>
                </div>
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
                <span>{b.participant.isOwner ? "Bạn" : b.participant.name}</span>
                <span className={b.balance > 0 ? "positive" : "negative"}>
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
          {info ? (
            <>
              <div className="member-sub">
                {info.bankName} {maskAccount(info.accountNumber)}. Thành viên có thể quét mã này để trả bạn.
              </div>
              <Link className="link" href={`/payment-info?back=${backHere}`}>
                Sửa thông tin thanh toán
              </Link>
            </>
          ) : (
            <>
              <div className="member-sub">Thêm tài khoản ngân hàng để thành viên quét mã trả bạn.</div>
              <Link className="link" href={`/payment-info?back=${backHere}`}>
                Thêm thông tin thanh toán
              </Link>
            </>
          )}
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
                    <span className="member-name">{paymentTitle(people, p)}</span>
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

      {qr && info ? (
        <Dialog title="Mã QR" text={`${transferTitle(people, qr)} ${formatMoney(qr.amount)}`} onClose={() => setQr(null)}>
          <div className="qr-dialog">
            <QrCode
              payload={vietqrPayload({
                bin: info.bankBin,
                accountNumber: info.accountNumber,
                amount: qr.amount,
                note: `${sheet.name} ${people.get(qr.from)?.name ?? ""}`,
              })}
              label="Mã QR thanh toán"
              size={220}
            />
            <span className="member-sub">
              {info.bankName} {maskAccount(info.accountNumber)}
            </span>
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn primary" onClick={() => setQr(null)}>
              Đóng
            </button>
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
  const name = b.participant.isOwner ? "bạn" : b.participant.name;
  return (
    <div className="detail-card">
      <div className="detail-row">
        <span>{b.participant.isOwner ? "Bạn" : b.participant.name}</span>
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
        <span className={b.balance > 0 ? "positive" : b.balance < 0 ? "negative" : ""}>{signedMoney(b.balance)}</span>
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
      title={paymentTitle(people, p)}
      text={`${formatMoney(p.amount)} · ${shortDate(p.paidOn, today)} · ${METHOD_LABELS[p.method]}`}
      onClose={onClose}
    >
      {p.note ? <p className="payment-note">{p.note}</p> : null}
      <div className="dialog-actions">
        <button type="button" className="btn secondary danger" onClick={onUndo}>
          Hoàn tác thanh toán
        </button>
        <button type="button" className="btn primary" onClick={onClose}>
          Đóng
        </button>
      </div>
    </Dialog>
  );
}

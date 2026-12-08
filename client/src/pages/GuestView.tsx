// The guest page of a read-only link (spec 008): opens without an account, shows one person's part of a
// shared sheet, how to pay the owner, and lets them say they have paid.
import { useEffect, useMemo, useState } from "react";
import { fewestTransfers, type Transfer } from "@shared/balances";
import { updatedTime } from "@shared/dates";
import { formatMoney } from "@shared/money";
import type { GuestView as View } from "@shared/types";
import { maskAccount, vietqrPayload } from "@shared/vietqr";
import { ApiError, api, failureText, fieldErrors, useApi } from "../api";
import { balanceTone } from "../balances";
import { Alert, Dialog, DialogClose, LoadError, Loading } from "../components";
import { Avatar } from "../participants";
import { QrCode } from "../qr";
import { Link, useLocation } from "../router";

type Person = View["people"][number];

const choiceKey = (token: string) => `spendship-view-${token}`;

function readChoice(token: string): string | null {
  try {
    return localStorage.getItem(choiceKey(token));
  } catch {
    return null;
  }
}

function storeChoice(token: string, id: string) {
  try {
    localStorage.setItem(choiceKey(token), id);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}

/** Search engines are asked not to list the page while it is open. */
export function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}

export function GuestView({ params }: { params: Record<string, string> }) {
  const token = params.token!;
  useNoIndex();
  const res = useApi<View>(`/api/view/${encodeURIComponent(token)}`);
  if (res.error instanceof ApiError && res.error.status === 404) return <InvalidLink />;
  if (res.error) return <LoadError error={res.error} reload={res.reload} />;
  if (!res.data) return <Loading full />;
  return <GuestBody token={token} view={res.data} reload={res.reload} />;
}

function InvalidLink() {
  return (
    <main className="screen center">
      <h1 className="title" style={{ margin: 0, textAlign: "center" }}>
        Liên kết không còn dùng được
      </h1>
      <p className="center-text">Liên kết đã hết hạn hoặc đã bị thu hồi. Hãy hỏi người gửi để lấy liên kết mới.</p>
    </main>
  );
}

function GuestBody({ token, view, reload }: { token: string; view: View; reload: () => void }) {
  const { search } = useLocation();
  const guests = view.people.filter((p) => !p.isOwner);
  const owner = view.people.find((p) => p.isOwner);
  const ownerName = view.sheet.ownerName;
  const valid = (id: string | null) => (id && guests.some((p) => p.id === id) ? id : null);
  const [picked, setPicked] = useState<string | null>(() => valid(search.get("as")) ?? valid(readChoice(token)));

  const transfers = useMemo(
    () => fewestTransfers(view.people.map((p) => ({ id: p.id, balance: p.balance }))),
    [view.people],
  );
  const person = guests.find((p) => p.id === picked) ?? null;

  function pick(id: string) {
    setPicked(id);
    storeChoice(token, id);
  }

  return (
    <main className="screen guest">
      <header className="guest-head">
        <div className="guest-brand">
          <span>SPENDSHIP</span>
          <span className="guest-chip">Chỉ xem</span>
        </div>
        <h1 className="page-title">{view.sheet.name}</h1>
        <p className="page-sub">
          {ownerName} chia sẻ · cập nhật {updatedTime(view.sheet.activityAt)}
        </p>
      </header>

      <section className="guest-section" aria-labelledby="guest-who">
        <h2 id="guest-who">Bạn là ai?</h2>
        <div className="chips">
          {guests.map((p) => (
            <button
              key={p.id}
              type="button"
              className="guest-person"
              aria-pressed={p.id === picked}
              onClick={() => pick(p.id)}
            >
              <Avatar name={p.name} index={view.people.indexOf(p)} size={32} />
              {p.name}
            </button>
          ))}
        </div>
        {person ? null : <p className="member-sub">Chọn tên của bạn để xem phần của bạn.</p>}
      </section>

      {person && owner ? (
        <PersonPart
          token={token}
          view={view}
          person={person}
          owner={owner}
          transfers={transfers}
          reload={reload}
        />
      ) : null}

      <section className="card guest-signup">
        <div>
          <b>Muốn tự thêm khoản chi?</b>
          <p className="member-sub">Tạo tài khoản miễn phí và giữ lại lịch sử của bạn.</p>
        </div>
        <Link className="btn secondary inline" href="/signup">
          Đăng ký
        </Link>
      </section>
    </main>
  );
}

function PersonPart({
  token,
  view,
  person,
  owner,
  transfers,
  reload,
}: {
  token: string;
  view: View;
  person: Person;
  owner: Person;
  transfers: readonly Transfer[];
  reload: () => void;
}) {
  const ownerName = view.sheet.ownerName;
  const nameOf = (id: string) => (id === owner.id ? ownerName : (view.people.find((p) => p.id === id)?.name ?? ""));
  const pays = transfers.filter((t) => t.from === person.id);
  const gets = transfers.filter((t) => t.to === person.id);
  const toOwner = pays.find((t) => t.to === owner.id) ?? null;
  const mine = view.expenses.filter((e) => e.parts[person.id] !== undefined);

  const { label, amount } = headline(pays, gets, nameOf);

  // Lines under the amount: other people to ask, or who pays this person.
  const lines = [
    ...pays
      .filter((t) => t.to !== owner.id)
      .map((t) => `${nameOf(t.to)} ${formatMoney(t.amount)} · hỏi ${nameOf(t.to)} để biết chi tiết`),
    ...(pays.length > 1 && toOwner ? [`${ownerName} ${formatMoney(toOwner.amount)}`] : []),
    ...gets.map((t) => `${nameOf(t.from)} trả bạn ${formatMoney(t.amount)}`),
  ];

  return (
    <>
      <section className="guest-owes" aria-live="polite">
        <span className="guest-owes-label">{label}</span>
        {amount !== 0 ? (
          <b className={`guest-owes-amount ${balanceTone(amount)}`}>{formatMoney(Math.abs(amount))}</b>
        ) : (
          <span>Sổ này đã cân bằng với bạn.</span>
        )}
        {lines.map((l) => (
          <span key={l} className="member-sub">
            {l}
          </span>
        ))}
        {toOwner && view.payment ? (
          <div className="guest-pay">
            <QrCode
              payload={vietqrPayload({
                bin: view.payment.bankBin,
                accountNumber: view.payment.accountNumber,
                amount: toOwner.amount,
                note: `${view.sheet.name} ${person.name}`,
              })}
              label="Mã QR thanh toán"
              size={180}
            />
            <span>
              Chuyển khoản đến {view.payment.bankName} {maskAccount(view.payment.accountNumber)}
            </span>
            <span className="member-sub">Quét mã QR trong ứng dụng ngân hàng</span>
          </div>
        ) : null}
        {toOwner ? (
          <ClaimButton token={token} view={view} person={person} amount={toOwner.amount} reload={reload} />
        ) : null}
      </section>

      <section className="guest-section" aria-labelledby="guest-list">
        <h2 id="guest-list">Khoản chi của {person.name}</h2>
        {mine.length === 0 ? (
          <p className="member-sub">Chưa có khoản chi nào có phần của {person.name}.</p>
        ) : (
          <ul className="guest-expenses">
            {mine.map((e) => (
              <li key={e.id}>
                <span>
                  <span className="member-name">{e.item}</span>
                  <span className="member-sub">{e.paidBy === person.id ? "Bạn trả" : `${nameOf(e.paidBy ?? "")} trả`}</span>
                </span>
                <b>{formatMoney(e.parts[person.id]!)}</b>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** The card's title and signed amount (negative when paying), from the person's transfers. */
function headline(
  pays: readonly Transfer[],
  gets: readonly Transfer[],
  nameOf: (id: string) => string,
): { label: string; amount: number } {
  const total = (list: readonly Transfer[]) => list.reduce((s, t) => s + t.amount, 0);
  if (pays.length === 1) return { label: `Bạn nợ ${nameOf(pays[0]!.to)}`, amount: -pays[0]!.amount };
  if (pays.length > 1) return { label: "Bạn nợ tổng cộng", amount: -total(pays) };
  if (gets.length > 0) return { label: "Bạn sẽ nhận", amount: total(gets) };
  return { label: "Bạn không nợ ai", amount: 0 };
}

function ClaimButton({
  token,
  view,
  person,
  amount,
  reload,
}: {
  token: string;
  view: View;
  person: Person;
  amount: number;
  reload: () => void;
}) {
  const ownerName = view.sheet.ownerName;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const open = view.claims[person.id];

  if (open) {
    return (
      <>
        <p className="guest-claimed">
          Đã báo trả {formatMoney(open.amount)} · chờ {ownerName} xác nhận.
        </p>
        {sent ? (
          <p className="help" role="status">
            Cảm ơn bạn. {ownerName} sẽ nhận được thông báo và xác nhận khoản thanh toán.
          </p>
        ) : null}
      </>
    );
  }

  async function send() {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/view/${encodeURIComponent(token)}/claims`, {
        method: "POST",
        body: { participantId: person.id, amount },
      });
      setAsking(false);
      setSent(true);
      reload();
    } catch (err) {
      setAsking(false);
      setFailed(fieldErrors(err)?.amount ?? failureText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {failed ? <Alert>{failed}</Alert> : null}
      <button type="button" className="btn primary" onClick={() => setAsking(true)}>
        Tôi đã trả {ownerName}
      </button>
      {asking ? (
        <Dialog title={`Báo đã trả ${formatMoney(amount)} cho ${ownerName}?`} onClose={() => setAsking(false)}>
          <div className="dialog-actions">
            <DialogClose className="btn secondary">Chưa</DialogClose>
            <button type="button" className="btn primary" disabled={busy} onClick={send}>
              Đã trả
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

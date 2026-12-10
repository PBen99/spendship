// The invite link page (spec 009): signed out it names the sheet and asks to sign in; signed in the
// person picks their name and claims that spot.
import { useEffect, useState } from "react";
import { ROLE_CAN, ROLE_LABELS } from "@shared/invites";
import { formatMoney } from "@shared/money";
import type { InviteView } from "@shared/types";
import { ApiError, api, failureText, refreshAll, useApi } from "../api";
import { useAuth } from "../auth";
import { Alert, Icon, LoadError, Loading, Logo } from "../components";
import { clearReturn, rememberReturn } from "../join";
import { Avatar } from "../participants";
import { Link, navigate, useLocation } from "../router";
import { useNoIndex } from "./GuestView";

type Open = Extract<InviteView, { state: "open" }>;

export function Join({ params }: { params: Record<string, string> }) {
  const token = params.token!;
  useNoIndex();
  const { loading, user } = useAuth();
  // Signed in, the page has done its job of bringing the user back here.
  useEffect(() => {
    if (user) clearReturn();
  }, [user]);
  const res = useApi<InviteView>(loading ? null : `/api/invites/${encodeURIComponent(token)}`);
  // Set when claiming answers 404: a reload would keep showing the old data (useApi keeps it on errors).
  const [gone, setGone] = useState(false);
  if (gone || (res.error instanceof ApiError && res.error.status === 404)) return <InvalidInvite />;
  if (res.error) return <LoadError error={res.error} reload={res.reload} />;
  if (!res.data) return <Loading full />;
  const view = res.data;
  switch (view.state) {
    case "signed_out":
      return <SignedOut sheetName={view.sheetName} ownerName={view.ownerName} />;
    case "own":
      return <Notice text={`Đây là lời mời bạn gửi cho ${view.participantName}.`} sheetId={view.sheetId} />;
    case "member":
      return <Notice text="Bạn đã ở trong sổ này." sheetId={view.sheetId} />;
    case "open":
      return <Claim token={token} view={view} reload={res.reload} onGone={() => setGone(true)} />;
  }
}

function InvalidInvite() {
  return (
    <main className="screen center">
      <h1 className="title" style={{ margin: 0, textAlign: "center" }}>
        Lời mời không còn dùng được
      </h1>
      <p className="center-text">Lời mời đã hết hạn, đã được dùng hoặc đã bị hủy. Hãy hỏi người gửi để lấy liên kết mới.</p>
      <Link className="btn primary" href="/">
        Về trang chủ
      </Link>
    </main>
  );
}

function Notice({ text, sheetId }: { text: string; sheetId: string }) {
  return (
    <main className="screen center">
      <p className="center-text">{text}</p>
      <Link className="btn primary" href={`/sheets/${encodeURIComponent(sheetId)}`}>
        Mở sổ
      </Link>
    </main>
  );
}

function SignedOut({ sheetName, ownerName }: { sheetName: string; ownerName: string }) {
  const { path } = useLocation();
  function go(to: string) {
    rememberReturn(path);
    navigate(to);
  }
  return (
    <main className="screen">
      <Logo />
      <h1 className="title">Tham gia {sheetName}</h1>
      <p className="join-lead">{ownerName} mời bạn vào sổ này. Đăng nhập hoặc tạo tài khoản để nhận lại chỗ của bạn.</p>
      <button className="btn primary" type="button" onClick={() => go("/signin")}>
        Đăng nhập
      </button>
      <button className="btn outline" type="button" onClick={() => go("/signup")}>
        Tạo tài khoản
      </button>
    </main>
  );
}

/** "Trong 3 khoản chi · cần trả 300.000 ₫", as on "Thành viên". */
function spotSub(s: Open["spots"][number]): string {
  const count = s.expenseCount > 0 ? `Trong ${s.expenseCount} khoản chi` : "Chưa có trong khoản chi nào";
  if (s.balance === 0) return count;
  return `${count} · ${s.balance < 0 ? "cần trả" : "sẽ nhận"} ${formatMoney(Math.abs(s.balance))}`;
}

function Claim({ token, view, reload, onGone }: { token: string; view: Open; reload: () => void; onGone: () => void }) {
  const { user } = useAuth();
  const [pick, setPick] = useState(view.spots.some((s) => s.id === view.invited) ? view.invited : (view.spots[0]?.id ?? ""));
  const [notListed, setNotListed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const picked = view.spots.find((s) => s.id === pick) ?? view.spots[0];
  // Spec 022: an invite addressed to this user names their spot; they accept or decline it.
  const friend = view.kind === "friend";

  async function decline() {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/invites/${encodeURIComponent(token)}/decline`, { method: "POST" });
      refreshAll();
      if (window.history.length > 1) window.history.back();
      else navigate("/", { replace: true });
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 404) onGone();
      else setFailed(failureText(err));
    }
  }

  async function claim() {
    if (!picked) return;
    setBusy(true);
    setFailed(null);
    try {
      const res = await api<{ sheetId: string }>(`/api/invites/${encodeURIComponent(token)}/claim`, {
        method: "POST",
        body: { participantId: picked.id },
      });
      navigate(`/sheets/${encodeURIComponent(res.sheetId)}`, { replace: true });
    } catch (err) {
      setBusy(false);
      if (friend && err instanceof ApiError && err.status === 409) onGone();
      else if (err instanceof ApiError && err.status === 409) {
        setFailed(`${picked.name} vừa được nhận hoặc đã bị xóa. Hãy chọn lại.`);
        reload();
      } else if (err instanceof ApiError && err.status === 404) {
        // Cancelled, expired or used while the page was open.
        onGone();
      } else setFailed(failureText(err));
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href="/" aria-label="Đóng">
          <Icon name="close" />
        </Link>
        <h1 className="page-title">Tham gia {view.sheetName}</h1>
      </div>
      {user ? (
        <div className="join-account">
          <Avatar name={user.displayName} index={1} size={40} />
          <div>
            <div className="member-sub">Đăng nhập với tên</div>
            <div className="member-name">
              {user.displayName} · {user.username}
            </div>
          </div>
        </div>
      ) : null}
      {failed ? <Alert>{failed}</Alert> : null}
      {!picked ? (
        <>
          <p className="join-lead">Mọi chỗ trong sổ này đều đã có người nhận.</p>
          <Link className="btn primary" href="/">
            Về trang chủ
          </Link>
        </>
      ) : (
        <>
          {friend ? (
            <p className="join-lead">
              {view.ownerName} mời bạn vào sổ này với tên {picked.name}.
            </p>
          ) : (
            <>
            <p className="join-lead">
              {view.ownerName} đã theo dõi sổ này và thêm bạn theo tên. Hãy chọn tên của bạn để nhận lại chỗ đó.
            </p>
            <div className="choices" role="radiogroup" aria-label="Tên của bạn">
              {view.spots.map((s, i) => (
                <label key={s.id} className="choice spot">
                  <input type="radio" name="join-spot" checked={s.id === picked.id} onChange={() => setPick(s.id)} />
                  <Avatar name={s.name} index={i + 1} size={40} />
                  <span>
                    <b>{s.name}</b>
                    <span>{spotSub(s)}</span>
                    {s.id === view.invited ? <span className="spot-tag">Lời mời gửi cho bạn</span> : null}
                  </span>
                </label>
              ))}
            </div>
            </>
          )}
          <section className="join-card" aria-labelledby="join-when">
            <h2 id="join-when">Khi bạn tham gia với tên {picked.name}</h2>
            <ul>
              <li>
                <Icon name="check" />
                {picked.expenseCount} khoản chi và số dư của {picked.name} được chuyển vào tài khoản của bạn
              </li>
              <li>
                <Icon name="check" />
                Từ nay bạn tự xác nhận các khoản thanh toán của mình
              </li>
              <li>
                <Icon name="check" />
                Vai trò: {ROLE_LABELS[view.role]}, do {view.ownerName} đặt. {ROLE_CAN[view.role]}
              </li>
            </ul>
          </section>
          {friend ? (
            <div className="push-bottom">
              <button className="btn primary" type="button" disabled={busy} onClick={claim}>
                Tham gia
              </button>
              <button className="btn outline" type="button" disabled={busy} onClick={decline}>
                Từ chối
              </button>
            </div>
          ) : (
            <div className="push-bottom">
              <button className="btn primary" type="button" disabled={busy} onClick={claim}>
                Đúng, tôi là {picked.name}
              </button>
              <button className="btn ghost" type="button" aria-expanded={notListed} onClick={() => setNotListed(!notListed)}>
                Tôi không có trong danh sách
              </button>
              {notListed ? (
                <p className="center-text" role="status">
                  Hãy nhờ {view.ownerName} thêm tên bạn vào sổ rồi gửi lại liên kết mời.
                </p>
              ) : null}
            </div>
          )}
        </>
      )}
    </main>
  );
}

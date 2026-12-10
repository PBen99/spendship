import { useState } from "react";
import { formatMoney } from "@shared/money";
import { checkParticipantName } from "@shared/participants";
import { INVITE_ROLES, ROLE_HINTS, ROLE_LABELS, type InviteRole } from "@shared/invites";
import type { Invite, Participant, Sheet } from "@shared/types";
import { ApiError, FAILED, api, failureText, fieldErrors, useApi } from "../api";
import { Alert, ConfirmDialog, Dialog, DialogClose, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import type { Person } from "@shared/friends";
import { MemberCombobox, type Spot } from "../combobox";
import { useFriends } from "../friends";
import { Avatar } from "../participants";
import { Link, navigate } from "../router";

type Params = Record<string, string>;

/** "Trong 3 khoản chi · cần trả 300.000 ₫" / "· sẽ nhận …"; nothing after the count when even (spec 007). */
function involvement(p: Participant): string {
  const count = p.expenseCount > 0 ? `Trong ${p.expenseCount} khoản chi` : "Chưa có trong khoản chi nào";
  if (p.balance === 0) return count;
  return `${count} · ${p.balance < 0 ? "cần trả" : "sẽ nhận"} ${formatMoney(Math.abs(p.balance))}`;
}

function useParticipants(sheetId: string) {
  return useApi<{ participants: Participant[] }>(`/api/sheets/${encodeURIComponent(sheetId)}/participants`);
}

/** "Thành viên": members with an account, name-only participants, adding by name, invites and roles (spec 009). */
export function People({ params }: { params: Params }) {
  const id = params.id!;
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}`);
  const peopleRes = useParticipants(id);
  const isOwner = sheetRes.data?.sheet.role === "owner";
  const guard = useSessionGuard();
  const [draft, setDraft] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Participant | null>(null);
  const [inviting, setInviting] = useState<Participant | null>(null);
  const [cancelling, setCancelling] = useState<Participant | null>(null);
  const [busy, setBusy] = useState(false);
  const friendsRes = useFriends();

  if (sheetRes.error?.status === 404 || peopleRes.error?.status === 404) return <NotFound />;
  const error = sheetRes.error || peopleRes.error;
  if (error) {
    return (
      <LoadError
        error={error}
        reload={() => {
          sheetRes.reload();
          peopleRes.reload();
        }}
      />
    );
  }
  if (!sheetRes.data || !peopleRes.data) return <Loading full />;

  const sheet = sheetRes.data.sheet;
  const active = peopleRes.data.participants.filter((p) => !p.removed);
  const members = active.filter((p) => p.role !== null);
  const nameOnly = active.filter((p) => p.role === null);
  const indexOf = (p: Participant) => active.indexOf(p);
  // Friends already in the sheet or invited into it are not suggested (spec 022).
  const inSheet = new Set(active.flatMap((p) => [p.userId, p.invitedUser?.userId].filter((x): x is string => !!x)));
  const base = `/sheets/${encodeURIComponent(id)}`;

  function fail(err: unknown) {
    if (!guard(err)) setFailed(failureText(err));
  }

  async function add(name: string) {
    setAddError(null);
    setFailed(null);
    try {
      await api(`/api/sheets/${encodeURIComponent(id)}/participants`, { method: "POST", body: { name } });
      // Keep whatever was typed meanwhile; clear only the name that was added.
      setDraft((d) => (d.trim() === name ? "" : d));
      peopleRes.reload();
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields?.name) setAddError(fields.name);
      else fail(err);
    }
  }

  /** Spec 022: invites a friend into a new spot, or into the name-only spot `spot`. */
  async function invite(friend: Person, spot?: Spot) {
    setAddError(null);
    setFailed(null);
    const typed = draft;
    try {
      const target = spot ? nameOnly.find((p) => p.name === spot.name) : undefined;
      if (target) {
        await api(`/api/sheets/${encodeURIComponent(id)}/participants/${encodeURIComponent(target.id)}/invite`, {
          method: "POST",
          body: { userId: friend.userId },
        });
      } else {
        await api(`/api/sheets/${encodeURIComponent(id)}/participants`, { method: "POST", body: { userId: friend.userId } });
      }
      setDraft((d) => (d === typed ? "" : d));
      peopleRes.reload();
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields?.name) setAddError(fields.name);
      else if (err instanceof ApiError && err.status === 404) setAddError("Người này không còn là bạn bè của bạn.");
      else if (err instanceof ApiError && err.status === 409) setAddError(`${friend.displayName} đã có trong sổ.`);
      else fail(err);
      // The lists are stale: someone joined, unfriended or was invited meanwhile.
      peopleRes.reload();
      friendsRes.reload();
    }
  }

  async function cancelInvite(p: Participant) {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/sheets/${encodeURIComponent(id)}/participants/${encodeURIComponent(p.id)}/invite`, { method: "DELETE" });
      setCancelling(null);
      peopleRes.reload();
    } catch (err) {
      setCancelling(null);
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function removeConfirmed(p: Participant) {
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/participants/${encodeURIComponent(p.id)}`, { method: "DELETE" });
      setConfirm(null);
      peopleRes.reload();
    } catch (err) {
      setConfirm(null);
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(p: Participant, role: InviteRole) {
    setFailed(null);
    try {
      await api(`/api/participants/${encodeURIComponent(p.id)}`, { method: "PATCH", body: { role } });
      peopleRes.reload();
    } catch (err) {
      fail(err);
    }
  }

  function remove(p: Participant) {
    // A member always gets the remove page, which offers "Chỉ thu hồi quyền truy cập".
    if (p.role === null && p.expenseCount === 0 && p.paymentCount === 0) setConfirm(p);
    else navigate(`${base}/people/${encodeURIComponent(p.id)}/remove`);
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={base} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Thành viên</h1>
      </div>
      <p className="page-sub">
        {sheet.name} · {active.length} thành viên
      </p>
      {failed ? <Alert>{failed}</Alert> : null}
      {isOwner ? (
        <MemberCombobox
          id="pp-add"
          friends={friendsRes.data ? friendsRes.data.friends.filter((f) => !inSheet.has(f.userId)) : null}
          friendsFailed={!!friendsRes.error && !friendsRes.data}
          spots={nameOnly.filter((p) => !p.invited).map((p) => ({ name: p.name, expenseCount: p.expenseCount }))}
          value={draft}
          error={addError}
          onChange={(v) => {
            setDraft(v);
            if (addError) setAddError(null);
          }}
          onFriend={(f, spot) => void invite(f, spot)}
          onName={(n) => {
            const problem = checkParticipantName(n, active.map((p) => p.name), active.length);
            if (problem) setAddError(problem);
            else void add(n.trim());
          }}
        />
      ) : null}
      <h2 className="member-head">Có tài khoản · {members.length}</h2>
      <ul className="member-list">
        {members.map((p) => (
          <li key={p.id} className="member">
            <Avatar name={p.name} index={indexOf(p)} size={40} />
            <div>
              <div className="member-name">{p.isMe ? `${p.name} (bạn)` : p.name}</div>
              <div className="member-sub">{p.username}</div>
            </div>
            {p.role === "owner" ? (
              <span className="member-badge owner">Chủ sổ</span>
            ) : isOwner ? (
              <select
                className="member-role"
                aria-label={`Vai trò của ${p.name}`}
                value={p.role ?? "editor"}
                onChange={(e) => changeRole(p, e.target.value as InviteRole)}
              >
                {INVITE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="member-badge">{ROLE_LABELS[p.role!]}</span>
            )}
            {isOwner && p.role !== "owner" ? (
              <div className="member-actions">
                <button type="button" className="btn secondary small danger" aria-label={`Xóa ${p.name}`} onClick={() => remove(p)}>
                  Xóa
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {nameOnly.length > 0 ? (
        <>
          <h2 className="member-head">Chỉ có tên · {nameOnly.length}</h2>
          <ul className="member-list">
            {nameOnly.map((p) => (
              <li key={p.id} className="member">
                <Avatar name={p.name} index={indexOf(p)} size={40} />
                <div>
                  <div className="member-name">{p.name}</div>
                  <div className="member-sub">{p.invitedUser ? `Chờ @${p.invitedUser.username} trả lời` : involvement(p)}</div>
                </div>
                {p.invitedUser ? (
                  <span className="member-badge friend-invited">Đã mời</span>
                ) : (
                  <span className={`member-badge${p.invited ? " invited" : ""}`}>{p.invited ? "Đã gửi lời mời" : "Chỉ có tên"}</span>
                )}
                {isOwner ? (
                  <div className="member-actions">
                    <button type="button" className="btn secondary small danger" aria-label={`Xóa ${p.name}`} onClick={() => remove(p)}>
                      Xóa
                    </button>
                    {p.invitedUser ? (
                      <button type="button" className="btn secondary small" onClick={() => setCancelling(p)}>
                        Hủy lời mời
                      </button>
                    ) : (
                      <button type="button" className="btn secondary small" onClick={() => setInviting(p)}>
                        Gửi liên kết mời
                      </button>
                    )}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {isOwner ? (
            <p className="people-hint">
              Thành viên chỉ có tên không mở được sổ. Hãy gửi bản tóm tắt từ <Link href={`${base}/settle`}>Thanh toán</Link>,
              hoặc liên kết mời để họ nhận lại chỗ của mình.
            </p>
          ) : null}
        </>
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={`Xóa ${confirm.name}?`}
          text={`${confirm.name} chưa có trong khoản chi nào.`}
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => removeConfirmed(confirm)}
          onCancel={() => setConfirm(null)}
        />
      ) : null}
      {cancelling?.invitedUser ? (
        <ConfirmDialog
          title="Hủy lời mời?"
          text={`${cancelling.invitedUser.displayName} sẽ không tham gia được bằng lời mời này nữa.`}
          confirmLabel="Hủy lời mời"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => void cancelInvite(cancelling)}
          onCancel={() => setCancelling(null)}
        />
      ) : null}
      {inviting ? (
        <InviteDialog
          sheet={sheet}
          person={inviting}
          onClose={() => {
            setInviting(null);
            peopleRes.reload();
          }}
        />
      ) : null}
    </main>
  );
}

/** "Mời ‹tên›" (spec 009): the role, and the personal invite as a link (browser) or a code (app). */
function InviteDialog({ sheet, person, onClose }: { sheet: Sheet; person: Participant; onClose: () => void }) {
  const path = `/api/sheets/${encodeURIComponent(sheet.id)}/participants/${encodeURIComponent(person.id)}/invite`;
  const inviteRes = useApi<{ invite: Invite | null }>(path, { fresh: true });
  const [invite, setInvite] = useState<Invite | null>(null);
  const [role, setRole] = useState<InviteRole | null>(null);
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // The person claimed the spot while this dialog was open (409 claimed).
  const [claimed, setClaimed] = useState(false);
  const guard = useSessionGuard();
  const current = invite ?? inviteRes.data?.invite ?? null;
  const shownRole: InviteRole = role ?? current?.role ?? "editor";
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  /** The invite link opens the claim page in a browser; the code alone is typed under "Tôi có lời mời". */
  const link = (inv: Invite) => `${window.location.origin}/join/${inv.token}`;
  const code = (inv: Invite) => inv.token;

  /** The open invite with the chosen role, created on first use. */
  async function ensure(): Promise<Invite> {
    if (current && current.role === shownRole) return current;
    const res = await api<{ invite: Invite }>(path, { method: "POST", body: { role: shownRole } });
    setInvite(res.invite);
    return res.invite;
  }

  function fail(err: unknown) {
    if (err instanceof ApiError && err.status === 409 && err.data?.error === "claimed") setClaimed(true);
    else if (!guard(err)) setFailed(failureText(err));
  }

  async function copy(kind: "link" | "code") {
    setFailed(null);
    setCopied(null);
    const text = ensure().then(kind === "link" ? link : code);
    try {
      // Safari only copies inside the tap; a ClipboardItem may wait for the invite to be created.
      try {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        await navigator.clipboard.writeText(await text);
      }
      setCopied(kind);
    } catch (err) {
      // A refused clipboard is not a network problem.
      if (err instanceof ApiError) fail(err);
      else setFailed(FAILED);
    }
  }

  async function share() {
    setFailed(null);
    try {
      await navigator.share({ url: link(await ensure()) });
    } catch (err) {
      // Closing the share sheet is not a failure.
      if (!(err instanceof DOMException && err.name === "AbortError")) fail(err);
    }
  }

  async function pickRole(next: InviteRole) {
    setRole(next);
    setCopied(null);
    if (!current) return;
    try {
      const res = await api<{ invite: Invite }>(path, { method: "POST", body: { role: next } });
      setInvite(res.invite);
    } catch (err) {
      fail(err);
    }
  }

  async function cancel() {
    try {
      await api(path, { method: "DELETE" });
      onClose();
    } catch (err) {
      setCancelling(false);
      fail(err);
    }
  }

  if (claimed) {
    return (
      <Dialog title={`Mời ${person.name}`} onClose={onClose}>
        <p className="invite-note">{person.name} đã nhận lời mời và đã vào sổ.</p>
        <div className="dialog-actions">
          <DialogClose className="btn primary">Đóng</DialogClose>
        </div>
      </Dialog>
    );
  }

  if (cancelling) {
    return (
      <ConfirmDialog
        title="Hủy lời mời?"
        text="Liên kết và mã mời đã gửi sẽ không dùng được nữa."
        confirmLabel="Hủy lời mời"
        cancelLabel="Giữ lại"
        onConfirm={cancel}
        onCancel={() => setCancelling(false)}
      />
    );
  }

  return (
    <Dialog title={`Mời ${person.name}`} onClose={onClose}>
      {failed ? <Alert>{failed}</Alert> : null}
      <div className="choices role-choices" role="radiogroup" aria-label="Vai trò">
        {INVITE_ROLES.map((r) => (
          <label key={r} className="choice">
            <input type="radio" name="invite-role" checked={shownRole === r} onChange={() => pickRole(r)} />
            <span>
              <b>{ROLE_LABELS[r]}</b>
              <span>{ROLE_HINTS[r]}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="invite-note">
        Liên kết và mã mời chỉ dùng được một lần và hết hạn sau 14 ngày. Liên kết mở trang web; mã mời nhập trong
        ứng dụng ở “Tôi có lời mời”.
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn primary" disabled={inviteRes.loading} onClick={() => copy("link")}>
          {copied === "link" ? "Đã sao chép ✓" : "Sao chép liên kết"}
        </button>
        <button type="button" className="btn secondary" disabled={inviteRes.loading} onClick={() => copy("code")}>
          {copied === "code" ? "Đã sao chép ✓" : "Sao chép mã mời"}
        </button>
        {canShare ? (
          <button type="button" className="btn secondary" disabled={inviteRes.loading} onClick={share}>
            Chia sẻ…
          </button>
        ) : null}
        {current ? (
          <button type="button" className="btn secondary danger" onClick={() => setCancelling(true)}>
            Hủy lời mời
          </button>
        ) : null}
        <DialogClose className="btn ghost">Đóng</DialogClose>
      </div>
    </Dialog>
  );
}

/** "Xóa ‹tên›?" for someone who paid expenses: keep them on the old expenses, or move those to another person. */
export function RemovePerson({ params }: { params: Params }) {
  const id = params.id!;
  const pid = params.pid!;
  const peopleRes = useParticipants(id);

  if (peopleRes.error?.status === 404) return <NotFound />;
  if (peopleRes.error) return <LoadError error={peopleRes.error} reload={peopleRes.reload} />;
  if (!peopleRes.data) return <Loading full />;

  const active = peopleRes.data.participants.filter((p) => !p.removed);
  const index = active.findIndex((p) => p.id === pid && !p.isOwner);
  if (index < 0) return <NotFound />;
  return <RemoveBody sheetId={id} person={active[index]!} index={index} active={active} />;
}

/** The owner (the viewer here) reads as "‹first name› (bạn)" in the picker. */
function targetLabel(p: Participant): string {
  return p.isMe ? `${p.name.trim().split(/\s+/)[0]} (bạn)` : p.name;
}

function RemoveBody({
  sheetId,
  person,
  index,
  active,
}: {
  sheetId: string;
  person: Participant;
  index: number;
  active: Participant[];
}) {
  // Other participants first, the owner last, as in the design.
  const targets = active.filter((p) => p.id !== person.id).sort((a, b) => Number(a.isOwner) - Number(b.isOwner));
  // A member may only lose access and keep their spot (spec 009); that is the default for them.
  const member = person.role !== null;
  const [pick, setPick] = useState<"access" | "keep" | "move">(member ? "access" : "keep");
  const move = pick === "move";
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const guard = useSessionGuard();
  const back = `/sheets/${encodeURIComponent(sheetId)}/people`;
  const picked = targets.find((p) => p.id === target);
  const name = person.name;

  async function submit() {
    setBusy(true);
    setFailed(null);
    try {
      const query = move ? `?moveTo=${encodeURIComponent(target)}` : pick === "access" ? "?access=only" : "";
      await api(`/api/participants/${encodeURIComponent(person.id)}${query}`, { method: "DELETE" });
      navigate(back, { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields?.moveTo) setFailed(fields.moveTo);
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
      </div>
      <div className="remove-head">
        <Avatar name={name} index={index} size={44} />
        <div>
          <h1 id="rp-title">Xóa {name}?</h1>
          <div className="member-sub">{involvement(person)}</div>
        </div>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      <div className="choices" role="radiogroup" aria-labelledby="rp-title">
        {member ? (
          <label className="choice">
            <input type="radio" name="rp-pick" checked={pick === "access"} onChange={() => setPick("access")} />
            <span>
              <b>Chỉ thu hồi quyền truy cập</b>
              <span>{name} không mở được sổ nữa. Tên, khoản chi và số dư vẫn ở lại.</span>
            </span>
          </label>
        ) : null}
        <label className="choice">
          <input type="radio" name="rp-pick" checked={pick === "keep"} onChange={() => setPick("keep")} />
          <span>
            <b>Giữ {name} trong các khoản chi cũ</b>
            <span>{name} sẽ không còn xuất hiện trong khoản chi mới. Số dư và lịch sử được giữ nguyên.</span>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="rp-pick" checked={move} onChange={() => setPick("move")} />
          <span>
            <b>Chuyển phần của {name} cho người khác</b>
            <span>Dùng khi thêm nhầm {name}. Số dư sẽ được tính lại.</span>
          </span>
        </label>
        {move ? (
          <div className="choice-target">
            <label htmlFor="rp-to">Chuyển cho</label>
            <select id="rp-to" value={target} onChange={(e) => setTarget(e.target.value)}>
              {targets.map((p) => (
                <option key={p.id} value={p.id}>
                  {targetLabel(p)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      <div className="push-bottom">
        <div className="form-actions">
          <Link className="btn secondary" href={back}>
            Hủy
          </Link>
          <button className="btn secondary danger" type="button" disabled={busy} onClick={submit}>
            {move && picked
              ? `Chuyển cho ${targetLabel(picked).replace(" (bạn)", "")} và xóa`
              : pick === "access"
                ? "Thu hồi quyền truy cập"
                : `Xóa ${name}`}
          </button>
        </div>
      </div>
    </main>
  );
}

import { useState } from "react";
import { formatMoney } from "@shared/money";
import type { Participant, ShareLink, Sheet } from "@shared/types";
import { api, failureText, fieldErrors, useApi } from "../api";
import { useAuth } from "../auth";
import { Alert, ConfirmDialog, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { Avatar, NameAdder } from "../participants";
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

/** "Thành viên": the owner, the other active participants, adding one by name and removing one. */
export function People({ params }: { params: Params }) {
  const id = params.id!;
  const { user } = useAuth();
  const sheetRes = useApi<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(id)}`);
  const peopleRes = useParticipants(id);
  // Only for "Xem trước liên kết" (spec 008); the page works without it.
  const linkRes = useApi<{ link: ShareLink | null }>(`/api/sheets/${encodeURIComponent(id)}/link`);
  const token = linkRes.data?.link?.token ?? null;
  const guard = useSessionGuard();
  const [draft, setDraft] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Participant | null>(null);
  const [busy, setBusy] = useState(false);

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
  if (!sheetRes.data || !peopleRes.data || !user) return <Loading full />;

  const sheet = sheetRes.data.sheet;
  const active = peopleRes.data.participants.filter((p) => !p.removed);
  const others = active.filter((p) => !p.isOwner);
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
      <NameAdder
        id="pp-add"
        label="Thêm thành viên theo tên"
        placeholder="Tên"
        taken={active.map((p) => p.name)}
        count={active.length}
        value={draft}
        error={addError}
        onChange={(v) => {
          setDraft(v);
          if (addError) setAddError(null);
        }}
        onAdd={add}
      />
      <div className="member owner">
        <Avatar name={user.displayName} index={0} size={40} />
        <div>
          <div className="member-name">{user.displayName} (bạn)</div>
          <div className="member-sub">{user.username}</div>
        </div>
        <span className="member-badge owner">Chủ sổ</span>
      </div>
      {others.length > 0 ? (
        <ul className="member-list">
          {others.map((p, i) => (
            <li key={p.id} className="member">
              <Avatar name={p.name} index={i + 1} size={40} />
              <div>
                <div className="member-name">{p.name}</div>
                <div className="member-sub">{involvement(p)}</div>
                {token ? (
                  <Link className="member-link" href={`/view/${token}?as=${encodeURIComponent(p.id)}`}>
                    Xem trước liên kết
                  </Link>
                ) : null}
              </div>
              <span className="member-badge">Chỉ có tên</span>
              <button
                type="button"
                className="member-remove"
                aria-label={`Xóa ${p.name}`}
                onClick={() => (p.expenseCount === 0 && p.paymentCount === 0 ? setConfirm(p) : navigate(`${base}/people/${encodeURIComponent(p.id)}/remove`))}
              >
                Xóa
              </button>
            </li>
          ))}
        </ul>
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
    </main>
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

/** The owner reads as "‹first name› (bạn)" in the picker. */
function targetLabel(p: Participant): string {
  return p.isOwner ? `${p.name.trim().split(/\s+/)[0]} (bạn)` : p.name;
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
  const [move, setMove] = useState(false);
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
      const query = move ? `?moveTo=${encodeURIComponent(target)}` : "";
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
        <label className="choice">
          <input type="radio" name="rp-pick" checked={!move} onChange={() => setMove(false)} />
          <span>
            <b>Giữ {name} trong các khoản chi cũ</b>
            <span>{name} sẽ không còn xuất hiện trong khoản chi mới. Số dư và lịch sử được giữ nguyên.</span>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="rp-pick" checked={move} onChange={() => setMove(true)} />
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
            {move && picked ? `Chuyển cho ${targetLabel(picked).replace(" (bạn)", "")} và xóa` : `Xóa ${name}`}
          </button>
        </div>
      </div>
    </main>
  );
}

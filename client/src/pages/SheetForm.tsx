import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { checkSheetName } from "@shared/expense";
import type { Person } from "@shared/friends";
import { friendSpotName } from "@shared/invites";
import { MAX_PARTICIPANTS, MAX_PARTICIPANTS_MESSAGE, checkParticipantName } from "@shared/participants";
import type { Participant, Sheet } from "@shared/types";
import { api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { useAuth } from "../auth";
import { avatarFromFile, UnreadableImage } from "../avatarImage";
import { Alert, ConfirmDialog, Field, Icon, LoadError, Loading, NotFound, SheetPicture, useSessionGuard } from "../components";
import { useOffline } from "../device";
import { MemberCombobox } from "../combobox";
import { useFriends } from "../friends";
import { Avatar } from "../participants";
import { Link, Redirect, navigate } from "../router";

export function SheetForm({ params }: { params: Record<string, string> }) {
  const id = params.id;
  const { data, error, reload } = useApi<{ sheet: Sheet }>(id ? `/api/sheets/${encodeURIComponent(id)}` : null, { fresh: true });
  if (!id) return <FormBody />;
  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <Loading full />;
  // Only the owner edits or deletes a sheet (spec 009).
  if (data.sheet.role !== "owner") return <Redirect to={`/sheets/${encodeURIComponent(id)}`} />;
  return <FormBody sheet={data.sheet} />;
}

function FormBody({ sheet }: { sheet?: Sheet }) {
  const [name, setName] = useState(sheet?.name ?? "");
  const [people, setPeople] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const { user } = useAuth();
  const owner = user?.displayName ?? "";
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const guard = useSessionGuard();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Members with an account lose the sheet too; the delete confirmation says how many (spec 009).
  const peopleRes = useApi<{ participants: Participant[] }>(sheet ? `/api/sheets/${encodeURIComponent(sheet.id)}/participants` : null);
  const accounts = (peopleRes.data?.participants ?? []).filter((p) => p.role !== null && p.role !== "owner").length;
  const back = sheet ? `/sheets/${sheet.id}` : "/sheets";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: FieldErrors = {};
    const nameError = checkSheetName(name);
    if (nameError) found.name = nameError;
    // A name typed into "Thêm thành viên" but not added yet still joins the sheet.
    let participants = people.map((p) => p.name);
    if (!sheet && draft.trim() !== "") {
      const problem = checkParticipantName(draft, owner ? [owner, ...participants] : participants, people.length + 1);
      if (problem) found.participants = problem;
      else participants = [...participants, draft.trim()];
    }
    if (found.name || found.participants) {
      setErrors(found);
      return;
    }
    setBusy(true);
    setFailed(null);
    try {
      if (sheet) {
        const body = { name: name.trim() };
        await api<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(sheet.id)}`, { method: "PATCH", body });
        navigate(back, { replace: true });
      } else {
        // Spec 022: each picked friend is invited into their own entry.
        const invite = people.flatMap((p) => (p.friend ? [{ userId: p.friend.userId, participant: p.name }] : []));
        const body = { name: name.trim(), participants, invite };
        const res = await api<{ sheet: Sheet }>("/api/sheets", { method: "POST", body });
        navigate(`/sheets/${res.sheet.id}`, { replace: true });
      }
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!sheet) return;
    setBusy(true);
    setFailed(null);
    try {
      await api(`/api/sheets/${encodeURIComponent(sheet.id)}`, { method: "DELETE" });
      navigate("/sheets", { replace: true });
    } catch (err) {
      setConfirming(false);
      if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  const nameError = errors.name ?? errors.form;
  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 16 }}>
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">{sheet ? "Sửa sổ" : "Sổ mới"}</h1>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      {sheet ? <PictureEditor sheet={sheet} /> : null}
      <Field
        id="sf-name"
        label="Tên sổ"
        value={name}
        autoComplete="off"
        error={nameError}
        onChange={(e) => {
          setName(e.target.value);
          if (errors.name) setErrors({ ...errors, name: undefined });
        }}
      />
      {sheet ? null : (
        <People
          owner={owner}
          people={people}
          draft={draft}
          error={errors.participants ?? errors.invite}
          onDraftChange={(v) => {
            setDraft(v);
            if (errors.participants || errors.invite) setErrors({ ...errors, participants: undefined, invite: undefined });
          }}
          onChange={(next) => {
            setPeople(next);
            if (errors.participants || errors.invite) setErrors({ ...errors, participants: undefined, invite: undefined });
          }}
        />
      )}
      <div className={sheet ? "push-bottom form-actions" : "push-bottom"}>
        {sheet ? (
          <button className="btn secondary danger" type="button" disabled={busy} onClick={() => setConfirming(true)}>
            Xóa sổ
          </button>
        ) : null}
        <button className="btn primary" type="submit" disabled={busy}>
          {sheet ? "Lưu thay đổi" : "Tạo sổ"}
        </button>
      </div>
      {sheet && confirming ? (
        <ConfirmDialog
          title={`Xóa sổ ${sheet.name}?`}
          text={`Mọi khoản chi, thành viên và thanh toán trong sổ sẽ bị xóa và không thể khôi phục.${
            accounts > 0 ? ` ${accounts} thành viên có tài khoản sẽ không mở được sổ này nữa.` : ""
          }`}
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(false)}
        />
      ) : null}
    </form>
  );
}

/**
 * The sheet's picture on "Sửa sổ" (spec 025): uploaded or removed at once, apart from "Lưu thay đổi",
 * like the profile picture (spec 018).
 */
function PictureEditor({ sheet }: { sheet: Sheet }) {
  const guard = useSessionGuard();
  const offline = useOffline();
  const fileInput = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(sheet.pictureUrl);
  const [uploading, setUploading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const path = `/api/sheets/${encodeURIComponent(sheet.id)}/picture`;

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // picking the same file again still fires a change
    if (!file) return;
    setNotice(null);
    setFailed(null);
    setUploading(true);
    try {
      const picture = await avatarFromFile(file);
      const res = await api<{ pictureUrl: string }>(path, { method: "PUT", body: picture });
      setUrl(res.pictureUrl);
      setNotice("Đã cập nhật ảnh sổ.");
    } catch (err) {
      if (err instanceof UnreadableImage) setFailed("Không đọc được ảnh này. Hãy chọn ảnh khác.");
      else if (!guard(err)) setFailed(failureText(err));
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    setNotice(null);
    setFailed(null);
    setUploading(true);
    try {
      await api(path, { method: "DELETE" });
      setUrl(null);
    } catch (err) {
      if (!guard(err)) setFailed(failureText(err));
    } finally {
      setConfirm(false);
      setUploading(false);
    }
  }

  const disabled = uploading || offline;
  return (
    <div className="profile-photo">
      {failed ? <Alert>{failed}</Alert> : null}
      {notice ? (
        <p className="help ok" role="status">
          {notice}
        </p>
      ) : null}
      <button
        type="button"
        className="profile-avatar"
        aria-label="Đổi ảnh sổ"
        disabled={disabled}
        aria-busy={uploading || undefined}
        onClick={() => fileInput.current?.click()}
      >
        <SheetPicture url={url} size="large" />
        <span className="profile-badge" aria-hidden="true">
          {uploading ? <span className="spinner" /> : <Icon name="camera" size={16} />}
        </span>
      </button>
      <input ref={fileInput} type="file" accept="image/*" hidden onChange={pick} />
      <div className="profile-photo-actions">
        <button type="button" className="btn-link" disabled={disabled} onClick={() => fileInput.current?.click()}>
          Đổi ảnh sổ
        </button>
        {url ? (
          <button type="button" className="btn-link danger" disabled={disabled} onClick={() => setConfirm(true)}>
            Xóa ảnh
          </button>
        ) : null}
      </div>
      {offline ? <p className="offline-note">Cần kết nối mạng để đổi ảnh.</p> : null}
      {confirm ? (
        <ConfirmDialog
          title="Xóa ảnh sổ?"
          text="Sổ sẽ dùng lại biểu tượng mặc định."
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={uploading}
          onConfirm={() => void remove()}
          onCancel={() => setConfirm(false)}
        />
      ) : null}
    </div>
  );
}

/** Someone added on "Sổ mới": a name, and the friend invited into it (spec 022). */
type Entry = { name: string; friend?: Person };

/** "Ai tham gia?" on "Sổ mới": the owner as "Bạn", the added people, and the field to add one. */
function People({
  owner,
  people,
  draft,
  error,
  onDraftChange,
  onChange,
}: {
  owner: string;
  people: Entry[];
  draft: string;
  error?: string;
  onDraftChange: (draft: string) => void;
  onChange: (people: Entry[]) => void;
}) {
  const friendsRes = useFriends();
  const [message, setMessage] = useState<string | null>(null);
  const names = people.map((p) => p.name);
  const taken = owner ? [owner, ...names] : names;
  const invited = new Set(people.flatMap((p) => (p.friend ? [p.friend.userId] : [])));
  const friends = friendsRes.data ? friendsRes.data.friends.filter((f) => !invited.has(f.userId)) : null;
  const spots = people.filter((p) => !p.friend).map((p) => ({ id: p.name, name: p.name, expenseCount: 0 }));

  function added(next: Entry[]) {
    setMessage(null);
    onDraftChange("");
    onChange(next);
  }

  return (
    <>
      <div className="section-head">
        <h2>Ai tham gia?</h2>
        <span>{people.length + 1} thành viên</span>
      </div>
      <p className="lead">Chọn bạn bè để mời họ vào sổ, hoặc nhập tên bất kỳ. Không ai cần có tài khoản.</p>
      <ul className="people">
        <li className="person owner">
          <Avatar name={owner} index={0} />
          Bạn
        </li>
        {people.map((p, i) => (
          <li key={p.name} className="person">
            <Avatar name={p.name} index={i + 1} />
            {p.name}
            {p.friend ? <span className="person-tag">Sẽ mời</span> : null}
            <button
              type="button"
              className="person-remove"
              aria-label={`Xóa ${p.name}`}
              onClick={() => onChange(people.filter((_, j) => j !== i))}
            >
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <MemberCombobox
        id="sf-add"
        friends={friends}
        friendsFailed={!!friendsRes.error && !friendsRes.data}
        spots={spots}
        value={draft}
        error={message ?? error}
        onChange={(v) => {
          setMessage(null);
          onDraftChange(v);
        }}
        onFriend={(friend, spot) => {
          if (spot) {
            added(people.map((p) => (p.name === spot.id ? { ...p, friend } : p)));
            return;
          }
          if (people.length + 1 >= MAX_PARTICIPANTS) return setMessage(MAX_PARTICIPANTS_MESSAGE);
          const name = friendSpotName(friend.displayName, friend.username, taken);
          if (!name) return setMessage(`${friend.displayName} đã có trong sổ.`);
          added([...people, { name, friend }]);
        }}
        onName={(n) => {
          const problem = checkParticipantName(n, taken, people.length + 1);
          if (problem) return setMessage(problem);
          added([...people, { name: n.trim() }]);
        }}
      />
    </>
  );
}

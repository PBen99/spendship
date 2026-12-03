import { useState, type FormEvent } from "react";
import { checkSheetName } from "@shared/expense";
import { checkParticipantName } from "@shared/participants";
import type { Participant, Sheet } from "@shared/types";
import { api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { useAuth } from "../auth";
import { Alert, ConfirmDialog, Field, Icon, LoadError, Loading, NotFound, useSessionGuard } from "../components";
import { Avatar, NameAdder } from "../participants";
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
  const [people, setPeople] = useState<string[]>([]);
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
    let participants = people;
    if (!sheet && draft.trim() !== "") {
      const problem = checkParticipantName(draft, owner ? [owner, ...people] : people, people.length + 1);
      if (problem) found.participants = problem;
      else participants = [...people, draft.trim()];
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
        const body = { name: name.trim(), participants };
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
          error={errors.participants}
          onDraftChange={(v) => {
            setDraft(v);
            if (errors.participants) setErrors({ ...errors, participants: undefined });
          }}
          onChange={(next) => {
            setPeople(next);
            if (errors.participants) setErrors({ ...errors, participants: undefined });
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

/** "Ai tham gia?" on "Sổ mới": the owner as "Bạn", the added names, and the field to add one. */
function People({
  owner,
  people,
  draft,
  error,
  onDraftChange,
  onChange,
}: {
  owner: string;
  people: string[];
  draft: string;
  error?: string;
  onDraftChange: (draft: string) => void;
  onChange: (people: string[]) => void;
}) {
  return (
    <>
      <div className="section-head">
        <h2>Ai tham gia?</h2>
        <span>{people.length + 1} thành viên</span>
      </div>
      <p className="lead">Chỉ cần tên. Không ai cần có tài khoản. Bạn có thể gửi liên kết mời sau nếu ai đó muốn xem sổ.</p>
      <ul className="people">
        <li className="person owner">
          <Avatar name={owner} index={0} />
          Bạn
        </li>
        {people.map((p, i) => (
          <li key={p} className="person">
            <Avatar name={p} index={i + 1} />
            {p}
            <button
              type="button"
              className="person-remove"
              aria-label={`Xóa ${p}`}
              onClick={() => onChange(people.filter((_, j) => j !== i))}
            >
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <NameAdder
        id="sf-add"
        label="Thêm thành viên"
        placeholder="Tên, ví dụ Tuấn"
        taken={owner ? [owner, ...people] : people}
        count={people.length + 1}
        value={draft}
        error={error}
        onChange={onDraftChange}
        onAdd={(n) => {
          onDraftChange("");
          onChange([...people, n]);
        }}
      />
    </>
  );
}

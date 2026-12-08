import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { checkDisplayName, checkUsername } from "@shared/account";
import { api, failureText, fieldErrors, type FieldErrors, type User } from "../api";
import { useAuth } from "../auth";
import { avatarFromFile, UnreadableImage } from "../avatarImage";
import { Alert, Avatar, ConfirmDialog, Field, Icon, useSessionGuard } from "../components";
import { useOffline } from "../device";
import { Link } from "../router";
import type { Visibility } from "@shared/friends";

type Check = { state: "idle" | "checking" | "ok" } | { state: "bad"; reason: string };

/** "Hồ sơ" (spec 018): profile picture, display name and username. */
export function Profile() {
  const { user, setUser } = useAuth();
  if (!user) return null;
  return <ProfileForm user={user} setUser={setUser} />;
}

function ProfileForm({ user, setUser }: { user: User; setUser: (u: User) => void }) {
  const guard = useSessionGuard();
  const offline = useOffline();
  const fileInput = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const name = username.trim().toLowerCase();
  const changed = displayName.trim() !== user.displayName || name !== user.username;

  // Live availability, as on the Google username page; the user's own name is always fine.
  useEffect(() => {
    if (!name || name === user.username || checkUsername(name)) return setCheck({ state: "idle" });
    setCheck({ state: "checking" });
    const timer = setTimeout(async () => {
      const res = await api<{ available: boolean; reason?: string }>(
        `/api/auth/username-available?u=${encodeURIComponent(name)}`,
      ).catch(() => null);
      if (!res) return setCheck({ state: "idle" });
      setCheck(res.available ? { state: "ok" } : { state: "bad", reason: res.reason ?? "Không dùng được." });
    }, 300);
    return () => clearTimeout(timer);
  }, [name, user.username]);

  function report(err: unknown) {
    if (!guard(err)) setFailed(failureText(err));
  }

  async function pickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // picking the same file again still fires a change
    if (!file) return;
    setNotice(null);
    setFailed(null);
    setUploading(true);
    try {
      const picture = await avatarFromFile(file);
      const res = await api<{ avatarUrl: string }>("/api/me/avatar", { method: "PUT", body: picture });
      setUser({ ...user, avatarUrl: res.avatarUrl });
      setNotice("Đã cập nhật ảnh đại diện.");
    } catch (err) {
      if (err instanceof UnreadableImage) setFailed("Không đọc được ảnh này. Hãy chọn ảnh khác.");
      else report(err);
    } finally {
      setUploading(false);
    }
  }

  async function removePhoto() {
    setNotice(null);
    setFailed(null);
    setUploading(true);
    try {
      await api("/api/me/avatar", { method: "DELETE" });
      setUser({ ...user, avatarUrl: null });
      setConfirm(false);
    } catch (err) {
      setConfirm(false);
      report(err);
    } finally {
      setUploading(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setFailed(null);
    const local: FieldErrors = {};
    const nameError = checkDisplayName(displayName.trim());
    if (nameError) local.displayName = nameError;
    const usernameError = checkUsername(name);
    if (usernameError) local.username = usernameError;
    if (Object.keys(local).length) return setErrors(local);
    setErrors({});
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/api/me/profile", {
        method: "PATCH",
        body: { displayName: displayName.trim(), username: name },
      });
      setUser({ ...res.user, avatarUrl: user.avatarUrl });
      setDisplayName(res.user.displayName);
      setUsername(res.user.username);
      setNotice("Đã lưu hồ sơ.");
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else report(err);
    } finally {
      setBusy(false);
    }
  }

  const photoDisabled = uploading || offline;
  const usernameError = errors.username ?? (check.state === "bad" ? check.reason : name && name !== user.username ? checkUsername(name) : null);

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href="/settings" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Hồ sơ</h1>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      {notice ? (
        <p className="help ok" role="status">
          {notice}
        </p>
      ) : null}
      <div className="profile-photo">
        <button
          type="button"
          className="profile-avatar"
          aria-label="Đổi ảnh đại diện"
          disabled={photoDisabled}
          aria-busy={uploading || undefined}
          onClick={() => fileInput.current?.click()}
        >
          <Avatar name={user.displayName} url={user.avatarUrl} className="large" />
          <span className="profile-badge" aria-hidden="true">
            {uploading ? <span className="spinner" /> : <Icon name="camera" size={16} />}
          </span>
        </button>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={pickPhoto} />
        <div className="profile-photo-actions">
          <button type="button" className="btn-link" disabled={photoDisabled} onClick={() => fileInput.current?.click()}>
            Đổi ảnh đại diện
          </button>
          {user.avatarUrl ? (
            <button type="button" className="btn-link danger" disabled={photoDisabled} onClick={() => setConfirm(true)}>
              Xóa ảnh
            </button>
          ) : null}
        </div>
        {offline ? <p className="offline-note">Cần kết nối mạng để đổi ảnh.</p> : null}
      </div>
      <form className="form" onSubmit={save} noValidate>
        <Field
          id="pf-name"
          label="Tên hiển thị"
          icon="user"
          autoComplete="name"
          value={displayName}
          error={errors.displayName}
          onChange={(e) => {
            setDisplayName(e.target.value);
            if (errors.displayName) setErrors({ ...errors, displayName: undefined });
          }}
        />
        <Field
          id="pf-username"
          label="Tên người dùng"
          prefix="@"
          autoComplete="username"
          autoCapitalize="none"
          value={username}
          error={usernameError}
          okMessage={check.state === "ok" ? `@${name} dùng được.` : null}
          help="Bạn bè dùng tên này để mời bạn vào sổ."
          onChange={(e) => {
            setUsername(e.target.value);
            if (errors.username) setErrors({ ...errors, username: undefined });
          }}
        />
        {user.email ? <p className="help">Email: {user.email}</p> : null}
        {/* Saved on its own as soon as a mode is picked; inside the form only so "Lưu thay đổi" stays last. */}
        <VisibilityPicker user={user} setUser={setUser} />
        <div className="push-bottom">
          <button className="btn primary" type="submit" disabled={busy || !changed || check.state === "bad" || check.state === "checking"}>
            Lưu thay đổi
          </button>
        </div>
      </form>
      {confirm ? (
        <ConfirmDialog
          title="Xóa ảnh đại diện?"
          text="Ảnh sẽ được thay bằng chữ cái đầu tên của bạn."
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={uploading}
          onConfirm={removePhoto}
          onCancel={() => setConfirm(false)}
        />
      ) : null}
    </main>
  );
}

const MODES: { id: Visibility; label: string; sub: string; icon: "globe" | "user" | "lock" }[] = [
  { id: "public", label: "Công khai", sub: "Ai cũng tìm thấy bạn và bạn có thể xuất hiện trong gợi ý kết bạn.", icon: "globe" },
  { id: "unlisted", label: "Chỉ qua username", sub: "Người khác chỉ tìm thấy bạn khi nhập đúng tên người dùng.", icon: "user" },
  { id: "private", label: "Riêng tư", sub: "Không ai tìm thấy bạn. Bạn vẫn gửi được lời mời kết bạn.", icon: "lock" },
];

/** "Ai tìm thấy bạn" (spec 019): saved as soon as a mode is picked. */
function VisibilityPicker({ user, setUser }: { user: User; setUser: (u: User) => void }) {
  const guard = useSessionGuard();
  const offline = useOffline();
  const [saving, setSaving] = useState<Visibility | null>(null);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const current = saving ?? user.visibility;

  async function pick(visibility: Visibility) {
    if (visibility === user.visibility) return;
    setSaving(visibility);
    setSaved(false);
    setFailed(null);
    try {
      const res = await api<{ user: User }>("/api/me/profile", { method: "PATCH", body: { visibility } });
      setUser(res.user);
      setSaved(true);
    } catch (err) {
      if (!guard(err)) setFailed(failureText(err));
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="settings-group" aria-labelledby="pf-visibility">
      <h2 id="pf-visibility" className="settings-label">
        Ai tìm thấy bạn
      </h2>
      <div className="persona-list visibility-list" role="radiogroup" aria-labelledby="pf-visibility">
        {MODES.map((m) => (
          <label key={m.id} className={m.id === current ? "persona-option selected" : "persona-option"}>
            <input
              type="radio"
              className="sr-only"
              name="visibility"
              checked={m.id === current}
              disabled={offline || saving !== null}
              onChange={() => void pick(m.id)}
            />
            <span className="theme-icon">
              <Icon name={m.icon} />
            </span>
            <span>
              <b>{m.label}</b>
              <span className="settings-sub">{m.sub}</span>
            </span>
          </label>
        ))}
      </div>
      {offline ? <p className="offline-note">Cần kết nối mạng để đổi chế độ.</p> : null}
      {saved ? (
        <p className="help ok" role="status">
          Đã lưu.
        </p>
      ) : null}
      {failed ? <Alert>{failed}</Alert> : null}
    </section>
  );
}

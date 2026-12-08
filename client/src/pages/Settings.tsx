import { useEffect, useState, type FormEvent } from "react";
import { checkPassword } from "@shared/account";
import { localToday, monthOf } from "@shared/dates";
import type { Sheet } from "@shared/types";
import { ApiError, FAILED, api, failureText, fieldErrors, lockedText, useApi, type FieldErrors } from "../api";
import { useAuth } from "../auth";
import { Alert, BottomNav, ConfirmDialog, Icon, PasswordField, initials, useSessionGuard } from "../components";
import { useOffline } from "../device";
import { useLastSync, usePending } from "../sync";
import { THEME_LABELS, nextTheme, setTheme, useTheme } from "../theme";
import { setBuddyEnabled, setBuddyPersona, useBuddy } from "../buddy";
import { PERSONA_FACES } from "../buddyFaces";
import { BUDDY_NAME, PERSONAS, PERSONA_IDS } from "@shared/buddy-lines";
import { Link, navigate, useLocation } from "../router";
import { disablePush, enablePush, pushState, resendSubscription, type PushState } from "../notifications";

const NOTICES: Record<string, string> = {
  password: "Đã đổi mật khẩu.",
  "set-password": "Đã đặt mật khẩu.",
  google: "Đã liên kết tài khoản Google.",
};

const PROBLEMS: Record<string, string> = {
  google_in_use: "Tài khoản Google này đã được dùng cho người dùng khác.",
  google_failed: "Đăng nhập Google không thành công. Hãy thử lại.",
};

/** "Đã đồng bộ 2 phút trước", or "Đã đồng bộ vừa xong" under a minute. */
function syncedAgo(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Đã đồng bộ vừa xong";
  if (minutes < 60) return `Đã đồng bộ ${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Đã đồng bộ ${hours} giờ trước`;
  return `Đã đồng bộ ${Math.floor(hours / 24)} ngày trước`;
}

/**
 * "Ngoại tuyến & đồng bộ" (spec 004): sync state and the number of sheets kept. While there are
 * conflicts (spec 011), the state counts them and opens the oldest.
 */
function SyncSection() {
  const pending = usePending();
  const waiting = pending.length;
  const conflicts = pending.filter((p) => p.conflict).sort((a, b) => a.savedAt - b.savedAt);
  const offline = useOffline();
  const lastSync = useLastSync();
  const sheets = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${monthOf(localToday())}`).data?.sheets.length;
  const [now] = useState(() => Date.now());
  const status =
    conflicts.length > 0
      ? { text: `${conflicts.length} xung đột cần xử lý`, tone: " waiting" }
      : waiting > 0
      ? { text: `${waiting} thay đổi chờ đồng bộ`, tone: " waiting" }
      : offline
        ? { text: "Ngoại tuyến", tone: " off" }
        : lastSync !== null
          ? { text: syncedAgo(lastSync, Math.max(now, lastSync)), tone: "" }
          : null;
  const statusRow = (
    <>
      <span className="settings-name">
        <Icon name="sync" />
        Trạng thái đồng bộ
      </span>
      {status ? (
        <span className={`settings-value sync-status${status.tone}`}>
          <span className="sync-dot" aria-hidden="true" />
          {status.text}
        </span>
      ) : null}
    </>
  );
  return (
    <section className="settings-group">
      <p className="settings-label">Ngoại tuyến &amp; đồng bộ</p>
      {conflicts[0] ? (
        <Link className="settings-row" href={`/expenses/${encodeURIComponent(conflicts[0].id)}/conflict`}>
          {statusRow}
        </Link>
      ) : (
        <div className="settings-row static">{statusRow}</div>
      )}
      <div className="settings-row static">
        <span className="settings-name">
          <Icon name="phone" />
          Sổ trên thiết bị này
        </span>
        <span className="settings-value">{sheets ?? "—"}</span>
      </div>
    </section>
  );
}

const PUSH_SUB: Record<PushState, string> = {
  on: "Trên thiết bị này",
  off: "Trên thiết bị này",
  denied: "Bạn đã chặn thông báo. Hãy bật lại trong cài đặt của trình duyệt.",
  "ios-install": "Trên iPhone, hãy thêm Spendship vào Màn hình chính để nhận thông báo.",
  unsupported: "Trình duyệt này không hỗ trợ thông báo đẩy.",
};

/** "Thông báo" (spec 010): Web Push on this device. */
function PushSection() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void pushState().then((s) => {
      setState(s);
      // The server may have dropped this device after a failed push; tell it again.
      if (s === "on") void resendSubscription();
    });
  }, []);
  const usable = state === "on" || state === "off";

  async function toggle(on: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      if (on) setState(await enablePush());
      else {
        await disablePush();
        setState("off");
      }
    } catch {
      setFailed(true);
      setState(await pushState());
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-group">
      <p className="settings-label">Thông báo</p>
      <label className="settings-row">
        <span className="settings-name">
          <Icon name="bell" />
          <span>
            Thông báo đẩy
            <span className="settings-sub" id="push-sub">
              {state ? PUSH_SUB[state] : PUSH_SUB.off}
            </span>
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Thông báo đẩy"
          aria-describedby="push-sub"
          checked={state === "on"}
          disabled={!usable || busy}
          // Straight from the tap: iOS asks for permission only then.
          onChange={(e) => void toggle(e.target.checked)}
        />
      </label>
      {failed ? <Alert>{FAILED}</Alert> : null}
    </section>
  );
}

/** "Cài đặt" (spec 012): account, theme, password, payment info and sign out. */
export function Settings() {
  const { user, signOut } = useAuth();
  const { search } = useLocation();
  const theme = useTheme();
  const buddy = useBuddy();
  const [busy, setBusy] = useState(false);
  const waiting = usePending().length;
  const [asking, setAsking] = useState(false);
  if (!user) return null;

  const next = nextTheme(theme);
  const notice = NOTICES[search.get("changed") ?? search.get("linked") ?? ""];
  const problem = PROBLEMS[search.get("error") ?? ""];

  async function handleSignOut() {
    setAsking(false);
    setBusy(true);
    try {
      await signOut();
      navigate("/signin", { replace: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen with-nav">
      <div className="topbar">
        <span />
        <h1 className="page-title">Cài đặt</h1>
      </div>
      {notice ? (
        <p className="help ok" role="status">
          {notice}
        </p>
      ) : null}
      {problem ? <Alert>{problem}</Alert> : null}
      <div className="account-card">
        <div className="avatar" aria-hidden="true">
          {initials(user.displayName)}
        </div>
        <div>
          <div className="account-name">{user.displayName}</div>
          <div className="help">
            {user.username} ·{" "}
            {user.hasPassword && user.hasGoogle
              ? "mật khẩu và Google"
              : user.hasPassword
                ? "tài khoản cục bộ"
                : "tài khoản Google"}
          </div>
        </div>
      </div>
      <section className="settings-group">
        <p className="settings-label">Chung</p>
        <button
          type="button"
          className="settings-row"
          aria-label={`Giao diện: ${THEME_LABELS[theme]}. Chạm để chuyển sang ${THEME_LABELS[next]}.`}
          onClick={() => setTheme(next)}
        >
          <span className="settings-name">
            <Icon name="moon" />
            Giao diện
          </span>
          <span className="settings-value">
            {THEME_LABELS[theme]} <Icon name="chevronRight" size={16} />
          </span>
        </button>
        <label className="settings-row">
          <span className="settings-name">
            <img className="persona-face small" src={PERSONA_FACES[buddy.persona]} alt="" />
            <span>
              {BUDDY_NAME}
              <span className="settings-sub" id="buddy-sub">
                {PERSONAS[buddy.persona].description}
              </span>
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={BUDDY_NAME}
            aria-describedby="buddy-sub"
            checked={buddy.enabled}
            onChange={(e) => setBuddyEnabled(e.target.checked)}
          />
        </label>
        {buddy.enabled ? (
          <div className="persona-list" role="radiogroup" aria-label="Nhân cách">
            {PERSONA_IDS.map((id) => (
              <label key={id} className={id === buddy.persona ? "persona-option selected" : "persona-option"}>
                <input
                  type="radio"
                  className="sr-only"
                  name="buddy-persona"
                  checked={id === buddy.persona}
                  onChange={() => setBuddyPersona(id)}
                />
                <img className="persona-face" src={PERSONA_FACES[id]} alt="" />
                <span>
                  <b>{PERSONAS[id].name}</b>
                  <span className="settings-sub">{PERSONAS[id].description}</span>
                </span>
              </label>
            ))}
          </div>
        ) : null}
      </section>
      <PushSection />
      <SyncSection />
      <section className="settings-group">
        <p className="settings-label">Tài khoản</p>
        <Link className="settings-row" href="/settings/password">
          <span className="settings-name">
            <Icon name="lock" />
            {user.hasPassword ? "Đổi mật khẩu" : "Đặt mật khẩu"}
          </span>
          <span className="settings-value">
            <Icon name="chevronRight" size={16} />
          </span>
        </Link>
        {user.hasGoogle ? null : (
          // A full page navigation: the server goes to Google and comes back to Settings.
          <a className="settings-row" href="/api/auth/google/start?link=1">
            <span className="settings-name">
              <Icon name="globe" />
              Liên kết tài khoản Google
            </span>
            <span className="settings-value">
              <Icon name="chevronRight" size={16} />
            </span>
          </a>
        )}
        <Link className="settings-row" href="/payment-info?back=/settings">
          <span className="settings-name">
            <Icon name="qr" />
            Thông tin thanh toán
          </span>
          <span className="settings-value">
            <Icon name="chevronRight" size={16} />
          </span>
        </Link>
        <button type="button" className="settings-row danger" onClick={() => (waiting > 0 ? setAsking(true) : void handleSignOut())} disabled={busy}>
          <span className="settings-name">
            <Icon name="logout" />
            Đăng xuất
          </span>
        </button>
      </section>
      {asking ? (
        <ConfirmDialog
          title="Đăng xuất?"
          text={`Còn ${waiting} khoản chi chưa đồng bộ. Đăng xuất sẽ xóa chúng khỏi thiết bị này.`}
          confirmLabel="Vẫn đăng xuất"
          cancelLabel="Hủy"
          busy={busy}
          onConfirm={() => void handleSignOut()}
          onCancel={() => setAsking(false)}
        />
      ) : null}
      <BottomNav current="settings" />
    </main>
  );
}

/** "/settings/password": change the password, or set a first one for a Google-only user (spec 014). */
export function PasswordPage() {
  const { user } = useAuth();
  return user?.hasPassword ? <ChangePassword /> : <SetPassword />;
}

/** "Đặt mật khẩu" (spec 014): a Google-only user adds a password. */
function SetPassword() {
  const guard = useSessionGuard();
  const { user, setUser } = useAuth();
  const [fresh, setFresh] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailed(null);
    const tooWeak = checkPassword(fresh);
    if (tooWeak) return setError(tooWeak);
    setBusy(true);
    try {
      await api("/api/auth/password/set", { method: "POST", body: { newPassword: fresh } });
      if (user) setUser({ ...user, hasPassword: true });
      navigate("/settings?changed=set-password", { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields?.newPassword) setError(fields.newPassword);
      else if (!guard(err)) setFailed(failureText(err));
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href="/settings" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Đặt mật khẩu</h1>
      </div>
      <p className="lead">Đặt mật khẩu để đăng nhập bằng tên người dùng, ngoài Google.</p>
      {failed ? <Alert>{failed}</Alert> : null}
      <form className="form" onSubmit={submit} noValidate>
        <input type="hidden" name="username" autoComplete="username" value={user?.username ?? ""} />
        <PasswordField
          id="sp-new"
          label="Mật khẩu mới"
          autoComplete="new-password"
          value={fresh}
          onChange={(e) => {
            setFresh(e.target.value);
            setError(null);
          }}
          error={error ?? (fresh ? checkPassword(fresh) : null)}
        />
        <button className="btn primary" type="submit" disabled={busy || !fresh}>
          Đặt mật khẩu
        </button>
      </form>
    </main>
  );
}

/** "Đổi mật khẩu" (spec 012). On success the other sessions end and the app goes back to Settings. */
function ChangePassword() {
  const guard = useSessionGuard();
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailed(null);
    const tooWeak = checkPassword(fresh);
    if (tooWeak) {
      setErrors({ newPassword: tooWeak });
      return;
    }
    setBusy(true);
    try {
      await api("/api/auth/password", { method: "POST", body: { currentPassword: current, newPassword: fresh } });
      navigate("/settings?changed=password", { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else if (err instanceof ApiError && err.status === 429) setFailed(lockedText(Number(err.data?.retryAfterSeconds ?? 300)));
      else if (!guard(err)) setFailed(failureText(err));
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href="/settings" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Đổi mật khẩu</h1>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      <form className="form" onSubmit={submit} noValidate>
        <PasswordField
          id="cp-current"
          label="Mật khẩu hiện tại"
          autoComplete="current-password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            if (errors.currentPassword) setErrors({ ...errors, currentPassword: undefined });
          }}
          error={errors.currentPassword}
        />
        <PasswordField
          id="cp-new"
          label="Mật khẩu mới"
          autoComplete="new-password"
          value={fresh}
          onChange={(e) => {
            setFresh(e.target.value);
            if (errors.newPassword) setErrors({ ...errors, newPassword: undefined });
          }}
          error={errors.newPassword ?? (fresh ? checkPassword(fresh) : null)}
        />
        <button className="btn primary" type="submit" disabled={busy || !current || !fresh}>
          Đổi mật khẩu
        </button>
      </form>
    </main>
  );
}

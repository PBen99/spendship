import { useState, type FormEvent } from "react";
import { checkPassword } from "@shared/account";
import { ApiError, api, failureText, fieldErrors, lockedText, type FieldErrors } from "../api";
import { useAuth } from "../auth";
import { Alert, BottomNav, Icon, PasswordField, initials, useSessionGuard } from "../components";
import { THEME_LABELS, nextTheme, setTheme, useTheme } from "../theme";
import { setBuddyEnabled, useBuddy } from "../buddy";
import { BUDDY_NAME } from "@shared/buddy-lines";
import { Link, navigate, useLocation } from "../router";

/** "Cài đặt" (spec 012): account, theme, password, payment info and sign out. */
export function Settings() {
  const { user, signOut } = useAuth();
  const { search } = useLocation();
  const theme = useTheme();
  const buddy = useBuddy();
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const next = nextTheme(theme);

  async function handleSignOut() {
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
      {search.get("changed") === "password" ? (
        <p className="help ok" role="status">
          Đã đổi mật khẩu.
        </p>
      ) : null}
      <div className="account-card">
        <div className="avatar" aria-hidden="true">
          {initials(user.displayName)}
        </div>
        <div>
          <div className="account-name">{user.displayName}</div>
          <div className="help">
            {user.username} · {user.hasPassword ? "tài khoản cục bộ" : "tài khoản Google"}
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
            <Icon name="buddy" />
            <span>
              {BUDDY_NAME}
              <span className="settings-sub" id="buddy-sub">
                Bình luận vui mỗi khi bạn thêm khoản chi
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
      </section>
      <section className="settings-group">
        <p className="settings-label">Tài khoản</p>
        {user.hasPassword ? (
          <Link className="settings-row" href="/settings/password">
            <span className="settings-name">
              <Icon name="lock" />
              Đổi mật khẩu
            </span>
            <span className="settings-value">
              <Icon name="chevronRight" size={16} />
            </span>
          </Link>
        ) : null}
        <Link className="settings-row" href="/payment-info?back=/settings">
          <span className="settings-name">
            <Icon name="qr" />
            Thông tin thanh toán
          </span>
          <span className="settings-value">
            <Icon name="chevronRight" size={16} />
          </span>
        </Link>
        <button type="button" className="settings-row danger" onClick={handleSignOut} disabled={busy}>
          <span className="settings-name">
            <Icon name="logout" />
            Đăng xuất
          </span>
        </button>
      </section>
      <BottomNav current="settings" />
    </main>
  );
}

/** "Đổi mật khẩu" (spec 012). On success the other sessions end and the app goes back to Settings. */
export function ChangePassword() {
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

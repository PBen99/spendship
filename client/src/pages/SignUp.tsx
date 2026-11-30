import { useState, type FormEvent } from "react";
import { checkPassword } from "@shared/account";
import { OFFLINE, api, fieldErrors, type FieldErrors, type User } from "../api";
import { useAuth } from "../auth";
import { Alert, Field, GoogleButton, Icon, PasswordField } from "../components";
import { Link, navigate } from "../router";

const MISMATCH = "Mật khẩu nhập lại không khớp.";

export function SignUp() {
  const { setUser } = useAuth();
  const [form, setForm] = useState({ displayName: "", username: "", email: "", password: "", confirm: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm({ ...form, [field]: value });
    // Changing either password field clears the "does not match" message.
    const cleared = field === "password" ? { [field]: undefined, confirm: undefined } : { [field]: undefined };
    if (errors[field] || (field === "password" && errors.confirm)) setErrors({ ...errors, ...cleared });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.confirm !== form.password) {
      setErrors({ ...errors, confirm: MISMATCH });
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const { confirm: _confirm, ...body } = form;
      const res = await api<{ user: User }>("/api/auth/signup", { method: "POST", body });
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 14 }}>
      <div className="topbar">
        <Link className="icon-btn" href="/signin" aria-label="Quay lại đăng nhập">
          <Icon name="chevronLeft" />
        </Link>
      </div>
      <h1 className="title" style={{ marginTop: 0 }}>
        Tạo tài khoản
      </h1>
      <p className="lead">Theo dõi chi tiêu của bạn và chia sổ với bạn bè.</p>
      {failed ? <Alert>{OFFLINE}</Alert> : null}
      <Field
        id="su-name"
        label="Tên hiển thị"
        icon="user"
        autoComplete="name"
        placeholder="Tên người khác nhìn thấy"
        value={form.displayName}
        onChange={(e) => update("displayName", e.target.value)}
        error={errors.displayName}
      />
      <Field
        id="su-user"
        label="Tên người dùng"
        icon="mail"
        autoComplete="username"
        autoCapitalize="none"
        placeholder="linh.tran"
        value={form.username}
        onChange={(e) => update("username", e.target.value)}
        error={errors.username}
      />
      <Field
        id="su-email"
        label="Email (không bắt buộc)"
        icon="mail"
        type="email"
        autoComplete="email"
        placeholder="email@example.com"
        value={form.email}
        onChange={(e) => update("email", e.target.value)}
        error={errors.email}
      />
      <PasswordField
        id="su-pass"
        label="Mật khẩu"
        autoComplete="new-password"
        value={form.password}
        onChange={(e) => update("password", e.target.value)}
        error={errors.password ?? (form.password ? checkPassword(form.password) : null)}
      />
      <PasswordField
        id="su-pass2"
        label="Nhập lại mật khẩu"
        autoComplete="new-password"
        value={form.confirm}
        onChange={(e) => update("confirm", e.target.value)}
        error={errors.confirm}
      />
      <button className="btn primary" type="submit" disabled={busy}>
        Tạo tài khoản
      </button>
      <div className="divider">hoặc</div>
      <GoogleButton />
      <p className="center-text">
        Đã có tài khoản?{" "}
        <Link className="link" href="/signin">
          Đăng nhập
        </Link>
      </p>
    </form>
  );
}

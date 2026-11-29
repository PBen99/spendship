import { useState, type FormEvent } from "react";
import { api, fieldErrors, type FieldErrors, type User } from "../api";
import { useAuth } from "../auth";
import { Alert, Field, GoogleButton, Icon, PasswordField } from "../components";
import { Link, navigate } from "../router";

export function SignUp() {
  const { setUser } = useAuth();
  const [form, setForm] = useState({ displayName: "", username: "", email: "", password: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm({ ...form, [field]: value });
    if (errors[field]) setErrors({ ...errors, [field]: undefined });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      const res = await api<{ user: User }>("/api/auth/signup", { method: "POST", body: form });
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

  const passwordTooShort = form.password.length > 0 && form.password.length < 8;

  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 14 }}>
      <div className="topbar">
        <Link className="icon-btn" href="/signin" aria-label="Quay lại đăng nhập">
          <Icon name="back" />
        </Link>
      </div>
      <h1 className="title" style={{ marginTop: 0 }}>
        Tạo tài khoản
      </h1>
      <p className="lead">Theo dõi chi tiêu của bạn và chia sổ với bạn bè.</p>
      {failed ? <Alert>Không kết nối được Spendship. Kiểm tra mạng rồi thử lại.</Alert> : null}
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
        error={errors.password ?? (passwordTooShort ? "Quá ngắn: tối thiểu 8 ký tự." : null)}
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

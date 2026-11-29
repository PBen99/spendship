import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { formatMoney } from "@shared/money";
import type { Sheet } from "@shared/types";
import { ApiError, failureText } from "./api";
import { useAuth } from "./auth";
import { Link, navigate } from "./router";

type IconName =
  | "user"
  | "lock"
  | "eye"
  | "mail"
  | "globe"
  | "back"
  | "alert"
  | "check"
  | "logout"
  | "sheets"
  | "home"
  | "plus"
  | "search"
  | "more"
  | "chevronLeft"
  | "chevronRight"
  | "edit"
  | "calendar"
  | "note"
  | "stats";

const paths: Record<IconName, ReactNode> = {
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
  back: <path d="m15 18-6-6 6-6" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5M12 16v.01" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </>
  ),
  sheets: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="3" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  home: (
    <>
      <path d="M3 11 12 4l9 7" />
      <path d="M5 10v10h14V10" />
      <path d="M10 20v-6h4v6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  chevronLeft: <path d="m15 18-6-6 6-6" />,
  chevronRight: <path d="m9 18 6-6-6-6" />,
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>
  ),
  note: (
    <>
      <path d="M4 4h16v12l-4 4H4z" />
      <path d="M8 9h8M8 13h5" />
    </>
  ),
  stats: (
    <>
      <path d="M12 3v9h9" />
      <path d="M20.5 15A9 9 0 1 1 9 3.5" />
    </>
  ),
};

export function Icon({ name, size }: { name: IconName; size?: number }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true" style={size ? { width: size, height: size } : undefined}>
      {paths[name]}
    </svg>
  );
}

export function Logo() {
  return (
    <div className="logo">
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="22" cy="28" r="16" fill="none" stroke="var(--primary)" strokeWidth="7" />
        <circle cx="34" cy="28" r="16" fill="none" stroke="var(--primary-text)" strokeWidth="7" opacity=".7" />
      </svg>
      <b>SPENDSHIP</b>
    </div>
  );
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: string;
  icon: IconName;
  help?: ReactNode;
  error?: string | null;
  okMessage?: string | null;
  prefix?: string;
};

export function Field({ id, label, icon, help, error, okMessage, prefix, ...input }: FieldProps) {
  const helpId = `${id}-help`;
  const message = error ?? okMessage ?? help;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`control${error ? " invalid" : okMessage ? " valid" : ""}`}>
        {prefix ? <span aria-hidden="true" style={{ color: "var(--muted)" }}>{prefix}</span> : <Icon name={icon} />}
        <input id={id} aria-invalid={error ? true : undefined} aria-describedby={message ? helpId : undefined} {...input} />
      </div>
      {message ? (
        <p id={helpId} className={`help${error ? " error" : okMessage ? " ok" : ""}`}>
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, "icon" | "type">) {
  const [show, setShow] = useState(false);
  const { id, label, help, error, ...input } = props;
  const helpId = `${id}-help`;
  const message = error ?? help;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`control${error ? " invalid" : ""}`}>
        <Icon name="lock" />
        <input
          id={id}
          type={show ? "text" : "password"}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? helpId : undefined}
          {...input}
        />
        <button
          type="button"
          className="eye"
          aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
          aria-pressed={show}
          onClick={() => setShow(!show)}
        >
          <Icon name="eye" />
        </button>
      </div>
      {message ? (
        <p id={helpId} className={`help${error ? " error" : ""}`}>
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function GoogleButton() {
  // A full page navigation: the server redirects to Google and back.
  return (
    <a className="btn outline" href="/api/auth/google/start">
      <Icon name="globe" />
      Tiếp tục với Google
    </a>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="alert" role="alert">
      <Icon name="alert" />
      <span>{children}</span>
    </div>
  );
}

export function NotFound() {
  return (
    <main className="screen center">
      <h1 className="title" style={{ margin: 0 }}>
        Không tìm thấy
      </h1>
      <p className="center-text">Sổ hoặc khoản chi này không tồn tại.</p>
      <Link className="btn secondary" href="/" style={{ width: "auto", padding: "0 24px" }}>
        Về trang chủ
      </Link>
    </main>
  );
}

export function BottomNav({ current }: { current: "home" | "sheets" | "stats" }) {
  const items = [
    { key: "home", href: "/", label: "Trang chủ", icon: "home" },
    { key: "sheets", href: "/sheets", label: "Sổ", icon: "sheets" },
    { key: "stats", href: "/stats", label: "Thống kê", icon: "stats" },
  ] as const;
  return (
    <nav className="bottom-nav" aria-label="Điều hướng chính">
      {items.map((it) => (
        <Link key={it.key} href={it.href} aria-current={it.key === current ? "page" : undefined}>
          <Icon name={it.icon} />
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/** Dark gradient summary card: title line, headline amount, sub line and optional footer stats. */
export function MonthCard({
  label,
  title,
  headline,
  sub,
  stats,
}: {
  label: string;
  title: string;
  headline: string;
  sub?: string;
  stats?: { label: string; value: string }[];
}) {
  return (
    <section className="month-card" aria-label={label}>
      <span className="month-card-glow" aria-hidden="true" />
      <div className="month-card-title">{title}</div>
      <div className="month-card-amount">{headline}</div>
      {sub ? <div className="month-card-sub">{sub}</div> : null}
      {stats && stats.length > 0 ? (
        <div className="month-card-stats">
          {stats.map((s) => (
            <div key={s.label}>
              {s.label}
              <b>{s.value}</b>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** One row of a sheet list: name, "Riêng tư" and this month's total. */
export function SheetRow({ sheet }: { sheet: Sheet }) {
  return (
    <Link className="sheet-row" href={`/sheets/${sheet.id}`}>
      <span className="sheet-icon">
        <Icon name="user" />
      </span>
      <div>
        <div className="sheet-name">{sheet.name}</div>
        <div className="sheet-sub">Riêng tư</div>
      </div>
      <div className="sheet-amount">
        {formatMoney(sheet.totals.VND ?? 0)}
        <small>tháng này</small>
      </div>
    </Link>
  );
}

/** Sends the user to sign-in when an error is a 401 (session ended). */
export function useSessionGuard(): (err: unknown) => boolean {
  const { setUser } = useAuth();
  return (err) => {
    if (err instanceof ApiError && err.status === 401) {
      setUser(null);
      navigate("/signin", { replace: true });
      return true;
    }
    return false;
  };
}

/** Full-screen load failure: honest cause, a retry, and a redirect on 401. */
export function LoadError({ error, reload }: { error: unknown; reload?: () => void }) {
  const guard = useSessionGuard();
  const expired = error instanceof ApiError && error.status === 401;
  useEffect(() => {
    if (expired) guard(error);
  }, [expired]); // eslint-disable-line react-hooks/exhaustive-deps
  if (expired) return null;
  return (
    <main className="screen center">
      <p className="center-text">{failureText(error)}</p>
      {reload ? (
        <button className="btn secondary" type="button" onClick={reload} style={{ width: "auto", padding: "0 24px" }}>
          Thử lại
        </button>
      ) : null}
    </main>
  );
}

/** Modal confirmation. Focus moves in, Tab stays inside, Escape or cancel closes it, focus goes back. */
export function ConfirmDialog({
  title,
  text,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const textId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => opener?.focus();
  }, []);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      cancel.current();
    } else if (e.key === "Tab") {
      const items = [...(boxRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div className="dialog-backdrop" onClick={() => cancel.current()}>
      <div
        ref={boxRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => onKeyDown(e.nativeEvent)}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={textId}>{text}</p>
        <div className="dialog-actions">
          <button className="btn secondary danger" type="button" disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button ref={cancelRef} className="btn primary" type="button" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

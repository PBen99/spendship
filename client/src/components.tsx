import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { CATEGORY_KEYS, CATEGORY_LABELS, type Category } from "@shared/expense";
import { formatMoney } from "@shared/money";
import { sheetKindLabel } from "@shared/participants";
import type { Expense, Sheet } from "@shared/types";
import { ApiError, failureText, useApi } from "./api";
import { CategoryIcon } from "./categoryIcons";
import { balanceTone, signedMoney } from "./balances";
import { useAuth } from "./auth";
import { reducedMotion } from "./motion";
import { Link, navigate } from "./router";

export type IconName =
  | "camera"
  | "clock"
  | "sun"
  | "monitor"
  | "chevronDown"
  | "user"
  | "lock"
  | "eye"
  | "mail"
  | "globe"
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
  | "stats"
  | "list"
  | "close"
  | "share"
  | "moon"
  | "qr"
  | "settings"
  | "cloudOff"
  | "sync"
  | "phone"
  | "bell"
  | "handshake"
  | "people"
  | "repeat";

const paths: Record<IconName, ReactNode> = {
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
    </>
  ),
  repeat: (
    <>
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a3 3 0 0 1 3-3h15" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a3 3 0 0 1-3 3H3" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
    </>
  ),
  handshake: (
    <>
      <path d="M3 12h4l3-3 4 4-2 2" />
      <path d="M21 12h-4l-3-3" />
      <path d="m7 12 5 5 2-2 2 2 3-3" />
    </>
  ),
  cloudOff: (
    <>
      <path d="m2 2 20 20" />
      <path d="M5.8 8.3A6 6 0 0 0 7 20h10c.7 0 1.4-.1 2-.4" />
      <path d="M21.6 16.5A4.5 4.5 0 0 0 17.5 10h-1A6 6 0 0 0 9.4 6.3" />
    </>
  ),
  sync: (
    <>
      <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
      <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
      <path d="M21 3v5h-5M3 21v-5h5" />
    </>
  ),
  phone: (
    <>
      <rect x="6" y="2" width="12" height="20" rx="2" />
      <path d="M11 18h2" />
    </>
  ),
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
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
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
  list: <path d="M4 7h16M4 12h16M4 17h10" />,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  share: (
    <>
      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
      <path d="m16 6-4-4-4 4M12 2v13" />
    </>
  ),
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13.5" r="3.5" />
    </>
  ),
  chevronDown: <path d="m6 9 6 6 6-6" />,
  qr: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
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
  icon?: IconName;
  help?: ReactNode;
  error?: string | null;
  okMessage?: string | null;
  prefix?: string;
  /** Rendered after the input, inside the control (e.g. the password eye button). */
  trailing?: ReactNode;
};

export function Field({ id, label, icon, help, error, okMessage, prefix, trailing, ...input }: FieldProps) {
  const helpId = `${id}-help`;
  const message = error ?? okMessage ?? help;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`control${error ? " invalid" : okMessage ? " valid" : ""}`}>
        {prefix ? <span aria-hidden="true" style={{ color: "var(--muted)" }}>{prefix}</span> : icon ? <Icon name={icon} /> : null}
        <input id={id} aria-invalid={error ? true : undefined} aria-describedby={message ? helpId : undefined} {...input} />
        {trailing}
      </div>
      {message ? (
        <p id={helpId} className={`help${error ? " error" : okMessage ? " ok" : ""}`}>
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Error paragraph for a field that is not a plain Field (amount, category chips). */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="help error">
      {children}
    </p>
  );
}

export function PasswordField(props: Omit<FieldProps, "icon" | "type" | "trailing">) {
  const [show, setShow] = useState(false);
  return (
    <Field
      {...props}
      icon="lock"
      type={show ? "text" : "password"}
      trailing={
        <button
          type="button"
          className="eye"
          aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
          aria-pressed={show}
          onClick={() => setShow(!show)}
        >
          <Icon name="eye" />
        </button>
      }
    />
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
      <Link className="btn secondary inline" href="/">
        Về trang chủ
      </Link>
    </main>
  );
}

const NAV_ITEMS = [
  { key: "home", href: "/", label: "Trang chủ", icon: "home" },
  { key: "sheets", href: "/sheets", label: "Sổ", icon: "sheets" },
  { key: "stats", href: "/stats", label: "Thống kê", icon: "stats" },
  { key: "friends", href: "/friends", label: "Bạn bè", icon: "people" },
  { key: "settings", href: "/settings", label: "Cài đặt", icon: "settings" },
] as const;

/**
 * The tab bar. "Bạn bè" shows the count of received friend requests (spec 019): `received` when the
 * page already knows it, otherwise one cheap count request.
 */
export function BottomNav({ current, received }: { current: (typeof NAV_ITEMS)[number]["key"]; received?: number }) {
  const counted = useApi<{ received: number }>(received === undefined ? "/api/friends/requests/count" : null).data;
  const requests = received ?? counted?.received ?? 0;
  const count = requests > 99 ? "99+" : String(requests);
  return (
    <nav className="bottom-nav" aria-label="Điều hướng chính">
      {NAV_ITEMS.map((it) => {
        const badge = it.key === "friends" && requests > 0;
        return (
          <Link
            key={it.key}
            href={it.href}
            aria-current={it.key === current ? "page" : undefined}
            aria-label={badge ? `Bạn bè, ${count} lời mời` : undefined}
          >
            <span className="nav-icon">
              <Icon name={it.icon} />
              {badge ? <span className="nav-badge" aria-hidden="true">{count}</span> : null}
            </span>
            {it.label}
          </Link>
        );
      })}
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
  pill,
}: {
  label: string;
  title: string;
  headline: string;
  sub?: string;
  stats?: { label: string; value: string }[];
  /** Sync state (spec 004): "Đã đồng bộ" or "Chờ đồng bộ". */
  pill?: { text: string; waiting: boolean };
}) {
  return (
    <section className="month-card" aria-label={label}>
      <span className="month-card-glow" aria-hidden="true" />
      <div className="month-card-head">
        <div className="month-card-title">{title}</div>
        {pill ? (
          <span className={`sync-pill${pill.waiting ? " waiting" : ""}`}>
            <span className="sync-dot" aria-hidden="true" />
            {pill.text}
          </span>
        ) : null}
      </div>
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

/** One row of a sheet list: name, its kind (and owner, for a member) and this month's total, or the user's balance when it is not 0 (specs 007, 009). */
/** Sub-line of a row: "‹payer› trả" first on a shared sheet (`payer` not empty), then category and draft note. */
export function rowSub(e: Expense, payer: string): string {
  if (payer && e.amount !== null) {
    // Shared sheet with an amount: the split replaces the category text.
    const tail = e.status === "draft" && !e.balanced ? "chưa chia đủ" : `${e.shareCount} người`;
    return `${payer} trả · ${tail}`;
  }
  const label = e.category ? CATEGORY_LABELS[e.category] : "";
  const parts = [payer ? `${payer} trả` : "", label, e.status === "draft" ? "chưa tính" : ""].filter(Boolean);
  const sub = parts.join(" · ");
  // A payer name is shown as typed; only the lone draft note needs its capital ("Chưa tính").
  return payer ? sub : sub.charAt(0).toUpperCase() + sub.slice(1);
}

/** The row layout shared by saved and pending expenses, and by the chat's draft cards (spec 024) without a link. */
export function RowShell(props: {
  href?: string;
  category: Category | null;
  item: string | null;
  badges?: ReactNode;
  sub: string | null;
  amount: number | null;
  under?: string | null;
  muted?: boolean;
}) {
  const v = props.muted ? " void" : "";
  const content = (
    <>
      <span className="sheet-icon">{props.category ? <CategoryIcon category={props.category} /> : <Icon name="note" />}</span>
      <div>
        <div className={`expense-item${v}`}>
          <span>{props.item ?? "Không tên"}</span>
          {props.badges}
        </div>
        {props.sub ? <div className="sheet-sub">{props.sub}</div> : null}
      </div>
      <div className={`expense-amount${v}`}>
        {props.amount === null ? "—" : formatMoney(props.amount)}
        {props.under ? <small className="expense-share">{props.under}</small> : null}
      </div>
    </>
  );
  return props.href ? (
    <Link className="expense-row" href={props.href}>
      {content}
    </Link>
  ) : (
    <div className="expense-row">{content}</div>
  );
}

/** A sheet in a list: a link to the sheet (or `href`), or a button when `onPick` is given. */
export function SheetRow({ sheet, href, onPick, disabled }: { sheet: Sheet; href?: string; onPick?: () => void; disabled?: boolean }) {
  const body = (
    <>
      <SheetPicture url={sheet.pictureUrl} />
      <div>
        <div className="sheet-name">{sheet.name}</div>
        <div className="sheet-sub">
          {sheetKindLabel(sheet.members)}
          {sheet.role === "owner" ? "" : ` · của ${sheet.ownerName}`}
        </div>
      </div>
      {sheet.myBalance !== 0 ? (
        <div className={`sheet-amount ${balanceTone(sheet.myBalance)}`}>
          {signedMoney(sheet.myBalance)}
          <small>{sheet.myBalance > 0 ? "bạn sẽ nhận" : "bạn nợ"}</small>
        </div>
      ) : (
        <div className="sheet-amount">
          {formatMoney(sheet.totals.VND ?? 0)}
          <small>tháng này</small>
        </div>
      )}
    </>
  );
  return onPick ? (
    <button type="button" className="sheet-row" disabled={disabled} onClick={onPick}>
      {body}
    </button>
  ) : (
    <Link className="sheet-row" href={href ?? `/sheets/${sheet.id}`}>
      {body}
    </Link>
  );
}

/**
 * A sheet's round picture (spec 025), or the default icon without one. Decorative: the sheet's name is
 * always shown next to it. `large` is the 96 px picture of "Sửa sổ", `small` the 28 px one of the sheet
 * page header; the default is the 42 px one of sheet rows.
 */
export function SheetPicture({ url, size }: { url: string | null; size?: "large" | "small" }) {
  const large = size === "large";
  const [broken, setBroken] = useState<string | null>(null);
  const showPicture = url && broken !== url;
  return (
    <span className={`sheet-icon${showPicture ? " has-picture" : ""}${size ? ` ${size}` : ""}`} aria-hidden="true">
      {showPicture ? <img src={url} alt="" onError={() => setBroken(url)} /> : <Icon name="user" size={large ? 40 : undefined} />}
    </span>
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

/** True when `error` is a 401; then sends the user to sign-in once the component has rendered. */
function useExpiredRedirect(error: unknown): boolean {
  const guard = useSessionGuard();
  const expired = error instanceof ApiError && error.status === 401;
  useEffect(() => {
    if (expired) guard(error);
  }, [expired]); // eslint-disable-line react-hooks/exhaustive-deps
  return expired;
}

/** Full-screen load failure: honest cause, a retry, and a redirect on 401. */
export function LoadError({ error, reload }: { error: unknown; reload?: () => void }) {
  if (useExpiredRedirect(error)) return null;
  return (
    <main className="screen center">
      <p className="center-text">{failureText(error)}</p>
      {reload ? (
        <button className="btn secondary inline" type="button" onClick={reload}>
          Thử lại
        </button>
      ) : null}
    </main>
  );
}

/** Inline load failure inside a page: the page's own text and a retry; a 401 goes to sign-in instead. */
export function LoadFailed({ error, text, onRetry }: { error: unknown; text: string; onRetry: () => void }) {
  if (useExpiredRedirect(error)) return null;
  return (
    <div className="empty">
      <p>{text}</p>
      <button className="btn secondary inline" type="button" onClick={onRetry}>
        Thử lại
      </button>
    </div>
  );
}

/** "Đang tải…": a full screen (`full`) or a line inside a page. */
export function Loading({ full }: { full?: boolean }) {
  return full ? <main className="screen center">Đang tải…</main> : <p className="center-text">Đang tải…</p>;
}

/** Up to two initials of a display name, for avatars. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/**
 * A round avatar: the user's picture when they have one (spec 018), otherwise their initials. Size and
 * extra classes come from `className`; the picture is decorative, the name is always shown nearby.
 */
export function Avatar({ name, url, className }: { name: string; url: string | null; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const showPicture = url && broken !== url;
  return (
    <span className={`avatar${showPicture ? " has-picture" : ""}${className ? ` ${className}` : ""}`} aria-hidden="true">
      {showPicture ? <img src={url} alt="" onError={() => setBroken(url)} /> : initials(name)}
    </span>
  );
}

/**
 * Content that unfolds and folds (spec 018): its height and the content's opacity animate, and while
 * folded it stays in the page but is `inert`, so Tab and screen readers skip it.
 */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={open ? "collapse open" : "collapse"} inert={!open}>
      <div className="collapse-inner">{children}</div>
    </div>
  );
}

/** Closes a popup on a mousedown outside the returned wrapper ref, or on Escape, while `open`. */
export function useDismiss(open: boolean, close: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return ref;
}

export type MenuItem = { label: string; icon: IconName; danger?: boolean; onSelect: () => void };

/** A "⋯" button with a popup menu that opens and closes with motion (spec 015); mounted and inert while closed. */
export function MenuButton({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="menu-wrap" ref={ref}>
      <button type="button" className="icon-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" />
      </button>
      <div className={open ? "menu end pop open" : "menu end pop"} role="menu" inert={!open}>
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            className={it.danger ? "danger" : undefined}
            onClick={() => {
              setOpen(false);
              it.onSelect();
            }}
          >
            <Icon name={it.icon} />
            {it.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Closes the surrounding Dialog with its exit animation (spec 015).
const DialogDismiss = createContext<() => void>(() => {});

/** A button that closes the surrounding Dialog, playing its exit animation. */
export function DialogClose(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type"> & { ref?: Ref<HTMLButtonElement> }) {
  const dismiss = useContext(DialogDismiss);
  return <button type="button" {...props} onClick={dismiss} />;
}

/** Modal dialog. Focus moves in, Tab stays inside, Escape or a click outside closes it, focus goes back. */
export function Dialog({
  title,
  text,
  onClose,
  initialFocus,
  children,
}: {
  title: string;
  text?: string;
  onClose: () => void;
  /** Focused when the dialog opens; the first button otherwise. */
  initialFocus?: RefObject<HTMLButtonElement | null>;
  /** Close buttons inside use DialogClose, so they play the exit animation. */
  children: ReactNode;
}) {
  const titleId = useId();
  const textId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  // Closing from inside the dialog plays the exit animation first; onAnimationEnd then closes it.
  const dismiss = () => (reducedMotion() ? onClose() : setClosing(true));

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    (initialFocus?.current ?? boxRef.current?.querySelector<HTMLElement>("button:not(:disabled)"))?.focus();
    return () => opener?.focus();
    // Only on open: the focus target does not change while the dialog is up.
  }, []);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      dismiss();
    } else if (e.key === "Tab") {
      const items = [...(boxRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]") ?? [])];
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
    <div
      className={closing ? "dialog-backdrop closing" : "dialog-backdrop"}
      onClick={dismiss}
      onAnimationEnd={(e) => closing && e.target === e.currentTarget && onClose()}
    >
      <div
        ref={boxRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={text ? textId : undefined}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => onKeyDown(e.nativeEvent)}
      >
        <h2 id={titleId}>{title}</h2>
        {text ? <p id={textId}>{text}</p> : null}
        <DialogDismiss value={dismiss}>{children}</DialogDismiss>
      </div>
    </div>
  );
}

/** Modal confirmation: a danger action and a safe one, which has the focus. */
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
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog title={title} text={text} onClose={onCancel} initialFocus={cancelRef}>
      <div className="dialog-actions">
        <button className="btn secondary danger" type="button" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </button>
        <DialogClose ref={cancelRef} className="btn primary" disabled={busy}>
          {cancelLabel}
        </DialogClose>
      </div>
    </Dialog>
  );
}

/** The category chips of a form; tapping the picked one again clears it. */
export function CategoryChips({ id, value, error, onChange }: { id: string; value: Category | null; error?: string; onChange: (c: Category | null) => void }) {
  return (
    <div className="field">
      <span className="label" id={id}>
        Danh mục
      </span>
      <div
        className={`chips-scroll chips-pad${error ? " invalid" : ""}`}
        role="group"
        aria-labelledby={id}
        aria-describedby={error ? `${id}-help` : undefined}
      >
        {CATEGORY_KEYS.map((k) => (
          <button key={k} type="button" className="chip" aria-pressed={value === k} onClick={() => onChange(value === k ? null : k)}>
            {CATEGORY_LABELS[k]}
          </button>
        ))}
      </div>
      {error ? <FieldError id={`${id}-help`}>{error}</FieldError> : null}
    </div>
  );
}

/** The repeat icon of an expense a recurring rule created (spec 020). */
export function RecurringMark({ size }: { size: number }) {
  return (
    <span className="recurring-mark" role="img" aria-label="Khoản chi định kỳ">
      <Icon name="repeat" size={size} />
    </span>
  );
}

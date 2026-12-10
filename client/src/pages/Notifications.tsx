import { useState } from "react";
import { noticeGroup, noticeTime } from "@shared/dates";
import { noticeHref, type Notice, type NoticeKind } from "@shared/notifications";
import { Icon, LoadFailed, Loading, type IconName } from "../components";
import { Link, navigate } from "../router";
import { markRead, unreadCount, useConflicts, useNotices } from "../notifications";

// Spec 010: "Thông báo", what others did that concerns the user, plus this device's sync conflicts.

type Item = {
  key: string;
  icon: IconName;
  title: string;
  sub: string;
  at: number;
  unread: boolean;
  href: string;
  /** The server notification to mark read when opened; null for a local conflict (warning tone, always in "Hôm nay"). */
  id: string | null;
};

const ICONS: Record<NoticeKind, IconName> = {
  expense: "plus",
  claim: "handshake",
  payment: "check",
  joined: "user",
  kept: "edit",
  friend_request: "people",
  friend_accepted: "people",
  recurring: "repeat",
  recurring_due: "repeat",
  recurring_paused: "alert",
  sheet_invite: "sheets",
};

const GROUPS = ["Hôm nay", "Hôm qua", "Trước đó"] as const;

const fromNotice = (n: Notice): Item => ({
  key: n.id,
  icon: ICONS[n.kind],
  title: n.title,
  sub: n.sub,
  at: n.createdAt,
  unread: !n.read,
  href: noticeHref(n),
  id: n.id,
});

export function Notifications() {
  const { data, error, reload } = useNotices();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const local = useConflicts();
  const conflicts: Item[] = local.map((p) => ({
    key: `conflict-${p.id}`,
    icon: "sync",
    title: `${p.body.item ?? p.conflict.item ?? "Không tên"} có 2 phiên bản`,
    sub: `Chọn phiên bản cần giữ · ${p.conflict.sheetName}`,
    at: p.savedAt,
    unread: true,
    href: `/expenses/${encodeURIComponent(p.id)}/conflict`,
    id: null,
  }));

  const items = data?.items.map(fromNotice) ?? [];
  const unread = unreadCount(data, local);
  const shown = [...conflicts, ...items].filter((n) => tab === "all" || n.unread);
  const now = new Date();
  // Conflicts lead "Hôm nay", whenever they were saved.
  const groups = GROUPS.map((label) => ({
    label,
    items: shown.filter((n) => (n.id === null ? label === "Hôm nay" : noticeGroup(n.at, now) === label)),
  })).filter((g) => g.items.length > 0);

  function open(n: Item) {
    if (n.id && n.unread) void markRead({ ids: [n.id] });
    navigate(n.href);
  }

  return (
    <main className="screen" style={{ gap: 16 }}>
      <div className="topbar">
        <Link className="icon-btn" href="/" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Thông báo</h1>
        <Link className="icon-btn" href="/settings" aria-label="Cài đặt thông báo">
          <Icon name="settings" />
        </Link>
      </div>
      <div className="notice-tools">
        <div role="group" aria-label="Hiển thị" className="split-switch">
          <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>
            Tất cả
          </button>
          <button type="button" aria-pressed={tab === "unread"} onClick={() => setTab("unread")}>
            {unread > 0 ? `Chưa đọc (${unread})` : "Chưa đọc"}
          </button>
        </div>
        {data && data.unread > 0 ? (
          <button type="button" className="link-btn" onClick={() => void markRead({ all: true })}>
            Đánh dấu đã đọc hết
          </button>
        ) : null}
      </div>
      {error && conflicts.length === 0 ? (
        <LoadFailed error={error} text="Không tải được thông báo." onRetry={reload} />
      ) : !data && conflicts.length === 0 ? (
        <Loading />
      ) : groups.length === 0 ? (
        <div className="notice-empty">
          <span className="notice-empty-icon">
            <Icon name="check" size={28} />
          </span>
          <h2>Bạn đã xem hết</h2>
          <p>Khoản chi mới, thanh toán và lỗi đồng bộ sẽ hiện ở đây.</p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.label} aria-label={g.label} className="notice-group">
            <h2>{g.label}</h2>
            <ul>
              {g.items.map((n) => (
                <li key={n.key}>
                  <a
                    href={n.href}
                    className={n.unread ? "notice unread" : "notice"}
                    aria-label={`${n.unread ? "Chưa đọc: " : ""}${n.title}. ${n.sub}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      open(n);
                    }}
                  >
                    <span className={n.id === null ? "notice-icon warn" : "notice-icon"}>
                      <Icon name={n.icon} />
                    </span>
                    <span className="notice-text">
                      <span className="notice-title">{n.title}</span>
                      <span className="notice-sub">{n.sub}</span>
                    </span>
                    <span className="notice-meta">
                      <span>{noticeTime(n.at, now)}</span>
                      {n.unread ? <span className="notice-dot" aria-hidden="true" /> : null}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}

/** Home's bell, with the unread count (spec 010). */
export function NoticeBell() {
  const unread = unreadCount(useNotices().data, useConflicts());
  return (
    <Link className="icon-btn bell" href="/notifications" aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}>
      <Icon name="bell" />
      {unread > 0 ? (
        <span className="bell-count" aria-hidden="true">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}

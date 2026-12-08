import { useEffect, useState, type ReactNode } from "react";
import { SEARCH_MIN, searchText, type Person, type RelationState } from "@shared/friends";
import { api, useApi } from "../api";
import { Alert, Avatar, BottomNav, ConfirmDialog, Icon, LoadFailed, Loading, useDismiss, useSessionGuard } from "../components";
import {
  acceptRequest,
  block,
  declineRequest,
  friendFailure,
  hideSuggestion,
  sendRequest,
  unblock,
  unfriend,
  useFriends,
  withdrawRequest,
} from "../friends";
import { Link, navigate, useLocation } from "../router";

// Spec 019: "Bạn bè": search, suggestions, friends, requests, and "Đã chặn".

/** `onDone` runs once the action went through, e.g. to drop a suggestion from the list. */
type Confirm = { kind: "unfriend" | "block"; person: Person; onDone?: () => void };

/** Runs friend actions one at a time, with a failure line and the confirmation dialog. */
function useActions() {
  const guard = useSessionGuard();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  async function run(key: string, action: () => Promise<unknown>): Promise<boolean> {
    setBusy(key);
    setFailed(null);
    try {
      await action();
      return true;
    } catch (err) {
      if (!guard(err)) setFailed(friendFailure(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const dialog = confirm ? (
    <ConfirmDialog
      title={confirm.kind === "unfriend" ? `Hủy kết bạn với ${confirm.person.displayName}?` : `Chặn ${confirm.person.displayName}?`}
      text={
        confirm.kind === "unfriend"
          ? "Hai bạn vẫn ở chung các sổ hiện có."
          : `${confirm.person.displayName} sẽ không tìm thấy bạn và không gửi được lời mời kết bạn cho bạn. Hai bạn vẫn ở chung các sổ hiện có.`
      }
      confirmLabel={confirm.kind === "unfriend" ? "Hủy kết bạn" : "Chặn"}
      cancelLabel="Giữ lại"
      busy={busy !== null}
      onConfirm={async () => {
        const { kind, person, onDone } = confirm;
        if (await run(person.userId, () => (kind === "unfriend" ? unfriend(person.userId) : block(person.userId)))) onDone?.();
        setConfirm(null);
      }}
      onCancel={() => setConfirm(null)}
    />
  ) : null;

  return { busy, failed, run, ask: setConfirm, dialog };
}

type Actions = ReturnType<typeof useActions>;

export function Friends() {
  const { search } = useLocation();
  const wanted = search.get("tab") === "requests" ? "requests" : "friends";
  const [tab, setTab] = useState<"friends" | "requests">(wanted);
  const { data, error, reload } = useFriends();
  const actions = useActions();
  const received = data?.received.length ?? 0;

  // A notification opened while the page is up selects its tab; the user's own tab choice stays otherwise.
  useEffect(() => setTab(wanted), [wanted]);

  return (
    <main className="screen with-nav" style={{ gap: 16 }}>
      <div className="topbar">
        <span />
        <h1 className="page-title">Bạn bè</h1>
      </div>
      <div role="group" aria-label="Hiển thị" className="split-switch">
        <button type="button" aria-pressed={tab === "friends"} onClick={() => setTab("friends")}>
          Bạn bè
        </button>
        <button type="button" aria-pressed={tab === "requests"} onClick={() => setTab("requests")}>
          {received > 0 ? `Lời mời (${received})` : "Lời mời"}
        </button>
      </div>
      {actions.failed ? <Alert>{actions.failed}</Alert> : null}
      {error && !data ? (
        <LoadFailed error={error} text="Không tải được danh sách bạn bè." onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : tab === "friends" ? (
        <FriendsTab friends={data.friends} blocked={data.blocked} actions={actions} />
      ) : (
        <RequestsTab received={data.received} sent={data.sent} actions={actions} />
      )}
      {actions.dialog}
      <BottomNav current="friends" />
    </main>
  );
}

function FriendsTab({ friends, blocked, actions }: { friends: Person[]; blocked: number; actions: Actions }) {
  const [query, setQuery] = useState("");
  const searching = [...searchText(query)].length >= SEARCH_MIN;
  return (
    <>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Tìm theo tên hoặc @username"
          placeholder="Tìm theo tên hoặc @username"
          autoCapitalize="none"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {searching ? (
        <SearchResults query={query} actions={actions} />
      ) : (
        <>
          <Suggestions actions={actions} />
          <h2 className="member-head">Bạn bè · {friends.length}</h2>
          {friends.length === 0 ? (
            <div className="friends-empty">
              <h3>Chưa có bạn bè</h3>
              <p>Tìm bạn theo tên người dùng, hoặc kết bạn với người chung sổ ở phần gợi ý.</p>
            </div>
          ) : (
            <ul className="member-list">
              {friends.map((p) => (
                <PersonRow
                  key={p.userId}
                  person={p}
                  menu={[
                    { label: "Hủy kết bạn", icon: "close", onSelect: () => actions.ask({ kind: "unfriend", person: p }) },
                    { label: "Chặn", icon: "lock", onSelect: () => actions.ask({ kind: "block", person: p }) },
                  ]}
                />
              ))}
            </ul>
          )}
          {blocked > 0 ? (
            <Link className="settings-row friends-blocked-row" href="/friends/blocked">
              <span>Đã chặn · {blocked}</span>
              <Icon name="chevronRight" />
            </Link>
          ) : null}
        </>
      )}
    </>
  );
}

/** The search results, fetched 300 ms after typing stops. */
function SearchResults({ query, actions }: { query: string; actions: Actions }) {
  const text = searchText(query);
  const [wanted, setWanted] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setWanted(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, error, reload } = useApi<{ people: Person[] }>(`/api/users/search?q=${encodeURIComponent(wanted)}`);
  const [states, setStates] = useState<Record<string, RelationState>>({});

  if (error && !data) return <LoadFailed error={error} text="Không tìm được lúc này." onRetry={reload} />;
  if (!data) return <Loading />;
  if (data.people.length === 0) {
    return (
      <div className="friends-empty">
        <h3>Không tìm thấy ai.</h3>
        <p>Người dùng ở chế độ Riêng tư không xuất hiện khi tìm kiếm.</p>
      </div>
    );
  }
  return (
    <ul className="member-list">
      {data.people.map((p) => {
        const person = { ...p, state: states[p.userId] ?? p.state };
        return (
          <PersonRow
            key={p.userId}
            person={person}
            sub={p.shared ?? `@${p.username}`}
            actions={
              <RelationButton
                person={person}
                busy={actions.busy === p.userId}
                onSend={() =>
                  actions.run(p.userId, async () => {
                    const state = await sendRequest(p.userId);
                    setStates((s) => ({ ...s, [p.userId]: state }));
                  })
                }
              />
            }
            menu={[{ label: "Chặn", icon: "lock", onSelect: () => actions.ask({ kind: "block", person }) }]}
          />
        );
      })}
    </ul>
  );
}

/**
 * "Gợi ý kết bạn". Fetched once per visit, so the random part does not reshuffle after each action;
 * a sent request stays on screen as "Đã gửi", hidden and blocked people leave the list.
 */
function Suggestions({ actions }: { actions: Actions }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => {
    let live = true;
    api<{ people: Person[] }>("/api/friends/suggestions")
      .then((r) => live && setPeople(r.people))
      .catch(() => live && setPeople([]));
    return () => {
      live = false;
    };
  }, []);

  const drop = (userId: string) => setPeople((list) => list?.filter((p) => p.userId !== userId) ?? null);
  if (!people || people.length === 0) return null;
  return (
    <section aria-label="Gợi ý kết bạn" className="friends-section">
      <h2 className="member-head">Gợi ý kết bạn</h2>
      <ul className="member-list">
        {people.map((p) => (
          <PersonRow
            key={p.userId}
            person={p}
            sub={p.shared ?? `@${p.username}`}
            actions={
              <>
                {p.state === "none" ? (
                  <button
                    type="button"
                    className="btn secondary small"
                    disabled={actions.busy === p.userId}
                    onClick={() => actions.run(p.userId, async () => {
                      await hideSuggestion(p.userId);
                      drop(p.userId);
                    })}
                  >
                    Ẩn
                  </button>
                ) : null}
                <RelationButton
                  person={p}
                  busy={actions.busy === p.userId}
                  onSend={() =>
                    actions.run(p.userId, async () => {
                      const state = await sendRequest(p.userId);
                      setPeople((list) => list?.map((x) => (x.userId === p.userId ? { ...x, state } : x)) ?? null);
                    })
                  }
                />
              </>
            }
            menu={[
              {
                label: "Chặn",
                icon: "lock",
                onSelect: () => actions.ask({ kind: "block", person: p, onDone: () => drop(p.userId) }),
              },
            ]}
          />
        ))}
      </ul>
    </section>
  );
}

function RelationButton({ person, busy, onSend }: { person: Person; busy: boolean; onSend: () => void }) {
  switch (person.state) {
    case "none":
    case "received":
      return (
        <button type="button" className="btn primary small" disabled={busy} onClick={onSend}>
          {person.state === "none" ? "Kết bạn" : "Chấp nhận"}
        </button>
      );
    case "sent":
      return (
        <button type="button" className="btn secondary small" disabled>
          Đã gửi
        </button>
      );
    case "friends":
      return (
        <button type="button" className="btn secondary small" disabled>
          Bạn bè
        </button>
      );
  }
}

function RequestsTab({ received, sent, actions }: { received: (Person & { at: number })[]; sent: (Person & { at: number })[]; actions: Actions }) {
  if (received.length === 0 && sent.length === 0) {
    return (
      <div className="friends-empty">
        <h3>Không có lời mời nào.</h3>
      </div>
    );
  }
  const date = (at: number) => {
    const d = new Date(at);
    return `${d.getDate()}/${d.getMonth() + 1}`;
  };
  return (
    <>
      {received.length > 0 ? (
        <section aria-label="Đã nhận" className="friends-section">
          <h2 className="member-head">Đã nhận · {received.length}</h2>
          <ul className="member-list">
            {received.map((p) => (
              <PersonRow
                key={p.userId}
                person={p}
                sub={p.shared ?? date(p.at)}
                actions={
                  <>
                    <button
                      type="button"
                      className="btn secondary small"
                      disabled={actions.busy === p.userId}
                      onClick={() => actions.run(p.userId, () => declineRequest(p.userId))}
                    >
                      Từ chối
                    </button>
                    <button
                      type="button"
                      className="btn primary small"
                      disabled={actions.busy === p.userId}
                      onClick={() => actions.run(p.userId, () => acceptRequest(p.userId))}
                    >
                      Chấp nhận
                    </button>
                  </>
                }
                menu={[{ label: "Chặn", icon: "lock", onSelect: () => actions.ask({ kind: "block", person: p }) }]}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {sent.length > 0 ? (
        <section aria-label="Đã gửi" className="friends-section">
          <h2 className="member-head">Đã gửi · {sent.length}</h2>
          <ul className="member-list">
            {sent.map((p) => (
              <PersonRow
                key={p.userId}
                person={p}
                sub={date(p.at)}
                actions={
                  <button
                    type="button"
                    className="btn secondary small"
                    disabled={actions.busy === p.userId}
                    onClick={() => actions.run(p.userId, () => withdrawRequest(p.userId))}
                  >
                    Thu hồi
                  </button>
                }
              />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

type MenuItem = { label: string; icon: "close" | "lock"; onSelect: () => void };

function PersonRow({ person, sub, actions, menu }: { person: Person; sub?: string; actions?: ReactNode; menu?: MenuItem[] }) {
  return (
    <li className="member friend-row">
      <Avatar name={person.displayName} url={person.avatarUrl} className="friend-avatar" />
      <div>
        <div className="member-name">{person.displayName}</div>
        <div className="member-sub">{sub ?? `@${person.username}`}</div>
      </div>
      {menu ? <RowMenu label={`Tùy chọn cho ${person.displayName}`} items={menu} /> : <span />}
      {actions ? <div className="member-actions">{actions}</div> : null}
    </li>
  );
}

/** A row's "⋯" menu; it pops open and closed (spec 015), and stays mounted and inert while closed. */
function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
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
            className={it.icon === "lock" ? "danger" : undefined}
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

/** "Đã chặn" (`/friends/blocked`): lifting a block brings no friendship back. */
export function BlockedPage() {
  const { data, error, reload } = useApi<{ people: Person[] }>("/api/blocks");
  const actions = useActions();
  return (
    <main className="screen" style={{ gap: 16 }}>
      <div className="topbar">
        <Link className="icon-btn" href="/friends" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Đã chặn</h1>
        <span />
      </div>
      {actions.failed ? <Alert>{actions.failed}</Alert> : null}
      {error && !data ? (
        <LoadFailed error={error} text="Không tải được danh sách đã chặn." onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.people.length === 0 ? (
        <div className="friends-empty">
          <h3>Bạn chưa chặn ai.</h3>
        </div>
      ) : (
        <ul className="member-list">
          {data.people.map((p) => (
            <PersonRow
              key={p.userId}
              person={p}
              actions={
                <button
                  type="button"
                  className="btn secondary small"
                  disabled={actions.busy === p.userId}
                  onClick={async () => {
                    if ((await actions.run(p.userId, () => unblock(p.userId))) && data.people.length === 1) navigate("/friends");
                  }}
                >
                  Bỏ chặn
                </button>
              }
            />
          ))}
        </ul>
      )}
    </main>
  );
}

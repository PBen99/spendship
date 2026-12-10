import { useEffect, useState, type ReactNode } from "react";
import { localToday, shortDate } from "@shared/dates";
import { SEARCH_MIN, searchText, type DatedPerson, type Person, type RelationState, type SheetInvite } from "@shared/friends";
import { ROLE_LABELS } from "@shared/invites";
import { ApiError, api, useApi } from "../api";
import { Alert, Avatar, BottomNav, ConfirmDialog, Icon, LoadFailed, Loading, MenuButton, useSessionGuard, type MenuItem } from "../components";
import {
  acceptRequest,
  block,
  declineRequest,
  declineSheet,
  friendFailure,
  hideSuggestion,
  sendRequest,
  unblock,
  unfriend,
  useFriends,
  joinSheet,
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

  /** `failure` turns an error into its line; friend actions use `friendFailure`. */
  async function run(key: string, action: () => Promise<unknown>, failure: (err: unknown) => string = friendFailure): Promise<boolean> {
    setBusy(key);
    setFailed(null);
    try {
      await action();
      return true;
    } catch (err) {
      if (!guard(err)) setFailed(failure(err));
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

  /** The "Chặn" menu entry for a person. */
  const blockItem = (person: Person, onDone?: () => void): MenuItem => ({
    label: "Chặn",
    icon: "lock",
    danger: true,
    onSelect: () => setConfirm({ kind: "block", person, onDone }),
  });

  return { busy, failed, run, ask: setConfirm, blockItem, dialog };
}

type Actions = ReturnType<typeof useActions>;

/** A row button for one person's action, disabled while any action on that person runs. */
function ActionButton({ actions, person, primary, onClick, children }: { actions: Actions; person: Person; primary?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`btn ${primary ? "primary" : "secondary"} small`} disabled={actions.busy === person.userId} onClick={onClick}>
      {children}
    </button>
  );
}

function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <div className="friends-empty">
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
    </div>
  );
}

export function Friends() {
  const { search } = useLocation();
  const wanted = search.get("tab") === "requests" ? "requests" : "friends";
  const [tab, setTab] = useState<"friends" | "requests">(wanted);
  const { data, error, reload } = useFriends();
  const actions = useActions();
  // Spec 022: invites into sheets count with the friend requests.
  const received = (data?.received.length ?? 0) + (data?.sheetInvites.length ?? 0);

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
        <RequestsTab received={data.received} sent={data.sent} sheetInvites={data.sheetInvites} actions={actions} reload={reload} />
      )}
      {actions.dialog}
      <BottomNav current="friends" received={received} />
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
            <Empty title="Chưa có bạn bè" text="Tìm bạn theo tên người dùng, hoặc kết bạn với người chung sổ ở phần gợi ý." />
          ) : (
            <ul className="member-list">
              {friends.map((p) => (
                <PersonRow
                  key={p.userId}
                  person={p}
                  menu={[{ label: "Hủy kết bạn", icon: "close", onSelect: () => actions.ask({ kind: "unfriend", person: p }) }, actions.blockItem(p)]}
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

/** "Kết bạn" for a person whose state this list keeps itself; the new state is passed to `update`. */
function sendFor(actions: Actions, person: Person, update: (state: RelationState) => void) {
  return () => actions.run(person.userId, async () => update(await sendRequest(person.userId)));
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
  if (data.people.length === 0) return <Empty title="Không tìm thấy ai." text="Người dùng ở chế độ Riêng tư không xuất hiện khi tìm kiếm." />;
  return (
    <ul className="member-list">
      {data.people.map((p) => {
        const person = { ...p, state: states[p.userId] ?? p.state };
        return (
          <PersonRow
            key={p.userId}
            person={person}
            sub={p.shared ?? `@${p.username}`}
            actions={<RelationButton person={person} actions={actions} onSend={sendFor(actions, p, (state) => setStates((s) => ({ ...s, [p.userId]: state })))} />}
            menu={[actions.blockItem(person)]}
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
                  <ActionButton
                    actions={actions}
                    person={p}
                    onClick={() =>
                      actions.run(p.userId, async () => {
                        await hideSuggestion(p.userId);
                        drop(p.userId);
                      })
                    }
                  >
                    Ẩn
                  </ActionButton>
                ) : null}
                <RelationButton
                  person={p}
                  actions={actions}
                  onSend={sendFor(actions, p, (state) => setPeople((list) => list?.map((x) => (x.userId === p.userId ? { ...x, state } : x)) ?? null))}
                />
              </>
            }
            menu={[actions.blockItem(p, () => drop(p.userId))]}
          />
        ))}
      </ul>
    </section>
  );
}

const SETTLED: Partial<Record<RelationState, string>> = { sent: "Đã gửi", friends: "Bạn bè" };

/** "Kết bạn" / "Chấp nhận" while a request can be sent or accepted, else the state as a disabled button. */
function RelationButton({ person, actions, onSend }: { person: Person; actions: Actions; onSend: () => void }) {
  const settled = SETTLED[person.state];
  if (settled) {
    return (
      <button type="button" className="btn secondary small" disabled>
        {settled}
      </button>
    );
  }
  return (
    <ActionButton actions={actions} person={person} primary onClick={onSend}>
      {person.state === "none" ? "Kết bạn" : "Chấp nhận"}
    </ActionButton>
  );
}

const requestDate = (at: number) => shortDate(localToday(new Date(at)), localToday());

function RequestsTab({
  received,
  sent,
  sheetInvites,
  actions,
  reload,
}: {
  received: DatedPerson[];
  sent: DatedPerson[];
  sheetInvites: SheetInvite[];
  actions: Actions;
  reload: () => void;
}) {
  if (received.length === 0 && sent.length === 0 && sheetInvites.length === 0) return <Empty title="Không có lời mời nào." />;

  /** Runs an answer to an invite; one that closed meanwhile says so, and the list reloads after any failure. */
  async function answer(i: SheetInvite, action: () => Promise<unknown>) {
    const gone = (err: unknown) =>
      err instanceof ApiError && (err.status === 404 || err.status === 409) ? "Lời mời này không còn nữa." : friendFailure(err);
    if (!(await actions.run(i.token, action, gone))) reload();
  }

  return (
    <>
      {sheetInvites.length > 0 ? (
        <section aria-label="Mời vào sổ" className="friends-section">
          <h2 className="member-head">Mời vào sổ · {sheetInvites.length}</h2>
          <ul className="member-list">
            {sheetInvites.map((i) => (
              <li key={i.token} className="member friend-row">
                <span className="sheet-invite-icon" aria-hidden="true">
                  <Icon name="sheets" />
                </span>
                <div>
                  <div className="member-name">{i.sheetName}</div>
                  <div className="member-sub">
                    {i.ownerName} · {ROLE_LABELS[i.role]}
                  </div>
                </div>
                <span />
                <div className="member-actions">
                  <button type="button" className="btn secondary small" disabled={actions.busy === i.token} onClick={() => void answer(i, () => declineSheet(i.token))}>
                    Từ chối
                  </button>
                  <button
                    type="button"
                    className="btn primary small"
                    disabled={actions.busy === i.token}
                    onClick={() => void answer(i, async () => navigate(`/sheets/${encodeURIComponent(await joinSheet(i.token, i.participantId))}`))}
                  >
                    Tham gia
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {received.length > 0 ? (
        <section aria-label="Đã nhận" className="friends-section">
          <h2 className="member-head">Đã nhận · {received.length}</h2>
          <ul className="member-list">
            {received.map((p) => (
              <PersonRow
                key={p.userId}
                person={p}
                sub={p.shared ?? requestDate(p.at)}
                actions={
                  <>
                    <ActionButton actions={actions} person={p} onClick={() => actions.run(p.userId, () => declineRequest(p.userId))}>
                      Từ chối
                    </ActionButton>
                    <ActionButton actions={actions} person={p} primary onClick={() => actions.run(p.userId, () => acceptRequest(p.userId))}>
                      Chấp nhận
                    </ActionButton>
                  </>
                }
                menu={[actions.blockItem(p)]}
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
                sub={requestDate(p.at)}
                actions={
                  <ActionButton actions={actions} person={p} onClick={() => actions.run(p.userId, () => withdrawRequest(p.userId))}>
                    Thu hồi
                  </ActionButton>
                }
              />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function PersonRow({ person, sub, actions, menu }: { person: Person; sub?: string; actions?: ReactNode; menu?: MenuItem[] }) {
  return (
    <li className="member friend-row">
      <Avatar name={person.displayName} url={person.avatarUrl} className="friend-avatar" />
      <div>
        <div className="member-name">{person.displayName}</div>
        <div className="member-sub">{sub ?? `@${person.username}`}</div>
      </div>
      {menu ? <MenuButton label={`Tùy chọn cho ${person.displayName}`} items={menu} /> : <span />}
      {actions ? <div className="member-actions">{actions}</div> : null}
    </li>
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
        <Empty title="Bạn chưa chặn ai." />
      ) : (
        <ul className="member-list">
          {data.people.map((p) => (
            <PersonRow
              key={p.userId}
              person={p}
              actions={
                <ActionButton
                  actions={actions}
                  person={p}
                  onClick={async () => {
                    if ((await actions.run(p.userId, () => unblock(p.userId))) && data.people.length === 1) navigate("/friends");
                  }}
                >
                  Bỏ chặn
                </ActionButton>
              }
            />
          ))}
        </ul>
      )}
    </main>
  );
}

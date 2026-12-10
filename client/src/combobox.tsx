// Spec 022: "Thêm thành viên" as a creatable combobox: the owner's friends, and any typed name as a
// name-only participant. The panel follows `.select-panel` (spec 018): it stays mounted and `inert`
// while closed, so it can animate both ways.
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { searchKey, searchText, type Person } from "@shared/friends";
import { sameName } from "@shared/participants";
import { Avatar, Icon } from "./components";

/** A name-only spot a friend may be invited into ("Mời ‹bạn› vào chỗ ‹tên›"); `id` is the caller's key for it. */
export type Spot = { id: string; name: string; expenseCount: number };

type Option =
  | { kind: "friend"; friend: Person }
  | { kind: "spot"; friend: Person; spot: Spot; indented: boolean }
  | { kind: "name"; name: string };

const keyOf = (o: Option) => (o.kind === "name" ? "name" : o.kind === "spot" ? `spot-${o.friend.userId}-${o.spot.id}` : `friend-${o.friend.userId}`);

const EMPTY_LIMIT = 5;
const TYPED_LIMIT = 8;

/** One character as the search compares it: lower case, no accent, anything else a space. */
function foldChar(ch: string): string {
  const a = ch.replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /^[a-z0-9]$/.test(a) ? a : " ";
}

/** `text` with the part matching `query` (accents and case ignored) in a `<mark>`. */
function Highlight({ text, query }: { text: string; query: string }): ReactNode {
  const chars = [...text];
  const folded = chars.map(foldChar).join("");
  const q = [...query].map(foldChar).join("").trim();
  const at = q ? folded.indexOf(q) : -1;
  if (at < 0) return text;
  return (
    <>
      {chars.slice(0, at).join("")}
      <mark>{chars.slice(at, at + q.length).join("")}</mark>
      {chars.slice(at + q.length).join("")}
    </>
  );
}

const spotSub = (s: Spot) => (s.expenseCount > 0 ? `Nhận ${s.expenseCount} khoản chi của ${s.name}` : "Chưa có trong khoản chi nào");

export function MemberCombobox({
  id,
  friends,
  friendsFailed,
  spots,
  value,
  error,
  onChange,
  onFriend,
  onName,
}: {
  id: string;
  /** Friends who may be suggested; null while loading. */
  friends: readonly Person[] | null;
  /** The friends list could not be loaded (offline): only names can be added. */
  friendsFailed: boolean;
  /** Name-only spots without an open invite, for "Mời ‹bạn› vào chỗ ‹tên›". */
  spots: readonly Spot[];
  value: string;
  error?: string | null;
  onChange: (value: string) => void;
  onFriend: (friend: Person, spot?: Spot) => void;
  /** Adds the typed name; the parent checks it and shows any error. */
  onName: (name: string) => void;
}) {
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const query = searchText(value);
  const typed = value.trim();
  const key = searchKey(query);
  const pool = friends ?? [];
  const picked = key
    ? pool.filter((f) => searchKey(f.displayName).includes(key) || searchKey(f.username).includes(key)).slice(0, TYPED_LIMIT)
    : [...pool]
        .sort((a, b) => (b.sharedCount ?? 0) - (a.sharedCount ?? 0) || a.displayName.localeCompare(b.displayName, "vi"))
        .slice(0, EMPTY_LIMIT);
  // The spot whose name was typed, offered under every friend.
  const typedSpot = key ? spots.find((s) => searchKey(s.name) === key) : undefined;
  const options: Option[] = picked.flatMap((friend): Option[] => {
    // A friend named like a spot is only offered into it, so no sheet holds two people of one name.
    const own = spots.find((s) => sameName(s.name, friend.displayName));
    if (own) return [{ kind: "spot", friend, spot: own, indented: false }];
    return typedSpot ? [{ kind: "friend", friend }, { kind: "spot", friend, spot: typedSpot, indented: true }] : [{ kind: "friend", friend }];
  });
  if (typed) options.push({ kind: "name", name: typed });

  const hasFriends = options.some((o) => o.kind !== "name");
  const open = focused && !dismissed && (options.length > 0 || (friendsFailed && typed !== ""));
  const current = Math.min(active, Math.max(options.length - 1, 0));
  const optionId = (i: number) => `${id}-option-${i}`;

  function pick(o: Option) {
    if (o.kind === "name") onName(o.name);
    else onFriend(o.friend, o.kind === "spot" ? o.spot : undefined);
    setActive(0);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setDismissed(false);
      if (options.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = options[current];
      if (o) pick(o);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setDismissed(true);
    }
  }

  const helpId = `${id}-help`;
  return (
    <div className="field combo">
      <label htmlFor={id}>Thêm thành viên</label>
      <div className={`control${error ? " invalid" : ""}`}>
        <Icon name="user" />
        <input
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && options.length > 0 ? optionId(current) : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? helpId : undefined}
          autoComplete="off"
          placeholder="Tìm bạn bè hoặc nhập tên"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setActive(0);
            setDismissed(false);
          }}
          onFocus={() => {
            setFocused(true);
            setDismissed(false);
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
      </div>
      {error ? (
        <p id={helpId} className="help error">
          {error}
        </p>
      ) : null}
      <div className={`select-panel combo-panel${open ? " open" : ""}`} inert={!open}>
        {friendsFailed ? <p className="combo-note">Không tải được bạn bè. Vẫn thêm được theo tên.</p> : null}
        <div role="listbox" id={listId} aria-label="Gợi ý thành viên">
          {hasFriends ? (
            <div className="combo-group" aria-hidden="true">
              {query ? "Bạn bè" : "Bạn bè gợi ý"}
            </div>
          ) : null}
          {options.map((o, i) => (
            <div
              key={keyOf(o)}
              id={optionId(i)}
              role="option"
              aria-selected={i === current}
              className={`combo-option${i === current ? " active" : ""}${o.kind === "name" ? " combo-create" : ""}${
                o.kind === "spot" && o.indented ? " combo-indent" : ""
              }`}
              // Keeps the focus in the field, so the pick happens before the blur closes the panel.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o)}
            >
              {o.kind === "name" ? (
                <span className="combo-plus" aria-hidden="true">
                  +
                </span>
              ) : (
                <Avatar name={o.friend.displayName} url={o.friend.avatarUrl} className="combo-avatar" />
              )}
              <span className="combo-text">
                {o.kind === "name" ? (
                  <>
                    <b>Thêm “{o.name}”</b>
                    <small>Chỉ có tên · không cần tài khoản</small>
                  </>
                ) : o.kind === "spot" ? (
                  <>
                    <b>
                      Mời {o.friend.displayName} vào chỗ {o.spot.name}
                    </b>
                    <small>{spotSub(o.spot)}</small>
                  </>
                ) : (
                  <>
                    <b>
                      <Highlight text={o.friend.displayName} query={query} />
                    </b>
                    <small>
                      @<Highlight text={o.friend.username} query={query} />
                      {o.friend.shared ? ` · ${o.friend.shared}` : ""}
                    </small>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

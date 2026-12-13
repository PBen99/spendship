// Adding expenses by chat (spec 024): the panel the buddy button opens, its messages and draft cards.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CHAT_MAX_LENGTH, type ChatDraft } from "@shared/chat";
import { longDate } from "@shared/dates";
import { CATEGORY_LABELS } from "@shared/expense";
import { formatMoney } from "@shared/money";
import type { Participant, Sheet } from "@shared/types";
import { useApi } from "./api";
import { useAuth } from "./auth";
import {
  chatOwner,
  closeChat,
  dropDraft,
  editDraft,
  saveDraft,
  sendChat,
  useChat,
  type ChatItem,
} from "./chat";
import { Icon, RowShell, rowSub } from "./components";
import { useOffline } from "./device";
import { Link, useLocation } from "./router";

/** The sheet whose pages are open (`/sheets/:id/…`), if any. */
function currentSheetId(path: string): string | null {
  const m = /^\/sheets\/([^/]+)/.exec(path);
  return m && m[1] !== "new" ? decodeURIComponent(m[1]) : null;
}

/** The default sheet: the open one, when the user may add expenses to it. Nothing is fetched while the panel is closed. */
function useDefaultSheet(open: boolean): { sheet: Sheet | null; people: Participant[] } {
  const { path } = useLocation();
  const id = open ? currentSheetId(path) : null;
  const sheetRes = useApi<{ sheet: Sheet }>(id ? `/api/sheets/${encodeURIComponent(id)}` : null);
  const sheet = sheetRes.data && sheetRes.data.sheet.id === id && sheetRes.data.sheet.role !== "viewer" ? sheetRes.data.sheet : null;
  const peopleRes = useApi<{ participants: Participant[] }>(sheet && sheet.members > 1 ? `/api/sheets/${encodeURIComponent(sheet.id)}/participants` : null);
  return { sheet, people: sheet ? (peopleRes.data?.participants ?? []).filter((p) => !p.removed) : [] };
}

export function ChatPanel() {
  const { user } = useAuth();
  const chat = useChat();
  const offline = useOffline();
  const { sheet, people } = useDefaultSheet(chat.open);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => chatOwner(user?.id ?? null), [user?.id]);

  useEffect(() => {
    if (!chat.open) return;
    input.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeChat();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [chat.open]);

  // New messages scroll into view.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.items.length, chat.busy, chat.open]);

  const other = people.find((p) => !p.isMe);
  const chips = ["Trưa nay ăn phở 50k", "Hôm qua đổ xăng 80 nghìn", ...(other ? [`Cà phê 90k với ${other.name}, chia đều`] : [])];
  const formHref = sheet ? `/sheets/${encodeURIComponent(sheet.id)}/expenses/new` : "/expenses/new";

  function submit(e: FormEvent) {
    e.preventDefault();
    if (offline || chat.busy || text.trim() === "") return;
    void sendChat(text, sheet?.id ?? null);
    setText("");
  }

  return (
    <section className={chat.open ? "chat-panel open" : "chat-panel"} inert={!chat.open} aria-labelledby="chat-title" role="dialog">
      <header className="chat-head">
        <div>
          <h2 id="chat-title">Thêm bằng chat</h2>
          <p className="sheet-sub">{sheet ? `Thêm vào sổ ${sheet.name}` : "Nhắc tên sổ trong tin nhắn"}</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Đóng" onClick={closeChat}>
          <Icon name="close" />
        </button>
      </header>
      <div className="chat-list" ref={list} aria-live="polite">
        {chat.items.length === 0 ? (
          <div className="chat-empty">
            <p>Gõ khoản chi như khi nhắn tin, ví dụ:</p>
            <div className="chat-chips">
              {chips.map((c) => (
                <button key={c} type="button" className="chip" onClick={() => (setText(c), input.current?.focus())}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        ) : (
          chat.items.map((it) => <Item key={it.key} item={it} />)
        )}
        {chat.busy ? (
          <p className="chat-bubble assistant">
            Đang đọc
            <span className="buddy-dots" aria-hidden="true">
              <i>.</i>
              <i>.</i>
              <i>.</i>
            </span>
          </p>
        ) : null}
      </div>
      {offline ? (
        <p className="chat-offline">
          Cần kết nối mạng để dùng chat. Bạn vẫn có thể thêm bằng form.{" "}
          <Link href={formHref} onClick={closeChat}>
            Thêm khoản chi
          </Link>
        </p>
      ) : null}
      <form className="chat-form" onSubmit={submit}>
        <input
          ref={input}
          aria-label="Tin nhắn"
          placeholder="Nhập khoản chi…"
          autoComplete="off"
          maxLength={CHAT_MAX_LENGTH}
          value={text}
          disabled={offline}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn primary inline" type="submit" disabled={offline || chat.busy || text.trim() === ""}>
          Gửi
        </button>
      </form>
    </section>
  );
}

function Item({ item }: { item: ChatItem }) {
  if (item.kind === "user") return <p className="chat-bubble user">{item.text}</p>;
  if (item.kind === "assistant") return <p className="chat-bubble assistant">{item.text}</p>;
  return <DraftCard item={item} />;
}

/** "Ăn uống" on a personal sheet, "Bạn trả · 2 người" on a shared one: the sheet list's own sub-line. */
function draftSub(d: ChatDraft): string {
  return d.paidBy ? `${d.paidBy.name} trả · ${d.splitWith.length} người` : CATEGORY_LABELS[d.category];
}

/** Every card is "Chưa lưu" until it is saved, dropped ("Hủy") or opened in the form ("Sửa"). */
const badgeFor = (state: Extract<ChatItem, { kind: "draft" }>["state"]) =>
  state === "edited" ? "Đã mở trong form" : state === "dropped" ? "Không lưu" : "Chưa lưu";

function DraftCard({ item }: { item: Extract<ChatItem, { kind: "draft" }> }) {
  const { draft: d, state, expense } = item;
  if (state === "saved" && expense) {
    return (
      <div className="chat-card saved">
        <RowShell
          href={`/expenses/${encodeURIComponent(expense.id)}`}
          category={expense.category}
          item={expense.item}
          sub={rowSub(expense, d.paidBy?.name ?? "")}
          amount={expense.amount}
          under={d.paidBy && expense.myShare !== null ? `phần của bạn ${formatMoney(expense.myShare)}` : null}
        />
      </div>
    );
  }
  const greyed = state === "dropped" || state === "edited";
  return (
    <div className={greyed ? "chat-card greyed" : "chat-card"}>
      <RowShell
        category={d.category}
        item={d.item}
        badges={<span className={greyed ? "badge void" : "badge draft"}>{badgeFor(state)}</span>}
        sub={draftSub(d)}
        amount={d.amount}
      />
      <ul className="chat-facts">
        <li>Sổ: {d.sheetName}</li>
        <li>Ngày: {longDate(d.spentOn)}</li>
        {d.paidBy ? <li>Người trả: {d.paidBy.name}</li> : null}
        {d.paidBy ? <li>Chia đều · {d.splitWith.map((m) => m.name).join(", ")}</li> : null}
      </ul>
      {state === "expired" ? <p className="chat-card-note">Bản nháp đã hết hạn. Hãy gửi lại khoản chi.</p> : null}
      {state === "failed" && item.error ? <p className="chat-card-note error">{item.error}</p> : null}
      {greyed ? null : (
        <div className="chat-card-actions">
          {state !== "expired" ? (
            <button type="button" className="btn ghost" disabled={state === "saving"} onClick={() => dropDraft(d, "dropped")}>
              Hủy
            </button>
          ) : null}
          <button
            type="button"
            className="btn secondary"
            disabled={state === "saving"}
            onClick={() => editDraft(d)}
          >
            Sửa
          </button>
          {state === "pending" || state === "saving" ? (
            <button type="button" className="btn primary" disabled={state === "saving"} onClick={() => void saveDraft(d)}>
              Lưu
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

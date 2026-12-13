// Adding expenses by chat (spec 024): one chat request without HTTP or D1 — reading the conversation,
// running the model with its one tool, and checking every call in code. Used by routes/chat.ts and by
// scripts/chat-eval.ts.
import {
  CHAT_FIRST_TIMEOUT_MS,
  CHAT_MAX_ROUNDS,
  CHAT_TIMEOUT_MS,
  PROPOSE_TOOL,
  chatSystemPrompt,
  type ChatMessage,
  type ChatModel,
  type ModelTurn,
  type ToolCall,
} from "./chat-ai";
import { withDeadline } from "./ai-limits";
import {
  CHAT_MAX_LENGTH,
  CHAT_MAX_MESSAGES,
  PROPOSED_MAX,
  amountWritten,
  matchMember,
  matchName,
  parseChatAmount,
  sheetNamed,
  type ChatDraft,
  type Member,
  type Proposed,
  type ProposedState,
} from "../shared/chat";
import { addDays, isDate } from "../shared/dates";
import { isCategory, validateExpenseBody } from "../shared/expense";
import { searchKey } from "../shared/friends";

export type EditableSheet = { id: string; name: string; me: string; members: Member[] };

/** Members as the prompt and the card show them: the user's own participant reads "Bạn". */
const shown = (s: EditableSheet, m: Member): Member => (m.id === s.me ? { id: m.id, name: "Bạn" } : m);

/** What the user did with a card, as the tool result the model reads for it. */
const OUTCOMES: Record<ProposedState, string> = {
  pending: "Đã đề xuất, chờ người dùng bấm Lưu.",
  saved: "Người dùng đã bấm Lưu.",
  dropped: "Người dùng không lưu đề xuất này.",
};
const PROPOSED_FIELD_MAX = 100;
const EVERYONE = new Set(["all", "tat ca", "ca so", "moi nguoi"]);

/**
 * The conversation from the request: 1 to CHAT_MAX_MESSAGES turns, ending with the user's; null when
 * malformed. An assistant turn may carry `proposed`, the cards it showed, which go back to the model as
 * the propose_expense calls they were with what the user did with each: written out as text instead,
 * the model copied that text rather than calling the tool.
 */
export function readMessages(v: unknown): ChatMessage[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: ChatMessage[] = [];
  for (const [turn, m] of v.slice(-CHAT_MAX_MESSAGES).entries()) {
    if (!m || typeof m !== "object") return null;
    const { role, content, proposed } = m as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    if ([...content].length > CHAT_MAX_LENGTH) return null;
    if (role === "user" || proposed === undefined) {
      out.push({ role, content });
      continue;
    }
    const cards = readProposed(proposed);
    if (!cards) return null;
    const calls = cards.map((c, k): ToolCall => ({ id: `h${turn}_${k}`, name: PROPOSE_TOOL.name, arguments: { sheet: c.sheet, item: c.item, amount: c.amount } }));
    out.push(...toolExchange(content, calls, cards.map((c) => OUTCOMES[c.state])));
  }
  const last = out[out.length - 1];
  return last.role === "user" && last.content.trim() !== "" ? out : null;
}

function readProposed(v: unknown): Proposed[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > PROPOSED_MAX) return null;
  const out: Proposed[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object") return null;
    const { sheet, item, amount, state } = raw as Record<string, unknown>;
    if (![sheet, item, amount].every((f) => typeof f === "string" && [...f].length <= PROPOSED_FIELD_MAX)) return null;
    if (typeof state !== "string" || !(state in OUTCOMES)) return null;
    out.push({ sheet: sheet as string, item: item as string, amount: amount as string, state: state as ProposedState });
  }
  return out;
}

/** The assistant's tool calls, then one tool message per call with its result. */
function toolExchange(text: string, calls: ToolCall[], results: string[]): ChatMessage[] {
  return [
    { role: "assistant", content: text, toolCalls: calls },
    ...results.map((content, i): ChatMessage => ({ role: "tool", toolCallId: calls[i].id, content })),
  ];
}

/** What every check of a request shares. `userText` is everything the user wrote: amounts and named sheets must come from it. */
type Context = { sheets: readonly EditableSheet[]; defaultSheet: string | null; today: string; userText: string };

export type Accepted = { draft: ChatDraft; body: Record<string, unknown> };
type Proposal = ({ ok: true } & Accepted) | { ok: false; error: string };

/** Checks one `propose_expense` call; the facts come from code, not from the model. */
function checkProposal(args: Record<string, unknown>, { sheets, defaultSheet, today, userText }: Context): Proposal {
  const fail = (error: string): Proposal => ({ ok: false, error });
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const unclearSheet = "Chưa rõ sổ nào. Hãy hỏi người dùng muốn thêm vào sổ nào.";

  let sheet: EditableSheet | undefined;
  const askedSheet = str(args.sheet);
  if (askedSheet !== "") {
    const found = matchName(askedSheet, sheets, { sheet: true });
    if (!found.ok) return fail(`Không có sổ tên "${askedSheet}" mà người dùng được thêm khoản chi. Hãy hỏi người dùng sổ nào.`);
    sheet = found.value;
    // Another sheet than the default, among several, only when the user named it.
    if (sheet.id !== defaultSheet && sheets.length > 1 && !sheetNamed(sheet.name, userText)) return fail(unclearSheet);
  } else if (defaultSheet !== null) sheet = sheets.find((s) => s.id === defaultSheet);
  else if (sheets.length === 1) sheet = sheets[0];
  if (!sheet) return fail(unclearSheet);

  if (!amountWritten(str(args.amount), userText)) return fail("Người dùng chưa nói số tiền. Hãy hỏi số tiền.");
  const amount = parseChatAmount(str(args.amount));
  if (amount === null) return fail(`Không hiểu số tiền "${str(args.amount)}". Hãy hỏi lại số tiền.`);
  const item = str(args.item);
  if (item === "") return fail("Thiếu nội dung khoản chi. Hãy hỏi người dùng đã chi cho gì.");
  const category = str(args.category);
  if (!isCategory(category)) return fail("Danh mục không hợp lệ. Chọn một mã trong danh sách danh mục.");
  const date = str(args.date) || today;
  if (!isDate(date) || date > today || date < addDays(today, -365)) {
    return fail("Ngày không hợp lệ: phải từ 365 ngày trước đến hôm nay. Hãy hỏi lại ngày.");
  }

  const id = crypto.randomUUID();
  let paidBy: Member | null = null;
  let splitWith: Member[] = [];
  const body: Record<string, unknown> = { id, status: "ready", currency: "VND", amount, item, category, spentOn: date, note: null };
  if (sheet.members.length > 1) {
    const payerName = str(args.paidBy) || "Bạn";
    const payer = matchMember(payerName, sheet.members, sheet.me);
    if (!payer.ok) return fail(nameError(payerName, payer.reason, sheet.name));
    const rawSplit = args.splitWith;
    const names = (Array.isArray(rawSplit) ? rawSplit : typeof rawSplit === "string" ? [rawSplit] : []).map(str).filter((n) => n !== "");
    const ids = new Set<string>();
    if (names.length === 0 || names.some((n) => EVERYONE.has(searchKey(n)))) sheet.members.forEach((m) => ids.add(m.id));
    else {
      for (const n of names) {
        const found = matchMember(n, sheet.members, sheet.me);
        if (!found.ok) return fail(nameError(n, found.reason, sheet.name));
        ids.add(found.value);
      }
    }
    paidBy = shown(sheet, sheet.members.find((m) => m.id === payer.value)!);
    splitWith = sheet.members.filter((m) => ids.has(m.id)).map((m) => shown(sheet, m));
    body.paidBy = payer.value;
    body.split = { method: "equal", participants: splitWith.map((m) => m.id) };
  }

  const checked = validateExpenseBody(body, "ready");
  if (!checked.ok) return fail(`Khoản chi chưa hợp lệ: ${Object.values(checked.errors).join(" ")}`);
  return { ok: true, body, draft: { id, sheetId: sheet.id, sheetName: sheet.name, item, amount, category, spentOn: date, paidBy, splitWith } };
}

function nameError(name: string, reason: "none" | "many", sheetName: string): string {
  return reason === "none"
    ? `Sổ "${sheetName}" không có thành viên tên "${name}". Hãy hỏi người dùng đó là ai.`
    : `Sổ "${sheetName}" có nhiều thành viên tên "${name}". Hãy hỏi người dùng là ai.`;
}

/**
 * The next turn from the first model that answers in time: the main model within
 * CHAT_FIRST_TIMEOUT_MS, then the fallback within CHAT_TIMEOUT_MS. Null when neither does.
 */
async function runModel(models: readonly ChatModel[], messages: ChatMessage[]): Promise<ModelTurn | null> {
  for (const [i, model] of models.entries()) {
    const ms = i === 0 && models.length > 1 ? CHAT_FIRST_TIMEOUT_MS : CHAT_TIMEOUT_MS;
    const turn = await withDeadline(() => model.run(messages, [PROPOSE_TOOL]), ms, "chat: model");
    if (turn) return turn;
  }
  return null;
}

/**
 * One chat request: the model's turns, with refused tool calls sent back to it, until it answers or
 * CHAT_MAX_ROUNDS is reached. Null when the model failed before proposing anything.
 */
export async function runChat(
  models: readonly ChatModel[],
  history: ChatMessage[],
  sheets: readonly EditableSheet[],
  defaultSheet: string | null,
  today: string,
): Promise<{ reply: string; accepted: Accepted[] } | null> {
  const promptSheets = sheets.map((s) => ({ id: s.id, name: s.name, members: s.members.map((m) => shown(s, m).name) }));
  const messages: ChatMessage[] = [{ role: "system", content: chatSystemPrompt(today, promptSheets, defaultSheet) }, ...history];
  const userText = history.flatMap((m) => (m.role === "user" ? [m.content] : [])).join("\n");
  const context: Context = { sheets, defaultSheet, today, userText };
  const accepted: Accepted[] = [];
  let reply = "";

  for (let round = 0; round < CHAT_MAX_ROUNDS; round++) {
    const turn = await runModel(models, messages);
    if (!turn) {
      if (accepted.length === 0) return null;
      break;
    }
    const calls = turn.toolCalls.filter((t) => t.name === PROPOSE_TOOL.name);
    if (calls.length === 0) {
      reply = turn.text;
      break;
    }
    const results = calls.map((call) => checkProposal(call.arguments, context));
    for (const r of results) if (r.ok) accepted.push({ draft: r.draft, body: r.body });
    if (results.every((r) => r.ok)) {
      reply = turn.text;
      break;
    }
    // Some calls were refused: tell the model why, so its next turn can ask the user.
    messages.push(...toolExchange(turn.text, calls, results.map((r) => (r.ok ? OUTCOMES.pending : `Lỗi: ${r.error}`))));
    if (round === CHAT_MAX_ROUNDS - 1) reply = turn.text;
  }
  return { reply, accepted };
}

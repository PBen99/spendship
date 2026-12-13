import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT_DAILY_LIMIT, CHAT_FALLBACK_MODEL, CHAT_FIRST_TIMEOUT_MS, CHAT_MODEL, CHAT_TEXT, CHAT_TIMEOUT_MS, readTurn } from "../src/lib/chat-ai";
import { addDays, longDate, vietnamDay } from "../src/shared/dates";
import { ORIGIN, makeClient, sharedSheet, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
type AI = NonNullable<Client["env"]["AI"]>;
const today = vietnamDay(Date.now());

/** A model answer that calls propose_expense once per argument set. */
const propose = (...calls: Json[]) => ({ response: "", tool_calls: calls.map((a, i) => ({ id: `c${i}`, name: "propose_expense", arguments: a })) });
const say = (text: string) => ({ response: text });

/** Gives the client an `AI` binding answering with `replies` in turn; returns the inputs it was called with. */
function scripted(client: Client, ...replies: (Json | (() => Promise<unknown>))[]) {
  const calls: Json[] = [];
  client.env.AI = {
    run: async (model, input) => {
      calls.push({ ...(structuredClone(input) as Json), model });
      const next = replies.shift();
      if (next === undefined) throw new Error("no more replies");
      return typeof next === "function" ? next() : next;
    },
  } satisfies AI;
  return calls;
}

async function newSheet(client: Client, name = "Cá nhân"): Promise<string> {
  return ((await (await client.post("/api/sheets", { name, currency: "VND" })).json()) as Json).sheet.id;
}

const send = async (client: Client, text: string, currentSheetId?: string, earlier: Json[] = []) => {
  const res = await client.post("/api/chat", { messages: [...earlier, { role: "user", content: text }], currentSheetId });
  return { status: res.status, json: (await res.json()) as Json };
};

const save = async (client: Client, id: string, body?: unknown) => {
  const res = await client.post(`/api/chat/drafts/${id}/save`, body);
  return { status: res.status, json: (await res.json()) as Json };
};

const userId = (client: Client, username = "linh.tran") =>
  (client.sqlite.db.prepare("SELECT id FROM users WHERE username = ?").get(username) as { id: string }).id;

const pho = { sheet: "Cá nhân", item: "Phở", amount: "50k", category: "food", date: today };

/** A new sheet with a pending draft "Phở · 50.000 ₫" in it, proposed from the sheet's page. */
async function draftFor(client: Client) {
  const name = `Sổ ${crypto.randomUUID().slice(0, 6)}`;
  const sheet = await newSheet(client, name);
  scripted(client, propose({ ...pho, sheet: name }));
  return { sheet, id: (await send(client, "phở 50k", sheet)).json.drafts[0].id as string };
}

/** Makes the client a member of someone else's sheet with `role`, bypassing invites. */
function addMember(client: Client, sheet: string, role: "editor" | "viewer") {
  client.sqlite.db
    .prepare("INSERT INTO participants (id, sheet_id, name, user_id, role, created_at) VALUES (?, ?, 'Linh', ?, ?, 2)")
    .run(crypto.randomUUID(), sheet, userId(client), role);
}

afterEach(() => vi.useRealTimers());

describe("chat: proposing and saving", () => {
  it("proposes a draft in a personal sheet and saves it as a Ready expense", async () => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    scripted(client, propose(pho));
    const { status, json } = await send(client, "Trưa nay ăn phở 50k", sheet);
    expect(status).toBe(200);
    expect(json.reply).toBe("");
    expect(json.drafts).toHaveLength(1);
    const draft = json.drafts[0];
    expect(draft).toMatchObject({ sheetId: sheet, sheetName: "Cá nhân", item: "Phở", amount: 50_000, category: "food", spentOn: today, paidBy: null, splitWith: [] });

    // Nothing is saved before "Lưu".
    expect((await (await client.get(`/api/sheets/${sheet}/expenses`)).json()).expenses).toHaveLength(0);

    const saved = await save(client, draft.id);
    expect(saved.status).toBe(201);
    expect(saved.json.expense).toMatchObject({ id: draft.id, status: "ready", item: "Phở", amount: 50_000, note: null });
    const detail = (await (await client.get(`/api/expenses/${draft.id}`)).json()) as Json;
    expect(detail.expense.history.map((h: Json) => h.kind)).toEqual(["created_ready"]);
  });

  it("saves once when “Lưu” is tapped twice", async () => {
    const client = await signedIn();
    const { sheet, id } = await draftFor(client);
    expect((await save(client, id)).status).toBe(201);
    const again = await save(client, id);
    expect(again.status).toBe(200);
    expect(again.json.expense.id).toBe(id);
    expect((await (await client.get(`/api/sheets/${sheet}/expenses`)).json()).expenses).toHaveLength(1);
  });

  it("saves the stored draft, not what the client sends at save time", async () => {
    const client = await signedIn();
    const { id } = await draftFor(client);
    const saved = await save(client, id, { amount: 1, item: "Hack", status: "draft" });
    expect(saved.json.expense).toMatchObject({ amount: 50_000, item: "Phở", status: "ready" });
  });

  it("proposes several expenses from one message", async () => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    scripted(client, propose(pho, { ...pho, item: "Cà phê", amount: "30.000" }));
    const { json } = await send(client, "phở 50k, cà phê 30k", sheet);
    expect(json.drafts.map((d: Json) => [d.item, d.amount])).toEqual([
      ["Phở", 50_000],
      ["Cà phê", 30_000],
    ]);
  });

  it("splits equally in a shared sheet, with the user as payer by default", async () => {
    const client = await signedIn();
    const { sheet, owner, an } = await sharedSheet(client);
    scripted(client, propose({ sheet: "trip", item: "Cà phê", amount: "90k", category: "food", date: today, splitWith: ["an", "Bạn"] }));
    const { json } = await send(client, "cà phê 90k với An, chia đều", sheet);
    const draft = json.drafts[0];
    expect(draft.paidBy).toEqual({ id: owner, name: "Bạn" });
    expect(draft.splitWith).toEqual([
      { id: owner, name: "Bạn" },
      { id: an, name: "An" },
    ]);
    await save(client, draft.id);
    const detail = (await (await client.get(`/api/expenses/${draft.id}`)).json()) as Json;
    expect(detail.expense.split.method).toBe("equal");
    expect(detail.expense.split.shares.map((s: Json) => [s.participantId, s.amount])).toEqual([
      [owner, 45_000],
      [an, 45_000],
    ]);
  });

  it("splits with the whole sheet when nobody is named", async () => {
    const client = await signedIn();
    const { sheet } = await sharedSheet(client);
    scripted(client, propose({ sheet: "Trip", item: "Taxi", amount: "120k", category: "transport", date: today, paidBy: "Huy" }));
    const draft = (await send(client, "Huy trả taxi 120k", sheet)).json.drafts[0];
    expect(draft.paidBy.name).toBe("Huy");
    expect(draft.splitWith.map((m: Json) => m.name)).toEqual(["Bạn", "An", "Huy"]);
  });
});

describe("chat: what never becomes a card", () => {
  it.each([
    [{ ...pho, amount: "nhiều tiền" }, "số tiền"],
    [{ ...pho, category: "luxury" }, "Danh mục"],
    [{ ...pho, date: addDays(today, 1) }, "Ngày"],
    [{ ...pho, date: addDays(today, -366) }, "Ngày"],
    [{ ...pho, sheet: "Đà Lạt" }, "Không có sổ"],
    [{ ...pho, item: "" }, "nội dung"],
  ])("refuses %j and lets the model ask", async (args, hint) => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    const calls = scripted(client, propose(args), say("Bạn nói rõ hơn được không?"));
    const { json } = await send(client, "phở 50k", sheet);
    expect(json).toEqual({ reply: "Bạn nói rõ hơn được không?", drafts: [] });
    const toolMessage = calls[1].messages.at(-1);
    expect(toolMessage).toMatchObject({ role: "tool", tool_call_id: "c0" });
    expect(calls[1].messages.at(-2).tool_calls[0]).toMatchObject({ id: "c0", type: "function", function: { name: "propose_expense" } });
    expect(toolMessage.content).toContain(hint);
  });

  it("refuses an amount the user never wrote", async () => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    const calls = scripted(client, propose(pho), say("Bao nhiêu tiền?"));
    expect((await send(client, "ăn sáng", sheet)).json).toEqual({ reply: "Bao nhiêu tiền?", drafts: [] });
    expect(calls[1].messages.at(-1).content).toContain("chưa nói số tiền");
  });

  it("refuses a sheet the user did not name when it is not the default", async () => {
    const client = await signedIn();
    const personal = await newSheet(client);
    await newSheet(client, "Chuyến Đà Nẵng");
    scripted(client, propose(pho), say("Sổ nào?"), propose({ ...pho, sheet: "Chuyến Đà Nẵng" }), say("Sổ nào?"));
    expect((await send(client, "phở 50k")).json).toEqual({ reply: "Sổ nào?", drafts: [] });
    // Another sheet than the open one also needs its name.
    expect((await send(client, "phở 50k", personal)).json).toEqual({ reply: "Sổ nào?", drafts: [] });
  });

  it("refuses an unknown or ambiguous member", async () => {
    const client = await signedIn();
    const { sheet } = await sharedSheet(client);
    client.sqlite.db.prepare("UPDATE participants SET name = 'An' WHERE name = 'Huy'").run();
    const calls = scripted(
      client,
      propose({ sheet: "Trip", item: "Kem", amount: "20k", category: "food", date: today, splitWith: ["Lan"] }),
      propose({ sheet: "Trip", item: "Kem", amount: "20k", category: "food", date: today, splitWith: ["An"] }),
      say("An nào?"),
    );
    const { json } = await send(client, "kem 20k với Lan", sheet);
    expect(json).toEqual({ reply: "An nào?", drafts: [] });
    expect(calls[1].messages.at(-1).content).toContain("không có thành viên tên");
    expect(calls[2].messages.at(-1).content).toContain("nhiều thành viên tên");
  });

  it("answers in the model's words when it only talks", async () => {
    const client = await signedIn();
    await newSheet(client);
    scripted(client, say(CHAT_TEXT.offTopic));
    expect((await send(client, "tháng này tiêu bao nhiêu?")).json).toEqual({ reply: CHAT_TEXT.offTopic, drafts: [] });
  });

  it("asks for a clearer message when the model keeps failing its calls", async () => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    const bad = propose({ ...pho, amount: "?" });
    scripted(client, bad, bad, bad);
    expect((await send(client, "…", sheet)).json).toEqual({ reply: CHAT_TEXT.unclear, drafts: [] });
  });
});

describe("chat: which sheet", () => {
  it("uses the only editable sheet without asking", async () => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    scripted(client, propose({ ...pho, sheet: undefined }));
    expect((await send(client, "phở 50k")).json.drafts[0].sheetId).toBe(sheet);
  });

  it("needs a sheet name with two sheets and no default, and uses the default otherwise", async () => {
    const client = await signedIn();
    await newSheet(client);
    const second = await newSheet(client, "Chuyến Đà Nẵng");
    const calls = scripted(client, propose({ ...pho, sheet: undefined }), say("Thêm vào sổ nào?"), propose({ ...pho, sheet: undefined }));
    expect((await send(client, "phở 50k")).json).toEqual({ reply: "Thêm vào sổ nào?", drafts: [] });
    expect(calls[0].messages[0].content).toContain("Không có sổ mặc định");
    expect((await send(client, "phở 50k", second)).json.drafts[0].sheetName).toBe("Chuyến Đà Nẵng");
  });

  it("says so when the user has no sheet to add to, without calling the model", async () => {
    const client = await signedIn();
    const calls = scripted(client);
    expect((await send(client, "phở 50k")).json).toEqual({ reply: CHAT_TEXT.noSheet, drafts: [] });
    expect(calls).toHaveLength(0);
  });

  it("never offers a sheet the user only views, even when named or open", async () => {
    const db = freshDb();
    const owner = await signedIn("owner.one", db);
    const secret = await newSheet(owner, "Bí mật");
    const client = await signedIn("linh.tran", db);
    const mine = await newSheet(client);
    addMember(client, secret, "viewer");
    const calls = scripted(client, propose({ ...pho, sheet: "Bí mật" }), say("Sổ nào?"));
    const { json } = await send(client, "phở 50k vào sổ Bí mật", secret);
    expect(json.drafts).toEqual([]);
    const system = calls[0].messages[0].content as string;
    expect(system).not.toContain("Bí mật");
    expect(system).not.toContain("[sổ mặc định]");
    expect(system).toContain('"Cá nhân"');
    expect(mine).toBeTruthy();
  });
});

describe("chat: the prompt", () => {
  it("has today, the week before with weekdays, the sheets with members and the categories, and no notes", async () => {
    const client = await signedIn();
    const { sheet } = await sharedSheet(client);
    await client.post(`/api/sheets/${sheet}/expenses`, { status: "ready", amount: 10_000, item: "Old", category: "food", spentOn: today, note: "secret note" });
    const calls = scripted(client, say("Ok"));
    await send(client, "xin chào", sheet);
    const system = calls[0].messages[0].content as string;
    expect(system).toContain(`${longDate(today)} (${today}): hôm nay`);
    expect(system).toContain(`${longDate(addDays(today, -1))} (${addDays(today, -1)}): hôm qua`);
    expect(system).toContain(addDays(today, -7));
    expect(system).not.toContain(addDays(today, -8));
    expect(system).toContain('"Trip" (sổ chung; thành viên: Bạn, An, Huy) [sổ mặc định]');
    expect(system).toContain("food (Ăn uống)");
    expect(system).toContain("health (Sức khỏe)");
    expect(system).not.toContain("secret note");
    expect(system).not.toContain("Old");
    expect(calls[0].tools[0]).toMatchObject({ type: "function", function: { name: "propose_expense" } });
    expect(calls[0].chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it("replays earlier cards as tool calls with their outcome, never as text to copy", async () => {
    const client = await signedIn();
    await newSheet(client);
    const calls = scripted(client, say("Ok"));
    await client.post("/api/chat", {
      messages: [
        { role: "user", content: "phở 50k, cà phê 30k" },
        {
          role: "assistant",
          content: "",
          proposed: [
            { sheet: "Cá nhân", item: "Phở", amount: "50k", state: "saved" },
            { sheet: "Cá nhân", item: "Cà phê", amount: "30k", state: "dropped" },
          ],
        },
        { role: "user", content: "grab 45k" },
      ],
    });
    const sent = calls[0].messages as Json[];
    expect(sent.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool", "tool", "user"]);
    expect(sent[2].tool_calls.map((t: Json) => [t.function.name, JSON.parse(t.function.arguments)])).toEqual([
      ["propose_expense", { sheet: "Cá nhân", item: "Phở", amount: "50k" }],
      ["propose_expense", { sheet: "Cá nhân", item: "Cà phê", amount: "30k" }],
    ]);
    expect(sent[3]).toMatchObject({ tool_call_id: sent[2].tool_calls[0].id, content: "Người dùng đã bấm Lưu." });
    expect(sent[4]).toMatchObject({ tool_call_id: sent[2].tool_calls[1].id, content: "Người dùng không lưu đề xuất này." });
    expect(JSON.stringify(sent)).not.toContain("Đã đề xuất:");
  });

  it("refuses malformed earlier cards", async () => {
    const client = await signedIn();
    await newSheet(client);
    scripted(client, say("Ok"));
    for (const proposed of ["x", [{ sheet: 1 }], Array.from({ length: 6 }, () => ({ sheet: "a", item: "b", amount: "1k", state: "pending" }))]) {
      const res = await client.post("/api/chat", {
        messages: [{ role: "assistant", content: "", proposed }, { role: "user", content: "a" }],
      });
      expect(res.status).toBe(400);
    }
  });

  it("sends at most the last 10 messages and refuses malformed ones", async () => {
    const client = await signedIn();
    await newSheet(client);
    const calls = scripted(client, say("Ok"));
    const earlier = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
    await send(client, "cuối", undefined, earlier);
    expect(calls[0].messages).toHaveLength(11);
    expect(calls[0].messages.at(-1)).toEqual({ role: "user", content: "cuối" });

    for (const messages of [[], [{ role: "assistant", content: "x" }], [{ role: "system", content: "x" }], [{ role: "user", content: "x".repeat(501) }], "hi"]) {
      expect((await client.post("/api/chat", { messages })).status).toBe(400);
    }
  });
});

describe("chat: access and limits", () => {
  it("needs a session and the app's origin", async () => {
    const db = freshDb();
    const client = await signedIn("linh.tran", db);
    const body = { messages: [{ role: "user", content: "x" }] };
    expect((await makeClient({}, ORIGIN, db).post("/api/chat", body)).status).toBe(401);
    expect((await client.post("/api/chat", body, { origin: "https://evil.example" })).status).toBe(403);
    expect((await makeClient({}, ORIGIN, db).post("/api/chat/drafts/x/save")).status).toBe(401);
  });

  it(`answers the ${CHAT_DAILY_LIMIT + 1}th request of the day with the limit message`, async () => {
    const client = await signedIn();
    await newSheet(client);
    client.sqlite.db
      .prepare("INSERT INTO chat_usage (user_id, day, count) VALUES (?, ?, ?)")
      .run(userId(client), today, CHAT_DAILY_LIMIT - 1);
    scripted(client, say("Ok"), say("never"));
    expect((await send(client, "a")).json.reply).toBe("Ok");
    expect((await send(client, "b")).json).toEqual({ reply: CHAT_TEXT.limit, drafts: [] });
  });

  it("answers with the failure message on a provider error or without AI", async () => {
    const client = await signedIn();
    await newSheet(client);
    const down = async () => {
      throw new Error("3036: account limited");
    };
    scripted(client, down, down);
    expect((await send(client, "a")).json).toEqual({ reply: CHAT_TEXT.failed, drafts: [] });
    client.env.AI = undefined;
    expect((await send(client, "a")).json).toEqual({ reply: CHAT_TEXT.failed, drafts: [] });
  });

  it(`asks the fallback model when the first one takes over ${CHAT_FIRST_TIMEOUT_MS / 1000} seconds`, async () => {
    const client = await signedIn();
    await newSheet(client);
    let called!: () => void;
    const asked = new Promise<void>((resolve) => (called = resolve));
    const calls = scripted(
      client,
      () => {
        called();
        return new Promise(() => {});
      },
      say("Ok"),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = send(client, "a");
    await asked;
    await vi.advanceTimersByTimeAsync(CHAT_FIRST_TIMEOUT_MS);
    expect((await pending).json).toEqual({ reply: "Ok", drafts: [] });
    expect(calls.map((c) => c.model)).toEqual([CHAT_MODEL, CHAT_FALLBACK_MODEL]);
  });

  it("asks the fallback model when the first one fails", async () => {
    const client = await signedIn();
    const sheet = await newSheet(client);
    const calls = scripted(
      client,
      async () => {
        throw new Error("3040: capacity");
      },
      propose(pho),
    );
    expect((await send(client, "phở 50k", sheet)).json.drafts).toHaveLength(1);
    expect(calls.map((c) => c.model)).toEqual([CHAT_MODEL, CHAT_FALLBACK_MODEL]);
  });

  it(`gives up when the fallback also takes over ${CHAT_TIMEOUT_MS / 1000} seconds`, async () => {
    const client = await signedIn();
    await newSheet(client);
    const started: (() => void)[] = [];
    const [first, second] = [0, 1].map(() => new Promise<void>((resolve) => started.push(resolve)));
    let n = 0;
    const hang = () => {
      started[n++]();
      return new Promise(() => {});
    };
    scripted(client, hang, hang);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = send(client, "a");
    await first;
    await vi.advanceTimersByTimeAsync(CHAT_FIRST_TIMEOUT_MS);
    await second;
    await vi.advanceTimersByTimeAsync(CHAT_TIMEOUT_MS);
    expect((await pending).json).toEqual({ reply: CHAT_TEXT.failed, drafts: [] });
  });
});

describe("chat drafts", () => {
  it("cannot be saved once dropped or expired", async () => {
    const client = await signedIn();
    const { id } = await draftFor(client);
    expect((await (await client.post(`/api/chat/drafts/${id}/drop`)).json())).toEqual({ state: "dropped" });
    expect(await save(client, id)).toEqual({ status: 410, json: { error: "expired", message: "Bản nháp đã hết hạn." } });

    const { id: other } = await draftFor(client);
    client.sqlite.db.prepare("UPDATE chat_drafts SET expires_at = 1 WHERE id = ?").run(other);
    expect((await save(client, other)).status).toBe(410);
  });

  it("belong to their user only", async () => {
    const db = freshDb();
    const client = await signedIn("linh.tran", db);
    const { id } = await draftFor(client);
    const other = await signedIn("other.two", db);
    expect((await save(other, id)).status).toBe(404);
    expect((await other.post(`/api/chat/drafts/${id}/drop`)).status).toBe(404);
  });

  it("cannot be saved after losing edit rights", async () => {
    const db = freshDb();
    const owner = await signedIn("owner.one", db);
    const sheet = await newSheet(owner, "Chung");
    const client = await signedIn("linh.tran", db);
    addMember(client, sheet, "editor");
    scripted(client, propose({ ...pho, sheet: "Chung" }));
    const draft = (await send(client, "phở 50k", sheet)).json.drafts[0];
    expect(draft.paidBy.name).toBe("Bạn");
    client.sqlite.db.prepare("UPDATE participants SET role = 'viewer' WHERE user_id = ? AND sheet_id = ?").run(userId(client), sheet);
    expect((await save(client, draft.id)).status).toBe(403);
  });

  it("expired drafts are deleted by the next chat request", async () => {
    const client = await signedIn();
    const { id } = await draftFor(client);
    client.sqlite.db.prepare("UPDATE chat_drafts SET expires_at = 1 WHERE id = ?").run(id);
    scripted(client, say("Ok"));
    await send(client, "a");
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM chat_drafts").get()).toEqual({ n: 0 });
  });
});

describe("readTurn", () => {
  it("reads Workers AI and OpenAI-compatible answers, and drops thinking", () => {
    expect(readTurn({ response: "<think>hmm</think> Xin **chào**", tool_calls: [{ name: "propose_expense", arguments: { a: 1 } }] })).toEqual({
      text: "Xin chào",
      toolCalls: [{ id: "call_0", name: "propose_expense", arguments: { a: 1 } }],
    });
    expect(
      readTurn({ choices: [{ message: { content: null, tool_calls: [{ id: "x9", function: { name: "propose_expense", arguments: '{"a":2}' } }] } }] }),
    ).toEqual({ text: "", toolCalls: [{ id: "x9", name: "propose_expense", arguments: { a: 2 } }] });
    expect(readTurn(null)).toEqual({ text: "", toolCalls: [] });
  });
});

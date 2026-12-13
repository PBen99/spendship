// Spec 024: runs the sample messages through Workers AI models, with the same prompt, tool and checks
// as POST /api/chat, and prints how many each model gets right. It uses the account's Workers AI
// allowance (the `AI` binding is remote): `npm run chat:eval -w server -- @cf/a/model @cf/b/model`.
import { getPlatformProxy } from "wrangler";
import { CHAT_TEXT, workersAiModel } from "../src/lib/chat-ai";
import { runChat, type EditableSheet } from "../src/lib/chat-run";
import { searchKey } from "../src/shared/friends";
import { addDays, vietnamDay } from "../src/shared/dates";
import type { ChatDraft } from "../src/shared/chat";
import { SAMPLES, type ExpectedDraft, type Sample } from "./chat-samples";

const ME = "p-me";
const SHEETS: EditableSheet[] = [
  { id: "s-shared", name: "Chuyến Đà Nẵng", me: ME, members: [{ id: ME, name: "Linh" }, { id: "p-nam", name: "Nam" }, { id: "p-an", name: "An" }] },
  { id: "s-personal", name: "Cá nhân", me: ME, members: [{ id: ME, name: "Linh" }] },
];

const today = vietnamDay(Date.now());

function expectedDate(d: ExpectedDraft["daysAgo"]): string {
  if (d === "dec1") return `${today.slice(0, 4)}-12-01`;
  if (d === "lastMonday") {
    for (let i = 1; i <= 7; i++) if (new Date(`${addDays(today, -i)}T00:00:00Z`).getUTCDay() === 1) return addDays(today, -i);
  }
  return addDays(today, -(d as number));
}

const names = (ms: { name: string }[]) => ms.map((m) => searchKey(m.name)).sort().join(",");

function draftMatches(got: ChatDraft, want: ExpectedDraft): string | null {
  const cats = Array.isArray(want.category) ? want.category : [want.category];
  if (got.sheetName !== want.sheet) return `sheet ${got.sheetName}`;
  if (got.amount !== want.amount) return `amount ${got.amount}`;
  if (!cats.includes(got.category)) return `category ${got.category}`;
  if (got.spentOn !== expectedDate(want.daysAgo)) return `date ${got.spentOn}`;
  if (want.paidBy && searchKey(got.paidBy?.name ?? "") !== searchKey(want.paidBy)) return `paidBy ${got.paidBy?.name}`;
  if (want.splitWith) {
    const wanted = want.splitWith === "all" ? names([{ name: "Bạn" }, { name: "Nam" }, { name: "An" }]) : names(want.splitWith.map((name) => ({ name })));
    if (names(got.splitWith) !== wanted) return `split ${got.splitWith.map((m) => m.name).join("+")}`;
  }
  return null;
}

function judge(sample: Sample, reply: string, drafts: ChatDraft[]): string | null {
  if (sample.expect === "offTopic") return drafts.length === 0 && reply === CHAT_TEXT.offTopic ? null : `wanted off-topic, got "${reply}" + ${drafts.length} drafts`;
  if (sample.expect === "ask") return drafts.length === 0 && reply !== "" && reply !== CHAT_TEXT.offTopic ? null : `wanted a question, got "${reply}" + ${drafts.length} drafts`;
  const want = sample.expect.drafts;
  if (drafts.length !== want.length) return `wanted ${want.length} drafts, got ${drafts.length} ("${reply}")`;
  for (let i = 0; i < want.length; i++) {
    const miss = draftMatches(drafts[i], want[i]);
    if (miss) return `draft ${i + 1}: ${miss}`;
  }
  return null;
}

const models = process.argv.slice(2);
if (models.length === 0) {
  console.error("Name one or more Workers AI models.");
  process.exit(1);
}
const proxy = await getPlatformProxy<{ AI: Parameters<typeof workersAiModel>[0] }>();
try {
  for (const name of models) {
    const model = workersAiModel(proxy.env.AI, name);
    let passed = 0;
    let failed = 0;
    const started = Date.now();
    for (const sample of SAMPLES) {
      const current = sample.open === "personal" ? "s-personal" : sample.open === "shared" ? "s-shared" : null;
      const result = await runChat([model], [{ role: "user", content: sample.text }], SHEETS, current, today);
      const verdict = result ? judge(sample, result.reply, result.accepted.map((a) => a.draft)) : "model failed";
      if (verdict === null) passed++;
      else {
        failed++;
        console.log(`  ✗ ${sample.text} → ${verdict}`);
      }
    }
    const seconds = ((Date.now() - started) / 1000 / SAMPLES.length).toFixed(1);
    console.log(`${name}: ${passed}/${SAMPLES.length} (${Math.round((100 * passed) / SAMPLES.length)}%), ${seconds} s per message, ${failed} wrong\n`);
  }
} finally {
  await proxy.dispose();
}

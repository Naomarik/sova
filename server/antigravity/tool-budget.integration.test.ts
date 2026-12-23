// The pre-start tool budget warning in a running chat (§app/antigravity-provider), against the stand-in agy: a new
// conversation whose eager tools pass agy's budget opens its first reply naming the tools agy would leave out; Sova's
// usual lazy tools, however many, give no warning; a picked-up conversation never repeats it.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import { after, afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { AgyBridge, AgyRefusal, type AgyEvent, type AgyMessage, type AgyTurnRequest, type BridgeOptions } from "./bridge";

const bridges: AgyBridge[] = [];
afterEach(async () => {
  await Promise.all(bridges.splice(0).map((b) => b.dispose()));
});
after(() => dropScratchAgentDir());

/** 40 tools of about 3,000 characters each: 120k, twice agy's budget. */
const BIG = Array.from({ length: 40 }, (_, i) => ({ name: `big_${String(i).padStart(2, "0")}`, description: "x".repeat(2_900 + i), inputSchema: { type: "object" } }));
let n = 0;
function open(o: BridgeOptions = {}) {
  const id = `budget-${++n}`;
  process.env.FAKE_AGY_RECORD = join(scratchAgentDir, `${id}.jsonl`);
  const b = new AgyBridge(id, { agentCheckMs: 2_000, cancelMs: 2_000, toolGraceMs: 20, ...o });
  bridges.push(b);
  return b;
}
const req = (messages: AgyMessage[]): AgyTurnRequest => ({ model: "gemini-4-hydrogen", effort: "low", systemPrompt: "You are Sova's test chat.", tools: BIG, messages });
async function text(b: AgyBridge, r: AgyTurnRequest): Promise<string> {
  const out: AgyEvent[] = [];
  try {
    for await (const ev of b.runTurn(r)) {
      out.push(ev);
      if (ev.type === "done" || ev.type === "error") break; // as the provider does (harness/pi/antigravity.ts): it never reads past the last event
    }
  } catch (e) {
    if (e instanceof AgyRefusal) return `refused: ${e.message}`;
    throw e;
  }
  return out.filter((e) => e.type === "text").map((e) => (e as { delta: string }).delta).join("");
}
const user = (t: string): AgyMessage => ({ role: "user", content: t });

test("eager tools past the budget: the first reply opens with the tools agy would leave out, named, largest first", async () => {
  const b = open({ eagerTools: () => true });
  const first = await text(b, req([user("hello")]));
  const m = /^Sova: (\d+) of this chat's tools won't reach Antigravity's model: (.*?)\. Antigravity leaves out/.exec(first);
  assert.ok(m, first.slice(0, 300));
  const cut = m[2]!.split(", ").map((t) => t.replaceAll("`", ""));
  assert.equal(Number(m[1]), cut.length);
  assert.equal(cut[0], "big_39", "the largest goes first");
  assert.ok(cut.length >= 19 && cut.length <= 22, `about half of 120k is cut: ${cut.length}`);
  // The next message of the same conversation doesn't say it again.
  const second = await text(b, req([user("hello"), { role: "assistant", content: [{ type: "text", text: first }] }, user("again")]));
  assert.doesNotMatch(second, /won't reach Antigravity's model/);
});

test("Sova's usual lazy tools, 120k characters of them, give no warning", async () => {
  const b = open();
  const first = await text(b, req([user("hello")]));
  assert.doesNotMatch(first, /won't reach Antigravity's model/);
  assert.doesNotMatch(first, /^refused/);
});

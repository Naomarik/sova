// A chat's link to agy (AgyBridge) against the stand-in agy (scripts/fake-agy.mjs), for the lines Google's terms draw
// and only a running program can show:
// - Sova says who it is (clientInfo "sova"), and every reply is one run of agy's own loop: one session/prompt per
//   user turn, a tool result leaves Sova only as the answer to agy's tools/call, never as a new prompt.
// - No retry and no replay: after agy dies mid-reply, a request that would continue the broken reply (the same input
//   again, tool results no live turn waits for, a partial assistant message) is refused without starting agy or
//   prompting it; the next new message picks the SAME agy conversation back up and sends only that message.
// - After a restart the same conversation is reopened and the chat's model and thinking level set again.
// - Built-ins: when Sova's agent did not take, the chat refuses to start (no prompt is ever sent).
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import { after, afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgyBridge, AgyRefusal, type AgyEvent, type AgyMessage, type AgyTurnRequest, REFUSE } from "./bridge";
import { fakeAgyEvents, type FakeAgyEvent } from "./fake-agy.test.helper";

const bridges: AgyBridge[] = [];
afterEach(async () => {
  await Promise.all(bridges.splice(0).map((b) => b.dispose()));
  delete process.env.FAKE_AGY_IGNORE_AGENT;
  delete process.env.FAKE_AGY_SIGNED_OUT;
  delete process.env.FAKE_AGY_REJECT_PROMPT;
  delete process.env.FAKE_AGY_REPEAT_GIVEUP;
  delete process.env.FAKE_AGY_LOAD_REPLAY;
});
after(() => dropScratchAgentDir());

const TOOLS = [{ name: "sova_echo", description: "Echo its text.", inputSchema: { type: "object", properties: { text: { type: "string" } } } }];
let n = 0;
/** A fresh chat: its own pi session id and its own record of what agy was started with and sent. */
function chat() {
  const id = `chat-${++n}`;
  const record = join(scratchAgentDir, `${id}.jsonl`);
  process.env.FAKE_AGY_RECORD = record;
  const open = () => {
    const b = new AgyBridge(id, { agentCheckMs: 2_000, cancelMs: 2_000, toolGraceMs: 20 });
    bridges.push(b);
    return b;
  };
  return { id, record, open, events: (kind?: FakeAgyEvent["kind"], method?: string) => fakeAgyEvents(record).filter((e) => (!kind || e.kind === kind) && (!method || e.method === method)) };
}

const req = (messages: AgyMessage[], over: Partial<AgyTurnRequest> = {}): AgyTurnRequest => ({ model: "gemini-4-hydrogen", effort: "low", systemPrompt: "You are Sova's test chat.", tools: TOOLS, messages, ...over });

/** One pi message's worth of the turn: every event until its done or error; a refusal is returned, not thrown. */
async function run(b: AgyBridge, r: AgyTurnRequest): Promise<AgyEvent[] | AgyRefusal> {
  const out: AgyEvent[] = [];
  try {
    for await (const ev of b.runTurn(r)) {
      out.push(ev);
      if (ev.type === "done" || ev.type === "error") break; // as the provider does (harness/pi/antigravity.ts): it never reads past the last event
    }
  } catch (e) {
    if (e instanceof AgyRefusal) return e;
    throw e;
  }
  return out;
}
const text = (evs: AgyEvent[] | AgyRefusal) => (Array.isArray(evs) ? evs.filter((e) => e.type === "text").map((e) => (e as { delta: string }).delta).join("") : "");
const last = (evs: AgyEvent[] | AgyRefusal) => (Array.isArray(evs) ? evs[evs.length - 1] : evs);
const user = (t: string): AgyMessage => ({ role: "user", content: t });
const promptText = (e: FakeAgyEvent) => ((e.params?.prompt as { type: string; text?: string }[]) ?? []).map((b) => b.text ?? "").join("\n");

test("Sova names itself, and a tool result goes back only as the answer to agy's call, inside the same prompt", async () => {
  const c = chat();
  const b = c.open();
  const first = user(`look [fake-tool sova_echo {"text":"ping"}]`);
  const r1 = await run(b, req([first]));
  const call = (r1 as AgyEvent[]).find((e) => e.type === "toolCall") as Extract<AgyEvent, { type: "toolCall" }>;
  assert.deepEqual([call?.name, call?.arguments], ["sova_echo", { text: "ping" }]);
  assert.deepEqual(last(r1), { type: "done", stopReason: "toolUse" });
  const r2 = await run(b, req([first, { role: "assistant", content: [{ type: "toolCall", id: call.id, name: call.name, arguments: call.arguments }] }, { role: "toolResult", toolCallId: call.id, content: [{ type: "text", text: "PONG-7" }] }]));
  assert.match(text(r2), /Fake tool result: PONG-7/);
  assert.equal((last(r2) as { stopReason?: string }).stopReason, "stop");

  const init = c.events("request", "initialize");
  assert.equal(init.length, 1);
  assert.deepEqual((init[0]!.params as { clientInfo: unknown }).clientInfo, { name: "sova", title: "Sova", version: "1" });
  const prompts = c.events("request", "session/prompt");
  assert.equal(prompts.length, 1, "one prompt for the whole reply");
  assert.ok(!prompts.some((p) => promptText(p).includes("PONG-7")), "the tool result never rode a prompt");
  assert.equal(c.events("start").length, 1);
});

test("after agy dies mid-reply nothing is retried or replayed; the next message reopens the same conversation with only itself", async () => {
  for (const crash of ["[fake-crash]", `[fake-tool sova_echo {"text":"a"}] [fake-crash-after-tool]`]) {
    const c = chat();
    const b = c.open();
    const first = user(`work ${crash}`);
    let history: AgyMessage[] = [first];
    let r = await run(b, req(history));
    const call = Array.isArray(r) ? (r.find((e) => e.type === "toolCall") as Extract<AgyEvent, { type: "toolCall" }> | undefined) : undefined;
    if (call) {
      history = [first, { role: "assistant", content: [{ type: "toolCall", id: call.id, name: call.name, arguments: call.arguments }] }, { role: "toolResult", toolCallId: call.id, content: [{ type: "text", text: "done" }] }];
      r = await run(b, req(history));
    }
    assert.equal((last(r) as AgyEvent | undefined)?.type, "error", `${crash}: the reply ends with its error`);
    assert.match((last(r) as { message: string }).message, /stopped in the middle of the reply.*doesn't retry/);
    const agySession = (c.events("request", "session/prompt")[0]!.params as { sessionId: string }).sessionId;
    const partial: AgyMessage = { role: "assistant", content: [{ type: "text", text: "Fake agy (gemini-4-hydrogen, low): " }], stopReason: "error" };

    // Every shape a retry or a continuation could take, each in its own pi request: refused, and agy is neither
    // started again nor prompted.
    const attempts: Array<[string, AgyMessage[]]> = [
      ["the same request again", history],
      ["the broken reply's partial text last", [...history, partial]],
      ...(call ? ([["the tool results again, after the partial", [...history, partial, history[2]!]]] as Array<[string, AgyMessage[]]>) : []),
    ];
    for (const [what, messages] of attempts) {
      const refused = await run(b, req(messages));
      assert.ok(refused instanceof AgyRefusal, `${crash}: ${what} was sent`);
    }
    assert.equal(c.events("start").length, 1, `${crash}: agy was started again for a retry`);
    assert.equal(c.events("request", "session/prompt").length, 1, `${crash}: a retry reached agy`);

    // The user's next message: the same agy conversation, reopened, with only the new text.
    const next = user("carry on please");
    const r3 = await run(b, req([...history, partial, next]));
    assert.match(text(r3), /Answer to: carry on please/, `${crash}: ${JSON.stringify(r3 instanceof Error ? r3.message : r3)} ${JSON.stringify(fakeAgyEvents(c.record).map((e) => [e.pid, e.kind, e.method ?? e.why ?? ""]))}`);
    assert.equal(c.events("start").length, 2);
    const reopened = c.events("request").filter((e) => e.method === "session/load" || e.method === "session/resume");
    assert.deepEqual(reopened.map((e) => (e.params as { sessionId: string }).sessionId), [agySession], `${crash}: the same conversation`);
    assert.equal(c.events("request", "session/new").length, 1, `${crash}: no fresh conversation seeded with history`);
    const prompts = c.events("request", "session/prompt");
    assert.equal(prompts.length, 2);
    assert.equal(promptText(prompts[1]!), "carry on please", `${crash}: only the new message`);
  }
});

test("a restart reopens the same agy conversation and sets the chat's model and thinking level again", async () => {
  const c = chat();
  const first = user("remember PLUM-42");
  const r1 = await run(c.open(), req([first]));
  assert.match(text(r1), /\(gemini-4-hydrogen, low\)/);
  await Promise.all(bridges.splice(0).map((b) => b.dispose()));
  // A new process: a new bridge on the same pi session (the record on disk is all it has).
  const r2 = await run(c.open(), req([first, { role: "assistant", content: [{ type: "text", text: text(r1) }] }, user("what was it?")]));
  assert.match(text(r2), /\(gemini-4-hydrogen, low\).*Answer to: what was it\?/, "agy's defaults were not left in place");
  const after = fakeAgyEvents(c.record).filter((e) => e.kind === "request" && e.pid === c.events("start")[1]!.pid).map((e) => e.method);
  assert.deepEqual(after.filter((m) => m !== "initialize"), ["session/load", "session/set_config_option", "session/set_config_option", "session/prompt"]);
  assert.equal(c.events("request", "session/new").length, 1);
});

test("a chat refuses to start when Sova's agent did not take, when agy is signed out, or when asked for a one-off answer", async () => {
  process.env.FAKE_AGY_IGNORE_AGENT = "1";
  const a = chat();
  assert.equal((await run(a.open(), req([user("hi")])) as Error).message, REFUSE.agentMissing);
  delete process.env.FAKE_AGY_IGNORE_AGENT;

  process.env.FAKE_AGY_SIGNED_OUT = "1";
  const s = chat();
  assert.equal((await run(s.open(), req([user("hi")])) as Error).message, REFUSE.signedOut);
  delete process.env.FAKE_AGY_SIGNED_OUT;

  const o = chat();
  assert.equal((await run(o.open(), req([user("summarise this")], { tools: [] })) as Error).message, REFUSE.oneShot);
  assert.equal(o.events("start").length, 0, "a one-off request never starts agy");

  for (const x of [a, s]) assert.equal(x.events("request", "session/prompt").length, 0, "no prompt was sent");
});

test("a chat that began on another model can't move onto Antigravity (that would replay its history)", async () => {
  const c = chat();
  const refused = await run(c.open(), req([user("hi"), { role: "assistant", content: [{ type: "text", text: "hello from claude" }] }, user("now on agy")]));
  assert.equal((refused as Error).message, REFUSE.joined);
  assert.equal(c.events("request", "session/prompt").length, 0);
});

test("a message agy refused before taking it is not counted as sent: the next request delivers it with the new one", async () => {
  const c = chat();
  const b = c.open();
  const marker = join(scratchAgentDir, `${c.id}.reject`);
  process.env.FAKE_AGY_REJECT_PROMPT = marker;
  writeFileSync(marker, "");
  const a = user("MESSAGE-A");
  const r1 = await run(b, req([a]));
  assert.equal((last(r1) as AgyEvent | undefined)?.type, "error", "the refused prompt ends the reply with its error");
  assert.equal(c.events("prompt-rejected").length, 1, "agy refused the first prompt");
  const r2 = await run(b, req([a, { role: "assistant", content: [], stopReason: "error" }, user("MESSAGE-B")]));
  assert.equal((last(r2) as { stopReason?: string }).stopReason, "stop", JSON.stringify(r2));
  const prompts = c.events("request", "session/prompt");
  assert.equal(prompts.length, 2);
  assert.match(promptText(prompts[1]!), /MESSAGE-A[^]*MESSAGE-B/, "agy's second prompt carries the message it never took, then the new one");
  assert.equal(c.events("request", "session/new").length, 1, "the same conversation");
});

test("agy giving up on an error (Google's 429 after its own retries, an executor error) ends the reply as an error, never as reply text, and nothing is retried", async () => {
  for (const [directive, code, before] of [["[fake-429]", "RESOURCE_EXHAUSTED (code 429)", ""], ["[fake-429-mid]", "RESOURCE_EXHAUSTED (code 429)", "Let me look at the repository first. "], ["[fake-executor-error INTERNAL]", "INTERNAL (code 500)", ""]] as const) {
    const c = chat();
    const b = c.open();
    const r = await run(b, req([user(`work ${directive}`)]));
    assert.ok(Array.isArray(r), directive);
    const end = last(r) as AgyEvent;
    assert.equal(end.type, "error", `${directive}: ${JSON.stringify(r)}`);
    assert.ok((end as { message: string }).message.includes(code), (end as { message: string }).message);
    assert.ok(!(end as { message: string }).message.includes("⚠"), "agy's banner mark is not part of the error");
    assert.equal(text(r), before, `${directive}: agy's error is never reply text`);
    assert.equal(c.events("request", "session/prompt").length, 1, `${directive}: one prompt, no retry`);
    // The next message carries on in the same conversation, with only itself.
    const again = await run(b, req([user(`work ${directive}`), { role: "assistant", content: before ? [{ type: "text", text: before }] : [], stopReason: "error" }, user("next")]));
    assert.match(text(again), /Answer to: next/);
    const prompts = c.events("request", "session/prompt");
    assert.equal(prompts.length, 2);
    assert.equal(promptText(prompts[1]!), "next");
  }
});

test("Stop sends agy one session/cancel", async () => {
  const c = chat();
  const b = c.open();
  const ac = new AbortController();
  const out: AgyEvent[] = [];
  for await (const ev of b.runTurn(req([user("long one [fake-slow 3000]")]), ac.signal)) {
    out.push(ev);
    if (ev.type === "text" && !ac.signal.aborted) {
      ac.abort();
      // The user's Stop reaches the chat both ways: pi's abort signal and the session's own stop.
      b.stopTurn();
    }
  }
  assert.equal((last(out) as { stopReason?: string }).stopReason, "aborted");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fakeAgyEvents(c.record).filter((e) => e.kind === "request" && e.method === "session/cancel").length, 1, "one cancel per Stop");
});

test("a model reply that quotes an error line like agy's stays a normal reply: more follows it, or it is the whole reply and the model used tokens", async () => {
  for (const [directive, line] of [
    [`[fake-chunk x {"text": "⚠ INTERNAL (code 500): quoted from the log."}]`, "⚠ INTERNAL (code 500): quoted from the log."],
    [`[fake-only-chunk x {"text": "⚠ RESOURCE_EXHAUSTED (code 429): the line the user asked about."}]`, "⚠ RESOURCE_EXHAUSTED (code 429): the line the user asked about."],
  ] as const) {
    const c = chat();
    const r = await run(c.open(), req([user(`explain ${directive}`)]));
    assert.equal((last(r) as { stopReason?: string }).stopReason, "stop", `${directive}: ${JSON.stringify(r)}`);
    assert.ok(text(r).includes(line), `${directive}: the line is the model's own text: ${text(r)}`);
  }
});

test("the model's level is set with one set_config_option when only the level changes", async () => {
  const c = chat();
  const b = c.open();
  const first = user("one");
  const r1 = await run(b, req([first]));
  assert.equal((last(r1) as { stopReason?: string }).stopReason, "stop");
  const before = c.events("request", "session/set_config_option").length;
  await run(b, req([first, { role: "assistant", content: [{ type: "text", text: text(r1) }] }, user("two")], { effort: "high" }));
  const sets = c.events("request", "session/set_config_option").slice(before).map((e) => (e.params as { configId: string }).configId);
  assert.deepEqual(sets, ["thought_level"], "only the level, once");
});

test("agy giving up after a tool call in the same turn (a later step) still ends the reply as an error", async () => {
  const c = chat();
  const b = c.open();
  const first = user(`work [fake-tool sova_echo {"text":"x"}] [fake-429-mid]`);
  const r1 = await run(b, req([first]));
  const call = (r1 as AgyEvent[]).find((e) => e.type === "toolCall") as Extract<AgyEvent, { type: "toolCall" }>;
  assert.ok(call, JSON.stringify(r1));
  assert.deepEqual(last(r1), { type: "done", stopReason: "toolUse" });
  const r2 = await run(b, req([first, { role: "assistant", content: [{ type: "text", text: text(r1) }, { type: "toolCall", id: call.id, name: call.name, arguments: call.arguments }] }, { role: "toolResult", toolCallId: call.id, content: [{ type: "text", text: "echoed" }] }]));
  const end = last(r2) as AgyEvent;
  assert.equal(end.type, "error", JSON.stringify(r2));
  assert.match((end as { message: string }).message, /RESOURCE_EXHAUSTED \(code 429\)/);
  assert.equal(text(r2), "", "the banner is never reply text");
  assert.equal(c.events("request", "session/prompt").length, 1, "one prompt, no retry");
});

test("agy's give-up banner is never reply text when it comes again: re-sent at the next prompt, twice in a turn, or replayed late after a load", async () => {
  const errorEnd = (r: AgyEvent[] | AgyRefusal, what: string) => {
    assert.ok(Array.isArray(r), what);
    assert.equal((last(r) as AgyEvent).type, "error", `${what}: ${JSON.stringify(r)}`);
    assert.ok(!text(r).includes("⚠"), `${what}: no banner as text: ${JSON.stringify(text(r))}`);
  };
  // The last give-up's banner again at the next prompt (the copy's try 2), in the same agy process.
  process.env.FAKE_AGY_REPEAT_GIVEUP = "1";
  for (const next of ["again [fake-429]", "and now a normal answer"]) {
    const c = chat();
    const b = c.open();
    const first = user("try one [fake-429]");
    errorEnd(await run(b, req([first])), "the first give-up");
    const r2 = await run(b, req([first, { role: "assistant", content: [], stopReason: "error" }, user(next)]));
    if (next.includes("[fake-429]")) errorEnd(r2, "a second give-up");
    else {
      assert.equal((last(r2) as { stopReason?: string }).stopReason, "stop", JSON.stringify(r2));
      assert.ok(!text(r2).includes("⚠"), `the old banner is not part of the new reply: ${JSON.stringify(text(r2))}`);
      assert.match(text(r2), /Answer to: and now a normal answer/);
    }
    assert.equal(c.events("start").length, 1, "the same agy process");
  }
  delete process.env.FAKE_AGY_REPEAT_GIVEUP;
  // The banner twice in one turn.
  errorEnd(await run(chat().open(), req([user("x [fake-429-twice]")])), "twice in a turn");
  // A loaded conversation whose history (with the old banner) arrives late, inside the next turn.
  process.env.FAKE_AGY_LOAD_REPLAY = "late";
  const c = chat();
  const first = user("try one [fake-429]");
  errorEnd(await run(c.open(), req([first])), "before the reload");
  await Promise.all(bridges.splice(0).map((b) => b.dispose()));
  errorEnd(await run(c.open(), req([first, { role: "assistant", content: [], stopReason: "error" }, user("try two [fake-429]")])), "after a late replay");
});

test("a loaded conversation's history replayed late, inside the next turn, never becomes part of the new reply", async () => {
  process.env.FAKE_AGY_LOAD_REPLAY = "late";
  const c = chat();
  const first = user("remember KIWI-9");
  const r1 = await run(c.open(), req([first]));
  const old = text(r1);
  assert.match(old, /Answer to: remember KIWI-9/);
  await Promise.all(bridges.splice(0).map((b) => b.dispose()));
  const r2 = await run(c.open(), req([first, { role: "assistant", content: [{ type: "text", text: old }] }, user("and now?")]));
  assert.equal((last(r2) as { stopReason?: string }).stopReason, "stop", JSON.stringify(r2));
  assert.ok(!text(r2).includes("KIWI-9"), `the earlier answer is not replayed into the new reply: ${JSON.stringify(text(r2))}`);
  assert.match(text(r2), /Answer to: and now\?/);
  assert.equal(c.events("request", "session/load").length, 1);
});

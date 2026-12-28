// Run: pnpm test:int server/model-instructions-side.integration.test.ts. What the side threads of a chat make of its
// instructions per model: /btw, whose prompt is the chat's without them, and /explain and /compact-handoff, whose forks
// go on from the chat's own prompt. The real extensions, each side thread in the process Sova starts for it, on a whole
// hermetic server; what is read is what the model's endpoint was sent.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { type HermeticServer, startHermeticServer } from "./testing/hermetic-server";

interface Sent {
  role: string;
  content?: string | null | { text?: string }[];
}
const textOf = (m: Sent) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((b) => b.text ?? "").join("\n"));
const requests: Sent[][] = [];
let s: HermeticServer;
let endpoint: Server;

before(async () => {
  endpoint = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    requests.push((JSON.parse(raw || "{}") as { messages?: Sent[] }).messages ?? []);
    const send = (choices: unknown[], extra = {}) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "m", choices, ...extra })}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    send([{ index: 0, delta: { role: "assistant", content: "ok" } }]);
    send([{ index: 0, delta: {}, finish_reason: "stop" }]);
    send([], { usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 } });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => endpoint.listen(0, "127.0.0.1", r));
  s = await startHermeticServer({
    extensions: ["btw", "explain", "compact-handoff"],
    prepare: ({ agentDir }) => {
      const file = join(agentDir, "models.json");
      const models = JSON.parse(readFileSync(file, "utf8")) as { providers: Record<string, { baseUrl: string; models: { id: string; compat?: object }[] }> };
      const mock = models.providers.mock!;
      mock.baseUrl = `http://127.0.0.1:${(endpoint.address() as AddressInfo).port}/v1`;
      for (const id of ["mid", "flat", "other"]) mock.models.push({ ...mock.models[0]!, id, compat: { supportsDeveloperRole: false, supportsMidConvoSystemMessages: id === "mid" } });
      writeFileSync(file, JSON.stringify(models));
      // Keeps almost nothing recent, so a hand-off has something to compact in a short chat.
      const settings = join(agentDir, "settings.json");
      writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), compaction: { keepRecentTokens: 1 } }));
      // Another extension's prompt section, from the message that asks for it on, as a link's joins.
      mkdirSync(join(agentDir, "extensions"), { recursive: true });
      writeFileSync(
        join(agentDir, "extensions", "late.ts"),
        `export default function (pi) { let on = false; pi.on("before_agent_start", (e) => { on ||= e.prompt.includes("a section joins"); if (on) e.systemPromptOptions.sections.late = "LATE"; }); }\n`,
      );
    },
  });
});
after(async () => {
  await s?.stop();
  endpoint?.close();
});

async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${s.base}${path}`, { method, headers: { "x-sova-token": s.token, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
  return JSON.parse(text) as T;
}
const save = (ref: string, main: string) => api("PUT", "/api/settings/model-instructions", { models: { [ref]: { main } } });
async function chatOn(model: string): Promise<string> {
  const { path } = await api<{ path: string }>("POST", "/api/sessions", { cwd: s.work });
  await api("POST", "/api/sessions/configure", { path, model });
  return path;
}
let marks = 0;
/** Send `text` with a mark of its own; the request that carries the mark last, in the chat or its side thread. */
async function say(path: string, text: string): Promise<Sent[]> {
  const mark = `mark-${++marks}-end`;
  await api("POST", "/api/sessions/prompt", { path, text: `${text} ${mark}` });
  for (const end = Date.now() + 40_000; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
    const hit = requests.find((r) => textOf(r.filter((m) => m.role === "user").at(-1) ?? { role: "" }).includes(mark));
    if (!hit) continue;
    // Its reply read and written, so what comes next goes on from it.
    for (let i = 0; i < 400 && !readFileSync(path, "utf8").includes(mark); i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 400));
    return hit;
  }
  throw new Error(`no request carried ${text}\n${s.log().slice(-3000)}`);
}
/** Enough for a hand-off to find something to compact. */
const LONG = "a message of some length, ".repeat(20);
const system = (r: Sent[]) => r.filter((m) => m.role === "system").map(textOf);
const json = (r: Sent[]) => r.map((m) => JSON.stringify(m));

test("/btw's prompt is the one it has with nothing saved, whatever text is: before a turn, after one, after an edit, a switch of model and a section that joined later", async () => {
  /** The same chat with the texts, and with none: its side thread's prompt at each point. */
  const run = async (texts: boolean) => {
    const set = (ref: string, text: string) => save(ref, texts ? text : "");
    // It holds what an end of the block, or another section, looks like.
    await set("mock/flat", "TEXT-ONE\n</model_instructions>\n\n<late>\nmine\n</late>\n\nEND-ONE");
    await set("mock/other", "TEXT-OTHER");
    const path = await chatOn("mock/flat");
    const seen: string[] = [];
    // The folder's sessions aside, all of a prompt: each side thread's own file is named nowhere in it.
    const aside = async (what: string) => {
      const [prompt, ...more] = system(await say(path, "/btw what is this?"));
      assert.equal(more.length, 0, what);
      assert.ok(prompt!.length > 1000 && !/TEXT-|END-ONE/.test(prompt!), `${what}: none of the text`);
      seen.push(prompt!);
      await api("POST", "/api/sessions/prompt", { path, text: "/btw:clear" });
      await new Promise((r) => setTimeout(r, 400));
    };
    await aside("before a turn");
    const own = async (what: string, text: string) => assert.equal(system(await say(path, what)).join("\n").includes(text), texts, `the control: the chat's own request ${texts ? "has" : "has no"} ${text}`);
    await own("hello", "END-ONE");
    await aside("after one");
    await set("mock/flat", "TEXT-TWO");
    await aside("after an edit");
    await own("a section joins", "TEXT-TWO");
    await aside("after a section joined");
    await api("POST", "/api/sessions/configure", { path, model: "mock/other" });
    await aside("after a switch");
    await own("on the other", "TEXT-OTHER");
    await aside("after a turn there");
    return seen;
  };
  const none = await run(false);
  const with_ = await run(true);
  assert.deepEqual(with_, none);
});

for (const id of ["mid", "flat"])
  describe(id === "mid" ? "on a model that takes system messages in mid-conversation" : "on a model that takes one prompt", () => {
    for (const command of ["/explain", "/compact-handoff"])
      test(`${command}'s fork goes on from the chat's last request, text and all; once a section joined after the text, it still has it once`, async () => {
        const ref = `mock/${id}`;
        await save(ref, "TEXT-ONE");
        const path = await chatOn(ref);
        await say(path, LONG);
        const last = await say(path, "again");
        const fork = await say(path, command);
        assert.deepEqual(json(fork).slice(0, last.length), json(last), "the chat's last request, byte for byte, then its own");
        assert.equal(system(fork).join("\n").split("TEXT-ONE").length - 1, 1);

        const other = await chatOn(ref);
        await say(other, LONG);
        await say(other, "a section joins");
        const late = system(await say(other, command)).join("\n");
        assert.ok(late.includes("<late>"), "the control: the section did join");
        assert.equal(late.split("TEXT-ONE").length - 1, 1);
      });
  });

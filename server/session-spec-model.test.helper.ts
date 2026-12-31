// A scripted stand-in model for the Spec tab's full run (session-spec-run-browser.integration.test.ts): OpenAI-compatible,
// loopback only, invented replies, no real model. A message holding `[[run <name>]]`, typed to a chat or written in a
// worker's brief, plays that script: one step per model request, counted from that message, so a chat and its workers each
// follow their own. A request with no script left, or none named, ends its turn with a short text.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export type Step =
  | { call: string; args: Record<string, unknown> } // one tool call; the chat runs it and asks again
  | { say: string } // ends the turn
  | { hold: string; then: Step }; // answers only once `go(hold)` was called: a turn seen while it runs. Scripted anew meanwhile, it plays the new one
type Message = { role: string; content?: unknown };
export interface ScriptedModel { port: number; close(): Promise<void> }
/** In a step's arguments: the version the last `spec_review` begin answered, which only the one who asked has. */
export const VERSION = "$VERSION";
/** What the driver tells a running model, over its own port: POST /script {name, steps}, POST /go {hold}, GET /state?has=<text>. */
export class ModelControl {
  constructor(readonly base: string) {}
  private async ask(path: string, body?: unknown) {
    // A connection of its own each time: a kept one may be closed by the server just as it is used again.
    const r = await fetch(`${this.base}${path}`, { headers: { connection: "close" }, ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
    if (!r.ok) throw new Error(`the scripted model answered ${r.status} to ${path}`);
    return await r.json() as { asked: number; missing: string[]; has: number };
  }
  script(name: string, steps: Step[]) { return this.ask("/script", { name, steps }); }
  go(hold: string) { return this.ask("/go", { hold }); }
  /** missing: tools a script called that the asking chat doesn't have. has: the requests whose messages held `text`. */
  state(text = "") { return this.ask(`/state?has=${encodeURIComponent(text)}`); }
}

const RUN = /\[\[run ([\w-]+)\]\]/g;
const textOf = (m: Message) => typeof m.content === "string" ? m.content
  : Array.isArray(m.content) ? m.content.map((p: { text?: string }) => p?.text ?? "").join("\n") : "";

export async function scriptedModel(port = 0): Promise<ScriptedModel> {
  const scripts = new Map<string, Step[]>(), released = new Set<string>(), waiting = new Map<string, (() => void)[]>();
  const missing: string[] = [], sent: string[] = [];
  let n = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const url = new URL(req.url ?? "/", "http://model");
    if (!url.pathname.startsWith("/v1/")) {
      const told = body ? JSON.parse(body) as { name: string; steps: Step[]; hold: string } : undefined;
      if (url.pathname === "/script" && told) scripts.set(told.name, told.steps);
      else if (url.pathname === "/go" && told) { released.add(told.hold); for (const r of waiting.get(told.hold) ?? []) r(); waiting.delete(told.hold); }
      else if (url.pathname !== "/state") { res.writeHead(404); return void res.end("{}"); }
      const has = url.searchParams.get("has");
      return void res.end(JSON.stringify({ asked: sent.length, missing, has: has ? sent.filter((t) => t.includes(has)).length : 0 }));
    }
    const ask = (() => { try { return JSON.parse(body) as { messages?: Message[]; tools?: { function?: { name?: string } }[] }; } catch { return {}; } })();
    const messages = ask.messages ?? [], tools = (ask.tools ?? []).flatMap((t) => t.function?.name ?? []);
    sent.push(messages.map(textOf).join("\n"));
    const at = messages.reduce((found, m, i) => (m.role === "user" && textOf(m).search(RUN) >= 0 ? i : found), -1);
    const name = at < 0 ? undefined : [...textOf(messages[at]!).matchAll(RUN)].at(-1)![1]!;
    const past = messages.slice(at + 1);
    // Another message after the script ended starts nothing over.
    const written = () => (name && tools.length ? scripts.get(name)?.[past.filter((m) => m.role === "assistant").length] : undefined);
    let step = written(), now = step;
    while (now && "hold" in now) {
      const { hold } = now;
      if (!released.has(hold)) await new Promise<void>((r) => waiting.set(hold, [...(waiting.get(hold) ?? []), r]));
      // The script may have been written anew while it was held: what it says now is played.
      const again = written();
      if (again === step) now = now.then;
      else step = now = again;
    }
    const id = `c${++n}`;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const chunk = (choices: unknown[], extra = {}) => res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 1, model: "m1", choices, ...extra })}\n\n`);
    const call = now && "call" in now ? now : undefined;
    const args = call && JSON.stringify(call.args).replaceAll(VERSION, () => past.map((m) => /report with version ([\w-]+)/.exec(textOf(m))?.[1]).filter(Boolean).at(-1) ?? VERSION);
    if (call && !tools.includes(call.call)) missing.push(`${name}: ${call.call}`);
    if (call && tools.includes(call.call)) {
      chunk([{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `call_${id}`, type: "function", function: { name: call.call, arguments: args } }] } }]);
      chunk([{ index: 0, delta: {}, finish_reason: "tool_calls" }]);
    } else {
      chunk([{ index: 0, delta: { role: "assistant", content: call ? `There is no tool ${call.call} here.` : now && "say" in now ? now.say : "Noted." } }]);
      chunk([{ index: 0, delta: {}, finish_reason: "stop" }]);
    }
    chunk([], { usage: { prompt_tokens: 900, completion_tokens: 20, total_tokens: 920 } });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

/** models.json for an agent dir: this stand-in as the only provider. */
export const modelsJson = (port: number) => JSON.stringify({ providers: { mock: { baseUrl: `http://127.0.0.1:${port}/v1`, api: "openai-completions", apiKey: "mock", models: [{ id: "m1", contextWindow: 100000, maxTokens: 4000 }] } } }, null, 2);

// A whole Sova with one extension that refuses edits, for server/edit-ask.integration.test.ts and by hand: its program,
// installed as a person installs it, and chats that make edits on a stand-in model.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { authCookieName } from "./auth";
import { startHermeticServer, type HermeticServer, type HermeticServerOptions } from "./testing/hermetic-server";
import type { SessionEdits } from "../shared/edit-asks";

/** The program: it covers `guarded/**`, and answers by the file's name. What it was asked goes to asked.jsonl. */
const PROGRAM = `import { createServer } from "node:http";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const data = process.env.SOVA_EXTENSION_DATA_DIR;
createServer((req, res) => {
  const say = (v, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.url === "/api/health") return say({ ok: true });
    if (!req.url.startsWith("/api/asks/edit")) return say({}, 404);
    if (req.method === "GET") return say({ paths: ["guarded/**"] });
    const q = JSON.parse(body);
    appendFileSync(join(data, "asked.jsonl"), JSON.stringify({ ...q, headers: Object.keys(req.headers).filter((h) => /sova|cookie|authorization/.test(h)), asker: req.headers["x-sova-asker"] }) + "\\n");
    if (q.path.includes("slow")) return;
    if (q.path.includes("open")) return say({ allow: true });
    say({ refuse: "This file is agreed. Ask the user before changing it." });
  });
}).listen(Number(process.env.PORT), "127.0.0.1");
`;
export const GUARD = "guard";

export interface Chat { id: string; path: string }
export interface World {
  s: HermeticServer;
  project: string;
  asked(): Record<string, unknown>[];
  api(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Response>;
  page(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Response>;
  until<T>(what: string, get: () => Promise<T | undefined | false> | T | undefined | false, ms?: number): Promise<T>;
  /** A new chat in the project, on `provider/model` (default the stand-in pi model). */
  chat(model?: string): Promise<Chat>;
  say(c: Chat, text: string): Promise<void>;
  marks(c: Chat): Promise<SessionEdits>;
  read(file: string): string | null;
  /** The extension's own key. */
  key(): string;
}
export const edit = (path: string, from = "one", to = "two"): string => `[[call:edit ${JSON.stringify({ path, edits: [{ oldText: from, newText: to }] })}]]`;
export const write = (path: string, content: string): string => `[[call:write ${JSON.stringify({ path, content })}]]`;
/** The stand-in Claude, and Antigravity, ends its arguments at the first `}]`: the edit tool's older form, one replacement, holds none. */
export const claudeEdit = (path: string): string => `[fake-tool edit ${JSON.stringify({ path, oldText: "one", newText: "two" })}]`;
/** A prompt inside a call's JSON arguments: its brackets escaped, so they end nothing. */
export const callWith = (tool: string, args: unknown): string => `[[call:${tool} ${JSON.stringify(args).replaceAll("[[", "\\u005b\\u005b").replaceAll("]]", "\\u005d\\u005d")}]]`;

/** The roles of a chat's saved messages, in order. */
const roles = (c: Chat): string[] =>
  existsSync(c.path) ? readFileSync(c.path, "utf8").split("\n").flatMap((l) => (l.includes('"message"') ? [(JSON.parse(l) as { message?: { role?: string } }).message?.role ?? ""] : [])).filter((r) => r && r !== "system") : [];

export async function startWorld(o: HermeticServerOptions = {}): Promise<World> {
  const s = await startHermeticServer({ extensions: ["subagents", "sandbox", "claude-code"], ...o });
  const cookie = `${authCookieName(s.agentDir)}=${s.token}`;
  const send = (h: Record<string, string>) => (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${s.base}${path}`, { method, headers: { ...h, "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const api = send({ "x-sova-token": s.token });
  const page = send({ cookie });
  const until: World["until"] = async (what, get, ms = 90_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const got = await get();
      if (got !== undefined && got !== false) return got;
      if (Date.now() > end) throw new Error(`timed out: ${what}\n${s.log().split("\n").slice(-25).join("\n")}`);
      await new Promise((r) => setTimeout(r, 60));
    }
  };
  const project = join(s.work, "project");
  mkdirSync(join(project, "guarded"), { recursive: true });
  for (const f of ["a", "b", "c", "d", "claude", "worker", "boxed", "member", "slow", "open", "off", "modes", "modes-helper"]) writeFileSync(join(project, "guarded", `${f}.txt`), "one\n");
  writeFileSync(join(project, "free.txt"), "one\n");
  execFileSync("git", ["init", "-q", project]);
  // A mode of the project's and one of the person's own (§chat.mode-menu/project-modes, /personal-modes).
  for (const dir of [join(project, ".sova", "minor-modes", "house"), join(s.agentDir, "sova", "minor-modes", "mine")]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "MODE.md"), "---\ndescription: Words only.\n---\nBe kind.\n");
  }
  const folder = join(s.scratch, "guard");
  mkdirSync(folder);
  writeFileSync(join(folder, "server.mjs"), PROGRAM);
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: GUARD, title: "Guard", needsContract: "1.32", backend: { run: ["node", "server.mjs"] }, asks: ["edit"] }));
  const seen = (await (await page("POST", "/api/extensions/inspect", { folder })).json()) as { ok: boolean; review: { version: string; asks: { moments?: string[] } } };
  assert.deepEqual(seen.review?.asks.moments, ["edit"], JSON.stringify(seen));
  const installed = await page("POST", "/api/extensions/install", { folder, version: seen.review.version });
  assert.equal(installed.status, 200, await installed.text());
  await until("its program answers", async () => ((await (await api("GET", "/api/extensions/installed")).json()) as { rows: { state: string }[] }).rows[0]?.state === "running");
  /** Not idle while the server is away: a chat outlives its restart. */
  const idle = (c: Chat): Promise<boolean> =>
    api("GET", `/api/sessions/summary?id=${encodeURIComponent(c.id)}`).then(async (r) => ((await r.json()) as { busy?: boolean }).busy === false).catch(() => false);
  const w: World = {
    s, project, api, page, until,
    asked: () => {
      const f = join(s.agentDir, "sova", "extension-data", GUARD, "asked.jsonl");
      return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>) : [];
    },
    async chat(model) {
      const r = await api("POST", "/api/sessions", { cwd: project });
      const c = (await r.json()) as Chat;
      assert.ok(c.path, JSON.stringify(c));
      // Before it is first opened, as its file says; dated back, or Sova takes the writer for another program.
      if (model) {
        appendFileSync(c.path, `${JSON.stringify({ type: "model_change", id: "m0000001", parentId: null, timestamp: new Date().toISOString(), provider: model.split("/")[0], modelId: model.slice(model.indexOf("/") + 1) })}\n`);
        utimesSync(c.path, Date.now() / 1000 - 600, Date.now() / 1000 - 600);
      }
      return c;
    },
    /** One message whose reply makes one tool call: over once its result and the closing reply are saved. */
    async say(c, text) {
      const results = () => roles(c).filter((r) => r === "toolResult").length;
      const before = results();
      const r = await api("POST", "/api/sessions/prompt", { path: c.path, text });
      assert.ok(r.ok, `${r.status} ${await r.text()}`);
      await until(`"${text.slice(0, 60)}" answered`, async () => results() > before && roles(c).at(-1) === "assistant" && (await idle(c)));
    },
    marks: async (c) => (await (await page("GET", `/api/session-edits?path=${encodeURIComponent(c.path)}`)).json()) as SessionEdits,
    key: () => readFileSync(join(s.agentDir, "sova", "extension-keys", readdirSync(join(s.agentDir, "sova", "extension-keys")).find((f) => f.startsWith(GUARD))!), "utf8").trim(),
    read: (f) => (existsSync(join(project, f)) ? readFileSync(join(project, f), "utf8") : null),
  };
  return w;
}

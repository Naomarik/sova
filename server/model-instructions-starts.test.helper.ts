// What the two tables of who gets the instructions per model share (model-instructions-starts and -forks
// .integration.test.ts): a whole hermetic server with a text saved for each side, the model's endpoint that records what
// it is sent, every kind of chat by its own start, and the way to say something in one and read its prompt.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before } from "node:test";
import { promisify } from "node:util";
import { WebSocket } from "ws";
import { processFacts } from "../pi-config/extensions/process-facts/process-facts.ts";
import { type HermeticServer, STAND_IN_MODEL, startHermeticServer } from "./testing/hermetic-server";

export const MAIN = "TEXT-FOR-MAIN-CHATS";
export const SUB = "TEXT-FOR-SUBAGENTS";
const ROOT = resolve(import.meta.dirname, "..");

export let s: HermeticServer;
let endpoint: Server;
/** What every stand-in `claude` was sent. */
let claudeRecord = "";
let cookie: string;
export let api: (path: string, init?: RequestInit) => Promise<Response>;
/** Every request the model's endpoint got: its system text, and its user and tool text. */
export const requests: { system: string; said: string }[] = [];
export const count = (text: string, what: string) => text.split(what).length - 1;

/** The model: "ok" to anything, or the tool call its newest user message asks for (`[[call:<tool> <json>]]`), once. */
function modelEndpoint(): Server {
  let n = 0;
  return createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const messages = (raw ? (JSON.parse(raw) as { messages?: { role: string; content?: unknown }[] }).messages : undefined) ?? [];
    const textOf = (m: { content?: unknown }) => (typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((b: { text?: string }) => b.text ?? "").join("\n") : "");
    const system = messages.filter((m) => m.role === "system" || m.role === "developer");
    requests.push({ system: system.map(textOf).join("\n\n"), said: messages.filter((m) => !system.includes(m)).map(textOf).join("\n") });
    const asks = messages.map((m) => m.role === "user" && textOf(m).includes("[[call:")).lastIndexOf(true);
    const call = asks >= 0 && !messages.slice(asks).some((m) => m.role === "tool") ? /\[\[call:(\w+) (.*?)\]\]/s.exec(textOf(messages[asks]!)) : null;
    const id = `c${++n}`;
    const send = (choices: unknown[], extra = {}) => res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 1, model: "m1", choices, ...extra })}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    send([{ index: 0, delta: call ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name: call[1], arguments: call[2] } }] } : { role: "assistant", content: "ok" } }]);
    send([{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }]);
    send([], { usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 } });
    res.end("data: [DONE]\n\n");
  });
}

export const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export async function ok<T = Record<string, unknown>>(res: Promise<Response>, what: string): Promise<T> {
  const r = await res;
  const text = await r.text();
  if (!r.ok) throw new Error(`${what}: ${r.status} ${text}`);
  return JSON.parse(text) as T;
}
export const post = <T = { path: string }>(path: string, body: unknown = {}) => ok<T>(api(path, json("POST", body)), `POST ${path}`);
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", ...a], { cwd, stdio: "pipe" }).toString().trim();

let projects = 0;
/** A Git project of its own, registered. */
async function project(): Promise<{ id: string; root: string }> {
  const root = join(s.scratch, `project-${++projects}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "README.md"), "hi\n");
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return { id: (await post<{ project: { id: string } }>("/api/projects", { name: `Project ${projects}`, root })).project.id, root };
}
/** An organization with an owner and one more person, and a project of its own. */
async function org(): Promise<{ orgId: string; projectId: string; personId: string }> {
  const n = ++projects;
  const root = join(s.scratch, `org-project-${n}`);
  mkdirSync(root, { recursive: true });
  const { id: orgId } = await post<{ id: string }>("/api/orgs", { name: `Org ${n}`, dir: join(s.scratch, `org-${n}`) });
  await post(`/api/orgs/${orgId}/projects`, { name: "Portal", root });
  await post(`/api/orgs/${orgId}/people`, { name: "Dana", role: "Staff", decides: ["Billing"] });
  const page = await ok<{ projectList: { id: string }[]; roster: { id: string; name: string }[] }>(api(`/api/orgs/${orgId}`), "the org");
  const personId = page.roster.find((p) => p.name === "Dana")!.id;
  await ok(api(`/api/orgs/${orgId}/owner`, json("PUT", { personId })), "its owner");
  return { orgId, projectId: page.projectList[0]!.id, personId };
}

/** Type `text` in the chat's own composer, as its page does, the page open until `seen` answers. Its own time limit:
    a test the runner times out has its child processes killed, the server among them. */
export async function type<T>(path: string, text: string, what: string, seen: () => T | undefined): Promise<T> {
  const ws = new WebSocket(`${s.base.replace(/^http/, "ws")}/ws/chat?path=${encodeURIComponent(path)}&wire=2&force=1`, { headers: { cookie } });
  const got: string[] = [];
  let failed: string | undefined;
  ws.on("error", (e) => (failed ??= String(e)));
  ws.on("close", (code, why) => (failed ??= `the socket closed: ${code} ${why}`));
  ws.on("message", (d) => {
    const m = JSON.parse(String(d)) as { type: string; message?: string };
    got.push(String(d).slice(0, 200));
    if (m.type === "error") failed ??= m.message ?? "refused";
    if (m.type === "hello") ws.send(JSON.stringify({ type: "prompt", text }));
  });
  try {
    for (const end = Date.now() + 40_000; Date.now() < end && failed === undefined; await new Promise((r) => setTimeout(r, 25))) {
      const hit = seen();
      if (hit !== undefined) return hit;
    }
    throw new Error(`${what}: ${failed ?? "no request carried its message"}\nthe page got: ${got.slice(-15).join("\n")}\n${s.log().slice(-3000)}`);
  } finally {
    ws.close();
  }
}

let marks = 0;
/** Say something in the chat of `path`; the system text of the request that carries it, sent from a process of the
    chat's own. `what` names its kind: Sova archives a reviewer's chat no review is waiting on, once, 30 s after it
    starts (merge-queue/reviewer.ts), and an archived chat opens in no process, so that one is opened again as the user
    would, by Unarchive. */
export async function promptOf(path: string, what: string): Promise<string> {
  const say = () => {
    const mark = `mark-${++marks}-end`;
    return type(path, mark, what, () => requests.find((r) => r.said.includes(mark))?.system);
  };
  const system = await say().catch(async (err: unknown) => {
    if (!mayClose(what) || !/"reason":"archived"/.test(String(err))) throw err;
    await post("/api/sessions/archive", { path, archived: false });
    return say();
  });
  assert.ok(mayClose(what) || hasProcess(await chatProcesses(), path), `${what}: it runs in a process of its own`);
  return system;
}
/** A chat of this kind may have been archived, its process closed, at any time (promptOf). */
const mayClose = (what: string) => what.includes("a merge reviewer");
/** The chat processes that run now on this server's agent dir: the chat's id by pid, read from the processes themselves.
    The server's own is among them, so none is never an answer that came of not being able to look. */
async function chatProcesses(): Promise<Map<number, string>> {
  const envs = await processFacts().environmentsAsync();
  assert.equal(envs?.get(s.pid)?.PI_CODING_AGENT_DIR, s.agentDir, "the control: the running processes can be read");
  return new Map([...envs!].flatMap(([pid, e]) => (e.PI_CODING_AGENT_DIR === s.agentDir && e.SOVA_CHAT_ID ? [[pid, e.SOVA_CHAT_ID] as const] : [])));
}
const hasProcess = (running: Map<number, string>, path: string) => [...running.values()].some((id) => path.endsWith(`_${id}.jsonl`));
/** Every chat process stopped, the server left up, each of `used` (its path by its kind) shown to have had one: each
    chat's next message opens it from its file, in a new process. Shown by the processes themselves, never by what
    stop-chats says or the records it reads: it is written for a Sova that is stopped, and where a systemd user manager
    answers, its pass for systemd drops these chats' records first; the running server then writes each back when its
    chat says it exits, and removes it at its next look. */
export async function stopChats(used: Iterable<readonly [string, string]>): Promise<void> {
  const ran = await chatProcesses();
  for (const [what, path] of used) assert.ok(mayClose(what) || hasProcess(ran, path), `${what}: it had a process to stop`);
  await promisify(execFile)("bun", [join(ROOT, "scripts", "stop-chats.ts"), "--agent-dir", s.agentDir], { env: { ...process.env, PI_CODING_AGENT_DIR: s.agentDir } });
  assert.deepEqual([...(await chatProcesses())], [], "every chat process was stopped");
}
/** The table's server, up before the file's tests and gone after them. Called once, at the top of the file. */
export function serveTable(): void {
  before(async () => {
    claudeRecord = join(mkdtempSync(join(tmpdir(), "sova-mi-claude-")), "record.jsonl");
    endpoint = modelEndpoint();
    await new Promise<void>((r) => endpoint.listen(0, "127.0.0.1", r));
    const port = (endpoint.address() as AddressInfo).port;
    s = await startHermeticServer({
      extensions: ["subagents"],
      env: { FAKE_CLAUDE_RECORD: claudeRecord },
      prepare: ({ agentDir }) => {
        const file = join(agentDir, "models.json");
        const models = JSON.parse(readFileSync(file, "utf8")) as { providers: Record<string, { baseUrl: string }> };
        models.providers.mock!.baseUrl = `http://127.0.0.1:${port}/v1`;
        writeFileSync(file, JSON.stringify(models));
        // A verb playbook of the user's own: no standing chat, no record of its run but the build's kind.
        mkdirSync(join(agentDir, "sova", "playbooks", "own-verbs"), { recursive: true });
        writeFileSync(join(agentDir, "sova", "playbooks", "own-verbs", "PLAYBOOK.md"), "---\ntitle: Own verbs\nproposes: definition\ndescription: Writes the definition.\n---\nDo it.\n");
        // And one the user starts from the Playbooks dialog.
        mkdirSync(join(agentDir, "sova", "playbooks", "own-run"), { recursive: true });
        writeFileSync(join(agentDir, "sova", "playbooks", "own-run", "PLAYBOOK.md"), "---\ntitle: Own run\ndescription: Does a thing.\n---\nDo the thing.\n");
        writeFileSync(join(agentDir, "sova", "playbooks", "own-run", "playbook.json"), JSON.stringify({ version: 1, run: { where: "new-chat" }, steps: [{ id: "do", label: "Do" }] }));
      },
    });
    const { AUTH_COOKIE } = await (async () => {
      process.env.PI_CODING_AGENT_DIR = s.agentDir; // the cookie's name is the agent dir's
      return import("./auth");
    })();
    cookie = `${AUTH_COOKIE}=${s.token}`;
    api = (path, init = {}) => fetch(`${s.base}${path}`, { ...init, headers: { cookie, "content-type": "application/json" } });
    await ok(api("/api/settings/model-instructions", json("PUT", {
      models: {
        [STAND_IN_MODEL]: { main: MAIN, subagents: SUB },
        // The two a team's coordinator and monitor run on.
        "claude-code-cli/claude-opus-5-6": { subagents: "TEXT-FOR-OPUS-WORKERS" },
        "claude-code-cli/claude-haiku-5-5": { subagents: "TEXT-FOR-HAIKU-WORKERS" },
      },
    })), "saving the texts");
  });
  after(async () => {
    await s?.stop();
    endpoint?.close();
    if (claudeRecord) rmSync(dirname(claudeRecord), { recursive: true, force: true });
  });
}

/** A chat on one of Sova's profiles, as the merge queue and a release start theirs. */
const onProfile = async (profile: string) => {
  const { createChat } = await import("./merge-queue/thread");
  const start = () => createChat(api, s.work, profile, "Begin.", "A chat of Sova's", { model: STAND_IN_MODEL });
  let out = await start();
  // Sova's one sweep of reviewers' chats no review waits on (promptOf) may fall on one just made, still empty: it is deleted.
  if (!out.ok && /Session file not found/.test(out.error)) out = await start();
  assert.ok(out.ok, JSON.stringify(out));
  return out as { path: string };
};
const verbs = (body: object = {}) => async () => post(`/api/projects/${(await project()).id}/verbs/onboard`, { model: STAND_IN_MODEL, ...body });

interface Started {
  path: string;
  worktree?: { path: string };
}
/** Start Fresh on a chat whose branch has a commit: a new, plain chat carries on in the folder the first one worked in. */
const carriedOn = (first: string, fresh: string, body: object) => async () => {
  const at = `/api/projects/${(await project()).id}`;
  const old = await post<Started>(`${at}/${first}`, { model: STAND_IN_MODEL });
  assert.ok(old.worktree, "it works in a folder of its own");
  git(old.worktree.path, "commit", "-q", "--allow-empty", "-m", "a proposal");
  for (const end = Date.now() + 20_000; ; await new Promise((r) => setTimeout(r, 100))) {
    const made = await post<Started>(`${at}/${fresh}`, { model: STAND_IN_MODEL, ...body }).catch((err: unknown) => {
      if (Date.now() > end || !/: 409 .*work/i.test(String(err))) throw err; // its first reply still runs
      return null;
    });
    if (!made) continue;
    assert.deepEqual([made.path === old.path, made.worktree?.path], [false, old.worktree.path], "a new chat in the same folder");
    return made;
  }
};

/** Sova's own, each by its start; `older`: also recognised with no mark in its file. */
export const OWN: Record<string, { start: () => Promise<{ path: string }>; older?: true }> = {
  "the Overseer": { start: () => ok<{ path: string }>(api("/api/overseer"), "the Overseer") },
  "a project overseer": { start: async () => post<{ path: string }>(`/api/projects/${(await project()).id}/overseer`) },
  "the Project Assistant": { start: async () => post<{ path: string }>(`/api/orgs/${(await org()).orgId}/owner/assistant/open`) },
  "a hand-off session": {
    start: async () => {
      const o = await org();
      const made = await post<{ path: string; sessionId: string }>("/api/baton", { orgId: o.orgId, projectId: o.projectId, to: o.personId, publicTitle: "Trial", goal: "a goal" });
      await post(`/api/baton/${made.sessionId}/take`); // the person has the word until the user takes it back
      return made;
    },
  },
  "the merge thread": { start: async () => onProfile((await import("./merge-queue/thread")).THREAD_PROFILE) },
  "a merge reviewer": { start: () => onProfile("merge-reviewer") },
  "a merge reviewer with a shell": { start: () => onProfile("merge-reviewer-shell") },
  "a merge reviewer that may fix": { start: () => onProfile("merge-reviewer-fix") },
  "a release's chat": { start: async () => onProfile((await import("../shared/fixed-names")).RELEASE_THREAD_PROFILE) },
  "the Setup chat": { start: async () => post(`/api/projects/${(await project()).id}/setup`, { model: STAND_IN_MODEL }), older: true },
  "the Setup chat by the id release-maker": { start: verbs({ playbook: "release-maker" }) },
  "the Setup chat by the id project-deploy": { start: verbs({ playbook: "project-deploy" }) },
  "a Project verbs run": { start: verbs(), older: true },
  "a verb playbook with no standing chat": { start: verbs({ playbook: "own-verbs" }), older: true },
  "the Setup chat after Start Fresh": { start: carriedOn("setup", "setup", { fresh: true }), older: true },
  "the Project verbs chat after Start Fresh": { start: carriedOn("verbs/onboard", "verbs/chat/fresh", {}), older: true },
  "the connection agent": { start: () => post("/api/sessions/connect"), older: true },
  "the public links setup chat": { start: () => post("/api/public-links/setup-chat", { option: "funnel", model: STAND_IN_MODEL }), older: true },
};
/** The user's: each has the text. */
export const USERS: Record<string, () => Promise<{ path: string }>> = {
  "a new chat": () => post("/api/sessions", { cwd: s.work }),
  "New Coding Session": async () => post(`/api/projects/${(await project()).id}/overseer/coding`, { model: STAND_IN_MODEL }),
  "a playbook the user starts": async () => {
    const card = await post<{ id: string; revision: number }>("/api/playbook-runs", { cwd: s.work, playbook: { source: "user", id: "own-run" } });
    const run = await post<{ started?: { chat: { path: string } } }>(`/api/playbook-runs/${card.id}/start`, { revision: card.revision });
    assert.ok(run.started, JSON.stringify(run));
    return run.started.chat;
  },
  "a chat the Overseer starts": async () => {
    const before = new Set(await sessionPaths());
    const { path } = await ok<{ path: string }>(api("/api/overseer"), "the Overseer");
    await type(path, `[[call:sova_create_session ${JSON.stringify({ cwd: s.work, prompt: "sent by the Overseer" })}]]`, "the Overseer's start", () => requests.find((r) => r.said.includes("sent by the Overseer") && !r.said.includes("[[call:")));
    const made = (await sessionPaths()).filter((p) => !before.has(p));
    assert.equal(made.length, 1, made.join("\n"));
    return { path: made[0]! };
  },
};
const sessionPaths = async () => (await ok<{ sessions?: { path: string }[] } | { path: string }[]>(api("/api/sessions"), "the list") as { path: string }[]).map((x) => x.path);

/** The prompt each Claude Code child was opened on, by what its first message holds (the stand-in `claude` records both). */
export function claudePrompt(said: string): string | undefined {
  const lines = existsSync(claudeRecord) ? readFileSync(claudeRecord, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { pid: number; initialize?: { systemPrompt?: string[] }; frame?: unknown }) : [];
  const child = lines.find((l) => l.frame && JSON.stringify(l.frame).includes(said))?.pid;
  return lines.find((l) => l.pid === child && l.initialize)?.initialize!.systemPrompt!.join("\n\n");
}

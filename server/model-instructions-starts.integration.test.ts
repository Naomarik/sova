// Run: pnpm test:int server/model-instructions-starts.integration.test.ts. Who gets the instructions per model, chat by
// chat: every kind of chat Sova starts for a job of its own, and every kind the user starts, made through the route or
// the function that makes it on a whole hermetic server (server/testing/hermetic-server.ts), each in a process of its
// own. What is read is the prompt the model's endpoint was sent, first in the chat's own process and again after every
// chat process was stopped, so the chat opened from its file alone. The starts whose functions need the server's own
// process (a schedule's, an automation's, the Transport agent's, a Lookbook's) are in model-instructions-starts.test.ts.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import { WebSocket } from "ws";
import { type HermeticServer, STAND_IN_MODEL, startHermeticServer } from "./testing/hermetic-server";

const MAIN = "TEXT-FOR-MAIN-CHATS";
const SUB = "TEXT-FOR-SUBAGENTS";
const ROOT = resolve(import.meta.dirname, "..");

let s: HermeticServer;
let endpoint: Server;
/** What every stand-in `claude` was sent. */
const claudeRecord = join(mkdtempSync(join(tmpdir(), "sova-mi-claude-")), "record.jsonl");
let cookie: string;
let api: (path: string, init?: RequestInit) => Promise<Response>;
/** Every request the model's endpoint got: its system text, and its user and tool text. */
const requests: { system: string; said: string }[] = [];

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

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
async function ok<T = Record<string, unknown>>(res: Promise<Response>, what: string): Promise<T> {
  const r = await res;
  const text = await r.text();
  if (!r.ok) throw new Error(`${what}: ${r.status} ${text}`);
  return JSON.parse(text) as T;
}
const post = <T = { path: string }>(path: string, body: unknown = {}) => ok<T>(api(path, json("POST", body)), `POST ${path}`);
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
async function type<T>(path: string, text: string, what: string, seen: () => T | undefined): Promise<T> {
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
/** Say something in the chat of `path`; the system text of the request that carries it. */
async function promptOf(path: string, what: string): Promise<string> {
  const mark = `mark-${++marks}-end`;
  return type(path, mark, what, () => requests.find((r) => r.said.includes(mark))?.system);
}
const stopChats = async () => (await promisify(execFile)("bun", [join(ROOT, "scripts", "stop-chats.ts"), "--agent-dir", s.agentDir], { env: { ...process.env, PI_CODING_AGENT_DIR: s.agentDir } })).stdout;
/** Every chat process stopped, the server left up: each chat's next message opens it from its file. Each of `kinds` is
    shown to have had one that stopped (stop-chats answers as well when it finds none); a reviewer's may be closed
    already, since Sova archives it (below). */
async function stopEach(kinds: readonly string[]): Promise<void> {
  const stdout = await stopChats();
  for (const kind of kinds) assert.ok(stdout.includes(`(${paths.get(kind)})`) || kind.startsWith("a merge reviewer"), `${kind}: its process was stopped`);
}

const count = (text: string, what: string) => text.split(what).length - 1;

before(async () => {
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
  rmSync(dirname(claudeRecord), { recursive: true, force: true });
});

/** A chat on one of Sova's profiles, as the merge queue and a release start theirs. */
const onProfile = async (profile: string) => {
  const { createChat } = await import("./merge-queue/thread");
  const start = () => createChat(api, s.work, profile, "Begin.", "A chat of Sova's", { model: STAND_IN_MODEL });
  let out = await start();
  // Sova's one sweep of reviewers' chats no review waits on (below) may fall on one just made, still empty: it is deleted.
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
const OWN: Record<string, { start: () => Promise<{ path: string }>; older?: true }> = {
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
const USERS: Record<string, () => Promise<{ path: string }>> = {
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

const paths = new Map<string, string>();

describe("a chat Sova starts for a job of its own has no Main chat text", () => {
  for (const [kind, { start }] of Object.entries(OWN))
    test(kind, async () => {
      const { path } = await start();
      assert.ok(path, `${kind}: started`);
      paths.set(kind, path);
      const system = await promptOf(path, kind);
      assert.ok(system.length > 200, "the control: a prompt was read");
      assert.equal(count(system, MAIN) + count(system, SUB), 0);
    });
});

describe("a chat the user starts has it once", () => {
  for (const [kind, start] of Object.entries(USERS))
    test(kind, async () => {
      const { path } = await start();
      paths.set(kind, path);
      const system = await promptOf(path, kind);
      assert.deepEqual([count(system, MAIN), count(system, SUB)], [1, 0]);
    });
});

describe("opened again from its file, in a new process", () => {
  before(async () => {
    await stopEach([...paths.keys()]);
  });
  for (const kind of [...Object.keys(OWN), ...Object.keys(USERS)])
    test(kind, async () => {
      const path = paths.get(kind)!;
      // Sova archives a reviewer's chat no review is waiting on, once, 30 s after it starts (merge-queue/reviewer.ts), and
      // an archived chat opens in no process: opened again as the user would, by Unarchive.
      const again = async (err: unknown) => {
        if (!kind.startsWith("a merge reviewer") || !/"reason":"archived"/.test(String(err))) throw err;
        await post("/api/sessions/archive", { path, archived: false });
        return promptOf(path, kind);
      };
      const system = await promptOf(path, kind).catch(again);
      assert.deepEqual([count(system, MAIN), count(system, SUB)], [kind in USERS ? 1 : 0, 0]);
    });
});

/** The session file's entries. */
const entriesOf = (path: string) => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; parentId?: string | null; type: string; customType?: string; message?: { role: string; stopReason?: string } });
/** The route's answer to a fork of the chat through its last reply; `extra`: what else the caller sends. */
const askFork = (path: string, extra: object = {}): Promise<Response> => {
  const reply = entriesOf(path).reverse().find((e) => e.message?.role === "assistant" && e.message.stopReason === "stop")!;
  return api("/api/sessions/fork", json("POST", { path, entryId: reply.id, ...extra }));
};
/** A copy's session file, once the chat's reply has ended. */
async function fork(path: string, extra?: object): Promise<string> {
  for (let i = 0; ; i++) {
    const res = await askFork(path, extra);
    if (res.status === 409 && i < 400) await new Promise((r) => setTimeout(r, 25));
    else return (await ok<{ path: string }>(Promise.resolve(res), "a fork")).path;
  }
}
/** A fork of the chat, and a fork of that one made before it was ever opened. */
async function forksOf(path: string): Promise<string[]> {
  const first = await fork(path);
  return [first, await fork(first)];
}
/** How often each of these chats' next request has the Main chat text and the Subagents text. */
const textsOf = (all: string[], what: string) => Promise.all(all.map(async (p, i) => { const system = await promptOf(p, `${what} (${i + 1})`); return [count(system, MAIN), count(system, SUB)]; }));
/** Sova's own that the route forks for nobody, each with its words. */
const NEVER_FORKED: Record<string, RegExp> = {
  "the Overseer": /^Overseer conversations cannot be forked/,
  "a project overseer": /^Project overseer conversations cannot be forked/,
  "the Project Assistant": /cannot be forked/,
  "a hand-off session": /^Baton conversations cannot be forked/,
};
const forks = new Map<string, string[]>();

describe("a fork is what the chat it came from is, and so is a fork of that fork", () => {
  for (const kind of [...Object.keys(OWN), ...Object.keys(USERS)])
    test(kind, async () => {
      if (NEVER_FORKED[kind]) {
        const res = await askFork(paths.get(kind)!);
        assert.equal(res.status, 400);
        assert.match(((await res.json()) as { error: string }).error, NEVER_FORKED[kind]);
        return;
      }
      forks.set(kind, await forksOf(paths.get(kind)!));
      const want = [kind in USERS ? 1 : 0, 0];
      assert.deepEqual(await textsOf(forks.get(kind)!, `a fork of ${kind}`), [want, want]);
    });

  test("each of them opened again from its file", async () => {
    await stopChats();
    for (const [kind, all] of forks) {
      const want = [kind in USERS ? 1 : 0, 0];
      assert.deepEqual(await textsOf(all, `a fork of ${kind}`), [want, want], kind);
    }
  });

  test("a caller can't have an ordinary chat's fork marked as one of Sova's own", async () => {
    const made = await fork(paths.get("a new chat")!, { job: "setup", sovaJob: true, seed: [["sova-chat-job", { v: 1, job: "setup" }]] });
    assert.ok(!entriesOf(made).some((e) => e.customType === "sova-chat-job"));
    assert.deepEqual(await textsOf([made], "that fork"), [[1, 0]]);
  });
});

/** The chat's file as a Sova from before the mark wrote it: the same entries without it. */
function withoutMark(path: string): void {
  const entries = entriesOf(path);
  const mark = entries.find((e) => e.customType === "sova-chat-job");
  assert.ok(mark, `${path} has the mark`);
  const kept = entries.filter((e) => e !== mark).map((e) => (e.parentId === mark.id ? { ...e, parentId: mark.parentId ?? null } : e));
  writeFileSync(path, `${kept.map((e) => JSON.stringify(e)).join("\n")}\n`);
  const old = Date.now() / 1000 - 600; // a file changed just now, by nobody Sova knows, isn't forked
  utimesSync(path, old, old);
}

describe("a chat from before the mark, told by the records, its build or its folder", () => {
  /** Forked while the chat is closed, so from the file with no mark. */
  const olderForks = new Map<string, string[]>();
  before(async () => {
    const older = Object.keys(OWN).filter((kind) => OWN[kind]!.older);
    await stopChats();
    assert.match(await stopChats(), /no chat process was recorded as running/, "the control: each opens in a new process");
    for (const kind of older) {
      withoutMark(paths.get(kind)!);
      olderForks.set(kind, await forksOf(paths.get(kind)!));
    }
  });
  for (const [kind, o] of Object.entries(OWN))
    if (o.older)
      test(kind, async () => {
        assert.equal(count(await promptOf(paths.get(kind)!, kind), MAIN), 0);
        assert.ok(!entriesOf(paths.get(kind)!).some((e) => e.customType === "sova-chat-job"), "the control: its file has no mark");
      });
  for (const [kind, o] of Object.entries(OWN))
    if (o.older) test(`${kind}: its fork, and that one's`, async () => assert.deepEqual(await textsOf(olderForks.get(kind)!, `a fork of an older ${kind}`), [[0, 0], [0, 0]]));

  test("each of those forks opened again from its file", async () => {
    await stopChats();
    for (const [kind, all] of olderForks) assert.deepEqual(await textsOf(all, `a fork of an older ${kind}`), [[0, 0], [0, 0]], kind);
  });
});

test("a worker has the Subagents text, whoever started it: an ordinary chat, the Setup chat or the connection agent", async () => {
  for (const kind of ["a new chat", "the Setup chat", "the connection agent"]) {
    const task = `work-for-${kind.replaceAll(" ", "-")}`;
    const hit = await type(paths.get(kind)!, `[[call:agent_ops ${JSON.stringify({ op: "spawn", agents: [{ prompt: task }] })}]]`, `${kind}'s worker`, () => requests.find((r) => r.said.trimStart().startsWith(task)));
    assert.deepEqual([count(hit.system, SUB), count(hit.system, MAIN)], [1, 0], kind);
  }
});

/** The prompt each Claude Code child was opened on, by what its first message holds (the stand-in `claude` records both). */
function claudePrompt(said: string): string | undefined {
  const lines = existsSync(claudeRecord) ? readFileSync(claudeRecord, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { pid: number; initialize?: { systemPrompt?: string[] }; frame?: unknown }) : [];
  const child = lines.find((l) => l.frame && JSON.stringify(l.frame).includes(said))?.pid;
  return lines.find((l) => l.pid === child && l.initialize)?.initialize!.systemPrompt!.join("\n\n");
}

test("a team a chat starts: its member, its coordinator and its monitor each have the Subagents text of the model they run on, last", async () => {
  const from = requests.length;
  // The helper profile's own choices for the two Sova adds: Claude Code, on Opus and Haiku.
  const role = (r: string) => `Your role: ${r}`;
  const create = { op: "create", name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", backend: "pi", model: STAND_IN_MODEL, effort: "off" }] };
  const [dev, coordinator, monitor] = await type(paths.get("a new chat")!, `[[call:team_ops ${JSON.stringify(create)}]]`, "a team", () => {
    const got = [requests.slice(from).find((r) => r.said.includes(role("dev")))?.system, claudePrompt(role("coordinator")), claudePrompt(role("monitor"))];
    return got.every((x) => x !== undefined) ? (got as string[]) : undefined;
  });
  for (const [who, system, text] of [["dev", dev!, SUB], ["coordinator", coordinator!, "TEXT-FOR-OPUS-WORKERS"], ["monitor", monitor!, "TEXT-FOR-HAIKU-WORKERS"]] as const) {
    assert.deepEqual([count(system, text), count(system, "TEXT-FOR-")], [1, 1], who);
    assert.match(system, /<\/model_instructions>\s*$/, `${who}: last`);
  }
});

test("a chat of Sova's own from before the mark, once its records are gone too, counts as an ordinary one, and so does its fork", async () => {
  const path = paths.get("the Setup chat")!;
  await stopChats();
  rmSync(join(s.agentDir, "sova", "setup-chats.json"));
  await s.restart();
  assert.deepEqual(await textsOf([path], "the Setup chat with no record"), [[1, 0]]);
  assert.deepEqual(await textsOf([await fork(path)], "its fork"), [[1, 0]]);
});

// Run: pnpm test:int -- server/worktree-queue.integration.test.ts
// The `worktree` tool in a real chat process, launched by the real chat host on a throwaway server, in a repo the merge
// queue serves (§chat.worktrees/land-own-word, §app.merge-queue/served): `merge` into the target is refused and `land`
// records a go-ahead, master unmoved; and the server's queue takes a go-ahead only when the chat's conversation shows
// the user typed it (a record written by hand for another commit is never queued, and the chat's agent is told). Only the model is scripted: it calls the tool, and the tool's answers are read back
// from what it is sent next. The server itself writes the served file, for a project each test lists: it rewrites the
// file every few seconds, so one written by hand would not last.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { recordGoAhead } from "../pi-config/extensions/worktrees/landing.ts";
import { projectKey } from "./merge-queue/store";
import { startHermeticServer } from "./testing/hermetic-server";

const ROOT = resolve(import.meta.dirname, "..");

type Ask = { messages?: { role: string; content?: unknown }[] };

/** The stand-in model: each request gets the next step, a `worktree` call or a closing text. */
async function scriptedModel(steps: (Record<string, unknown> | string)[]): Promise<{ port: number; results: string[]; close: () => void }> {
  const results: string[] = [];
  let n = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const ask = JSON.parse(body || "{}") as Ask;
    const last = ask.messages?.at(-1);
    if (last?.role === "tool") results.push(typeof last.content === "string" ? last.content : JSON.stringify(last.content));
    const step = steps[n++] ?? "Done.";
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (delta: object, extra: object = {}) =>
      res.write(`data: ${JSON.stringify({ id: `c${n}`, object: "chat.completion.chunk", created: 1, model: "m1", choices: [{ index: 0, delta, ...extra }] })}\n\n`);
    if (typeof step === "string") {
      chunk({ role: "assistant", content: step });
      chunk({}, { finish_reason: "stop" });
    } else {
      chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${n}`, type: "function", function: { name: "worktree", arguments: JSON.stringify(step) } }] });
      chunk({}, { finish_reason: "tool_calls" });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { port: (server.address() as AddressInfo).port, results, close: () => server.close() };
}

test("in a served repo, a chat's `worktree merge` is refused and `land` records a go-ahead; master doesn't move", { timeout: 120_000 }, async () => {
  const server = await startHermeticServer();
  const model = await scriptedModel([
    { action: "create", name: "probe" },
    { action: "merge", path: "feat/probe" },
    "Merge done with.",
    { action: "land", path: "feat/probe" },
    "Land done with.",
    { action: "land", path: "feat/probe" },
    "Plain land done with.",
  ]);
  try {
    const work = realpathSync(server.work);
    const git = (...args: string[]) => {
      const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: work, encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: server.home } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    git("init", "-q", "-b", "master");
    writeFileSync(join(work, "a.txt"), "a\n");
    // Set up for the queue (checks declared), so a listed project is served.
    mkdirSync(join(work, ".sova"), { recursive: true });
    writeFileSync(join(work, ".sova", "project.json"), JSON.stringify({ version: 1, merge: { checks: "none" } }));
    git("add", "a.txt", ".sova/project.json");
    git("commit", "-q", "-m", "first");
    const master = git("rev-parse", "master");

    const settingsFile = join(server.agentDir, "settings.json");
    const settings = JSON.parse(readFileSync(settingsFile, "utf8"));
    writeFileSync(settingsFile, JSON.stringify({ ...settings, extensions: [join(ROOT, "pi-config", "extensions", "worktrees")] }, null, 2));
    const modelsFile = join(server.agentDir, "models.json");
    writeFileSync(modelsFile, readFileSync(modelsFile, "utf8").replaceAll(`127.0.0.1:${server.mockPort}`, `127.0.0.1:${model.port}`));
    const servedFile = join(server.agentDir, "sova", "merge-served.json");
    const end = Date.now() + 30_000;
    const until = async (what: string, ok: () => boolean) => {
      while (!ok()) {
        if (Date.now() > end) throw new Error(`timed out: ${what}; the tool said ${JSON.stringify(model.results)}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    const headers = { "content-type": "application/json", "x-sova-token": server.token };
    const listed = await fetch(`${server.base}/api/projects`, { method: "POST", headers, body: JSON.stringify({ root: work, name: "probe" }) });
    assert.equal(listed.status, 201, await listed.text());
    const serves = () => existsSync(servedFile) && readFileSync(servedFile, "utf8").includes(JSON.stringify(work));
    await until("the server serving the repo", serves);

    const res = await fetch(`${server.base}/api/sessions`, { method: "POST", headers, body: JSON.stringify({ cwd: work }) });
    const { path } = (await res.json()) as { path: string };
    const ws = new WebSocket(`${server.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(path)}&tail=rest&wire=2`, { headers: { "x-sova-token": server.token } } as never);
    const frames: { type: string }[] = [];
    ws.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
    await until("the socket's hello", () => frames.some((f) => f.type === "hello"));

    ws.send(JSON.stringify({ type: "prompt", text: "Make a worktree and merge it.", clientId: "one" }));
    await until("the merge's answer", () => model.results.length >= 2);
    assert.match(model.results[1]!, /is the branch others land into/);

    ws.send(JSON.stringify({ type: "prompt", text: "land it", clientId: "two" }));
    await until("the land's answer", () => model.results.length >= 3);
    assert.match(model.results[2]!, /Queued feat\/probe at /);
    const landing = JSON.parse(readFileSync(join(server.agentDir, "sova", "landing.json"), "utf8")) as { goAheads: { branch: string; by: string }[] };
    assert.deepEqual(landing.goAheads.map((g) => [g.branch, g.by]), [["feat/probe", "owner-chat"]]);
    assert.equal(git("rev-parse", "master"), master, "nothing went around the queue");

    // The chat reads the file its server named, so a repo no longer served merges plainly: not a fail-closed "served".
    // The queue's switch is turned off in its own file: the route takes only the user's click.
    const queueDir = join(server.agentDir, "sova", "merge-queue", projectKey(work));
    mkdirSync(queueDir, { recursive: true });
    writeFileSync(join(queueDir, "switch.json"), JSON.stringify({ v: 1, on: false, at: new Date().toISOString() }));
    await until("the server no longer serving the repo", () => !serves());
    ws.send(JSON.stringify({ type: "prompt", text: "land it", clientId: "three" }));
    await until("the plain land's answer", () => model.results.length >= 4);
    assert.doesNotMatch(model.results[3]!, /Queued/);
    assert.match(model.results[3]!, /already merged into master/, "the plain merge's own answer: the branch has no commit of its own");
    ws.close();
  } finally {
    model.close();
    await server.stop();
  }
});

/** A stand-in model keyed on what it is asked, so other chats the queue may start get only text: a user message named in
 *  `calls` gets that `worktree` call, anything else (a tool's answer, another chat) a closing text. */
async function keyedModel(calls: Record<string, Record<string, unknown>>): Promise<{ port: number; results: string[]; close: () => void }> {
  const results: string[] = [];
  let n = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const ask = JSON.parse(body || "{}") as Ask;
    const last = ask.messages?.at(-1);
    if (last?.role === "tool") results.push(typeof last.content === "string" ? last.content : JSON.stringify(last.content));
    const said = last?.role === "user" ? (typeof last.content === "string" ? last.content : JSON.stringify(last.content)) : "";
    const call = Object.entries(calls).find(([k]) => said.includes(k))?.[1];
    n++;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (delta: object, extra: object = {}) =>
      res.write(`data: ${JSON.stringify({ id: `c${n}`, object: "chat.completion.chunk", created: 1, model: "m1", choices: [{ index: 0, delta, ...extra }] })}\n\n`);
    if (!call) {
      chunk({ role: "assistant", content: "Done." });
      chunk({}, { finish_reason: "stop" });
    } else {
      chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${n}`, type: "function", function: { name: "worktree", arguments: JSON.stringify(call) } }] });
      chunk({}, { finish_reason: "tool_calls" });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { port: (server.address() as AddressInfo).port, results, close: () => server.close() };
}

test("the queue takes a typed \"land it\" its chat's conversation shows, never a record written by hand for another commit", { timeout: 120_000 }, async () => {
  const server = await startHermeticServer();
  const model = await keyedModel({ "Make a worktree": { action: "create", name: "probe" }, "land it": { action: "land", path: "feat/probe" } });
  try {
    const work = realpathSync(server.work);
    const git = (cwd: string, ...args: string[]) => {
      const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd, encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: server.home } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    git(work, "init", "-q", "-b", "master");
    writeFileSync(join(work, "a.txt"), "a\n");
    // Set up for the queue (checks declared), so a listed project is served.
    git(work, "add", "a.txt");
    mkdirSync(join(work, ".sova"), { recursive: true });
    writeFileSync(join(work, ".sova", "project.json"), JSON.stringify({ version: 1, merge: { checks: "none" } }));
    git(work, "add", ".sova/project.json");
    git(work, "commit", "-q", "-m", "first");

    const settingsFile = join(server.agentDir, "settings.json");
    const settings = JSON.parse(readFileSync(settingsFile, "utf8"));
    writeFileSync(settingsFile, JSON.stringify({ ...settings, extensions: [join(ROOT, "pi-config", "extensions", "worktrees")] }, null, 2));
    const modelsFile = join(server.agentDir, "models.json");
    writeFileSync(modelsFile, readFileSync(modelsFile, "utf8").replaceAll(`127.0.0.1:${server.mockPort}`, `127.0.0.1:${model.port}`));
    const end = Date.now() + 90_000;
    const until = async (what: string, ok: () => boolean) => {
      while (!ok()) {
        if (Date.now() > end) throw new Error(`timed out: ${what}; the tool said ${JSON.stringify(model.results)}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const headers = { "content-type": "application/json", "x-sova-token": server.token };
    const listed = await fetch(`${server.base}/api/projects`, { method: "POST", headers, body: JSON.stringify({ root: work, name: "probe" }) });
    assert.equal(listed.status, 201, await listed.text());
    const servedFile = join(server.agentDir, "sova", "merge-served.json");
    await until("the server serving the repo", () => existsSync(servedFile) && readFileSync(servedFile, "utf8").includes(JSON.stringify(work)));

    const res = await fetch(`${server.base}/api/sessions`, { method: "POST", headers, body: JSON.stringify({ cwd: work }) });
    const { path } = (await res.json()) as { path: string };
    const session = (JSON.parse(readFileSync(path, "utf8").split("\n")[0]!) as { id: string }).id;
    const ws = new WebSocket(`${server.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(path)}&tail=rest&wire=2`, { headers: { "x-sova-token": server.token } } as never);
    const frames: { type: string }[] = [];
    ws.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
    await until("the socket's hello", () => frames.some((f) => f.type === "hello"));

    ws.send(JSON.stringify({ type: "prompt", text: "Make a worktree.", clientId: "one" }));
    await until("the create's answer", () => model.results.length >= 1);
    const tree = /Created (\S+) on feat\/probe/.exec(model.results[0]!)?.[1];
    assert.ok(tree, model.results[0]);
    writeFileSync(join(tree, "b.txt"), "b\n");
    git(tree, "add", "b.txt");
    git(tree, "commit", "-q", "-m", "b");
    const landed = git(tree, "rev-parse", "HEAD");

    // Every entry the queue's records hold for the branch: [commit, by].
    const queued = (): string[][] => {
      const base = join(server.agentDir, "sova", "merge-queue");
      const out: string[][] = [];
      for (const d of existsSync(base) ? readdirSync(base) : []) {
        const f = join(base, d, "queue.json");
        if (!existsSync(f)) continue;
        const q = JSON.parse(readFileSync(f, "utf8")) as { entries?: { branch: string; commit: string; approval?: { by?: string } }[] };
        for (const e of q.entries ?? []) if (e.branch === "feat/probe") out.push([e.commit, e.approval?.by ?? ""]);
      }
      return out;
    };
    ws.send(JSON.stringify({ type: "prompt", text: "land it", clientId: "two" }));
    await until("the land's answer", () => model.results.length >= 2);
    assert.match(model.results[1]!, /Queued feat\/probe at /);
    await until("the typed word queued", () => queued().some(([c, by]) => c === landed && by === "typed"));

    // A record nobody's conversation bears out: the chat's own session, the same branch, a newer commit.
    writeFileSync(join(tree, "c.txt"), "c\n");
    git(tree, "add", "c.txt");
    git(tree, "commit", "-q", "-m", "c");
    const forged = git(tree, "rev-parse", "HEAD");
    recordGoAhead({ branch: "feat/probe", commit: forged, session, at: new Date().toISOString(), by: "owner-chat" }, join(server.agentDir, "sova", "landing.json"));
    const cards = join(server.agentDir, "sova", "merge-queue", "cards", `${session.replace(/[^A-Za-z0-9_.-]/g, "_")}.json`);
    // The chat's hidden lines (the queue's own "in line" line for the real land among them): its refusals.
    const told = () => (existsSync(cards) ? ((JSON.parse(readFileSync(cards, "utf8")) as { lines?: { text: string }[] }).lines ?? []).map((l) => l.text).filter((t) => t.includes("couldn't be queued")) : []);
    // Refused once its wait for a step ends (30 s after the record's own time).
    await until("the hidden line", () => told().length > 0);
    assert.deepEqual(told(), [`feat/probe at ${forged.slice(0, 7)} couldn't be queued to land: Sova found no "land it" typed by the user in this chat for that commit. They can type it here again, or press Land.`]);
    assert.equal(queued().some(([c]) => c === forged), false, "never queued");
    ws.close();
  } finally {
    model.close();
    await server.stop();
  }
});

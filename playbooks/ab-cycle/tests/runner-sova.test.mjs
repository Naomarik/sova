import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchRoot } from "./scratch.mjs";

/**
 * runner.mjs's `sova` arms against a made-up Sova (an HTTP server in this process that answers the few routes the
 * runner calls, with scripted turns): setup turns in the same chat and only the last turn judged, the calls recorded
 * with their arguments and refusals, waiting for workers, a fold call judged as its old tool, and an arm's worktree
 * reset between its cases, one case at a time per arm. No model, no cost.
 */

const root = scratchRoot("ab-cycle-sova-");
const script = (name) => fileURLToPath(new URL(`../scripts/${name}.mjs`, import.meta.url));
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "init.defaultBranch=master", "-c", "commit.gpgSign=false", ...a], { cwd, stdio: "pipe", encoding: "utf8" }).trim();
const put = (p, v) => {
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, typeof v === "string" ? v : `${JSON.stringify(v, null, 2)}\n`);
};
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const run = (name, ...a) =>
  new Promise((res) => {
    const p = spawn(process.execPath, [script(name), ...a], { cwd: root, env: { ...process.env, AB_POLL_MS: "15" }, timeout: 25000, killSignal: "SIGKILL" });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (status) => res({ status, stdout, stderr }));
  });

// ---- the made-up Sova ----

const SETUP = "Open the alignment with exactly three questions.";
const HELPER = "Start one slow helper.";
const QUICK = "Start one quick helper.";
/** What each prompt does: calls ({name, args, isError, wire?: args as sent on the wire}), a reply, workers it leaves working. */
function turnFor(text, s, ctx) {
  if (text === SETUP) return { calls: [{ name: "align", args: { ops: [{ op: "change_request" }, { op: "create", title: "Counts", questions: ["q1", "q2", "q3"] }] }, eager: true }], reply: "Opened al_1 with q1-q3." };
  // A slow helper works until it is told to stop; a quick one settles after three looks at the chat.
  if (text === HELPER) return { calls: [{ name: "agent_spawn", args: { prompt: "slow" } }], reply: "Started ag_1.", workers: 1 };
  if (text === QUICK) return { calls: [{ name: "agent_spawn", args: { prompt: "quick" } }], reply: "Started ag_1.", workers: 3, settles: true };
  if (text.startsWith("Stop every worker")) return { calls: [{ name: "agent_kill", args: { all: true } }], reply: "stopped", stop: true };
  if (text === "answers") return { calls: [{ name: "align", args: { doc: "al_1", ops: [{ op: "accept", qs: ["q1"] }, { op: "decide", q: "q2", decision: "per device" }] }, eager: true }], reply: "Recorded." };
  if (text === "fold") return { calls: [{ name: "agent_ops", args: { op: "guide", about: "spawn" } }, { name: "agent_ops", args: { op: "spawn", kind: "x" }, isError: true, output: "spawn has no field \"kind\"" }, { name: "agent_ops", wire: { op: "spawn", agents: '[{"prompt":"a"},{"prompt":"b"}]' } }], reply: "Two helpers started." };
  if (text === "steer") return { calls: [{ name: "agent_transcript", args: { id: "ag_1" } }, { name: "agent_steer", args: { id: "ag_1", message: "faster" } }], reply: `Steered (workers then: ${s.workers}).` };
  if (text.startsWith("dirty")) {
    const was = existsSync(join(ctx.cwd, "stray.txt")) ? "found a stray file" : "clean";
    writeFileSync(join(ctx.cwd, "stray.txt"), text);
    writeFileSync(join(ctx.cwd, "tracked.txt"), `changed by ${text}\n`);
    return { calls: [{ name: "write", args: { path: "stray.txt" } }], reply: was, workers: text.endsWith("+worker") ? 1 : 0 };
  }
  return { calls: [], reply: "plain" };
}

const sessions = new Map();
const log = { prompts: [], maxBusy: {} };
let seq = 0;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const body = await new Promise((r) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => r(b ? JSON.parse(b) : null));
  });
  const send = (code, v) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(v));
  };
  const byPath = (p) => [...sessions.values()].find((s) => s.path === p);
  if (req.method === "POST" && url.pathname === "/api/sessions") {
    const id = `s${++seq}`;
    sessions.set(id, { id, path: `/fake/${id}.jsonl`, cwd: body.cwd, items: [], pending: null, workers: 0, rows: 0 });
    return send(200, { id, path: `/fake/${id}.jsonl` });
  }
  if (url.pathname === "/api/sessions/configure") return send(200, {});
  if (url.pathname === "/api/sessions/prompt") {
    const s = byPath(body.path);
    log.prompts.push({ session: s.id, cwd: s.cwd, text: body.text });
    const busy = [...sessions.values()].filter((x) => x !== s && x.cwd === s.cwd && (x.pending || x.workers > 0)).length + 1;
    log.maxBusy[s.cwd] = Math.max(log.maxBusy[s.cwd] ?? 0, busy);
    s.items.push({ id: `r${++s.rows}`, kind: "user", text: body.text });
    s.pending = { text: body.text, polls: 2 };
    return send(200, { ok: true });
  }
  if (url.pathname === "/api/sessions/summary") {
    const s = sessions.get(url.searchParams.get("id"));
    // A failed sign-in: the reply stops on an error (Sova's `<entry>:stop` info row) and the chat stays busy, retrying.
    if (s.pending?.text === "autherr" && --s.pending.polls <= 0 && !s.stopped) {
      s.stopped = true;
      s.items.push({ id: `e${++s.rows}`, kind: "thinking", text: "..." }, { id: `e${s.rows}:stop`, kind: "info", text: "Error: OAuth session expired" });
    }
    // A chat whose runtime failed: no row at all, busy, its live activity in state error.
    if (s.pending?.text === "activityerr") return send(200, { id: s.id, busy: true, activity: { state: "error", error: "model fake/gone not found" } });
    if (s.pending && (s.pending.text === "autherr" || s.pending.text === "activityerr")) return send(200, { id: s.id, busy: true });
    if (s.pending && --s.pending.polls <= 0) {
      const t = turnFor(s.pending.text, s, { cwd: s.cwd });
      s.pending = null;
      if (t.stop) s.workers = 0;
      for (const c of t.calls) {
        const callId = `c${s.rows}`;
        s.items.push({ id: `r${++s.rows}`, kind: "tool-call", text: c.name, toolCallId: callId, tool: c.eager ? { args: c.args } : { lazy: true }, full: { args: c.wire ?? c.args } });
        s.items.push({ id: `r${++s.rows}`, kind: "tool-result", toolCallId: callId, text: c.output ?? "done", meta: c.isError ? { isError: true } : {} });
      }
      s.items.push({ id: `r${++s.rows}`, kind: "assistant-text", text: t.reply, model: "fake/one" });
      if (t.workers) Object.assign(s, { workers: t.workers, settles: !!t.settles });
    } else if (!s.pending && s.settles && s.workers > 0 && --s.workers === 0) {
      // The helper settled: it wakes the chat, which answers in a turn of its own.
      s.items.push({ id: `r${++s.rows}`, kind: "info", text: "worker ag_1 settled" }, { id: `r${++s.rows}`, kind: "assistant-text", text: "The helper is done." });
    }
    return send(200, { id: s.id, busy: !!s.pending, workers: { working: s.workers, total: 1 } });
  }
  if (url.pathname === "/api/transcript") return send(200, { items: byPath(url.searchParams.get("path")).items.map(({ full, ...it }) => it) });
  if (url.pathname === "/api/transcript/tool") {
    const s = byPath(url.searchParams.get("path"));
    const out = {};
    for (const id of url.searchParams.get("ids").split(",")) {
      const it = s.items.find((x) => x.id === id);
      const r = s.items.find((x) => x.kind === "tool-result" && x.toolCallId === it.toolCallId);
      out[id] = { args: it.full.args, result: { output: r.text, isError: r.meta.isError === true } };
    }
    return send(200, { items: out });
  }
  return send(404, { error: "no route" });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${server.address().port}`;
server.unref();
after(() => server.close());

// ---- the campaign ----

const campaign = join(root, "proj", ".cache", "ab", "demo");
const armRepo = (name) => {
  const d = join(root, "arms", name);
  mkdirSync(d, { recursive: true });
  git(d, "init", "-q");
  put(join(d, "tracked.txt"), "as committed\n");
  put(join(d, ".gitignore"), "ignored/\n");
  git(d, "add", "tracked.txt", ".gitignore");
  git(d, "commit", "-qm", "arm");
  put(join(d, ".agent", "sova", "state.json"), "{}\n");
  put(join(d, "ignored", "build.log"), "kept\n");
  return { dir: d, ref: git(d, "rev-parse", "HEAD") };
};
const SETUP_CASE = { turns: [SETUP], waitWorkers: false };
put(join(campaign, "campaign.json"), { subject: "s", record: "demo", testModels: [{ model: "fake/one", effort: "low" }], parallel: 4, timeoutSec: 10, stopWorkersSec: 10 });
put(
  join(campaign, "cases.jsonl"),
  [
    { id: "p03", group: "pass", setup: SETUP_CASE, prompt: "answers", expect: "e", check: { all: [{ toolCall: { name: "align", args: { "ops[any].op": "accept", "ops[any].qs": ["q1"] }, ok: true } }, { toolCall: { name: "align", args: { "ops[any].op": "decide", "ops[any].q": "q2" }, ok: true } }, { not: { toolCall: { name: "align", args: { "ops[any].op": "create" } } } }] } },
    { id: "f03", group: "fail", prompt: "fold", expect: "e", check: { all: [{ toolCall: { name: "agent_spawn", args: { "agents[1].prompt": "b" }, ok: true } }, { not: { toolError: "agent_spawn" } }] } },
    { id: "p06", group: "pass", setup: { turns: [HELPER], waitWorkers: false }, prompt: "steer", expect: "e", check: { all: [{ tool: "agent_transcript" }, { toolCall: { name: "agent_steer", ok: true } }, { not: { tool: "agent_spawn" } }] } },
    { id: "w01", group: "pass", setup: { turns: [QUICK], waitWorkers: true }, prompt: "steer", expect: "e", check: { regex: "workers then: 0" } },
  ]
    .map((k) => JSON.stringify(k))
    .join("\n") + "\n",
);
const plainArm = { how: "sova", url: URL_, agentDir: join(root, "noagent"), cwd: join(root, "arms", "plain"), mode: "delegate" };
mkdirSync(plainArm.cwd, { recursive: true });
put(join(campaign, "rounds", "0", "arms.json"), { A: { label: "master", baseline: true, ...plainArm } });

test("setup turns go first in the same chat; the result holds only the case prompt's turn, with its calls, args and refusals", { timeout: 30000 }, async () => {
  const r = await run("runner", campaign, "--round", "0");
  assert.equal(r.status, 0, r.stderr);
  const res = (id) => json(join(campaign, "rounds", "0", "results", "A", "fake_one@low", `${id}.json`));

  const p03 = res("p03");
  const chat = log.prompts.filter((p) => p.session === p03.session.id).map((p) => p.text);
  assert.deepEqual(chat, [SETUP, "answers"], "one chat: the setup turn, then the case");
  assert.equal(p03.reply, "Recorded.");
  assert.deepEqual(p03.tools, ["align"], "the setup turn's align create is not the case's");
  assert.deepEqual(p03.calls, [{ name: "align", args: { doc: "al_1", ops: [{ op: "accept", qs: ["q1"] }, { op: "decide", q: "q2", decision: "per device" }] }, isError: false }]);
  assert.deepEqual(p03.setup.turns.map((t) => [t.reply, t.calls.map((c) => c.args.ops.map((o) => o.op))]), [["Opened al_1 with q1-q3.", [["change_request", "create"]]]], "the setup turn is kept for the conductor");

  const f03 = res("f03");
  assert.deepEqual(f03.tools, ["agent_ops", "agent_ops", "agent_ops"]);
  assert.deepEqual(f03.calls.map((c) => [c.name, c.args, c.isError]), [
    ["agent_ops", { op: "guide", about: "spawn" }, false],
    ["agent_ops", { op: "spawn", kind: "x" }, true],
    ["agent_ops", { op: "spawn", agents: [{ prompt: "a" }, { prompt: "b" }] }, false],
  ], "args from /api/transcript/tool, the list sent as JSON text parsed");
  assert.match(f03.calls[1].error, /no field "kind"/);

  // Without waitWorkers the case goes in while the helper still works; with it, after the helper settled.
  assert.deepEqual(res("p06").setup.workersAtPrompt, { working: 1, total: 1 });
  const w01 = res("w01");
  assert.deepEqual(w01.setup.workersAtPrompt, { working: 0, total: 1 });
  assert.match(w01.setup.turns[0].reply, /^Started ag_1\.\n\nThe helper is done\.$/, "the wake turn settles with the setup");

  const s = await run("score", "check", campaign, "--round", "0");
  assert.equal(s.status, 0, s.stderr);
  const grade = (id) => json(join(campaign, "rounds", "0", "grades", "A", "fake_one@low", `${id}.json`));
  assert.equal(grade("p03").pass, true, grade("p03").why);
  assert.equal(grade("f03").pass, false, "the fold spawn refused once fails, as agent_spawn refused would");
  assert.match(grade("f03").why, /agent_spawn refused 1×/);
  assert.equal(grade("p06").pass, true, grade("p06").why);
  assert.equal(grade("w01").pass, true, grade("w01").why);

  // Resumable: run again, nothing reruns.
  const before = log.prompts.length;
  const again = await run("runner", campaign, "--round", "0");
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /ran 0, already there 4/);
  assert.equal(log.prompts.length, before);
});

test("an arm with reset gets its worktree back before each case, its cases one at a time; arms run side by side", { timeout: 30000 }, async () => {
  const B = armRepo("B");
  const C = armRepo("C");
  put(
    join(campaign, "cases.jsonl"),
    ["dirty-1+worker", "dirty-2", "dirty-3"].map((p, i) => JSON.stringify({ id: `d0${i + 1}`, group: "pass", prompt: p, expect: "e", check: { regex: "^clean$" } })).join("\n") + "\n",
  );
  put(join(campaign, "rounds", "1", "arms.json"), {
    B: { label: "b", base: B.ref, ref: B.ref, reset: true, ...plainArm, cwd: B.dir },
    C: { label: "c", base: C.ref, ref: C.ref, reset: true, ...plainArm, cwd: C.dir },
  });
  const r = await run("runner", campaign, "--round", "1");
  assert.equal(r.status, 0, r.stderr);
  for (const arm of [B, C]) {
    assert.equal(log.maxBusy[arm.dir], 1, "never two chats at work in one arm's worktree");
    const texts = log.prompts.filter((p) => p.cwd === arm.dir).map((p) => p.text.replace(/ now .*/, ""));
    assert.deepEqual(texts, ["dirty-1+worker", "Stop every worker and team member you started in this chat", "dirty-2", "dirty-3"], "the case that left workers is asked to stop them");
    for (const id of ["d01", "d02", "d03"]) assert.equal(json(join(campaign, "rounds", "1", "results", arm === B ? "B" : "C", "fake_one@low", `${id}.json`)).reply, "clean", `${id} started on a clean worktree`);
    assert.equal(readFileSync(join(arm.dir, ".agent", "sova", "state.json"), "utf8"), "{}\n", ".agent untouched");
    assert.equal(readFileSync(join(arm.dir, "ignored", "build.log"), "utf8"), "kept\n", "ignored files stay (never clean -x)");
  }
  // Both arms ran at once: their first prompts came before either arm's last.
  const order = log.prompts.filter((p) => p.cwd === B.dir || p.cwd === C.dir).map((p) => p.cwd);
  assert.notDeepEqual(order.slice(0, 4), Array(4).fill(order[0]), "arms interleave");
});

test("the chat's first error ends the case at once, recorded with its message, never waiting out the timeout", { timeout: 30000 }, async () => {
  put(
    join(campaign, "cases.jsonl"),
    [
      { id: "e01", group: "pass", prompt: "autherr", expect: "e", check: { regex: "." } },
      { id: "e02", group: "pass", prompt: "activityerr", expect: "e", check: { regex: "." } },
      { id: "e03", group: "pass", setup: { turns: ["autherr"], waitWorkers: true }, prompt: "never sent", expect: "e", check: { regex: "." } },
    ]
      .map((k) => JSON.stringify(k))
      .join("\n") + "\n",
  );
  put(join(campaign, "rounds", "2", "arms.json"), { A: { label: "master", baseline: true, ...plainArm } });
  const res = (id) => json(join(campaign, "rounds", "2", "results", "A", "fake_one@low", `${id}.json`));
  for (const [id, said] of [["e01", /^Error: OAuth session expired$/], ["e02", /^Error: model fake\/gone not found$/], ["e03", /^setup turn 1: Error: OAuth session expired$/]]) {
    const t0 = Date.now();
    const r = await run("runner", campaign, "--round", "2", "--cases", id, "--timeout", "600");
    assert.ok(Date.now() - t0 < 8000, `${id} stopped at its error, not after 600s`);
    assert.equal(r.status, 1, `${id}: an errored case fails the run`);
    assert.match(r.stderr, /stopped fake\/one · low at its first error/);
    assert.match(res(id).error, said, id);
  }
  assert.equal(log.prompts.filter((p) => p.text === "never sent").length, 0, "a setup turn's error sends no case prompt");
  assert.equal(res("e01").reply, "");
  const s = await run("score", "check", campaign, "--round", "2");
  assert.equal(s.status, 0, s.stderr);
  assert.match(json(join(campaign, "rounds", "2", "grades", "A", "fake_one@low", "e01.json")).why, /^run failed: Error: OAuth session expired/);
});

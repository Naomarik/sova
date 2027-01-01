#!/usr/bin/env node
// chat-runtime-trial: al_3 stages 2–4 end to end (.agent/sova-runtime/stage2-design.md §8.2, §8.3), on a
// hermetic server whose ordinary chats run in their own processes. Never sova-runtime.service, never
// sova-chats.slice, never ~/.pi. It builds a scratch agent dir like dev:hermetic's, starts the mock
// LLM (mock-llm.mjs, its own process, so it outlives every server restart) and drives the server over
// its sockets as a browser would. Each check boots its own server (same agent dir, fresh chat) and
// stops it and every chat process it started before the next.
//
//   node scripts/chat-runtime-trial/run.mjs [checks...] [options]
//
//   checks (default: all, in this order)
//     t1        a long reply survives a server restart: same chat pid, the reconnect's hello carries
//               the reply so far, one assistant entry, no resume text, no ledger entry, no resume
//     t1b       a bash call (sleep 8) runs across the restart; its result arrives once
//     t1c       a dialog open across the restart is re-sent and its answer reaches the tool
//     t1d       a steer queued before the restart is delivered once
//     t1e       a restart mid-compaction: the compaction completes and is written once
//     t2        kill -9 of the chat mid-reply: the pane's error, a new process, the crash "continue"
//               once; a second kill during that resume is not resumed again
//     t3        idle stop (SOVA_CHAT_IDLE_MIN=0.05): not while a run is in flight; then the process
//               exits (no death), even with a client attached (told "closed"), and nothing starts it
//               until a client connects again, which reopens it
//     t4        new code (SOVA_BUILD a → b): "older" in the pane, Reload now, automatic reload at a
//               quiet moment, never mid-reply; the new process reports b
//     t4fail    a replacement that fails to boot: the rollout halts, the old process stays, "failed"
//     t6        (T6', stage 3) the Overseer, a project overseer, a baton and a
//               powers chat each run in a process (a unit) of their own; a worker's session is a worker
//               chat (stage 4), never opened as an ordinary chat
//     t7        q5: a server-hosted action cut by a restart reports "outcome unknown" and ran once
//     t8        two servers on different agent dirs never adopt or stop each other's chats
//     t9        an outside SIGTERM to a chat process with a pane attached: the pane gets a quiet
//               reloaded (no crash text), reconnects within seconds and gets a fresh hello
//     stage 3 (stage3-design.md §10.2):
//     t10       the Overseer out: sova_list_sessions, read, edit (applied; a bad one refused), sova_note, sova_idea explore (the explorer a worker chat; was a
//               child of its process); the run note in the file
//     t11       a restart mid an Overseer's served tool: unknown, ran once; a message queued before the
//               restart reaches the next server's limits (reset)
//     t11b      a restart while an Overseer's sova_note waits after acting (SOVA_CHAT_TEST_ACT_DELAY_AT
//               after): unknown, one act-wait, the note once, never re-sent
//     t11c      the same for a project overseer, waiting before acting: unknown, no note
//     t12a      a baton: a participant's message through the share hub; record_decision's owner area in
//               the roster's spelling, its quote checked
//     t12b      a restart mid baton reply: it finishes; one reply/writing, one reply/ended
//     t12c      take-back mid reply: "(taken back)" in the file when the route answers; one reply/ended
//     t12d      the model hands off (hand_to): one hand-to row, one hand-off entry, one reply/ended
//     t13       a project overseer's look across a restart: one look message, one turn, recorded cut off
//     t14       a brief while the Overseer reloads (the test tick route): one brief turn
//     t15       kill -9 of a baton mid-reply: the pane's error, reply/ended once, no "continue"
//     t16       a powers chat's session_send to another process (hop header); a restart mid-send
//               delivers at most once
//     stage 4 (stage4-design.md §8; t17 replaces stage 2's t1f):
//     t17       a worker across a server restart: a chat process of its own (a unit in systemd mode),
//               not the parent's descendant; same pid; its reply streamed once; its completion
//               delivered once; no `pi --mode rpc` anywhere
//     t17c      the same for a claude-code worker (scripts/fake-claude.mjs on the server's PATH)
//     t18       the parent reloads (Reload now, build a → b) mid worker run: the worker keeps its pid,
//               agent_list shows it running, a steer after the reload reaches it once, one completion
//     t18b      kill -9 of the parent mid-run: its crash resume; the worker keeps its process; one
//               completion
//     t19       a team across a restart: alpha's team_msg to beta just before it arrives once; a
//               team_ask reaches the parent once (its coordinator stopped); after a parent reload alpha's inbox keeps beta's message
//               (closed automatically by then: listed with `limit`, which shows closed items)
//     t19n      a monitor's wake_nudge set before a parent reload fires once after it (team-defaults.json)
//     t20       kill -9 of a worker mid-run: the continue once, the run finishes, one completion; a
//               second kill during that resume is final ("stopped unexpectedly", last output)
//     t21       /explain, /compact-handoff, /btw each in a process of its own, no model call from the
//               parent, counted in the usage ledger; an /explain across a parent reload settles once
//     t21c      /btw and /explain on a claude-code-cli model (the fake claude): usage under the parent
//     tprofile  a profile switch across backends: fake claude → the mock's pi model (idle) → back (mid-reply)
//     t21h      /compact-handoff on a claude-code-cli parent (the fake claude): the fork resumes its CLI
//               session, the note is saved, it compacts, the fork's usage is under the parent
//     t21l      browser-drive F10/F11: an idle parent's /btw row reaches the open pane live; an idle
//               parent's process restart leaves the pane no "not reachable" alert
//     t21r      F15: a prompt sent as a Reload now's replacement starts makes the drain refuse; the Reload now
//               stays pending and reloads as the reply ends
//     tsend     §chat.transcript/send-while-starting: on a chat closed while quiet, a model switch and a
//               message sent on a socket closed at once still run, the switch first; the same client id
//               on two sockets runs once; frames POSTed by a page that went (/api/chat/frames) run the
//               same way, a repeat once; a refusal (its model turned off, its folder unreachable) with no socket
//               left goes back as the session's saved draft
//     tlost     §chat.transcript/instant-open "a chat whose link drops": a send the chat took whose answer the dropped
//               link lost is sent again after the relink, acknowledged again, run once; one whose chat stays
//               unreachable past the wait comes back saying it may have arrived, and the chat holds it once
//     t21rx     F14/F15: Reload now and a prompt at once, either order: refused back by clientId and run once
//               when sent again, or taken first and reloaded at the reply's end; never lost or doubled
//     tw1-tw8   wake nudges with no tab (§chat/wake-nudges): on time, a busy chat, Sova off at the due
//               time, archived, a start with no fire, a worker, a paused team, a chain near the
//               limit, the Overseer
//     t23       idle stop of a waiting worker: no death, still waiting, a steer reopens it once
//     t24       llm-inflight: a worker's call counted once on /ws/watch?feed=llm; its tokens stay after
//               it ends
//     stage 5 (stage5-design.md):
//     t25       code generations: a chat runs its own copy of the code; an edit to the checkout never
//               reaches it; a restart moves quiet chats one at a time; a worker of an older chat runs
//               the current copy; unused copies go; new code that fails to boot halts the rollout
//     t27       Part B/C B1: a broken deploy: no last good copy refuses with the reason; else a new chat
//               opens on the last good copy with the failure banner; a reload whose open fails (C refuses
//               opens: SOVA_CHAT_TEST_FAIL_OPEN) starts the chat again on the code it ran before
//     trestart  Part C C1 (--mode unit): with a reply and a worker running, the operator's confirmed Apply on
//               a scratch project's slot 0 adopting the trial's stand-in unit is not refused as busy and
//               restarts the server within seconds; chats and worker keep their processes, nothing resumed
//     tmcp      §app.mcp/tool-list: with one approved, checked command server, a new chat opens without
//               waiting on its list (no "ask mcp.list unanswered" in its log) and declares that server's
//               tool before its first message
//     tdefault  Part B/C B4/B1: no switch, and a stale SOVA_CHAT_HOST=off: chats and workers still run in processes
//               of their own, never in the server or as its children
//     tserverless  Part B 5e(a): with the server stopped for good, a quiet chat exits after the (shortened)
//               idle time, one mid-reply runs on until its reply ends; the next server sees no death
//     tstopchats  Part B 5e(b): with the server stopped for good, scripts/stop-chats.ts --agent-dir stops every
//               recorded chat (a quiet one, one mid-reply, a parent and its worker); none left, a second run
//               finds none, the next server reads no death
//     hermetic  hermeticity: with HOME a tripwire home, chats, workers (pi, claude-code), /btw, a parent on
//               claude-code-cli, a restart and every page's GET read or write nothing in its ~/.pi/agent,
//               ~/.claude, ~/.codex (bar the Overseer redactor reading four home secrets to mask them) and
//               never run its ~/.local/bin/claude; every claude call reaches the trial's fake
//     real      (only with --model) t1 on a real model
//     plumbing  (only when asked) the trial's stage-3 steps work: an Overseer tool call, an org with a
//               baton, a project overseer and a look now
//     serve     (only when asked) the hermetic server left up for a browser; prints the unlock URL;
//               ^C stops it and everything it started (with --model: new chats start on that model)
//
//   --driver <d>      detached (default with --mode child) or systemd (default with --mode unit)
//   --mode <m>        unit: the server runs as a stand-in unit sova-trial-server-<tag>.service
//                     (KillMode=control-group, as the live unit), restarted with systemctl; child: a
//                     plain child, restarted by SIGTERM and a new start (no user bus needed).
//                     Default: unit when the user manager answers, else child
//   --port <n>        the server's port (default: a free one)
//   --scratch <dir>   scratch root (default $TMPDIR/chat-runtime-trial-<tag>); never under ~/.pi
//   --slice <name>    stand-in slice for chat units (default sovatrial<tag>.slice, top-level)
//   --model <ref>     add the `real` check on this model (e.g. zai/glm-5.4; needs --auth)
//   --auth <file>     an auth.json copied into the scratch agent dir
//   --keep            leave the scratch agent dir even when everything passed
//
// Writes <scratch>/results.json (every check, pass/fail, details) and keeps server-*.log and
// mock.jsonl beside it. Exit 0 when every check passed, 1 when one failed, 2 on a setup problem.
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  CRASH_RESUME_TEXT,
  KNOBS,
  RESUME_TEXT,
  ROOT,
  assistantTexts,
  buildAgentDir,
  chat,
  chatProcLog,
  client,
  pageCookie,
  freePort,
  healthy,
  mockLog,
  recorder,
  sc,
  server,
  serverEnv,
  homesOf,
  show,
  sleep,
  startMock,
  strays,
  sweep,
  tokenOf,
  userBus,
} from "./lib.mjs";
import { CLAIMS_POINTER, ROOT_FILE } from "../../pi-config/extensions/spec/core/layout.mjs";
import { alive, ancestors, cgroupDirOf, cgroupOf, cmdOf, darwin, info, niceOf, tree, withEnv } from "./procs.mjs";

/** A code root of the trial's own (SOVA_CHAT_CODE_ROOT), in the checkout's gitignored .cache: on the checkout's
 *  filesystem, so a copy's node_modules is hardlinked, and visible to sandboxed chats (never /tmp, private under
 *  bwrap). Never under node_modules: a code copy (the product's, extension-deps.integration.test.ts's) walks all
 *  of node_modules, and met a trial's root there being made or removed in parallel (ENOENT). A copy's modules
 *  resolve through its own node_modules link, wherever the root is. */
const trialCodeRoot = (name) => join(ROOT, ".cache", `sova-chat-code-${name}`);

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};
const ALL = ["t1", "t1b", "t1c", "t1d", "t1e", "t2", "t3", "t4", "t4fail", "t6", "t7", "t8", "t9", "t10", "t11", "t11b", "t11c", "t12a", "t12b", "t12c", "t12d", "t13", "t14", "t15", "t16", "t17", "t17c", "t18", "t18b", "t19", "t19n", "t20", "t21", "t21c", "t21h", "t21l", "t21r", "t21rx", "tsend", "tlost", "t23", "t24", "t25", "t27", "trestart", "tdefault", "tmcp", "tserverless", "tstopchats", "tw1", "tw2", "tw3", "tw4", "tw5", "tw6", "tw7", "tw8", "tj1", "tj2", "tj3", "tj4", "tj5", "tj6", "tj6b", "trv1", "trv2", "trv3", "trv4", "trv5", "trv6", "trv7", "trv8", "trv9", "hermetic", "tyourclick", "tprofile"];
const valued = new Set(["--port", "--scratch", "--slice", "--model", "--auth", "--mode", "--driver"]);
const asked = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1]));
for (const a of asked) if (![...ALL, "plumbing", "serve", "real", "all"].includes(a)) (console.error(`unknown check ${a}; checks: ${ALL.join(" ")} real`), process.exit(2));
const checks = asked.length && !asked.includes("all") ? asked : [...ALL, ...(opt("model") ? ["real"] : [])];
const tag = `${process.pid}`;
/** When this run began: journal reads go no further back. */
const RUN_START = Date.now();
const mode = opt("mode", userBus() ? "unit" : "child");
// darwin: chats on the detached driver whatever the server's mode (no systemd; the server's unit is a launchd
// stand-in, lib.mjs launchdStandIn).
const driver = opt("driver", mode === "unit" && !darwin ? "systemd" : "detached");
if (driver === "systemd" && !userBus()) (console.error("--driver systemd needs the systemd user manager (none answers here)"), process.exit(2));
// T26 (stage5-design.md Part B/C): the server as a unit with sova-runtime.service's own settings and no switch
// (chats out of process by default); run the survival checks under it: run.mjs t1 t1b t1c t1d t1e t7 t17 t19 t21 --mode unit --live-like
const liveLike = argv.includes("--live-like");
if (liveLike && mode !== "unit") (console.error("--live-like needs --mode unit (the server as a stand-in unit)"), process.exit(2));
const fixedPort = opt("port") ? Number(opt("port")) : null;
// darwin: a short real path (/var is a link to /private/var, and deep /private/var/folders paths overrun the
// 104-byte limit of a unix socket path, 104 included).
const scratch = opt("scratch", darwin ? `/private/tmp/sova-t-${tag}` : join(process.env.TMPDIR || tmpdir(), `chat-runtime-trial-${tag}`));
if (darwin) {
  // An ssh or Terminal shell has 256 open files; a server and its chats need more (raise it: ulimit -n 8192).
  const nofile = Number(execFileSync("sh", ["-c", "ulimit -n"], { encoding: "utf8" }).trim());
  if (!(nofile >= 8192)) (console.error(`ulimit -n is ${nofile}: run \`ulimit -n 8192\` first (scripts/chat-runtime-trial/mac/run-mac.sh does)`), process.exit(2));
}
// No dash before the tag: a dash nests a slice under its prefix (sova-chats-test-1.slice sits inside
// sova-chats.slice); this one is a top-level slice of its own.
const slice = opt("slice", `sovatrial${tag}.slice`);
mkdirSync(scratch, { recursive: true });
const R = recorder(join(scratch, "results.json"));
console.log(`chat-runtime-trial: server as ${mode}, chats on the ${driver} driver${driver === "systemd" ? ` in ${slice}` : ""}; scratch ${scratch}`);

const mock = await startMock({ port: await freePort(), log: join(scratch, "mock.jsonl"), step: 400 });
const { agent, proj, claudeBin, claudeLogin } = buildAgentDir(scratch, { mockPort: mock.port, auth: opt("auth") });
const sova = join(agent, "sova");

// ── state the trial reads (the server's and the chat processes' own records) ────────────────────

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};
const readLines = (f) => {
  try {
    return readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const baseName = (p) => String(p ?? "").split("/").pop();
/** The supervisors' records of every chat process: chats/registry (the chats' own supervisor) and,
    from stage 4, chats/children/registry (workers in child placement). */
const allRecords = (agentDir = agent) =>
  ["registry", join("children", "registry")].flatMap((d) => {
    const dir = join(agentDir, "sova", "chats", d);
    try {
      return readdirSync(dir).map((f) => readJson(join(dir, f))).filter((r) => r && typeof r === "object" && r.sessionPath);
    } catch {
      return [];
    }
  });
/** The supervisor's record of this chat: {chatId, sessionPath, unit, pid, startedAt, build, sock, epoch}. */
const record = (path, agentDir = agent) => allRecords(agentDir).find((r) => baseName(r.sessionPath) === baseName(path)) ?? null;
/** The chat's process now: its record's pid when that process lives. */
const chatPid = (path, agentDir) => {
  const r = record(path, agentDir);
  return r && alive(r.pid) ? r.pid : 0;
};
/** The session file's entries. */
const entries = (path) => readLines(path);
/** Assistant messages after the user message holding `marker` (that turn's), with their stop reasons. */
function turnAssistants(path, marker) {
  const es = entries(path).filter((e) => e.type === "message");
  const at = es.findIndex((e) => e.message?.role === "user" && JSON.stringify(e.message.content).includes(marker));
  if (at < 0) return [];
  const out = [];
  for (const e of es.slice(at + 1)) {
    if (e.message?.role === "user") break;
    if (e.message?.role === "assistant") out.push(e.message);
  }
  return out;
}
const textOfMsg = (m) => (Array.isArray(m?.content) ? m.content.filter((p) => p.type === "text").map((p) => p.text).join("") : String(m?.content ?? ""));
/** How many user entries of the session hold `text`. */
const userEntriesWith = (path, text) => entries(path).filter((e) => e.type === "message" && e.message?.role === "user" && JSON.stringify(e.message.content).includes(text)).length;
/** The server's auto-resume decisions on this chat (overseer-actions.jsonl). */
const resumeDecisions = (path) => readLines(join(sova, "overseer-actions.jsonl")).filter((a) => a.tool === "auto_resume" && baseName(a.args?.path) === baseName(path));
/** The chat process's in-flight marker (<stateRoot>/chats/inflight/<sessionId>.json). */
const hasMarker = (path) => existsSync(join(sova, "chats", "inflight", `${entries(path)[0]?.id}.json`));
const inLedger = (path) => Object.keys(readJson(join(sova, "runs-in-flight.json"))?.runs ?? {}).some((p) => baseName(p) === baseName(path));
const deaths = (path) => readLines(join(sova, "chats", "deaths.jsonl")).filter((d) => JSON.stringify(d).includes(baseName(path).replace(/\.jsonl$/, "")) || baseName(d.sessionPath ?? d.session ?? d.path) === baseName(path));
const fmtDecisions = (ds) => ds.map((a) => `${a.outcome}${a.error ? `: ${a.error}` : ""}`).join("; ") || "none";

// ── one server per check ─────────────────────────────────────────────────────────────────────────

let srv = null;
let base = "";
/** The share listener of the current server (baton links' pages: /api/h/<token>/...). */
let shareBase = "";
let c = null;
let n = 0;
/** The server could not listen on its port (taken between freePort and its bind): its log says so. */
const listenFailed = (log) => {
  try {
    return /\[server\] listen failed: (.*)/.exec(readFileSync(log, "utf8"))?.[1] ?? null;
  } catch {
    return null;
  }
};
async function boot(o = {}) {
  // freePort's ports are released before the server binds them, so another process (any outgoing
  // connection's source port) may take one first: the server then exits, and it boots again on others.
  for (let attempt = 1; ; attempt++) {
    const port = o.agent ? await freePort() : (fixedPort ?? (await freePort()));
    const url = `http://127.0.0.1:${port}`;
    // A fixed build unless the check sets one: the worktree is edited while the trial runs, and a build
    // taken from the dirty tree would move between restarts and reload chats mid-check.
    // A share listener of its own on loopback, so a trial can post as a baton's participant.
    const sharePort = await freePort();
    const extra = { SOVA_SHARE_HOST: "127.0.0.1", SOVA_SHARE_PORT: String(sharePort), ...(o.extra ?? {}) };
    const env = serverEnv({ agent: o.agent ?? agent, port, driver, liveLike, slice: driver === "systemd" ? slice : undefined, idleMs: o.idleMs, build: "build" in o ? o.build : "trial-fixed", failBoot: o.failBoot, claude: { claudeBin, claudeLogin }, extra });
    const log = join(scratch, `server-${n + 1}.log`);
    const s = server({ tag: `${tag}-${++n}`, env, mode, log, root: o.root, liveLike });
    s.up();
    try {
      await healthy(url, undefined, () => listenFailed(log) ?? s.gone?.());
    } catch (err) {
      const why = listenFailed(log);
      if (!why || attempt >= 3 || (fixedPort && !o.agent)) throw err;
      R.note(`the server could not listen (${why}); booting it again on other ports`);
      await s.down();
      continue;
    }
    return booted(o, s, url, sharePort);
  }
}
async function booted(o, s, url, sharePort) {
  if (liveLike && !o.agent) {
    // No switch: chats run in processes of their own, on systemd user units where the user manager
    // answers (the stand-in unit's), else detached (darwin).
    const h = await fetch(`${url}/api/health`).then((r) => r.json()).catch(() => null);
    const want = darwin ? "detached" : driver;
    R.check(h?.chatHost?.driver === want && h?.chatHost?.bun !== false, `live-like: with no switch set, chats run in processes of their own on the ${want} driver (health chatHost ${JSON.stringify(h?.chatHost)?.slice(0, 120)})`);
  }
  const cl = client(url, tokenOf(o.agent ?? agent), o.agent ?? agent);
  if (!o.agent) {
    shareBase = `http://127.0.0.1:${sharePort}`;
    srv = s;
    c = cl;
    base = url;
  }
  return { s, c: cl, base: url };
}
async function restart(changes) {
  const before = srv.pid();
  await srv.restart(changes);
  await sleep(1000);
  await healthy(base, undefined, () => srv.gone?.() ?? null);
  R.note(`server restarted: pid ${before} → ${srv.pid()}${changes ? ` (${JSON.stringify(changes)})` : ""}`);
}
/** The agents' jobs leaf this trial's server runs its jobs in (server/agent-slices.ts: the tree's own names when a copy
    sets them, the machine's `sova-agents-jobs.slice` otherwise). */
const JOBS_LEAF = process.env.SOVA_JOBS_SLICE || `${(process.env.SOVA_AGENTS_SLICE || "sova-agents.slice").replace(/\.slice$/, "")}-jobs.slice`;
/** A kept background job's process (§app.background-jobs/keeping): what a Sova stop leaves running. */
const inJobsSlice = (pid) => {
  try {
    return readFileSync(`/proc/${pid}/cgroup`, "utf8").includes(`/${JOBS_LEAF}/`);
  } catch {
    return false;
  }
};
/**
 * Stops the server and every chat process of the agent dir (records, units of the stand-in slice).
 * `keepJobs`: as a real Sova stop does, it leaves the background jobs running.
 */
async function teardown(s = srv, agentDir = agent, { keepJobs = false } = {}) {
  if (s) await s.down();
  for (const r of allRecords(agentDir)) {
    if (driver === "systemd" && r.unit) {
      try {
        sc("stop", r.unit.endsWith(".service") ? r.unit : `${r.unit}.service`);
      } catch {}
    } else if (alive(r.pid)) {
      try {
        process.kill(r.pid, "SIGTERM");
      } catch {}
    }
  }
  await sleep(1500);
  for (const r of allRecords(agentDir))
    if (alive(r.pid))
      try {
        process.kill(r.pid, "SIGKILL");
      } catch {}
  // What no record names (a worker whose record went first, a tool or fake claude it started): every
  // process of the agent dir. A failed check left such processes running before (report-s4 item 9).
  const left = await sweep(agentDir, { mock: false, ...(keepJobs ? { spare: inJobsSlice } : {}) });
  if (left.length) R.note(`teardown: stopped ${left.length} process(es) no record named: ${left.map((p) => `${p.pid} ${p.cmd.slice(0, 80)}`).join("; ")}`);
}
/** Whether another check runs after the current one in this run (the integration tier runs one check per run). */
let anotherCheck = false;
/** A check that changed its server (another build, env or idle time) ends with this: the next check gets a
    server as boot() makes it. With no check after it, nothing would use that server (finish() stops it). */
async function nextServer() {
  if (!anotherCheck) return;
  await teardown();
  await boot();
}
async function newChat(model = "trial/m1", cl = c, ms = 40000) {
  const { path } = await cl.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: proj }) });
  const s = await chat(cl, path, ms);
  s.send({ type: "set_model", ref: model });
  await s.until((m) => m.type === "model" || m.type === "error", 15000, "set_model answer");
  return { path, s };
}
const post = (path, body, cl = c) => cl.api(path, { method: "POST", body: JSON.stringify(body ?? {}) });
/** Opens a chat the server names (the Overseer's, a project overseer's, a baton's) on the mock model. */
async function openOn(path, model = "trial/m1", cl = c) {
  const s = await chat(cl, path);
  s.send({ type: "set_model", ref: model });
  await s.until((m) => m.type === "model" || m.type === "error", 15000, "set_model answer");
  return { path, s };
}
/** The Overseer's chat, as the page opens it. */
async function overseer(cl = c) {
  const st = await cl.api("/api/overseer");
  const path = st?.path ?? st?.current?.path ?? st?.session?.path;
  if (!path) throw new Error(`no Overseer session: ${JSON.stringify(st)?.slice(0, 160)}`);
  return path;
}
let orgs = 0;
/** An org in the scratch dir with one project (the trial's proj) and one person. */
async function orgSetup(cl = c) {
  const org = await post("/api/orgs", { name: `Trial ${++orgs}`, dir: join(scratch, `ws-${orgs}`) }, cl);
  // One project per folder: each org's project gets a folder of its own.
  const root = join(scratch, `proj-${orgs}`);
  mkdirSync(root, { recursive: true });
  const pg = await post(`/api/orgs/${org.id}/projects`, { name: "Portal", root }, cl);
  const pp = await post(`/api/orgs/${org.id}/people`, { name: "Dana", role: "Staff", decides: ["Billing"] }, cl);
  return { orgId: org.id, projectId: pg.projectList[0].id, personId: pp.roster.find((x) => x.name === "Dana").id, ws: org.dir };
}
/** The project's overseer, created if it has none: {path, id, ...}. */
const projectOverseer = (projectId, cl = c) => post(`/api/projects/${projectId}/overseer`, {}, cl);
/** A look at the project now (what the schedule fires). */
const lookNow = (projectId, cl = c) => post(`/api/projects/${projectId}/overseer/run`, {}, cl);
/** A baton handed to `to`: {path, sessionId, link}. */
const startBaton = (o, cl = c) => post("/api/baton", { orgId: o.orgId, projectId: o.projectId, to: o.personId, publicTitle: "Trial", goal: "trial goal" }, cl);
/** Sends a prompt; returns its clientId (a refusal names it). */
let prompts = 0;
const prompt = (s, text) => {
  const clientId = `trial-${Date.now()}-${++prompts}`;
  s.send({ type: "prompt", text, clientId });
  return clientId;
};
const isEvent = (t) => (m) => m.type === "event" && m.event?.type === t;
const settled = (s, from = 0, ms = 180000) => s.until(isEvent("run.settled"), ms, "run.settled", from);
const delta = (re) => (m) => m.type === "event" && m.event?.type === "part.delta" && re.test(m.event.delta ?? "");
const liveText = (hello) => (hello.live?.message?.parts ?? []).filter((p) => (p.kind ?? p.type) === "text").map((p) => p.text ?? "").join("");
/** What this chat's processes logged (lib chatProcLog: chats/logs files, or the journal under systemd). */
const procLogOf = (path, { unit, pid } = {}) => chatProcLog({ stateRoot: sova, sessionId: entries(path)[0]?.id ?? "", unit, pid, since: RUN_START });
/** Whether the mock cut off a reply of `tag` (its cut-off record names the request number, not the tag). */
const cutOff = (tag) => {
  const log = mockLog(mock.log);
  const ns = new Set(log.filter((q) => q.scenario && q.tag === tag).map((q) => q.n));
  return log.some((e) => e.event === "cut-off" && ns.has(e.n));
};
/** The common restart assertions of T1 and its variants: same pid, no resume of any kind, ledger clear. */
function noResume(path, label) {
  R.check(userEntriesWith(path, RESUME_TEXT) === 0 && userEntriesWith(path, CRASH_RESUME_TEXT) === 0, `${label}: no user entry holds a "continue" text`);
  R.check(!inLedger(path), `${label}: runs-in-flight.json does not list the chat`);
  R.check(resumeDecisions(path).length === 0, `${label}: no auto-resume decision about the chat (${fmtDecisions(resumeDecisions(path))})`);
}
/** darwin (no cgroups): `pid` is apart from the server: not in its process group, so a stop of the server's
    launchd job (which signals its group) never reaches it. A detached chat is started with setsid and stays the
    server's child by ppid, so ancestry is reported, not compared; so are sessions (ps shows every session as 0
    there). The restart checks prove the survival itself. */
function apartFromServer(pid, label, what = "the chat") {
  const me = info(pid);
  const sv = info(srv.pid());
  R.check(me && sv && me.pgid !== sv.pgid, `${label}: ${what} is apart from the server, outside its process group (pid ${pid} pgid ${me?.pgid} sess ${me?.sid}; server ${sv?.pid} pgid ${sv?.pgid} sess ${sv?.sid}; ${ancestors(pid).includes(sv?.pid) ? "the server's descendant (setsid child)" : "not the server's descendant"})`);
}
function sameProcess(path, pid1, label) {
  const pid2 = chatPid(path);
  R.check(pid1 && pid2 === pid1, `${label}: the chat process survived the restart (pid ${pid1} → ${pid2 || "none"})`);
  if (darwin && pid1) {
    apartFromServer(pid1, label);
    const sock = record(path)?.sock;
    if (sock) R.check(Buffer.byteLength(sock) <= 104, `${label}: the chat's socket path fits a unix socket (${Buffer.byteLength(sock)} bytes, at most 104: ${sock})`);
  }
  if (driver === "systemd" && pid1) {
    const cg = (() => {
      try {
        return cgroupOf(pid1);
      } catch {
        return "";
      }
    })();
    R.check(cg.includes(`/${slice}/`), `${label}: the chat's cgroup is under the stand-in slice, not the server's (${cg})`);
    const unit = record(path)?.unit;
    if (unit) R.check(show(unit.endsWith(".service") ? unit : `${unit}.service`, "KillMode") === "mixed", `${label}: the chat unit has KillMode=mixed`);
  }
}

// ── checks ──────────────────────────────────────────────────────────────────────────────────────

async function t1(model) {
  const label = model ? `real ${model}` : "t1";
  const marker = model ? "REPLY-DONE real" : "[long 20 #t1]";
  const { path, s } = await newChat(model);
  // Held by the mock until the reconnect's hello is read: the reply is mid-stream across the restart
  // however long it takes (it streamed 20 s for that before).
  if (!model) await mock.hold("t1");
  prompt(s, model ? "Write about 1500 words on the history of the printing press. End with a line that reads exactly: REPLY-DONE real" : `${marker} a long reply`);
  if (model) await s.until(isEvent("part.delta"), 120000, "the real model streams").then(() => sleep(5000));
  else await s.until(delta(/part 12\//), 60000, "about 5 s of streaming");
  const pid1 = chatPid(path);
  R.check(pid1, `${label}: the chat runs in its own process (record ${JSON.stringify(record(path))?.slice(0, 200)})`);
  s.close();
  await restart();
  sameProcess(path, pid1, label);
  R.check(hasMarker(path), `${label}: the in-flight marker is still there mid-run, after the restart`);
  const s2 = await chat(c, path);
  R.check(s2.hello.isStreaming === true, `${label}: the reconnect's hello says a reply is in progress`);
  const sofar = liveText(s2.hello);
  R.check(sofar.length > 0, `${label}: the hello carries live.message.parts (${sofar.length} chars: "${sofar.slice(0, 40)}…")`);
  if (!model) await mock.hold("t1", false);
  await settled(s2, 0);
  await sleep(1500);
  const msgs = turnAssistants(path, model ? "REPLY-DONE real" : marker);
  const final = msgs.map(textOfMsg).join("");
  R.check(sofar && final.startsWith(sofar), `${label}: the reply so far is a prefix of the final reply`);
  R.check(msgs.length === 1 && msgs[0].stopReason !== "aborted" && msgs[0].stopReason !== "error", `${label}: exactly one assistant entry for the turn, not cut off (${msgs.map((m) => m.stopReason).join(", ")})`);
  R.check(final.includes(model ? "REPLY-DONE real" : "REPLY-DONE t1"), `${label}: the reply completed`);
  R.check(!hasMarker(path), `${label}: the in-flight marker is gone after the reply settled`);
  if (!model) R.check(mockLog(mock.log).filter((e) => e.tag === "t1" && e.scenario).length === 1, `${label}: the model was asked for the reply once`);
  noResume(path, label);
  s2.close();
}

async function t1b() {
  const { path, s } = await newChat();
  prompt(s, "[bash 8] run it");
  await s.until(isEvent("tool.start"), 60000, "the bash call starts");
  await sleep(1500);
  const pid1 = chatPid(path);
  s.close();
  await restart();
  sameProcess(path, pid1, "t1b");
  const s2 = await chat(c, path);
  await settled(s2, 0, 60000);
  await sleep(1500);
  const results = entries(path).filter((e) => e.type === "message" && e.message?.role === "toolResult");
  R.check(results.length === 1 && JSON.stringify(results[0]).includes("BASH-DONE"), `t1b: the bash result arrived once, complete (${results.length})`);
  R.check(mockLog(mock.log).filter((e) => e.afterTool && /BASH-DONE/.test(e.toolText ?? "")).length === 1, "t1b: the model got the result once");
  noResume(path, "t1b");
  s2.close();
}

/** The trial_ask confirm (other ui_requests are fire-and-forget status lines). */
const isConfirm = (m) => m.type === "ui_request" && m.request?.method === "confirm";
async function t1c() {
  const { path, s } = await newChat();
  prompt(s, "[ask] ask me");
  const req = await s.until(isConfirm, 60000, "the dialog");
  const pid1 = chatPid(path);
  // The browser stays attached: the restart drops it (a broker drop). Closing it first would be a
  // plain detach, which resolves open dialogs with their defaults, as today.
  await restart();
  s.close();
  sameProcess(path, pid1, "t1c");
  const s2 = await chat(c, path);
  const again = await s2.until(isConfirm, 15000, "the dialog after the restart").catch(() => null);
  R.check(again, `t1c: the dialog was re-sent after the restart (id ${req.id} → ${again?.id})`);
  if (again) {
    s2.send({ type: "ui_response", id: again.id, value: true });
    await settled(s2, 0, 60000);
    await sleep(1500);
    const { texts } = await assistantTexts(c, path);
    R.check(texts.some((t) => t.includes("DIALOG-ANSWER yes")), "t1c: the answer (yes, not the default) reached the tool");
  }
  noResume(path, "t1c");
  s2.close();
}

async function t1d() {
  const { path, s } = await newChat();
  prompt(s, "[long 40 #t1d] a long reply");
  await s.until(delta(/part 3\//), 60000, "streaming");
  s.send({ type: "steer", text: "STEER-ONE please note", clientId: `trial-steer-${Date.now()}` });
  await sleep(1000);
  const pid1 = chatPid(path);
  s.close();
  await restart();
  sameProcess(path, pid1, "t1d");
  const s2 = await chat(c, path);
  // The steer runs a second turn after the reply: wait until the model has seen it and settled.
  for (let i = 0; i < 120 && !mockLog(mock.log).some((e) => /STEER-ONE/.test(e.userText ?? "")); i++) await sleep(500);
  await sleep(3000);
  R.check(userEntriesWith(path, "STEER-ONE") === 1, `t1d: the steer is in the session once (${userEntriesWith(path, "STEER-ONE")})`);
  R.check(mockLog(mock.log).filter((e) => /STEER-ONE/.test(e.userText ?? "")).length === 1, "t1d: the model got the steer once");
  noResume(path, "t1d");
  s2.close();
}

async function t1e() {
  const { path, s } = await newChat();
  // History past pi's kept-recent window (~20k tokens), so /compact has something to cut.
  for (const k of [0, 1]) {
    const from = s.got.length;
    prompt(s, "[big 60] history");
    await settled(s, from, 60000);
  }
  // This check's requests only: one mock log serves every check of the run.
  const m0 = mockLog(mock.log).length;
  prompt(s, "/compact");
  for (let i = 0; i < 60 && !mockLog(mock.log).slice(m0).some((e) => e.scenario === "compact"); i++) await sleep(500);
  await sleep(2000);
  const pid1 = chatPid(path);
  s.close();
  await restart();
  sameProcess(path, pid1, "t1e");
  const s2 = await chat(c, path);
  for (let i = 0; i < 60 && !entries(path).some((e) => e.type === "compaction"); i++) await sleep(500);
  await sleep(1500);
  const comps = entries(path).filter((e) => e.type === "compaction");
  R.check(comps.length === 1 && JSON.stringify(comps[0]).includes("COMPACT-SUMMARY"), `t1e: the compaction completed and was written once (${comps.length})`);
  R.check(mockLog(mock.log).slice(m0).filter((e) => e.event === "cut-off" && e.scenario === "compact").length === 0, "t1e: the summary request was never cut off");
  noResume(path, "t1e");
  s2.close();
}

async function t2() {
  const { path, s } = await newChat();
  prompt(s, "[long 40 #t2] a long reply");
  await s.until(delta(/part 5\//), 60000, "streaming");
  const pid1 = chatPid(path);
  if (!R.check(pid1, "t2: the chat's process is found")) return;
  const from = s.got.length;
  const closed = new Promise((r) => s.ws.once("close", (code) => r(code)));
  // This check's requests only: one mock log serves every check of the run.
  const m0 = mockLog(mock.log).length;
  process.kill(pid1, "SIGKILL");
  R.note(`t2: killed chat process ${pid1}`);
  const err = await s.until((m) => m.type === "error" && /stopped unexpectedly/.test(m.message ?? ""), 20000, "the pane's error", from).catch(() => null);
  R.check(err?.code === "internal", `t2: the pane got the stopped-unexpectedly error ("${err?.message?.slice(0, 120)}")`);
  const code = await Promise.race([closed, sleep(10000).then(() => "none")]);
  R.check(code === 4500, `t2: the socket closed with 4500 (${code})`);
  R.check(deaths(path).length === 1, `t2: one death recorded in chats/deaths.jsonl (${deaths(path).length})`);
  // The resume reopens the chat in a new process and sends the crash text once.
  for (let i = 0; i < 60 && !mockLog(mock.log).slice(m0).some((e) => e.tag === "resume"); i++) await sleep(500);
  // The model request comes before the session file holds the user entry (pi writes it on its own
  // schedule), so wait for the entry with a deadline; the count is still checked as exactly 1 here
  // and again after the second kill, so a missing or doubled continue fails.
  await waitFor(() => userEntriesWith(path, CRASH_RESUME_TEXT) >= 1, 20000, 200);
  const pid2 = chatPid(path);
  R.check(pid2 && pid2 !== pid1, `t2: a new process hosts the chat (pid ${pid1} → ${pid2 || "none"})`);
  R.check(userEntriesWith(path, CRASH_RESUME_TEXT) === 1 && userEntriesWith(path, RESUME_TEXT) === 0, `t2: the crash "continue" was sent once (${userEntriesWith(path, CRASH_RESUME_TEXT)}), never the restart text`);
  // A second kill while the resume runs: never resumed again.
  await sleep(2000);
  // Under load the wait above can eat the resume's ~10 s reply; a kill of an idle chat would test nothing.
  R.check(!mockLog(mock.log).slice(m0).some((e) => e.event === "done" && e.tag === "resume"), "t2: the second kill lands while the resume runs");
  if (pid2) process.kill(pid2, "SIGKILL");
  R.note(`t2: killed the resuming process ${pid2}`);
  // An absence: no second resume. One would be sent RESUME_DELAY_MS (5 s, server/auto-resume.ts) after the
  // second death is recorded: wait for that record, then the delay and as much again.
  await waitFor(() => deaths(path).length >= 2, 15000);
  await sleep(10000);
  R.check(userEntriesWith(path, CRASH_RESUME_TEXT) === 1, `t2: the cut-off resume was not resumed a second time (${userEntriesWith(path, CRASH_RESUME_TEXT)})`);
  R.check(mockLog(mock.log).slice(m0).filter((e) => e.tag === "resume" && e.scenario).length === 1, "t2: the model was asked to continue once");
  R.check(!hasMarker(path), "t2: no in-flight marker is left after the deaths were handled");
  const s2 = await chat(c, path);
  R.check(chatPid(path) && chatPid(path) !== pid2, "t2: reconnecting spawns a new process");
  s2.close();
}

async function t3() {
  // A fresh server with a 3 s idle stop.
  await teardown();
  await boot({ idleMs: 3000 });
  const { path, s } = await newChat();
  prompt(s, "[long 25 #t3] a long reply");
  await s.until(delta(/part 2\//), 30000, "streaming");
  const pid1 = chatPid(path);
  await sleep(6000);
  R.check(chatPid(path) === pid1, "t3: with a run in flight and a client attached, the process stays");
  s.close();
  await sleep(4000);
  R.check(chatPid(path) === pid1, "t3: with a run in flight and no client, the process stays");
  for (let i = 0; i < 60 && !mockLog(mock.log).some((e) => e.event === "done" && e.tag === "t3"); i++) await sleep(500);
  for (let i = 0; i < 40 && alive(pid1); i++) await sleep(500);
  R.check(!alive(pid1), `t3: after the run, with nobody attached, the process stopped (${alive(pid1) ? "still alive" : "gone"})`);
  R.check(deaths(path).length === 0, "t3: an idle stop is no death");
  const s2 = await chat(c, path);
  const pid2 = chatPid(path);
  R.check(pid2 && pid2 !== pid1, `t3: attaching reopens it in a new process (pid ${pid2})`);
  R.check(JSON.stringify(s2.hello.items).includes("REPLY-DONE t3"), "t3: the reopened chat shows its history");
  prompt(s2, "say ok again");
  await settled(s2, 0, 60000);
  R.check(true, "t3: a new turn ran after the reopen");
  // Quiet with the client still attached: it closes all the same, and the client is told so
  // (§app.chat-processes/idle-stop), never asked to reconnect.
  const told = await s2.until((m) => m.type === "closed" || m.type === "error", 30000, "closed").catch(() => null);
  R.check(told?.type === "closed" && told.reason === "idle", `t3: a quiet chat with a client attached closes, the client told "closed" (${JSON.stringify(told)})`);
  for (let i = 0; i < 40 && alive(pid2); i++) await sleep(500);
  R.check(!alive(pid2), "t3: its process exited");
  R.check(deaths(path).length === 0, "t3: no death");
  await sleep(5000);
  R.check(!chatPid(path) || !alive(chatPid(path)), `t3: nothing started it again on its own (${chatPid(path)})`);
  s2.close();
  await nextServer();
}

/** §chat.transcript/instant-open "a chat whose link drops", over real chat processes. The chat's test cut
    (SOVA_CHAT_TEST_CUT_LINK_AT, server/chat-runtime/host.ts) takes a marked send and drops its link before the
    acknowledgement reaches the server; `+away` keeps the chat unreachable past the server's relink wait (15 s). */
async function tlost() {
  await teardown();
  await boot({ extra: { SOVA_CHAT_TEST_CUT_LINK_AT: "TLOST", SOVA_CHAT_TEST_AWAY_MS: "20000" } });
  const open = async () => {
    const { path } = await c.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: proj }) });
    const s = await chat(c, path);
    s.send({ type: "set_model", ref: "trial/m1" });
    await s.until((m) => m.type === "model" || m.type === "error", 15000, "set_model answer");
    return { path, s };
  };
  const answersTo = (s, id) => s.got.filter((m) => (m.type === "send_ack" || m.type === "error") && m.clientId === id);
  const hellosAfter = (s, from) => s.got.slice(from).filter((m) => m.type === "hello").length;
  const doneTurn = async (path, marker) => {
    for (let i = 0; i < 120 && !turnAssistants(path, marker).some((m) => m.stopReason && m.stopReason !== "toolUse"); i++) await sleep(500);
  };

  // (a) The link is back at once: the send goes again, the chat acknowledges what it took, and it runs once.
  const a = await open();
  const aFrom = a.s.got.length;
  a.s.send({ type: "prompt", text: "TLOST-A say ok", clientId: "tlost-a" });
  const ackA = await a.s.until((m) => (m.type === "send_ack" || m.type === "error") && m.clientId === "tlost-a", 60000, "tlost-a's answer").catch(() => null);
  R.check(ackA?.type === "send_ack", `tlost: a send whose acknowledgement the dropped link lost is acknowledged after the relink (${JSON.stringify(ackA)?.slice(0, 160)})`);
  const helloAt = a.s.got.findIndex((m, i) => i >= aFrom && m.type === "hello");
  const ackAt = a.s.got.indexOf(ackA);
  R.check(helloAt >= 0 && helloAt < ackAt, `tlost: the pane hears the relinked chat's hello before the acknowledgement, so its row reads Sending… until then (hello at ${helloAt}, ack at ${ackAt})`);
  await doneTurn(a.path, "TLOST-A");
  await sleep(1500);
  R.check(userEntriesWith(a.path, "TLOST-A") === 1, `tlost: the send runs once (${userEntriesWith(a.path, "TLOST-A")} user entries)`);
  R.check(answersTo(a.s, "tlost-a").length === 1, `tlost: one answer reaches the pane (${answersTo(a.s, "tlost-a").length})`);
  a.s.close();

  // (b) The chat stays unreachable past the wait: the pane gets the text back, saying it may have arrived; once the
  // chat is back it holds the message once, and nothing sends it again.
  const b = await open();
  const bFrom = b.s.got.length;
  const sentAt = Date.now();
  b.s.send({ type: "prompt", text: "TLOST+away B say ok", clientId: "tlost-b" });
  const back = await b.s.until((m) => (m.type === "send_ack" || m.type === "error") && m.clientId === "tlost-b", 60000, "tlost-b's answer").catch(() => null);
  const waited = Date.now() - sentAt;
  R.check(back?.type === "error" && back.code === "refused" && back.maybeSent === true && /may have arrived/.test(back.message ?? ""), `tlost: unreachable past the wait, the send comes back saying it may have arrived (${JSON.stringify(back)?.slice(0, 200)})`);
  R.check(waited >= 14000 && waited < 20000, `tlost: it comes back after the relink wait, not before and not after the chat is back (${waited} ms)`);
  const backAt = b.s.got.indexOf(back);
  await b.s.until((m) => m.type === "hello", 40000, "the hello once the chat is back", backAt + 1).catch(() => null);
  R.check(backAt >= bFrom && hellosAfter(b.s, backAt + 1) >= 1, "tlost: the chat links again once it is reachable, and the pane hears its hello");
  await doneTurn(b.path, "TLOST+away");
  await sleep(1500);
  R.check(userEntriesWith(b.path, "TLOST+away") === 1, `tlost: after the relink the chat holds exactly one entry for it (${userEntriesWith(b.path, "TLOST+away")})`);
  R.check(answersTo(b.s, "tlost-b").length === 1, `tlost: one answer reaches the pane (${answersTo(b.s, "tlost-b").length})`);
  b.s.close();
}

/** §chat.transcript/send-while-starting, end to end over real chat processes. */
async function tsend() {
  await teardown();
  await boot({ idleMs: 3000 });
  const draftOf = (path) => (readJson(join(sova, "drafts.json"))?.drafts ?? {})[entries(path)[0]?.id]?.text ?? null;
  /** A chat on m1 with one turn done, then closed for being quiet with no socket. */
  const quietChat = async (cwd) => {
    const { path } = await c.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: cwd ?? proj }) });
    const s = await chat(c, path);
    s.send({ type: "set_model", ref: "trial/m1" });
    await s.until((m) => m.type === "model" || m.type === "error", 15000, "set_model answer");
    prompt(s, "say ok first");
    await settled(s, 0, 60000);
    const pid = chatPid(path);
    s.close();
    // 3 s idle, but under a loaded test run the quiet check and the exit take longer.
    for (let i = 0; i < 180 && alive(pid); i++) await sleep(500);
    R.check(!alive(pid), `tsend: the chat closed for being quiet (${alive(pid) ? "still alive" : "gone"})`);
    return path;
  };
  /** A socket that sends `msgs` the moment it opens and closes at once, before any hello. */
  const sendAndLeave = async (path, msgs) => {
    const raw = c.socket(`/ws/chat?path=${encodeURIComponent(path)}&wire=2&tail=rest`);
    await raw.opened;
    for (const m of msgs) raw.send(m);
    raw.close();
    return raw;
  };
  const userTurns = (path, text) => userEntriesWith(path, text);

  // (a) A model switch, then a message, on a socket closed before the chat said hello.
  const a = await quietChat();
  const raw = await sendAndLeave(a, [
    { type: "set_model", ref: "trial/m2" },
    { type: "prompt", text: "TSEND-A say ok", clientId: "tsend-a" },
  ]);
  R.check(!raw.got.some((m) => m.type === "hello"), "tsend: the socket closed before the chat's hello");
  for (let i = 0; i < 60 && !turnAssistants(a, "TSEND-A").some((m) => m.stopReason && m.stopReason !== "toolUse"); i++) await sleep(500);
  R.check(userTurns(a, "TSEND-A") === 1, `tsend: the message sent on a socket that left before the hello landed once (${userTurns(a, "TSEND-A")})`);
  const es = entries(a);
  const switchAt = es.findIndex((e) => e.type === "model_change" && e.modelId === "m2");
  const userAt = es.findIndex((e) => e.type === "message" && e.message?.role === "user" && JSON.stringify(e.message.content).includes("TSEND-A"));
  R.check(switchAt >= 0 && switchAt < userAt, `tsend: the model switch sent first is applied first (model_change m2 at ${switchAt}, message at ${userAt})`);
  const reply = turnAssistants(a, "TSEND-A")[0];
  R.check(reply?.model === "m2", `tsend: the reply ran on the model switched to first (${reply?.model})`);

  // (b) The same client id on two sockets: one user entry.
  const b = await quietChat();
  const one = c.socket(`/ws/chat?path=${encodeURIComponent(b)}&wire=2&tail=rest`);
  await one.opened;
  one.send({ type: "prompt", text: "TSEND-B say ok", clientId: "tsend-b" });
  await one.until((m) => m.type === "send_ack" && m.clientId === "tsend-b", 30000, "first socket's ack");
  const two = c.socket(`/ws/chat?path=${encodeURIComponent(b)}&wire=2&tail=rest`);
  await two.opened;
  two.send({ type: "prompt", text: "TSEND-B say ok", clientId: "tsend-b" });
  const ack = await two.until((m) => (m.type === "send_ack" && m.clientId === "tsend-b") || (m.type === "error" && m.clientId === "tsend-b"), 30000, "second socket's answer").catch(() => null);
  for (let i = 0; i < 60 && !turnAssistants(b, "TSEND-B").some((m) => m.stopReason && m.stopReason !== "toolUse"); i++) await sleep(500);
  await sleep(2000);
  R.check(userTurns(b, "TSEND-B") === 1, `tsend: one client id on two sockets runs once (${userTurns(b, "TSEND-B")} user entries; second answered ${JSON.stringify(ack)?.slice(0, 80)})`);
  R.check(ack?.type === "send_ack", "tsend: the second socket is answered as taken, not refused");
  two.close();
  one.close();

  // (d) A page that went before its socket opened hands its frames over (POST /api/chat/frames):
  // no socket at all; they run in order, and the same frames posted again run once.
  const d = await quietChat();
  const posted = [
    { type: "set_model", ref: "trial/m2" },
    { type: "prompt", text: "TSEND-D say ok", clientId: "tsend-d" },
  ];
  const q = `/api/chat/frames?path=${encodeURIComponent(d)}`;
  const r1 = await c.api(q, { method: "POST", body: JSON.stringify({ frames: posted }) });
  const r2 = await c.api(q, { method: "POST", body: JSON.stringify({ frames: [posted[1]] }) });
  R.check(r1?.accepted === 2 && r2?.accepted === 1, `tsend: POST /api/chat/frames accepts the frames (${JSON.stringify([r1, r2])})`);
  for (let i = 0; i < 60 && !turnAssistants(d, "TSEND-D").some((m) => m.stopReason && m.stopReason !== "toolUse"); i++) await sleep(500);
  await sleep(2000);
  R.check(userTurns(d, "TSEND-D") === 1, `tsend: frames posted with no socket run, and the same client id posted twice runs once (${userTurns(d, "TSEND-D")})`);
  const ed = entries(d);
  const dSwitch = ed.findIndex((e) => e.type === "model_change" && e.modelId === "m2");
  const dUser = ed.findIndex((e) => e.type === "message" && e.message?.role === "user" && JSON.stringify(e.message.content).includes("TSEND-D"));
  R.check(dSwitch >= 0 && dSwitch < dUser, `tsend: posted frames run in order, the switch first (${dSwitch} < ${dUser})`);
  R.check(turnAssistants(d, "TSEND-D")[0]?.model === "m2", "tsend: the posted message ran on the model posted before it");
  let bad = null;
  try {
    await c.api(q, { method: "POST", body: JSON.stringify({ frames: [{ nope: 1 }] }) });
  } catch (e) {
    bad = String(e);
  }
  R.check(!!bad && bad.includes("400"), `tsend: a malformed body is refused (${bad?.slice(0, 60)})`);

  // (c1) Its model turned off in Settings, with no socket left: the text goes back as the draft.
  const c1 = await quietChat();
  await c.api("/api/sessions/draft", { method: "PUT", body: JSON.stringify({ path: c1, text: "earlier draft" }) });
  await c.api("/api/settings/models", { method: "PUT", body: JSON.stringify({ disabledProviders: [], disabledModels: ["trial/m1"], subagentDisabledProviders: [], subagentDisabledModels: [] }) });
  await sendAndLeave(c1, [{ type: "prompt", text: "TSEND-C1 refused", clientId: "tsend-c1" }]);
  for (let i = 0; i < 60 && !(draftOf(c1) ?? "").includes("TSEND-C1"); i++) await sleep(500);
  R.check(draftOf(c1) === "TSEND-C1 refused\n\nearlier draft", `tsend: a message its turned-off model refused goes back ahead of the saved draft (${JSON.stringify(draftOf(c1))})`);
  R.check(userTurns(c1, "TSEND-C1") === 0, "tsend: the refused message never ran");
  await c.api("/api/settings/models", { method: "PUT", body: JSON.stringify({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }) });

  // (c2) A chat that can't start (its folder can't be reached: a folder that is gone opens in the home
  // folder instead), with no socket left: the text goes back as the draft.
  const shut = join(scratch, "tsend-shut");
  const unreachable = join(shut, "repo");
  mkdirSync(unreachable, { recursive: true });
  const c2 = await quietChat(unreachable);
  chmodSync(shut, 0o000);
  try {
    await sendAndLeave(c2, [{ type: "prompt", text: "TSEND-C2 never started", clientId: "tsend-c2" }]);
    for (let i = 0; i < 60 && draftOf(c2) === null; i++) await sleep(500);
  } finally {
    chmodSync(shut, 0o755);
  }
  R.check(draftOf(c2) === "TSEND-C2 never started", `tsend: a message whose chat failed to start goes back as the draft (${JSON.stringify(draftOf(c2))})`);
  const list = await c.api("/api/sessions");
  const rows = Array.isArray(list) ? list : (list?.sessions ?? []);
  const listed = rows.find((x) => baseName(x.path) === baseName(c2)) ?? null;
  R.check(!!listed && (listed.hasDraft === true || !!listed.draftPreview), `tsend: the session list marks its draft (${JSON.stringify({ hasDraft: listed?.hasDraft, draftPreview: listed?.draftPreview })})`);
  await nextServer();
}

const codeMsgs = (s, from = 0) => s.got.slice(from).filter((m) => m.type === "code");
/** Waits (up to 90 s: a replacement boots under whatever load the machine has) until the chat runs in a
    new process on build b; between the old process's exit and the new record there is no pid. */
async function waitReloaded(path, oldPid) {
  for (let i = 0; i < 180; i++) {
    const p = chatPid(path);
    if (p && p !== oldPid && record(path)?.build === "trial-b") return;
    await sleep(500);
  }
}
// Each run of t4 tags B's reply on its own (t4 t4 t4 shares one mock log).
let t4runs = 0;
async function t4() {
  const bTag = `t4b${++t4runs}`;
  await teardown();
  await boot({ build: "trial-a" });
  // Chat A: attached the whole time, reloaded with Reload now.
  const A = await newChat();
  prompt(A.s, "say ok");
  await settled(A.s, 0, 60000);
  // Chat B: mid-reply at the restart, nobody attached: reloads by itself once the reply ends.
  const B = await newChat();
  // Held open by the mock until Reload now has been answered: under load the restart and reattach
  // outlasted the reply's 12 s, B (unattended) then reloaded by itself, and no "pending" came.
  await mock.hold(bTag);
  prompt(B.s, `[long 30 #${bTag}] a long reply`);
  await B.s.until(delta(/part 3\//), 30000, "B streams");
  const pidA = chatPid(A.path);
  const pidB = chatPid(B.path);
  // Chat C: idle, nobody attached, never asked: the automatic reload alone moves it.
  const C = await newChat();
  prompt(C.s, "say ok");
  await settled(C.s, 0, 60000);
  const pidC = chatPid(C.path);
  C.s.close();
  // A's browser stays attached: the restart drops it (its pane is kept as an orphan) and it comes
  // straight back, as a page does.
  B.s.close();
  await restart({ [KNOBS.build]: "trial-b" });
  A.s.close();
  const a2 = await chat(c, A.path);
  const older = await a2.until((m) => m.type === "code", 15000, "A's code state").catch(() => null);
  R.check(older?.state === "older", `t4: an attached chat on the old build shows "older" (${JSON.stringify(older)})`);
  // Reload now on B while its reply runs: pending, never a cut.
  const b2 = await chat(c, B.path);
  const bf = b2.got.length;
  b2.send({ type: "reload_code" });
  const pend = await b2.until((m) => m.type === "code" && m.pending, 10000, "pending", bf).catch(() => null);
  const bEnded = mockLog(mock.log).some((e) => e.event === "done" && e.tag === bTag);
  await mock.hold(bTag, false);
  R.check(pend?.state === "older" && pend.pending === true, `t4: Reload now during a reply answers {older, pending} (${JSON.stringify(pend)}; reply ended first: ${bEnded}; B pid ${pidB} → ${chatPid(B.path)}; code frames ${JSON.stringify(codeMsgs(b2).slice(-3))})`);
  b2.close();
  // B must not reload while its reply runs.
  for (let i = 0; i < 60 && !mockLog(mock.log).some((e) => e.event === "done" && e.tag === bTag); i++) {
    if (chatPid(B.path) !== pidB) break;
    await sleep(500);
  }
  // The mock's "done" comes as the stream ends; the chat writes its assistant entry a moment later.
  await waitFor(() => turnAssistants(B.path, `[long 30 #${bTag}]`).length > 0, 10000, 200);
  const bMsgs = turnAssistants(B.path, `[long 30 #${bTag}]`);
  R.check(mockLog(mock.log).some((e) => e.event === "done" && e.tag === bTag) && !cutOff(bTag) && bMsgs.length === 1 && bMsgs[0].stopReason !== "aborted", `t4: B's reply ran to its end, never cut by a reload (assistant entries ${bMsgs.map((m) => m.stopReason).join(", ") || "none"})`);
  await waitReloaded(B.path, pidB);
  const recB = record(B.path);
  R.check(chatPid(B.path) && chatPid(B.path) !== pidB && recB?.build === "trial-b", `t4: B (Reload now while busy) reloaded at its quiet moment (pid ${pidB} → ${chatPid(B.path)}, build ${recB?.build})`);
  await waitReloaded(C.path, pidC);
  R.check(chatPid(C.path) && chatPid(C.path) !== pidC && record(C.path)?.build === "trial-b", `t4: an idle unattended chat reloaded by itself (pid ${pidC} → ${chatPid(C.path)}, build ${record(C.path)?.build})`);
  // A: attached, so it waits for the dwell; Reload now reloads at once.
  R.check(chatPid(A.path) === pidA, "t4: A, attached, did not reload by itself");
  const from = a2.got.length;
  a2.send({ type: "reload_code" });
  const reloaded = await a2.until((m) => m.type === "error" && m.code === "reloaded", 40000, "the reloaded notice", from).catch(() => null);
  R.check(reloaded, "t4: Reload now reloaded the chat (an error frame with code reloaded)");
  await waitReloaded(A.path, pidA);
  const a3 = await chat(c, A.path);
  await sleep(2000);
  R.check(chatPid(A.path) !== pidA && record(A.path)?.build === "trial-b", `t4: A runs a new process on build b (pid ${pidA} → ${chatPid(A.path)})`);
  R.check(codeMsgs(a3).every((m) => m.state !== "older"), "t4: the reloaded chat shows no badge");
  // Reload now on a current chat answers "current", never an error, and reloads nothing.
  const f2 = a3.got.length;
  const pidA2 = chatPid(A.path);
  a3.send({ type: "reload_code" });
  const answer = await a3.until((m) => m.type === "code" || m.type === "error", 10000, "the answer", f2).catch(() => null);
  await sleep(2000);
  const errs = a3.got.slice(f2).filter((m) => m.type === "error");
  R.check(answer?.type === "code" && answer.state === "current" && !errs.length && chatPid(A.path) === pidA2, `t4: Reload now on a current chat answers {code: current} and reloads nothing (${JSON.stringify(answer)})`);
  a2.close();
  a3.close();
  await nextServer();
}

async function t4fail() {
  await teardown();
  await boot({ build: "trial-a" });
  const A = await newChat();
  prompt(A.s, "say ok");
  await settled(A.s, 0, 60000);
  const B = await newChat();
  prompt(B.s, "say ok");
  await settled(B.s, 0, 60000);
  const pidA = chatPid(A.path);
  const pidB = chatPid(B.path);
  A.s.close();
  B.s.close();
  const logFile = join(scratch, `server-${n}.log`);
  const logFrom = existsSync(logFile) ? readFileSync(logFile, "utf8").length : 0;
  const ids = [entries(A.path)[0]?.id, entries(B.path)[0]?.id];
  const rollout = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").slice(logFrom) : "").split("\n").filter((l) => l.includes("[chat-rollout]"));
  await restart({ [KNOBS.build]: "trial-b", [KNOBS.failBoot]: "trial-b" });
  // The rollout's own verdicts, not a fixed sleep: one chat's replacement fails (its waitReady gives up
  // only after readyTimeoutMs, 30 s), the other's automatic reload is skipped. Each starts only once the
  // server took the chat back (up to 60 s, chat-host.ts takeBack). A fixed 45 s ran out under full load
  // with neither verdict in (older, older). Bounded by those limits: 60 + 30 s, plus as much again.
  const verdicts = () => {
    const ls = rollout();
    return { failed: ids.filter((id) => ls.some((l) => l.includes(`${id}: could not start on new code`))), halted: ids.filter((id) => ls.some((l) => l.includes(`${id}: no automatic reload`))) };
  };
  const t0 = Date.now();
  const both = await waitFor(() => {
    const v = verdicts();
    return v.failed.length + v.halted.length >= 2;
  }, 180000);
  R.note(`t4fail: rollout verdicts ${both ? "in" : "not all in"} after ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(verdicts())}`);
  const kept = [chatPid(A.path) === pidA, chatPid(B.path) === pidB];
  R.check(kept[0] && kept[1], `t4fail: both old processes are kept (A ${pidA} → ${chatPid(A.path)}, B ${pidB} → ${chatPid(B.path)})`);
  const a2 = await chat(c, A.path);
  const b2 = await chat(c, B.path);
  await sleep(2000);
  const states = [codeMsgs(a2).at(-1)?.state, codeMsgs(b2).at(-1)?.state];
  R.check(states.includes("failed") && states.filter((x) => x === "failed").length === 1, `t4fail: exactly one chat shows "failed", the rollout halted before the other (${states.join(", ")}; rollout: ${JSON.stringify(rollout().slice(-6))})`);
  R.check(states.every((x) => x === "older" || x === "failed"), "t4fail: the other stays on older code");
  a2.close();
  b2.close();
  await nextServer();
}

async function t7() {
  // Needs the server's test-only served tool (trial_served_sleep, on with SOVA_CHAT_TEST_SERVED=1).
  await teardown();
  await boot({ extra: { SOVA_CHAT_TEST_SERVED: "1" } });
  const { path, s } = await newChat();
  prompt(s, "[served] run it");
  await s.until(isEvent("tool.start"), 60000, "the served call starts");
  await sleep(2000);
  s.close();
  await restart();
  const s2 = await chat(c, path);
  // The unknown outcome lands as soon as the chat hears from the new server, often before this
  // browser is back: read the session, not the stream.
  for (let i = 0; i < 120 && !entries(path).some((e) => e.type === "message" && e.message?.role === "assistant" && /TOOL-ANSWERED/.test(textOfMsg(e.message))); i++) await sleep(500);
  await sleep(1500);
  const results = entries(path).filter((e) => e.type === "message" && e.message?.role === "toolResult");
  R.check(results.length === 1 && /outcome is unknown/.test(JSON.stringify(results[0])), `t7: the chat's tool result is the unknown-outcome text (${JSON.stringify(results[0]?.message?.content)?.slice(0, 160)})`);
  const runs = readLines(join(sova, "chats", "test-served.jsonl")).filter((e) => e.event === "start");
  R.check(runs.length === 1, `t7: the action ran once (${runs.length} starts)`);
  // A new call from the adopted chat, after the restart: the new server serves its tools too.
  const before = entries(path).filter((e) => e.message?.role === "toolResult").length;
  prompt(s2, "[served-quick] again");
  for (let i = 0; i < 40 && entries(path).filter((e) => e.message?.role === "toolResult").length === before; i++) await sleep(500);
  const quick = entries(path).filter((e) => e.message?.role === "toolResult").slice(before);
  R.check(quick.length === 1 && /SERVED-DONE/.test(JSON.stringify(quick[0])), `t7: an adopted chat's new server-hosted call runs on the new server (${JSON.stringify(quick[0]?.message?.content)?.slice(0, 120)})`);
  s2.close();
  // An undelivered call: the chat makes it while the server is down; it runs once the server is back.
  const late = await newChat();
  prompt(late.s, "[served-late] run it later");
  await late.s.until(delta(/part 2\//), 30000, "streaming");
  late.s.close();
  await srv.down();
  await sleep(8000);
  srv.up();
  await healthy(base);
  for (let i = 0; i < 60 && !entries(late.path).some((e) => e.type === "message" && e.message?.role === "assistant" && /TOOL-ANSWERED/.test(textOfMsg(e.message))); i++) await sleep(500);
  const lateResult = entries(late.path).filter((e) => e.type === "message" && e.message?.role === "toolResult");
  R.check(lateResult.length === 1 && /SERVED-DONE/.test(JSON.stringify(lateResult[0])), `t7: a call made while the server was down ran once it came back (${JSON.stringify(lateResult[0]?.message?.content)?.slice(0, 120)})`);
  const all = readLines(join(sova, "chats", "test-served.jsonl"));
  R.check(all.filter((e) => e.event === "start").length === 3 && all.filter((e) => e.event === "end").length === 2, `t7: the late call ran exactly once, to its end (${all.map((e) => e.event).join(", ")})`);
  await nextServer();
}

async function t8() {
  // A second server on an agent dir of its own.
  const bAgent = buildAgentDir(join(scratch, "b"), { mockPort: mock.port }).agent;
  const B = await boot({ agent: bAgent });
  const a = await newChat();
  const b = await newChat("trial/m1", B.c);
  prompt(a.s, "say ok");
  prompt(b.s, "say ok");
  await Promise.all([settled(a.s, 0, 60000), settled(b.s, 0, 60000)]);
  const pidA = chatPid(a.path);
  const pidB = chatPid(b.path, bAgent);
  a.s.close();
  b.s.close();
  await restart();
  await sleep(3000);
  R.check(alive(pidB) && chatPid(b.path, bAgent) === pidB, `t8: B's chat is untouched by A's restart (pid ${pidB})`);
  R.check(!allRecords().some((r) => baseName(r.sessionPath) === baseName(b.path)), "t8: A did not adopt B's chat");
  R.check(chatPid(a.path) === pidA, "t8: A re-adopted its own chat");
  await teardown(B.s, bAgent);
  R.check(chatPid(a.path) === pidA, "t8: stopping B left A's chat running");
}

async function t9() {
  const { path, s } = await newChat();
  prompt(s, "say ok");
  await settled(s, 0, 60000);
  const pid1 = chatPid(path);
  if (!R.check(pid1, "t9: the chat's process is found")) return;
  const from = s.got.length;
  const closed = new Promise((r) => s.ws.once("close", (code) => r(code)));
  process.kill(pid1, "SIGTERM");
  R.note(`t9: SIGTERM to chat process ${pid1}`);
  const bye = await s.until((m) => m.type === "error", 10000, "the pane's notice", from).catch(() => null);
  R.check(bye?.code === "reloaded" && !/stopped unexpectedly/.test(bye?.message ?? ""), `t9: the pane got a quiet reloaded, no crash text (${JSON.stringify(bye)})`);
  const code = await Promise.race([closed, sleep(10000).then(() => "still open")]);
  R.check(code !== "still open", `t9: the pane's socket was closed so the browser reconnects (${code})`);
  const t0 = Date.now();
  const s2 = await chat(c, path, 10000).catch((e) => (R.note(String(e)), null));
  R.check(s2?.hello && Date.now() - t0 < 10000, `t9: the reconnect got a fresh hello within seconds (${Date.now() - t0} ms)`);
  R.check(s2 && JSON.stringify(s2.hello.items).includes("ok"), "t9: the hello shows the chat's history");
  const pid2 = chatPid(path);
  R.check(pid2 && pid2 !== pid1, `t9: a new process hosts the chat (pid ${pid1} → ${pid2 || "none"})`);
  R.check(deaths(path).length === 0, "t9: an outside SIGTERM is no death");
  s2?.close();
}

// ── stage 3: the Overseer, project overseers, batons and powers chats (stage3-design.md §10.2) ───

/** Waits until `cond()` holds (true) or `ms` passed (false). */
async function waitFor(cond, ms, every = 500) {
  const end = Date.now() + ms;
  for (;;) {
    if (await cond()) return true;
    if (Date.now() > end) return false;
    await sleep(every);
  }
}
const toolResults = (path) => entries(path).filter((e) => e.type === "message" && e.message?.role === "toolResult");
const resultText = (e) => JSON.stringify(e?.message?.content ?? "").slice(0, 200);
/** Where the chat runs: "process" (a live chat process of its own, not the server) or "server". */
const whereOf = (path) => {
  const pid = chatPid(path);
  return pid && pid !== srv.pid() ? "process" : "server";
};
/** A user prompt into an open chat, waited for until its run settled; the tool results it added. */
async function turn(o, text, ms = 60000) {
  const from = o.s.got.length;
  const before = toolResults(o.path).length;
  prompt(o.s, text);
  await settled(o.s, from, ms);
  await sleep(500);
  return toolResults(o.path).slice(before);
}
/** A fresh ordinary chat given session powers (an inline profile: read, message, all sessions). */
async function powersChat() {
  const { path } = await post("/api/sessions", { cwd: proj });
  await post("/api/sessions/profile", { path, profile: { remove: [], grant: ["sessions.read", "sessions.message", "sessions.all"] } });
  return openOn(path);
}
/** The org's statechart log rows (portable and host-local), oldest first. */
function orgLog(o) {
  const dirs = [join(o.ws, "statecharts", "log"), join(sova, "statecharts", o.orgId, "log")];
  const rows = [];
  for (const d of dirs) {
    let files = [];
    try {
      files = readdirSync(d).filter((f) => f.endsWith(".jsonl"));
    } catch {}
    for (const f of files) rows.push(...readLines(join(d, f)));
  }
  return rows.sort((a, b) => a.at - b.at);
}
/** Rows of `event` on the baton session `sid` since `t0`, taken (not refused). */
const batonRows = (o, sid, event, t0 = 0) => orgLog(o).filter((r) => r.event === event && String(r.session ?? "").includes(sid) && r.at >= t0 && !r.refused);
/** A participant's message through the share hub (the baton link's page). */
async function participantSays(link, text) {
  const token = String(link).split("/").pop();
  const res = await fetch(`${shareBase}/api/h/${token}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  return { status: res.status, body: await res.text() };
}
/** An org and a baton held by Dana, its chat on the mock. */
async function batonSetup() {
  const o = await orgSetup();
  const b = await startBaton(o);
  return { o, b, sid: b.sessionId, path: b.path };
}

// T6': the Overseer, a project overseer, a baton and a powers chat each run in a
// process of their own; a worker's session file stays in the server.
async function t6() {
  // Chats an earlier check left running on this server are not this check's.
  const t6at = Date.now();
  const ov = await openOn(await overseer());
  await turn(ov, "say ok");
  const o = await orgSetup();
  const po = await projectOverseer(o.projectId);
  const poc = await openOn(po.path);
  await turn(poc, "say ok");
  const b = await startBaton(o);
  const bc = await chat(c, b.path);
  await waitFor(() => chatPid(b.path), 15000);
  const pw = await powersChat();
  await turn(pw, "say ok");
  const w = await newChat();
  prompt(w.s, "[spawn] start a worker");
  await w.s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
  await sleep(2000);
  const kinds = [["the Overseer", ov.path], ["a project overseer", po.path], ["a baton", b.path], ["a powers chat", pw.path], ["an ordinary chat", w.path]];
  for (const [label, path] of kinds) R.check(whereOf(path) === "process", `t6: ${label} runs in a process of its own (pid ${chatPid(path) || "none"}, server ${srv.pid()})`);
  const pids = kinds.map(([, p]) => chatPid(p)).filter(Boolean);
  R.check(new Set(pids).size === kinds.length, `t6: each in a process of its own (${pids.join(", ")})`);
  if (driver === "systemd") {
    const units = kinds.map(([, p]) => record(p)?.unit).filter(Boolean);
    R.check(new Set(units).size === kinds.length, `t6: each in a unit of its own (${units.join(", ")})`);
    for (const [label, p] of kinds.slice(0, 4)) {
      const cg = (() => {
        try {
          return cgroupOf(chatPid(p));
        } catch {
          return "";
        }
      })();
      R.check(cg.includes(`/${slice}/`), `t6: ${label}'s cgroup is under the stand-in slice (${cg})`);
    }
  }
  // Stage 4: any other chat process is a worker chat (the worker's own session), never an ordinary
  // chat: the server records it as a worker, and a browser asking to open its file is refused.
  const known = new Set(kinds.map(([, p]) => baseName(p)));
  const workers = new Set(workerRecords().map((r) => baseName(r.path)));
  const others = allRecords().filter((r) => !known.has(baseName(r.sessionPath)) && alive(r.pid) && new Date(r.startedAt ?? 0).getTime() >= t6at);
  R.check(others.every((r) => workers.has(baseName(r.sessionPath))), `t6: every other chat process is a worker chat (${others.map((r) => `${baseName(r.sessionPath)}${workers.has(baseName(r.sessionPath)) ? "" : " (not a worker)"}`).join(", ") || "none"})`);
  const wr = workerRecords(w.path)[0];
  if (wr) {
    const opened = await chat(c, wr.path, 10000).then((x) => (x.close(), "opened"), (e) => String(e.message ?? e));
    R.check(opened !== "opened", `t6: the worker's own session never opens as an ordinary chat (${opened.slice(0, 160)})`);
  } else R.check(false, "t6: the worker is recorded by the server (chats/workers)");
  for (const x of [ov, poc, pw, w]) x.s.close();
  bc.close();
}

// T10: the Overseer in its own process: a served read tool, a served file tool, an acting tool and an
// explorer (stage 4: a worker chat of the Overseer's, a process of its own); the run note is in the file.
/**
 * §app.access/your-click over real sockets, on a real chat process: going back past a raise lowers the sandbox, so only
 * the page does it; `/sandbox` that lowers is refused on POST /api/chat/frames and a script's socket, and the forms the
 * extension doesn't take as the command lower nothing. Each page-side step is the control: it shows the read can see a lowering.
 */
async function tyourclick() {
  const token = tokenOf(agent);
  const T = { "x-sova-token": token };
  const send = (path, body, headers) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const q = (path) => encodeURIComponent(path);
  const action = async (path, body, headers) => (await send(`/api/chat/action?path=${q(path)}&wait=20000`, body, headers)).json();
  const frames = (path, list, headers) => send(`/api/chat/frames?path=${q(path)}`, { frames: list }, headers);
  const lastSaid = (x) => x.s.got.findLast((m) => m.type === "sandbox")?.state;
  const raised = async (x) => {
    await send(`/api/sandbox?path=${q(x.path)}`, { state: "on" }, T);
    await waitFor(() => lastSaid(x) === "on", 30000);
  };
  const said = async (x) => {
    const one = await chat(c, x.path);
    const m = await one.until((f) => f.type === "sandbox", 10000, "the sandbox message");
    one.close();
    return m.state;
  };
  const users = (x) => entries(x.path).filter((e) => e.type === "message" && e.message?.role === "user");
  const offEntries = (x) => entries(x.path).filter((e) => e.type === "custom" && e.customType === "sandbox" && e.data?.on === false).length;
  const rewinds = (x) => entries(x.path).filter((e) => e.type === "custom" && e.customType === "sova-rewind").length;
  const WORDS = "Only the user lowers a chat's sandbox. Ask them to rewind this chat in the page. Nothing was changed.";
  const asks = async () => {
    const x = await newChat();
    await turn(x, "say ok");
    await raised(x);
    return x;
  };

  const a = await asks();
  // What On does to a tool here: it stops the write, enforcing or refusing to run; the page's rewind below lets it land.
  const outside = join(scratch, `outside-${Date.now()}`);
  mkdirSync(outside, { recursive: true });
  const writesOut = async (x, name) => {
    const r = await turn(x, `[call bash ${JSON.stringify({ command: `touch ${join(outside, name)} && echo WROTE` })}]`);
    return { wrote: existsSync(join(outside, name)), said: textOfMsg(r[0]?.message).slice(0, 160) };
  };
  const onWrite = await writesOut(a, "on");
  R.check(!onWrite.wrote, `tyourclick: On, a write outside the project doesn't land (${onWrite.said})`);
  const first = users(a)[0].id;
  // The reply before the raise: regenerating a later one goes back past nothing.
  const reply = entries(a.path).find((e) => e.message?.role === "assistant").id;
  const usersBefore = users(a).length;
  for (const [who, headers] of [["a script", T], ["a chat", { ...T, "x-sova-caller": "k" }]]) {
    const back = await action(a.path, { type: "rewind", entryId: first }, headers);
    R.check(back.reply?.type === "rewind_refused" && back.reply?.message === WORDS, `tyourclick: ${who}'s rewind past the raise is refused with where to click`, JSON.stringify(back).slice(0, 200));
    const again = await action(a.path, { type: "regenerate", entryId: reply }, headers);
    R.check(again.reply?.type === "regenerate_refused" && again.reply?.message === WORDS, `tyourclick: ${who}'s regenerate past the raise is refused`, JSON.stringify(again).slice(0, 200));
  }
  const script = client(base, token).socket(`/ws/chat?path=${q(a.path)}&wire=2`);
  await script.opened;
  await script.until((m) => m.type === "hello", 15000, "the script's hello");
  script.send({ type: "rewind", id: "w1", entryId: first });
  const heard = await script.until((m) => m.type === "rewind_refused", 15000, "the socket's refusal");
  R.check(heard.message === WORDS, "tyourclick: a script's socket gets the same refusal");
  script.close();
  R.check((await said(a)) === "on" && rewinds(a) === 0 && users(a).length === usersBefore, `tyourclick: the sandbox stayed On and the chat didn't move (${rewinds(a)} rewinds)`);
  // Past no raise, nothing is lowered: a script's rewind still runs.
  await turn(a, "say ok again");
  const second = users(a).at(-1).id;
  const keeps = await action(a.path, { type: "rewind", entryId: second }, T);
  R.check(keeps.reply?.type === "rewound" && (await said(a)) === "on", "tyourclick: a script's rewind that lowers nothing still runs", JSON.stringify(keeps).slice(0, 200));
  // The page's own: it lowers, and every open pane hears the state.
  const before = a.s.got.length;
  a.s.send({ type: "rewind", id: "p1", entryId: first });
  await a.s.until((m) => m.type === "rewound", 15000, "the page's rewind", before);
  await a.s.until((m) => m.type === "sandbox" && m.state === "subagents", 15000, "the page hears the state after it", before);
  R.check((await said(a)) === "subagents", "tyourclick: the page's rewind passes, lowers, and the page is told");
  const offWrite = await writesOut(a, "after");
  R.check(offWrite.wrote, `tyourclick: the lowering is real: the write On stopped lands (${offWrite.said})`);

  const b = await asks();
  const reply2 = entries(b.path).findLast((e) => e.message?.role === "assistant").id;
  const from = b.s.got.length;
  b.s.send({ type: "regenerate", id: "p2", entryId: reply2 });
  await b.s.until((m) => m.type === "regenerated", 15000, "the page's regenerate", from);
  await settled(b.s, from, 60000);
  R.check((await said(b)) === "subagents", "tyourclick: the page's regenerate passes and lowers");

  // /sandbox as a message, by each road, on a chat that is On.
  const d = await asks();
  for (const text of ["/SANDBOX off", "/sandbox off\nand then this"]) {
    const n = d.s.got.length;
    const r = await send("/api/sessions/prompt", { path: d.path, text }, T);
    R.check(r.status === 200, `tyourclick: ${JSON.stringify(text)} isn't the command that lowers, so it isn't refused`);
    await sleep(1500);
    R.check(lastSaid(d) === "on" && (await said(d)) === "on" && offEntries(d) === 0, `tyourclick: ${JSON.stringify(text)} lowered nothing`, `heard ${d.s.got.length - n} frames`);
  }
  const refused = await send("/api/sessions/prompt", { path: d.path, text: "/sandbox off" }, T);
  R.check(refused.status === 403, `tyourclick: /sandbox off by session.send is refused (${refused.status})`);
  for (const [i, text] of ["/sandbox off", "/sandbox subagents"].entries()) {
    R.check((await frames(d.path, [{ type: "prompt", text, clientId: `f${i}` }], T)).status === 202, `tyourclick: frames taken: ${text}`);
    await sleep(1500);
    R.check((await said(d)) === "on" && offEntries(d) === 0, `tyourclick: ${text} by POST /api/chat/frames lowered nothing`);
  }
  const cookie = { cookie: pageCookie(agent, token) };
  await frames(d.path, [{ type: "prompt", text: "/sandbox off", clientId: "fp" }], cookie);
  await waitFor(() => lastSaid(d) === "off", 15000);
  R.check((await said(d)) === "off" && offEntries(d) > 0, "tyourclick: the page's own frame lowers it: the reads above can see a lowering");
}

async function t10() {
  writeFileSync(join(proj, "trial-read.txt"), "READ-ME-TRIAL\n");
  const ov = await openOn(await overseer());
  await turn(ov, "say ok");
  const pid = chatPid(ov.path);
  R.check(whereOf(ov.path) === "process", `t10: the Overseer runs in a process of its own (pid ${pid || "none"})`);
  const r1 = await turn(ov, "[call sova_list_sessions {}]");
  R.check(r1.length === 1 && !r1[0].message.isError, `t10: sova_list_sessions answered (${resultText(r1[0])})`);
  const r2 = await turn(ov, `[call read {"path":"${join(proj, "trial-read.txt")}"}]`);
  R.check(r2.length === 1 && /READ-ME-TRIAL/.test(JSON.stringify(r2[0])), `t10: the read file tool answered with the file (${resultText(r2[0])})`);
  // edit, served: pi validates its arguments against the schema as it crossed the socket (plain
  // JSON, TypeBox's Symbol keys dropped), and the edit lands.
  const editArgs = { path: join(proj, "trial-read.txt"), edits: [{ oldText: "READ-ME-TRIAL", newText: "EDITED-TRIAL" }] };
  const r2b = await turn(ov, `[call edit ${JSON.stringify(editArgs)}]`);
  const edited = readFileSync(join(proj, "trial-read.txt"), "utf8");
  R.check(r2b.length === 1 && !r2b[0].message.isError, `t10: the edit file tool answered, no error (${resultText(r2b[0])})`);
  R.check(edited === "EDITED-TRIAL\n", `t10: the edit applied to the file (${JSON.stringify(edited)})`);
  // Arguments the schema refuses (edits missing): a validation error, the file untouched.
  const r2c = await turn(ov, `[call edit ${JSON.stringify({ path: join(proj, "trial-read.txt") })}]`);
  R.check(r2c.length === 1 && r2c[0].message.isError && readFileSync(join(proj, "trial-read.txt"), "utf8") === edited, `t10: an edit the schema refuses is an error and changes nothing (${resultText(r2c[0])})`);
  const r3 = await turn(ov, '[call sova_note {"op":"append","text":"TRIAL-NOTE one"}]');
  const notes = (await c.api("/api/overseer/notes"))?.text ?? "";
  R.check(r3.length === 1 && !r3[0].message.isError && notes.split("TRIAL-NOTE one").length === 2, `t10: sova_note (attended) wrote the note once (${resultText(r3[0])})`);
  await turn(ov, '[call sova_idea {"op":"add","id":"§trial/explore","title":"Trial explore","text":"Explore it."}]');
  await mock.plain("[long 40 #explorer]");
  const r5 = await turn(ov, '[call sova_idea {"op":"explore","id":"§trial/explore"}]');
  R.check(r5.length === 1 && /Launched/.test(JSON.stringify(r5[0])), `t10: sova_idea explore launched the explorer (${resultText(r5[0])})`);
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "explorer"), 30000);
  await sleep(1500);
  // Stage 4: the explorer is a worker chat of the Overseer's, in a process of its own.
  const ex = workerRecords(ov.path).find((r) => r.kind === "worker");
  const expid = ex && chatPid(ex.path);
  R.check(expid && expid !== pid && mockLog(mock.log).some((e) => e.tag === "explorer" && e.pid === expid), `t10: the explorer is a worker chat of the Overseer's in a process of its own (${expid || "none"}, Overseer ${pid})`);
  await mock.plain("");
  const runNotes = entries(ov.path).filter((e) => JSON.stringify(e).includes("[now] It is")).length;
  R.check(runNotes >= 1, `t10: the run note is in the file (${runNotes})`);
  ov.s.close();
}

// T11: a server restart mid served tool of the Overseer: outcome unknown, ran once; a message queued
// before the restart enters while no server runs, and its run facts reach the next server (the limits
// reset is in the file).
async function t11() {
  await teardown();
  await boot({ extra: { SOVA_CHAT_TEST_SERVED: "1" } });
  const servedFrom = readLines(join(sova, "chats", "test-served.jsonl")).length;
  const ov = await openOn(await overseer());
  await turn(ov, "say ok");
  prompt(ov.s, "[served] run it");
  await ov.s.until(isEvent("tool.start"), 60000, "the served call starts");
  await sleep(1500);
  prompt(ov.s, "TRIAL-B say ok");
  await sleep(500);
  ov.s.close();
  await srv.down();
  await sleep(8000);
  // The counters as a brief would have left them: only a user message's run facts reset them.
  const turnFile = join(sova, "overseer-turn.json");
  writeFileSync(turnFile, `${JSON.stringify({ version: 1, used: { create: 2, prompt: 1, archive: 0, explore: 0, link: 0, org: 0, gather: 0 } })}\n`);
  srv.up();
  await healthy(base);
  R.note(`t11: server down 8 s, back as pid ${srv.pid()}`);
  await waitFor(() => mockLog(mock.log).some((e) => /TRIAL-B/.test(e.userText ?? "")), 90000);
  await waitFor(() => readJson(turnFile)?.used?.create === 0, 30000);
  await sleep(1500);
  const results = toolResults(ov.path).filter((e) => /trial_served_sleep|outcome is unknown|SERVED-DONE/.test(JSON.stringify(e)));
  R.check(results.length === 1 && /outcome is unknown/.test(JSON.stringify(results[0])), `t11: the tool result is the unknown-outcome text (${resultText(results[0])})`);
  const starts = readLines(join(sova, "chats", "test-served.jsonl")).slice(servedFrom).filter((e) => e.event === "start").length;
  R.check(starts === 1, `t11: the action ran once (${starts} starts)`);
  R.check(mockLog(mock.log).filter((e) => /TRIAL-B/.test(e.userText ?? "") && !e.afterTool).length === 1, "t11: the queued message ran once");
  R.check(userEntriesWith(ov.path, "TRIAL-B") === 1, `t11: the queued message is in the file once (${userEntriesWith(ov.path, "TRIAL-B")})`);
  R.check(readJson(turnFile)?.used?.create === 0, `t11: the user message's run facts reached the next server: the limits were reset (${JSON.stringify(readJson(turnFile)?.used)})`);
  R.check(whereOf(ov.path) === "process", "t11: the Overseer still runs in its process");
  await nextServer();
}

// T12a: a participant's message through the share hub; record_decision with a case variant of an owner
// area is recorded in the roster's spelling, its quote checked.
async function t12a() {
  const { o, b, path } = await batonSetup();
  const quote = "We will bill through Stripe from May";
  const args = { area: "invoicing", ownerArea: "billing", statement: "Bill through Stripe from May.", quote };
  const sent = await participantSays(b.link, `${quote}.\n[call record_decision ${JSON.stringify(args)}]`);
  R.check(sent.status < 300, `t12a: the share hub took the participant's message (${sent.status} ${sent.body.slice(0, 120)})`);
  await waitFor(() => toolResults(path).length > 0, 60000);
  await sleep(2000);
  R.check(whereOf(path) === "process", `t12a: the baton runs in a process of its own (pid ${chatPid(path) || "none"})`);
  const res = toolResults(path).find((e) => /record_decision/.test(JSON.stringify(e)) || e.message?.toolName === "record_decision");
  R.check(res && !res.message.isError, `t12a: record_decision succeeded (${resultText(res)})`);
  const dec = entries(path).filter((e) => e.customType === "sova-baton-decision" || /sova-baton-decision/.test(e.customType ?? ""));
  const all = JSON.stringify(dec);
  R.check(dec.length >= 1 && /"ownerArea":"Billing"/.test(all), `t12a: the owner area is the roster's spelling, Billing (${all.slice(0, 200)})`);
  // The quote check is the org history's evidence (<workspace>/history/events/<yyyy-mm>.jsonl).
  const hist = (() => {
    try {
      return readdirSync(join(o.ws, "history", "events")).flatMap((f) => readLines(join(o.ws, "history", "events", f)));
    } catch {
      return [];
    }
  })();
  const checks = [...JSON.stringify(hist).matchAll(/"check":"([a-z-]+)"/g)].map((m) => m[1]);
  R.check(checks.length === 1 && checks[0] === "checked", `t12a: the quote check is checked (${checks.join(", ") || "none"})`);
}

// T12b: a server restart mid baton reply: the reply finishes; one reply/writing and one reply/ended;
// the boot sweep ended nothing. Then a restart mid the baton's served test tool (design §10.3 A):
// outcome unknown, ran once.
async function t12b() {
  await teardown();
  await boot({ extra: { SOVA_CHAT_TEST_SERVED: "1" } });
  const { o, b, sid, path } = await batonSetup();
  const t0 = Date.now();
  await participantSays(b.link, "[long 30 #b12b] reply at length");
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "b12b"), 30000);
  await sleep(3000);
  const pid1 = chatPid(path);
  await restart();
  R.check(pid1 && chatPid(path) === pid1, `t12b: the baton's process survived the restart (${pid1} → ${chatPid(path)})`);
  await waitFor(() => mockLog(mock.log).some((e) => e.event === "done" && e.tag === "b12b"), 60000);
  await waitFor(() => batonRows(o, sid, "reply/ended", t0).length > 0, 20000);
  await sleep(3000);
  const msgs = turnAssistants(path, "[long 30 #b12b]");
  R.check(msgs.length === 1 && textOfMsg(msgs[0]).includes("REPLY-DONE b12b"), `t12b: the reply finished, one assistant entry (${msgs.map((m) => m.stopReason).join(", ")})`);
  const writing = batonRows(o, sid, "reply/writing", t0);
  const ended = batonRows(o, sid, "reply/ended", t0);
  R.check(writing.length === 1, `t12b: one reply/writing in the org log (${writing.length})`);
  R.check(ended.length === 1, `t12b: one reply/ended in the org log (${ended.length}: ${ended.map((r) => r.by).join(", ")})`);
  const refused = orgLog(o).filter((r) => r.event === "reply/ended" && String(r.session ?? "").includes(sid) && r.at >= t0 && r.refused);
  R.check(refused.length === 0, `t12b: the boot sweep ended nothing for it (${refused.length} refused reply/ended)`);
  // The served test tool, cut by a restart.
  const before = toolResults(path).length;
  const servedFrom = servedLog().length;
  const sent = await participantSays(b.link, "[served] run it");
  R.check(sent.status < 300, `t12b: the participant's second message was taken (${sent.status} ${sent.body.slice(0, 100)})`);
  await waitFor(() => servedLog().slice(servedFrom).some((e) => e.event === "start"), 30000, 250);
  await sleep(1500);
  await restart();
  await waitFor(() => toolResults(path).length > before, 60000);
  await sleep(2000);
  const cut = toolResults(path).slice(before);
  R.check(cut.length === 1 && /outcome is unknown/.test(JSON.stringify(cut[0])), `t12b: the baton's cut served call reports outcome unknown (${resultText(cut[0])})`);
  const starts = servedLog().slice(servedFrom).filter((e) => e.event === "start").length;
  R.check(starts === 1, `t12b: the served call ran once (${starts} starts)`);
  await nextServer();
}

// T12c: take-back while the baton replies: when the route answers, "(taken back)" is in the
// transcript; one reply/ended.
async function t12c() {
  const { o, b, sid, path } = await batonSetup();
  const t0 = Date.now();
  await participantSays(b.link, "[long 40 #b12c] reply at length");
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "b12c"), 30000);
  await sleep(2000);
  R.check(whereOf(path) === "process", `t12c: the baton runs in a process of its own (pid ${chatPid(path) || "none"})`);
  await post(`/api/baton/${sid}/take`);
  const taken = entries(path).filter((e) => JSON.stringify(e).includes('"question":"(taken back)"')).length;
  R.check(taken === 1, `t12c: when the route answered, the "(taken back)" entry was in the transcript (${taken})`);
  await sleep(6000);
  const ended = batonRows(o, sid, "reply/ended", t0);
  R.check(ended.length === 1, `t12c: one reply/ended (${ended.length})`);
  // A take-back during a reply is held (pending-move, stop-reply) and delivered again once the reply
  // ended (envelope sova/pending): one row that moved the baton to the operator, at most one held.
  const takes = orgLog(o).filter((r) => /take-back/.test(r.event) && String(r.session ?? "").includes(sid) && r.at >= t0 && !r.refused);
  const moved = takes.filter((r) => (r.after ?? []).includes("with-operator") && !(r.before ?? []).includes("with-operator"));
  R.check(moved.length === 1 && takes.length - moved.length <= 1, `t12c: one take-back moved the baton, at most one held before it (${takes.map((r) => `${r.event}${r.envelope?.["sova/pending"] ? " (pending)" : ""}`).join(", ")})`);
  const all = entries(path).filter((e) => JSON.stringify(e).includes('"question":"(taken back)"')).length;
  R.check(all === 1, `t12c: exactly one "(taken back)" entry (${all})`);
  const stopped = turnAssistants(path, "[long 40 #b12c]");
  R.check(stopped.length === 1 && stopped[0].stopReason === "aborted", `t12c: the reply stays whole as a stopped reply (${stopped.map((m) => m.stopReason).join(", ")})`);
}

// T13: a project overseer's look across a server restart (the ruling): one look message, one turn, the
// watch's resume records it cut off once and never reports or re-runs it.
async function t13() {
  const o = await orgSetup();
  const po = await projectOverseer(o.projectId);
  await mock.plain("[long 30 #look]");
  const t0 = Date.now();
  await lookNow(o.projectId);
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "look"), 30000);
  await sleep(3000);
  R.check(whereOf(po.path) === "process", `t13: the project overseer runs in a process of its own (pid ${chatPid(po.path) || "none"})`);
  const pid1 = chatPid(po.path);
  await restart();
  R.check(pid1 && chatPid(po.path) === pid1, `t13: the project overseer's process survived (${pid1} → ${chatPid(po.path)})`);
  await waitFor(() => mockLog(mock.log).some((e) => e.event === "done" && e.tag === "look"), 60000);
  // How the look ended (the ruling): the engine cuts running invocations off at resume, so the watch's
  // sova/resumed names the sova/look run in its cutOff and takes last-run.outcome to cut-off; the look
  // is never reported (no look/finished or look/stopped), re-run or adopted.
  const isCut = (r) => r.event === "sova/resumed" && JSON.stringify(r.envelope?.cutOff ?? []).includes("sova/look") && r.changed?.["last-run.outcome"]?.[1] === "cut-off";
  const finished = () => orgLog(o).filter((r) => String(r.session ?? "").startsWith("watch/") && (r.event === "look/finished" || r.event === "look/stopped" || isCut(r)) && r.at >= t0);
  await waitFor(() => finished().length > 0, 30000);
  await sleep(5000);
  await mock.plain("");
  const users = entries(po.path).filter((e) => e.type === "message" && e.message?.role === "user");
  R.check(users.length === 1, `t13: one look message in the file (${users.length})`);
  R.check(mockLog(mock.log).filter((e) => e.tag === "look" && e.scenario).length === 1, "t13: the model was asked for the look once (no second sova/look turn)");
  const f = finished();
  const ends = f.filter((r) => !isCut(r));
  const cuts = f.filter(isCut);
  R.check(cuts.length === 1 && !ends.length, `t13: the watch recorded the look cut off at resume, once, and never reported it (${f.map((r) => r.event).join(", ") || "none"})`);
  const answers = users[0] ? entries(po.path).filter((e) => e.type === "message" && e.message?.role === "assistant").length : 0;
  R.check(answers === 1, `t13: one assistant turn answered it (${answers})`);
}

// T14: a brief while the Overseer's process reloads (design §10.4): Reload now on an older Overseer,
// then the test tick route inside the swap: one brief in the file, a second tick briefs nothing.
async function t14() {
  await teardown();
  const ovFile = join(sova, "overseer.json");
  const ovSettings = readJson(ovFile);
  writeFileSync(ovFile, JSON.stringify({ ...ovSettings, proactivity: "brief" }));
  try {
    await boot({ build: "trial-a", extra: { SOVA_CHAT_TEST_SERVED: "1" } });
    const ov = await openOn(await overseer());
    await turn(ov, "say ok");
    ov.s.close();
    await restart({ [KNOBS.build]: "trial-b" });
    const pidA = chatPid(ov.path);
    // A server's first check only takes the blockers standing then as told (briefDecision): one now,
    // so the blocker below is new.
    R.note(`t14: first tick ${JSON.stringify(await post("/api/test/overseer/tick", {}).catch((e) => ({ error: String(e.message ?? e) })))}`);
    // The blocker: a chat waiting on a dialog (its pane stays attached, so the dialog stays open).
    const blocker = await newChat();
    prompt(blocker.s, "[ask] ask me");
    await blocker.s.until(isConfirm, 60000, "the dialog");
    const ov2 = await chat(c, ov.path);
    ov2.send({ type: "reload_code" });
    // Tick inside the swap: until a tick briefs, at most 20 tries.
    const ticks = [];
    for (let i = 0; i < 20; i++) {
      const r = await post("/api/test/overseer/tick", {}).catch((e) => ({ error: String(e.message ?? e) }));
      ticks.push(r);
      if (r?.briefed?.length) break;
      await sleep(250);
    }
    R.note(`t14: ticks ${JSON.stringify(ticks).slice(0, 300)}`);
    await waitFor(() => userEntriesWith(ov.path, "[overseer-brief]") > 0, 60000);
    await sleep(5000);
    R.check(chatPid(ov.path) && chatPid(ov.path) !== pidA, `t14: the Overseer reloaded (pid ${pidA} → ${chatPid(ov.path)})`);
    const briefs = userEntriesWith(ov.path, "[overseer-brief]");
    R.check(briefs === 1, `t14: one brief in the Overseer's file (${briefs})`);
    const again = await post("/api/test/overseer/tick", {}).catch((e) => ({ error: String(e.message ?? e) }));
    R.check(Array.isArray(again?.briefed) && again.briefed.length === 0, `t14: a second tick briefs nothing (${JSON.stringify(again)})`);
    R.check(mockLog(mock.log).filter((e) => /\[overseer-brief\]/.test(e.userText ?? "") && !e.afterTool).length === 1, "t14: the model was asked for the brief once");
    ov2.close();
    blocker.s.close();

  } finally {
    writeFileSync(ovFile, JSON.stringify(ovSettings));
    await nextServer();
  }
}

/** The test hook's lines (<stateRoot>/chats/test-served.jsonl). */
const servedLog = () => readLines(join(sova, "chats", "test-served.jsonl"));
/**
 * T11b/T11c (design §10.3 B): a restart while a real act waits (SOVA_CHAT_TEST_ACT_DELAY_MS), `at`
 * after (the act happened, its result never reached the chat) or before (it never ran). `who`: the
 * Overseer, or a project overseer. The act is sova_note in an attended run.
 */
async function slowAct(label, at, who) {
  await teardown();
  await boot({ extra: { SOVA_CHAT_TEST_SERVED: "1", SOVA_CHAT_TEST_ACT_DELAY_MS: "10000", SOVA_CHAT_TEST_ACT_DELAY_AT: at } });
  let o = null;
  let target;
  if (who === "overseer") target = await openOn(await overseer());
  else {
    o = await orgSetup();
    const po = await projectOverseer(o.projectId);
    target = await openOn(po.path);
  }
  const notesNow = async () => (who === "overseer" ? ((await c.api("/api/overseer/notes"))?.text ?? "") : (() => {
    try {
      return readFileSync(join(o.ws, "projects", o.projectId, "overseer", "notes.md"), "utf8");
    } catch {
      return "";
    }
  })());
  const actionsFile = who === "overseer" ? join(sova, "overseer-actions.jsonl") : join(o.ws, "projects", o.projectId, "overseer", "actions.jsonl");
  await turn(target, "say ok");
  R.check(whereOf(target.path) === "process", `${label}: the ${who === "overseer" ? "Overseer" : "project overseer"} runs in a process of its own (pid ${chatPid(target.path) || "none"})`);
  const note = `TRIAL-SLOW-${at}`;
  const servedFrom = servedLog().length;
  prompt(target.s, `[call sova_note {"op":"append","text":"${note}"}]`);
  await waitFor(() => servedLog().slice(servedFrom).some((e) => e.event === "act-wait"), 30000, 250);
  await sleep(1000);
  const wait = servedLog().slice(servedFrom).find((e) => e.event === "act-wait");
  target.s.close();
  const logFile = join(scratch, `server-${n}.log`);
  const logFrom = readFileSync(logFile).length;
  await restart();
  await waitFor(() => toolResults(target.path).length > 0, 60000);
  await sleep(3000);
  const results = toolResults(target.path).filter((e) => e.message?.toolCallId === wait?.toolCallId || JSON.stringify(e).includes(wait?.toolCallId ?? "\u0000"));
  R.check(results.length === 1 && /outcome is unknown/.test(JSON.stringify(results[0])), `${label}: one tool result for the call, the unknown-outcome text (${results.length}: ${resultText(results[0])})`);
  const lines = servedLog().filter((e) => e.effectId === wait?.effectId);
  R.check(lines.filter((e) => e.event === "act-wait").length === 1 && !lines.some((e) => e.event === "act-done"), `${label}: one act-wait and no act-done for the effect (${lines.map((e) => e.event).join(", ")})`);
  const notes = await notesNow();
  const times = notes.split(note).length - 1;
  const logged = readLines(actionsFile).filter((a) => a.toolCallId === wait?.toolCallId && a.outcome === "ok").length;
  const want = at === "after" ? 1 : 0;
  R.check(times === want, `${label}: the note is in the notes ${want}× (${times})`);
  R.check(logged === want, `${label}: the action log has ${want} ok line(s) for the call (${logged})`);
  const resent = readFileSync(logFile).subarray(logFrom).toString("utf8").split("\n").filter((l) => wait?.effectId && l.includes(wait.effectId)).length;
  R.check(resent === 0, `${label}: the next server never saw the effect id (${resent} log lines)`);
  await nextServer();
}
const t11b = () => slowAct("t11b", "after", "overseer");
const t11c = () => slowAct("t11c", "before", "po");

// T12d (design §4.8 A): the model hands off (hand_to) from the baton's process: one hand-to row, one
// hand-off entry, one reply/writing and one reply/ended.
async function t12d() {
  const { o, b, sid, path } = await batonSetup();
  const bob = await post(`/api/orgs/${o.orgId}/people`, { name: "Bob", role: "Staff" });
  const bobId = bob.roster.find((x) => x.name === "Bob").id;
  const t0 = Date.now();
  const args = { person: bobId, question: "Can you confirm the budget?", briefing: "Dana asked for a budget check." };
  await participantSays(b.link, `Please ask Bob.\n[call hand_to ${JSON.stringify(args)}]`);
  await waitFor(() => toolResults(path).length > 0, 60000);
  await waitFor(() => batonRows(o, sid, "reply/ended", t0).length > 0, 20000);
  await sleep(3000);
  R.check(whereOf(path) === "process", `t12d: the baton runs in a process of its own (pid ${chatPid(path) || "none"})`);
  const res = toolResults(path);
  R.check(res.length === 1 && /Handed to Bob/.test(JSON.stringify(res[0])), `t12d: one hand_to result, handed to Bob (${resultText(res[0])})`);
  const moves = orgLog(o).filter((r) => /hand-to/.test(r.event) && String(r.session ?? "").includes(sid) && r.at >= t0 && !r.refused);
  R.check(moves.length === 1, `t12d: one hand-to row in the org log (${moves.map((r) => r.event).join(", ")})`);
  // The baton's start wrote one hand-off (operator → Dana) before: count this move's, to Bob.
  const handoffs = entries(path).filter((e) => e.customType === "sova-baton-handoff" && e.data?.to === bobId);
  R.check(handoffs.length === 1, `t12d: one hand-off entry to Bob (${handoffs.length})`);
  R.check(batonRows(o, sid, "reply/writing", t0).length === 1, `t12d: one reply/writing (${batonRows(o, sid, "reply/writing", t0).length})`);
  R.check(batonRows(o, sid, "reply/ended", t0).length === 1, `t12d: one reply/ended (${batonRows(o, sid, "reply/ended", t0).length})`);
}

// T15: kill -9 of the baton's process mid-reply: the pane's error, reply/ended once, no "continue";
// reopening spawns a new process.
async function t15() {
  const { o, b, sid, path } = await batonSetup();
  const pane = await chat(c, path);
  const t0 = Date.now();
  await participantSays(b.link, "[long 40 #b15] reply at length");
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "b15"), 30000);
  await sleep(2000);
  const pid1 = chatPid(path);
  if (!R.check(pid1 && whereOf(path) === "process", `t15: the baton runs in a process of its own (pid ${pid1 || "none"})`)) return;
  const from = pane.got.length;
  process.kill(pid1, "SIGKILL");
  const err = await pane.until((m) => m.type === "error" && /stopped unexpectedly/.test(m.message ?? ""), 20000, "the pane's error", from).catch(() => null);
  R.check(err, `t15: the pane got the stopped-unexpectedly error (${err?.message?.slice(0, 100)})`);
  await sleep(8000);
  const ended = batonRows(o, sid, "reply/ended", t0);
  R.check(ended.length === 1, `t15: reply/ended once (${ended.length})`);
  R.check(userEntriesWith(path, CRASH_RESUME_TEXT) === 0 && userEntriesWith(path, RESUME_TEXT) === 0, "t15: no continue was sent");
  const again = await chat(c, path);
  await waitFor(() => chatPid(path), 15000);
  R.check(chatPid(path) && chatPid(path) !== pid1, `t15: reopening spawns a new process (${pid1} → ${chatPid(path) || "none"})`);
  again.close();
}

// T16: a powers chat in its own process sends to an ordinary chat in another (the hop header arrives);
// a restart mid-send is unknown or delivered, never twice.
async function t16() {
  const target = await newChat();
  await turn({ path: target.path, s: target.s }, "say ok");
  const targetId = entries(target.path)[0]?.id;
  const pw = await powersChat();
  await turn(pw, "say ok");
  R.check(whereOf(pw.path) === "process" && chatPid(pw.path) !== chatPid(target.path), `t16: the powers chat and its target run in processes of their own (${chatPid(pw.path)}, ${chatPid(target.path)})`);
  const r = await turn(pw, `[call session_send {"session":"${targetId}","text":"HOP-ONE hello"}]`);
  R.check(r.length === 1 && !r[0].message.isError, `t16: session_send answered (${resultText(r[0])})`);
  await waitFor(() => userEntriesWith(target.path, "HOP-ONE") > 0, 30000);
  const got = entries(target.path).filter((e) => e.type === "message" && e.message?.role === "user" && JSON.stringify(e.message.content).includes("HOP-ONE"));
  R.check(got.length === 1 && /hop/i.test(JSON.stringify(got[0])), `t16: the message arrived once, with its hop header (${JSON.stringify(got[0]?.message?.content)?.slice(0, 160)})`);
  // A send cut by a restart: the stop lands as the model makes the call.
  const from = pw.s.got.length;
  const before = toolResults(pw.path).length;
  pw.s.send({ type: "prompt", text: `[call session_send {"session":"${targetId}","text":"HOP-TWO hello"}]`, clientId: `trial-${Date.now()}` });
  await pw.s.until(isEvent("tool.start"), 60000, "the send starts", from);
  pw.s.close();
  await restart();
  await waitFor(() => toolResults(pw.path).length > before, 60000);
  await sleep(5000);
  const two = userEntriesWith(target.path, "HOP-TWO");
  const last = toolResults(pw.path).at(-1);
  R.note(`t16: the cut send's result: ${resultText(last)}; HOP-TWO in the target ${two}×`);
  R.check(two <= 1, `t16: one message at most in the target (${two})`);
  // Nothing arrived: the result says so, as an unknown outcome (the send was cut) or as the send's
  // own refusal (it never left the server: "can't take messages now").
  R.check(two === 1 || /outcome is unknown|can't take messages now/.test(JSON.stringify(last)), `t16: when nothing arrived, the result says the outcome is unknown or that it was not sent (${resultText(last)})`);
}

/** The stage-3 steps work on this server, wherever these chats run: an Overseer turn calling one of
    its server-state tools, an org with a project, a person and a baton, a project overseer and a look
    asked for now. Not in the default set: it checks the trial's own plumbing. */
async function plumbing() {
  const ov = await openOn(await overseer());
  prompt(ov.s, '[call sova_todo {"op":"add","text":"TRIAL-TODO one"}] add it');
  await settled(ov.s, 0, 60000);
  const todos = await c.api("/api/overseer/todos");
  R.check(JSON.stringify(todos).split("TRIAL-TODO one").length === 2, `plumbing: the Overseer's sova_todo call added the todo once (${JSON.stringify(todos).slice(0, 160)})`);
  ov.s.close();
  const o = await orgSetup();
  R.check(o.orgId && o.projectId && o.personId, `plumbing: an org with a project and a person (${JSON.stringify(o)})`);
  const b = await startBaton(o);
  R.check(b.path && existsSync(b.path), `plumbing: a baton started (${b.sessionId})`);
  const po = await projectOverseer(o.projectId);
  R.check(po.path, `plumbing: the project has an overseer (${po.id})`);
  const look = await lookNow(o.projectId).then(() => "started", (e) => String(e.message ?? e));
  R.note(`plumbing: a look now: ${look}`);
}

// ── stage 4: workers, team members and hidden chats as chat processes (stage4-design.md §8) ─────

/** The server's worker records (<stateRoot>/chats/workers/*.json, design §2.4; a homed chat's in its home's
    workers/, §app.chat-homes/layout), of one parent chat when `parentPath` is given:
    {chatId, path, kind, parent: {sessionId, path, workerId}, placement, state, ended}. */
function workerRecords(parentPath) {
  const dirs = [join(sova, "chats", "workers")];
  try {
    for (const h of readdirSync(homesOf(agent))) dirs.push(join(homesOf(agent), h, "workers"));
  } catch {}
  const out = [];
  for (const dir of dirs) {
    let files = [];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    } catch {}
    for (const f of files) out.push(readJson(join(dir, f)));
  }
  return out.filter((r) => r && (!parentPath || baseName(r.parent?.path) === baseName(parentPath)));
}
/** The first worker record of the parent that `pred` accepts, waited for. */
async function workerOf(parentPath, pred = () => true, ms = 60000) {
  let hit = null;
  await waitFor(() => (hit = workerRecords(parentPath).find(pred) ?? null), ms);
  return hit;
}
/** A worker record whose session file holds `marker` (its task's tag). */
const workerWith = (parentPath, marker, ms) => workerOf(parentPath, (r) => existsSync(r.path) && readFileSync(r.path, "utf8").includes(marker), ms);
/** Every `pi --mode rpc` process of this trial (its environment names the scratch agent dir): stage 4 has none. */
const rpcProcs = () => withEnv("PI_CODING_AGENT_DIR").filter((p) => p.value === agent && /--mode rpc/.test(p.cmd)).map((p) => p.pid);
const noRpc = (label) => R.check(rpcProcs().length === 0, `${label}: no \`pi --mode rpc\` process of this trial exists (${rpcProcs().join(", ") || "none"})`);
/** The mock's requests made by process `pid` (the mock names each caller). */
const askedBy = (pid) => mockLog(mock.log).filter((e) => e.scenario && e.pid === pid);
/** Entries of the parent's file that hold `marker` and are not the parent's own words (its prompt,
    its tool calls, their results): a completion, a wake, a delivered question. */
const deliveredTo = (path, marker) =>
  entries(path).filter((e) => {
    const s = JSON.stringify(e);
    if (!s.includes(marker) || s.includes("[call ") || s.includes("[spawn")) return false;
    return !(e.type === "message" && (e.message?.role === "assistant" || e.message?.role === "toolResult"));
  }).length;
/** The parent's completion entries (custom_message subagent-complete) that hold `marker`. */
const completions = (path, workerFile, marker = "") => entries(path).filter((e) => e.customType === "subagent-complete" && JSON.stringify(e).includes(baseName(workerFile)) && JSON.stringify(e).includes(marker)).length;
/** The mock's requests whose newest user text holds `marker`, not a parent's own tool call quoting it. */
const asksWith = (marker) => mockLog(mock.log).filter((e) => e.scenario && (e.userText ?? "").includes(marker) && !(e.userText ?? "").includes("[call "));
/** The parent's agent_list, through the model: its details' agents [{id, name, status, restored, …}]. */
/** An outside SIGTERM to the chat's process `pid` (a quiet reload), waited for until that process is gone
    (or already replaced). Nothing starts the chat again before a pane connects, as a page does on the
    "reloaded" notice: the caller connects next. (A wait for the new process here ran out its 30 s.) */
async function quietReload(path, pid) {
  process.kill(pid, "SIGTERM");
  await waitFor(() => !alive(pid) || (chatPid(path) && chatPid(path) !== pid), 30000, 200);
}
/** A pane whose chat closed for being quiet (its socket told "closed", then closed) connects again,
    as the web app does when it sends: the chat opens in a new process. */
async function reawaken(o) {
  if (!o.s.closed() && !o.s.got.some((m) => m.type === "closed")) return;
  o.s.close();
  o.s = await chat(c, o.path);
}
async function agentList(o) {
  const r = await turn(o, "[call agent_list {}]");
  return r.at(-1)?.message?.details?.agents ?? [];
}
/** The parent's worker pane frames (`workers`) since `from`. */
const workerFrames = (s, from = 0) => s.got.slice(from).filter((m) => m.type === "workers");
const workerDone = (s, name, ms = 180000) => s.until((m) => m.type === "workers" && m.workers?.some((x) => x.name === name && x.outcome), ms, `${name} ends`).then((m) => m.workers.find((x) => x.name === name), () => null);
/** The usage ledger's records (<agent>/usage/v1/<day>/<producer>.jsonl). */
function usageRecords() {
  const root = join(agent, "usage", "v1");
  const out = [];
  let days = [];
  try {
    days = readdirSync(root);
  } catch {}
  for (const d of days) {
    let files = [];
    try {
      files = readdirSync(join(root, d));
    } catch {}
    for (const f of files) out.push(...readLines(join(root, d, f)));
  }
  return out;
}

// T17: a worker survives a server restart: a chat process of its own, never the parent's
// descendant, same pid, its reply streamed once, its completion delivered once, no `--mode rpc`.
// `claude`: the same for a claude-code worker (scripts/fake-claude.mjs answers it).
async function t17(claude = false) {
  const label = claude ? "t17c" : "t17";
  const marker = claude ? "#t17c" : "#t17w";
  const { path, s } = await newChat();
  // The pi worker's reply is held by the mock until it survived the restart (it streamed 24 s for that
  // before); the fake claude can't be held, so its worker still takes 30 s.
  if (!claude) await mock.hold("t17w");
  prompt(s, claude ? "[spawn-claude 30000 #t17c] start a claude worker" : "[spawn 1 5 #t17w] start a worker");
  await s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
  const w = await workerWith(path, marker);
  if (!R.check(w, `${label}: the server records the worker (chats/workers: ${JSON.stringify(workerRecords(path)).slice(0, 200)})`)) return;
  R.note(`${label}: worker ${w.parent?.workerId} kind ${w.kind}, placement ${w.placement}, state ${w.state}`);
  if (!claude) await waitFor(() => mockLog(mock.log).some((e) => e.tag === "t17w"), 60000);
  await sleep(claude ? 4000 : 2000);
  const ppid = chatPid(path);
  const wpid = chatPid(w.path);
  R.check(wpid && wpid !== ppid && wpid !== srv.pid(), `${label}: the worker runs in a chat process of its own (worker ${wpid || "none"}, parent ${ppid}, server ${srv.pid()})`);
  R.check(wpid && !tree(ppid).some((p) => p.pid === wpid), `${label}: the worker's process is not a descendant of the parent's`);
  if (driver === "systemd") {
    const unit = record(w.path)?.unit;
    R.check(unit && unit !== record(path)?.unit, `${label}: the worker is a unit of its own (${unit})`);
    let cg = "";
    try {
      cg = cgroupOf(wpid);
    } catch {}
    R.check(cg.includes(`/${slice}/`), `${label}: the worker's cgroup is under the stand-in slice (${cg})`);
  }
  if (darwin && wpid) apartFromServer(wpid, label, "the worker");
  if (!claude) R.check(askedBy(wpid).some((e) => e.tag === "t17w"), `${label}: the worker's model call comes from the worker's own process (${wpid})`);
  noRpc(label);
  s.close();
  await restart();
  R.check(wpid && chatPid(w.path) === wpid && alive(wpid), `${label}: the worker's process survived the restart (pid ${wpid} → ${chatPid(w.path) || "none"})`);
  if (!claude) await mock.hold("t17w", false);
  const s2 = await chat(c, path);
  const done = await workerDone(s2, claude ? "trial-claude" : "trial-t17w");
  R.check(done?.outcome === "success", `${label}: the worker finished on its own (outcome ${done?.outcome}${done?.error ? `: ${done.error}` : ""})`);
  if (claude) {
    const answers = entries(w.path).filter((e) => e.type === "message" && e.message?.role === "assistant" && /Fake answer from login/.test(textOfMsg(e.message)));
    R.check(answers.length === 1, `${label}: the worker's reply is in its file once (${answers.length})`);
    // Its usage lands under the parent, as that worker (the Claude Code provider's records).
    const psid = entries(path)[0]?.id;
    await sleep(2000);
    const mine = usageRecords().filter((r) => r.parent === psid && r.worker === w.parent?.workerId);
    R.check(mine.length >= 1, `${label}: the claude worker's usage is recorded under the parent as ${w.parent?.workerId} (${mine.map((r) => `${r.src}/${r.model} out ${r.output}`).join(", ") || "none"})`);
  } else {
    const log = mockLog(mock.log);
    R.check(log.filter((e) => e.event === "done" && e.tag === "t17w").length === 1 && !cutOff("t17w"), `${label}: the worker's reply streamed to its end once`);
    R.check(log.filter((e) => e.tag === "t17w" && e.scenario && !e.afterTool).length === 1, `${label}: the model was asked for the worker's reply once`);
  }
  await waitFor(() => completions(path, w.path) >= 1, 30000);
  // An absence: one completion. The worker's run ended and its completion arrived; a second follows it.
  await sleep(2000);
  const got = completions(path, w.path);
  R.check(got === 1, `${label}: the worker's completion was delivered to the parent once (${got})`);
  noResume(path, label);
  R.check(deaths(w.path).length === 0, `${label}: no death recorded for the worker`);
  noRpc(label);
  s2.close();
}

// T18: the parent reloads (Reload now on new code a → b) while its worker runs: the worker's pid is
// unchanged; the parent's new process reattaches (agent_list: running), the completion arrives once,
// and a steer after the reload reaches the worker once.
async function t18() {
  await teardown();
  await boot({ build: "trial-a" });
  const { path, s } = await newChat();
  // The worker's reply is held open by the mock until the steer is sent, so it is mid-run through the
  // restart, the reload and the steer however long they take (it streamed 100 s for that before).
  await mock.hold("t18w");
  prompt(s, "[spawn 1 5 #t18w] start a worker");
  await s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
  const w = await workerWith(path, "#t18w");
  if (!R.check(w, "t18: the server records the worker")) return;
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "t18w"), 60000);
  const wpid = chatPid(w.path);
  const ppid = chatPid(path);
  s.close();
  await restart({ [KNOBS.build]: "trial-b" });
  const p2 = await chat(c, path);
  const from = p2.got.length;
  p2.send({ type: "reload_code" });
  const reloaded = await p2.until((m) => m.type === "error" && m.code === "reloaded", 40000, "the reloaded notice", from).catch(() => null);
  // The parent is quiet and was unattended across the restart, so the rollout may move it before the pane
  // is back; Reload now then answers "current". Either way it must end on build b in a new process.
  const codes = p2.got.slice(from).filter((m) => m.type === "code");
  const already = codes.some((m) => m.state === "current");
  await waitReloaded(path, ppid);
  R.check(reloaded || (already && record(path)?.build === "trial-b"), `t18: the parent reloaded onto build b (${reloaded ? "by Reload now" : already ? "by the rollout before the pane was back" : "not at all"}; code frames ${JSON.stringify(codes)})`);
  R.check(chatPid(path) && chatPid(path) !== ppid, `t18: the parent runs a new process (pid ${ppid} → ${chatPid(path) || "none"})`);
  R.check(chatPid(w.path) === wpid && alive(wpid), `t18: the worker's process is unchanged by the parent's reload (pid ${wpid} → ${chatPid(w.path) || "none"})`);
  const p3 = { path, s: await chat(c, path) };
  const list = await agentList(p3);
  const me = list.find((a) => a.name === "trial-t18w");
  R.check(me && me.status === "running" && !me.restored, `t18: after the reload agent_list shows the worker running, not restored (${JSON.stringify(me)?.slice(0, 200)})`);
  if (me) await turn(p3, `[call agent_steer ${JSON.stringify({ id: me.id, message: "STEER-T18 please note" })}]`);
  // The steer is in: the worker's reply may end now, and the steer runs after it in the same run.
  await mock.hold("t18w", false);
  const done = await workerDone(p3.s, "trial-t18w");
  R.check(done?.outcome === "success", `t18: the worker finished (outcome ${done?.outcome})`);
  // The steer's model request, from whichever process the worker runs in now (a wait by its pid ran out its 30 s).
  await waitFor(() => asksWith("STEER-T18").length > 0, 30000);
  await waitFor(() => completions(path, w.path) >= 1, 30000);
  // An absence: no second steer or completion. The run ended (workerDone) and its completion arrived, the
  // events a doubled delivery would follow.
  await sleep(2000);
  R.check(userEntriesWith(w.path, "STEER-T18") === 1, `t18: the steer after the reload is in the worker's file once (${userEntriesWith(w.path, "STEER-T18")})`);
  R.check(asksWith("STEER-T18").length === 1, "t18: the worker's model got the steer once");
  R.check(completions(path, w.path) === 1, `t18: the worker's run (its task, the steer taken mid-run) reached the parent as one completion (${completions(path, w.path)})`);
  noRpc("t18");
  p2.close();
  p3.s.close();
  await nextServer();
}

// T18b: kill -9 of the parent mid-run while its worker runs: the parent's crash resume reopens it;
// the worker keeps its process; its completion arrives and is announced once.
async function t18b() {
  const { path, s } = await newChat();
  // Held by the mock until the parent's crash and resume are checked: the worker runs through them
  // however long they take (it streamed 36 s for that before).
  await mock.hold("t18k");
  prompt(s, "[spawn 1 5 #t18k] start a worker");
  await s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
  await settled(s, 0, 60000);
  const w = await workerWith(path, "#t18k");
  if (!R.check(w, "t18b: the server records the worker")) return;
  const wpid = chatPid(w.path);
  const from = s.got.length;
  prompt(s, "[long 40 #t18p] the parent's own long reply");
  await s.until(delta(/part 3\//), 60000, "the parent streams", from);
  const ppid = chatPid(path);
  const asked0 = mockLog(mock.log).length;
  process.kill(ppid, "SIGKILL");
  R.note(`t18b: killed the parent's process ${ppid}`);
  // The parent's crash resume, from its new process (an earlier check's resumes are older lines).
  await waitFor(() => mockLog(mock.log).slice(asked0).some((e) => e.tag === "resume" && e.pid && e.pid !== ppid && e.pid !== wpid), 60000);
  // The model request comes before pi writes the user entry: wait for the entry (bounded).
  await waitFor(() => userEntriesWith(path, CRASH_RESUME_TEXT) >= 1, 20000, 200);
  R.check(userEntriesWith(path, CRASH_RESUME_TEXT) === 1, `t18b: the parent's crash "continue" was sent once (${userEntriesWith(path, CRASH_RESUME_TEXT)})`);
  R.check(chatPid(w.path) === wpid && alive(wpid), `t18b: the worker kept its process through the parent's crash (pid ${wpid} → ${chatPid(w.path) || "none"})`);
  R.check(userEntriesWith(w.path, CRASH_RESUME_TEXT) === 0, "t18b: the worker was sent no continue");
  await mock.hold("t18k", false);
  const s2 = await chat(c, path);
  const done = await workerDone(s2, "trial-t18k");
  R.check(done?.outcome === "success", `t18b: the worker finished (outcome ${done?.outcome})`);
  await waitFor(() => completions(path, w.path) >= 1, 30000);
  // An absence: no second continue to either chat. The worker's run ended and its completion reached the
  // parent, the events a late continue would follow.
  await sleep(2000);
  R.check(userEntriesWith(path, CRASH_RESUME_TEXT) === 1, `t18b: the parent's crash "continue" is still in its file once after the run settled (${userEntriesWith(path, CRASH_RESUME_TEXT)})`);
  R.check(userEntriesWith(w.path, CRASH_RESUME_TEXT) === 0, `t18b: the worker was still sent no continue after the run settled (${userEntriesWith(w.path, CRASH_RESUME_TEXT)})`);
  R.check(completions(path, w.path) === 1, `t18b: the worker's completion was announced to the parent once (${completions(path, w.path)})`);
  noRpc("t18b");
  s2.close();
}

// T19: a team across a restart: alpha's team_msg to beta, made just before the restart, arrives once;
// with Sova's coordinator stopped (no live coordinator: questions fall back to the main chat),
// alpha's team_ask reaches the parent once; after a parent reload alpha's inbox still lists beta's
// earlier message. Beta's message reached alpha as a one-item wake, which showed it in full, and the
// safety net closed it when that turn ended (§app.teams/inbox-zero), so it is no longer open: the
// default list shows only open items, and `limit` lists the newest whatever their status.
async function t19() {
  // Beta stays busy in its bash call until the trial creates this file (at most 120 s): alpha's message
  // reaches it while busy, however long the restart takes (a fixed `sleep 40` did that before).
  const gate = join(scratch, "t19-beta-gate");
  const betaBash = JSON.stringify({ command: `i=0; while [ ! -e ${gate} ] && [ $i -lt 600 ]; do sleep 0.2; i=$((i+1)); done; echo BETA-DONE` });
  const team = {
    name: "t19",
    objective: "trial team",
    members: [
      { role: "alpha", model: "trial/m1", prompt: '[call bash {"command":"sleep 8; echo ALPHA-READY"}] [call team_msg {"to":"beta","message":"MSG-T19 from alpha"}] [call team_ask {"question":"ASK-T19 from alpha"}]' },
      { role: "beta", model: "trial/m1", prompt: `[call team_msg {"to":"alpha","message":"HELLO-T19 from beta"}] [call bash ${betaBash}]` },
    ],
  };
  const { path, s } = await newChat();
  const p = { path, s };
  const r = await turn(p, `[call team_create ${JSON.stringify(team)}]`);
  R.check(r.length === 1 && !r[0].message.isError, `t19: team_create answered (${resultText(r[0])})`);
  // Sova's coordinator is ag_01 (this chat's first worker): stopped while alpha still sleeps, so alpha's
  // team_ask takes the no-live-coordinator path to the parent.
  const killed = await turn(p, '[call agent_kill {"id":"ag_01"}]');
  R.check(killed.length === 1 && !killed[0].message.isError, `t19: the coordinator stopped (${resultText(killed[0])})`);
  // By worker id: the coordinator's header quotes both prompts, so a marker would find its file too.
  const memberFile = (id, marker) => workerOf(path, (x) => x.parent?.workerId === id && existsSync(x.path) && readFileSync(x.path, "utf8").includes(marker));
  const alpha = await memberFile("ag_02", "ALPHA-READY");
  const beta = await memberFile("ag_03", "BETA-DONE");
  if (!R.check(alpha && beta, `t19: both members are worker chats (${workerRecords(path).map((x) => x.parent?.workerId).join(", ")})`)) return;
  const apid = chatPid(alpha.path);
  const bpid = chatPid(beta.path);
  R.check(apid && bpid && apid !== bpid && apid !== chatPid(path), `t19: each member in a process of its own (alpha ${apid}, beta ${bpid}, parent ${chatPid(path)})`);
  // The model's answer to alpha's bash result is its team_msg call: restart the server right then.
  await waitFor(() => mockLog(mock.log).some((e) => e.afterTool && /ALPHA-READY/.test(e.toolText ?? "")), 60000);
  s.close();
  await restart();
  R.check(chatPid(alpha.path) === apid && chatPid(beta.path) === bpid, "t19: both members kept their processes");
  // Alpha's team_msg answered (the message is queued for beta): beta's bash may end now.
  await waitFor(() => toolResults(alpha.path).some((e) => e.message?.toolName === "team_msg"), 90000);
  writeFileSync(gate, "");
  await waitFor(() => userEntriesWith(beta.path, "MSG-T19") > 0, 90000);
  await waitFor(() => askedBy(bpid).some((e) => /MSG-T19/.test(e.userText ?? "")), 30000);
  // An absence: no second delivery. Beta's model already got the message; a doubled delivery follows it.
  await sleep(3000);
  R.check(userEntriesWith(beta.path, "MSG-T19") === 1, `t19: alpha's message reached beta once (${userEntriesWith(beta.path, "MSG-T19")})`);
  R.check(askedBy(bpid).filter((e) => /MSG-T19/.test(e.userText ?? "")).length === 1, "t19: beta's model got the message once");
  await waitFor(() => deliveredTo(path, "ASK-T19") > 0, 60000);
  // An absence: the question delivered once (a doubled one would follow the first).
  await sleep(3000);
  R.check(deliveredTo(path, "ASK-T19") === 1, `t19: alpha's team_ask reached the parent once (${deliveredTo(path, "ASK-T19")})`);
  // The parent reloads (an outside SIGTERM: a quiet reload): alpha's inbox still lists beta's message.
  const s2 = await chat(c, path);
  const ppid = chatPid(path);
  await quietReload(path, ppid);
  s2.close();
  const p3 = { path, s: await chat(c, path) };
  const list = await agentList(p3);
  const a = list.find((x) => x.name === "alpha");
  R.check(a && !a.restored, `t19: after the parent's reload alpha is live again, not restored (${JSON.stringify(a)?.slice(0, 160)})`);
  if (a) await turn(p3, `[call agent_steer ${JSON.stringify({ id: a.id, message: '[call team_inbox {"limit":20}] read your inbox' })}]`);
  const listed = () => askedBy(chatPid(alpha.path)).find((e) => e.afterTool && /HELLO-T19/.test(e.toolText ?? ""))?.toolText ?? "";
  await waitFor(() => listed(), 60000);
  const rows = listed().split("\n").filter((l) => /HELLO-T19/.test(l));
  R.check(rows.length === 1, `t19: after the parent's reload alpha's team_inbox still lists beta's earlier message, once (${JSON.stringify(rows)})`);
  R.check(rows.length === 1 && /\[addressed\]/.test(rows[0]) && /closed automatically/.test(rows[0]), `t19: beta's message is listed as closed automatically, its status kept through the reload (${rows[0]})`);
  noRpc("t19");
  p3.s.close();
}

// T19n: a monitor's wake_nudge set before the parent's reload fires after it (once). The team gets
// a coordinator and a monitor from team-defaults.json; the monitor's standing instruction is the
// nudge; a member keeps working so the nudge is not held.
/** A helper library of one profile, every kind on the mock, with these team models, made this agent dir's default. */
function trialLibrary(teams) {
  const route = { primary: { backend: "pi", model: "trial/m1", effort: "low" }, fallback: null };
  const profile = { id: "trial", name: "Trial", delegate: { planning: route, investigation: route, routine: route, complex: route }, teams, members: null, specWriter: null };
  writeFileSync(join(agent, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [profile] }, null, 2));
  writeFileSync(join(agent, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "trial" }));
}

async function t19n() {
  // A coordinator and a monitor, both pi on the mock. When the subagent profile library exists (an
  // earlier check made it), its default profile gets the teams setting; when not (t19n alone), a
  // library of one profile with it is written and made the default (Sova seeds none). Both are put back after.
  const teams = {
    coordinator: { role: "coordinator", primary: { backend: "pi", model: "trial/m1" }, fallback: null, instructions: "" },
    monitor: { role: "monitor", primary: { backend: "pi", model: "trial/m1" }, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 5 }, instructions: '[call wake_nudge {"action":"schedule","delay":"30s","reason":"NUDGE-T19"}]' },
    handover: { retireTimeoutMinutes: 10 },
  };
  const file = join(agent, "subagent-profiles.json");
  const legacy = join(agent, "team-defaults.json");
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const defaultProfile = (lib) => lib.profiles.find((x) => x.id === readJson(join(agent, "subagent-profiles-default.json"))?.default) ?? lib.profiles[0];
  if (before !== null) {
    const lib = JSON.parse(before);
    defaultProfile(lib).teams = teams;
    writeFileSync(file, JSON.stringify(lib, null, 2));
  } else trialLibrary(teams);
  const restore = () => {
    if (before !== null) return writeFileSync(file, before);
    rmSync(legacy, { force: true });
    rmSync(file, { force: true });
    rmSync(join(agent, "subagent-profiles-default.json"), { force: true });
  };
  try {
    const team = { name: "t19n", objective: "trial team", members: [{ role: "worker", model: "trial/m1", prompt: '[call bash {"command":"sleep 75; echo WORKER-T19N"}]' }] };
    const { path, s } = await newChat();
    const r = await turn({ path, s }, `[call team_create ${JSON.stringify(team)}]`);
    R.check(r.length === 1 && !r[0].message.isError, `t19n: team_create answered (${resultText(r[0])})`);
    const mon = await workerWith(path, "NUDGE-T19");
    if (!R.check(mon, "t19n: the monitor is a worker chat")) return;
    await waitFor(() => readFileSync(mon.path, "utf8").includes('"wake_nudge"') && toolResults(mon.path).length > 0, 60000);
    const set = toolResults(mon.path).find((e) => e.message?.toolName === "wake_nudge");
    R.check(set && !set.message.isError, `t19n: the monitor scheduled its nudge (${resultText(set)})`);
    const ppid = chatPid(path);
    await quietReload(path, ppid);
    s.close();
    const s2 = await chat(c, path);
    await waitFor(() => userEntriesWith(mon.path, "Scheduled wakeup fired") > 0, 60000);
    await sleep(3000);
    R.check(userEntriesWith(mon.path, "Scheduled wakeup fired") === 1, `t19n: the nudge set before the parent's reload fired once after it (${userEntriesWith(mon.path, "Scheduled wakeup fired")})`);
    s2.close();
  } finally {
    restore();
  }
}

// T20: kill -9 of a worker's chat mid-run: the continue goes to it once, its run finishes, the parent
// gets one completion; a second kill during that resume is final ("stopped unexpectedly", the last
// output), never a second continue.
async function t20() {
  const { path, s } = await newChat();
  prompt(s, "[spawn 1 40 #t20a] start a worker");
  await s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
  const w = await workerWith(path, "#t20a");
  if (!R.check(w, "t20: the server records the worker")) return;
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "t20a"), 60000);
  await sleep(3000);
  const pid1 = chatPid(w.path);
  process.kill(pid1, "SIGKILL");
  R.note(`t20: killed the worker's process ${pid1}`);
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "resume" && e.pid && e.pid !== pid1 && e.pid === chatPid(w.path)), 60000);
  const pid2 = chatPid(w.path);
  R.check(pid2 && pid2 !== pid1, `t20: the worker reopened in a new process (pid ${pid1} → ${pid2 || "none"})`);
  await waitFor(() => userEntriesWith(w.path, CRASH_RESUME_TEXT) >= 1, 20000, 200);
  R.check(userEntriesWith(w.path, CRASH_RESUME_TEXT) === 1, `t20: the crash "continue" went to the worker once (${userEntriesWith(w.path, CRASH_RESUME_TEXT)})`);
  const done = await workerDone(s, "trial-t20a");
  R.check(done?.outcome === "success", `t20: the resumed run finished (outcome ${done?.outcome}${done?.error ? `: ${done.error}` : ""})`);
  await waitFor(() => completions(path, w.path) >= 1, 30000);
  // An absence: one continue, one completion. The run ended and its completion arrived; a second follows them.
  await sleep(2000);
  R.check(userEntriesWith(w.path, CRASH_RESUME_TEXT) === 1, `t20: the worker's crash "continue" is still in its file once after its run finished (${userEntriesWith(w.path, CRASH_RESUME_TEXT)})`);
  R.check(completions(path, w.path) === 1, `t20: the parent got one completion (${completions(path, w.path)})`);
  R.check(userEntriesWith(path, CRASH_RESUME_TEXT) === 0, "t20: the parent was sent no continue");
  R.check(resumeDecisions(w.path).length === 1, `t20: one auto_resume decision about the worker (${fmtDecisions(resumeDecisions(w.path))})`);
  // A second worker, killed twice: the second death (during the resume) is final.
  const from = s.got.length;
  prompt(s, "[spawn 1 40 #t20b] start another");
  await s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a second working worker", from);
  const w2 = await workerWith(path, "#t20b");
  if (!R.check(w2, "t20: the second worker is recorded")) return;
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "t20b"), 60000);
  await sleep(3000);
  // A chat process logs nothing while it runs well, so the trial writes a line into its log (the
  // detached driver's file; under systemd, the journal: skipped) before each kill.
  const unit = String(record(w2.path)?.unit ?? "").replace(/\.service$/, "");
  const logDirs = [join(sova, "chats", "logs"), join(sova, "chats", "children", "logs")];
  const logFile = () => logDirs.map((d) => join(d, `${unit}.log`)).find((x) => existsSync(x)) ?? null;
  const mark = (text) => {
    const file = logFile();
    if (file) writeFileSync(file, `${text}\n`, { flag: "a" });
    return file;
  };
  const marked = driver !== "systemd" && unit ? mark("TRIAL-MARK-ONE") : null;
  const k1 = chatPid(w2.path);
  process.kill(k1, "SIGKILL");
  await waitFor(() => chatPid(w2.path) && chatPid(w2.path) !== k1 && askedBy(chatPid(w2.path)).some((e) => e.tag === "resume"), 60000);
  await sleep(2000);
  const k2 = chatPid(w2.path);
  if (marked) mark("TRIAL-MARK-TWO");
  if (k2) process.kill(k2, "SIGKILL");
  R.note(`t20: killed the second worker twice (${k1}, then its resume ${k2})`);
  await s.until((m) => m.type === "workers" && m.workers?.some((x) => x.name === "trial-t20b" && x.outcome === "error"), 60000, "the second worker errors", from).catch(() => null);
  const failed = (await agentList({ path, s })).find((a) => a.name === "trial-t20b");
  R.check(failed?.status === "error" && /stopped unexpectedly/.test(failed?.error ?? ""), `t20: the second death is an error saying the process stopped unexpectedly (${failed?.status}: ${failed?.error?.slice(0, 200)})`);
  if (marked) {
    R.check(/Last output[\s\S]*TRIAL-MARK-TWO/.test(failed?.error ?? ""), `t20: the error carries the last output (the line written to its log before the second kill)`);
    // The first process's log survives the reopen (the line written before the first kill is kept).
    const kept = logDirs.flatMap((d) => (existsSync(d) ? readdirSync(d).filter((x) => x.startsWith(unit)).map((x) => join(d, x)) : [])).filter((x) => readFileSync(x, "utf8").includes("TRIAL-MARK-ONE"));
    R.check(kept.length >= 1, `t20: the first process's log is kept across the crash reopen (${kept.map(baseName).join(", ") || "lost"})`);
  } else R.note("t20: no log file to mark (systemd journal); the last-output text is unit-tested");
  // The second death's decision is logged as it is taken (chat-workers.ts died(): refused, then ended), and
  // no timer follows it: wait for that row, then an absence window for a late second report.
  await waitFor(() => resumeDecisions(w2.path).some((a) => a.outcome === "refused"), 20000);
  await sleep(2000);
  R.check(userEntriesWith(w2.path, CRASH_RESUME_TEXT) === 1 && resumeDecisions(w2.path).filter((a) => a.outcome === "ok").length <= 1, `t20: no second continue (${userEntriesWith(w2.path, CRASH_RESUME_TEXT)}; decisions ${fmtDecisions(resumeDecisions(w2.path))})`);
  noRpc("t20");
}

// T21: /explain, /compact-handoff and /btw each run in a chat process of their own; their model calls
// come from that process (none from the parent's), are counted in the usage ledger, and an /explain
// running across a parent reload settles once, never "interrupted".
async function t21() {
  const { path, s } = await newChat();
  const o = { path, s };
  await turn(o, "say ok");
  const sid = entries(path)[0]?.id;
  const ppid = chatPid(path);
  const usage0 = new Set(usageRecords().map((r) => r.key));
  // /explain, still running when the parent reloads.
  prompt(s, "/explain [explain 30] the trial topic");
  const ex = await workerOf(path, (r) => r.kind === "explain");
  R.check(ex, `t21: /explain started a hidden worker chat (${JSON.stringify(workerRecords(path).map((r) => r.kind))})`);
  await waitFor(() => mockLog(mock.log).some((e) => e.scenario === "explain"), 60000);
  const expid = ex && chatPid(ex.path);
  R.check(expid && expid !== ppid && expid !== srv.pid(), `t21: /explain's fork runs in a process of its own (${expid}, parent ${ppid})`);
  await quietReload(path, ppid);
  s.close();
  const s2 = await chat(c, path);
  const store = join(agent, "explanations");
  const metaOk = () => {
    try {
      return readdirSync(store).some((d) => existsSync(join(store, d, "index.html")) && /EXPLAIN-SUMMARY/.test(readFileSync(join(store, d, "meta.json"), "utf8")));
    } catch {
      return false;
    }
  };
  await waitFor(metaOk, 90000);
  R.check(metaOk(), "t21: /explain wrote its page and meta.json to the store");
  // The run's row is an explain-doc entry, appended at the start (status running) and again when
  // it settles: one settled entry, none interrupted or failed.
  const settledDocs = () => entries(path).filter((e) => e.customType === "explain-doc" && (e.data?.status ?? "settled") !== "running").length;
  await waitFor(() => settledDocs() >= 1, 30000);
  // An absence: one settled row. A second would follow the first.
  await sleep(2000);
  const docs = entries(path).filter((e) => e.customType === "explain-doc").map((e) => e.data ?? {});
  R.check(docs.filter((d) => d.status !== "running").length === 1 && docs.every((d) => !["interrupted", "failed"].includes(d.status) && !d.error), `t21: the /explain row settled once, never interrupted (${docs.map((d) => d.status ?? (d.summary ? "settled" : "?")).join(", ")})`);
  // /compact-handoff, on enough history that pi has something to compact (F12: a short session is refused).
  await longHistory({ path, s: s2 });
  const p2 = chatPid(path);
  prompt(s2, "/compact-handoff [handoff 5]");
  const ho = await workerOf(path, (r) => r.kind === "handoff");
  R.check(ho && chatPid(ho.path) !== p2, `t21: /compact-handoff's fork is a hidden worker chat in a process of its own (${ho && chatPid(ho.path)})`);
  const note = join(agent, "compact-handoffs", `${sid}.md`);
  await waitFor(() => existsSync(note) && readFileSync(note, "utf8").includes("HANDOFF-NOTE"), 90000);
  R.check(existsSync(note) && readFileSync(note, "utf8").includes("HANDOFF-NOTE"), "t21: /compact-handoff saved the note");
  await waitFor(() => compactedAfterSaved(path), 60000);
  R.check(compactedAfterSaved(path), `t21: a compaction entry follows the run's "saved" row (${handoffRows(path).join(", ")})`);
  // /btw through the real slash command (headless in Sova): the answer lands as a btw-note.
  prompt(s2, "/btw [btw #t21a] a side question");
  const bt = await workerOf(path, (r) => r.kind === "btw");
  R.check(bt && chatPid(bt.path) && chatPid(bt.path) !== chatPid(path), `t21: /btw's side thread is a hidden worker chat in a process of its own (${bt && chatPid(bt.path)})`);
  const btwNote = (tag) => entries(path).some((e) => e.customType === "btw-note" && JSON.stringify(e).includes(`BTW-ANSWER ${tag}`));
  await waitFor(() => btwNote("t21a"), 60000);
  R.check(btwNote("t21a"), "t21: /btw's answer is persisted as a btw-note in the parent");
  // Who asked the model, and what was counted (before :summarize and :inject hand the thread to the
  // parent, whose own turn then reads it).
  const parents = new Set([ppid, p2, chatPid(path), srv.pid()]);
  const hidden = mockLog(mock.log).filter((e) => !e.event && ["explain", "handoff", "btw"].includes(e.scenario));
  R.check(hidden.length >= 3 && hidden.every((e) => e.pid && !parents.has(e.pid)), `t21: every hidden chat's model call came from a process other than the parent's and the server's (${hidden.map((e) => `${e.scenario}@${e.pid}`).join(", ")})`);
  await sleep(2000);
  const counted = usageRecords().filter((r) => !usage0.has(r.key) && r.parent === sid);
  R.check(counted.length >= hidden.length, `t21: the hidden chats' calls are in the usage ledger, attributed to the parent (${counted.length} records for ${hidden.length} calls; owners ${[...new Set(counted.map((r) => r.owner))].join(", ")})`);
  // /btw:summarize: a second, tool-less hidden chat; its summary goes to the parent once confirmed.
  let f = s2.got.length;
  prompt(s2, "/btw:summarize");
  const sum = await s2.until(isConfirm, 60000, "the summarize confirm", f).catch(() => null);
  R.check(sum, "t21: /btw:summarize asks to confirm the summary");
  if (sum) s2.send({ type: "ui_response", id: sum.id, value: true });
  const kinds = () => workerRecords(path).filter((r) => r.kind === "btw").length;
  await waitFor(() => userEntriesWith(path, "summary of a side conversation") > 0, 60000);
  R.check(kinds() >= 2 && userEntriesWith(path, "summary of a side conversation") === 1, `t21: the summary came from a second hidden chat (btw chats ${kinds()}) and reached the parent once`);
  await settled(s2, f, 60000).catch(() => {});
  // /btw:inject: the thread goes to the parent as one user message once confirmed.
  prompt(s2, "/btw [btw #t21b] another side question");
  await waitFor(() => btwNote("t21b"), 60000);
  f = s2.got.length;
  prompt(s2, "/btw:inject");
  const inj = await s2.until(isConfirm, 60000, "the inject confirm", f).catch(() => null);
  R.check(inj, "t21: /btw:inject asks to confirm");
  if (inj) s2.send({ type: "ui_response", id: inj.id, value: true });
  await waitFor(() => userEntriesWith(path, "side conversation I had for additional context") > 0, 60000);
  await sleep(2000);
  R.check(userEntriesWith(path, "side conversation I had for additional context") === 1 && userEntriesWith(path, "another side question") >= 1, "t21: /btw:inject sent the thread to the parent once");
  noRpc("t21");
  s2.close();
}

// T21c: hidden chats on a Claude Code model (the fake claude): /btw and /explain on the parent's
// claude-code-cli model record their usage through the Claude Code bridge, under the parent, as that
// hidden chat.
async function t21c() {
  const { path, s } = await newChat("claude-code-cli/claude-sonnet-5-5");
  const o = { path, s };
  await turn(o, "say ok");
  const sid = entries(path)[0]?.id;
  const before = new Set(usageRecords().map((r) => r.key));
  R.check(usageRecords().some((r) => r.owner === sid && /^claude/.test(r.src)), `t21c: the parent's own turn ran on the fake claude and was recorded (${usageRecords().filter((r) => r.owner === sid).map((r) => `${r.src}/${r.model}`).join(", ") || "none"})`);
  prompt(s, "/btw a side question on claude");
  const bt = await workerOf(path, (r) => r.kind === "btw");
  await waitFor(() => entries(path).some((e) => e.customType === "btw-note"), 90000);
  const note = entries(path).find((e) => e.customType === "btw-note");
  R.check(bt && /Fake answer/.test(JSON.stringify(note ?? "")), `t21c: /btw ran as a hidden chat on the fake claude and its answer is a btw-note (${JSON.stringify(note?.details?.answer ?? note?.content ?? null)?.slice(0, 100)})`);
  prompt(s, "/explain a claude topic");
  const ex = await workerOf(path, (r) => r.kind === "explain");
  R.check(ex, `t21c: /explain started a hidden chat (${ex?.spec?.model ?? "none"})`);
  // The hidden chats' own worker ids (explain: its run id, the topic's slug; btw: btw-contextual-…).
  const exId = ex?.parent?.workerId;
  const btId = bt?.parent?.workerId;
  await waitFor(() => usageRecords().some((r) => !before.has(r.key) && r.parent === sid && r.worker === exId), 90000);
  await sleep(3000);
  const fresh = usageRecords().filter((r) => !before.has(r.key) && r.parent === sid);
  const by = (id) => fresh.filter((r) => id && r.worker === id && /^claude/.test(r.src));
  R.note(`t21c: new usage under the parent: ${fresh.map((r) => `${r.worker}:${r.src}/${r.model} out ${r.output}`).join(", ") || "none"}`);
  R.check(by(btId).length >= 1, `t21c: /btw's Claude Code usage is recorded under the parent as its hidden chat ${btId} (${by(btId).length})`);
  R.check(by(exId).length >= 1, `t21c: /explain's Claude Code usage is recorded under the parent as its hidden chat ${exId} (${by(exId).length})`);
  noRpc("t21c");
  s.close();
}

// Tprofile (§chat.profiles/switch, across backends): a chat on a Claude Code model (the fake claude)
// switches its profile to one on the mock's pi model while idle, then back to the Claude Code one while a
// reply runs: the switch waits for the reply to end, then the next turn runs on the fake claude again,
// in the same conversation, in the chat's own process.
async function tprofile() {
  writeFileSync(join(sova, "session-profiles.json"), JSON.stringify({ version: 1, profiles: [
    { id: "cc", label: "On Claude", model: "claude-code-cli/claude-sonnet-5-5" },
    { id: "mock", label: "On the mock", model: "trial/m1" },
  ] }));
  const { path, s } = await newChat("claude-code-cli/claude-sonnet-5-5");
  const o = { path, s };
  const lastReply = () => [...entries(path)].reverse().find((e) => e.type === "message" && e.message?.role === "assistant")?.message ?? null;
  const replies = () => entries(path).filter((e) => e.type === "message" && e.message?.role === "assistant").length;
  const sw = (profile) => post(`/api/sessions/profile-switch?path=${encodeURIComponent(path)}`, { profile });
  await turn(o, "say ok");
  R.check(lastReply()?.provider === "claude-code-cli", `tprofile: the first turn ran on the fake claude (${lastReply()?.provider}/${lastReply()?.model})`);
  const toMock = await sw("mock");
  R.check(toMock?.applies === "now" && toMock?.state?.current?.id === "mock", `tprofile: idle, the switch to the mock's profile applies now (${JSON.stringify(toMock)?.slice(0, 160)})`);
  let n = replies();
  await turn(o, "and now on the mock");
  R.check(replies() > n && lastReply()?.provider === "trial" && lastReply()?.model === "m1", `tprofile: the next turn runs on the pi model, same conversation (${lastReply()?.provider}/${lastReply()?.model})`);
  // Back to Claude Code while a reply runs: it waits for the reply's end.
  const from = s.got.length;
  prompt(s, "[long 6 #tprofile] a long reply");
  await s.until(delta(/part 1\//), 60000, "the reply streams", from);
  const back = await sw("cc");
  R.check(back?.applies === "after-turn" && back?.state?.pending?.id === "cc", `tprofile: mid-reply, the switch back waits for the reply (${JSON.stringify(back)?.slice(0, 160)})`);
  await settled(s, from, 60000);
  R.check(lastReply()?.provider === "trial", `tprofile: the running reply finished on the model it started on (${lastReply()?.provider})`);
  const applied = await s.until((m) => m.type === "chat_profile" && m.state?.current?.id === "cc" && !m.state?.pending, 30000, "the held switch applies", from).then(() => true, () => false);
  R.check(applied, "tprofile: at the reply's end the chat is on the Claude Code profile, nothing waiting");
  n = replies();
  await turn(o, "back on claude");
  R.check(replies() > n && lastReply()?.provider === "claude-code-cli", `tprofile: the turn after runs on the fake claude again (${lastReply()?.provider}/${lastReply()?.model})`);
  s.close();
}

/** A refusal of the prompt `clientId` among `frames` (an error frame, code refused, naming it), or null. */
const refusedFor = (frames, clientId) => frames.find((m) => m.type === "error" && m.code === "refused" && (m.clientId === clientId || JSON.stringify(m).includes(clientId))) ?? null;

// T21l (browser drive F10, F11):
//   F10: an idle parent's /btw answer reaches the open pane live, as an `append` of its row;
//   F11 (the drive's step): the parent idle, /btw sent and at once an outside SIGTERM to the parent's
//        process; the pane reconnects at once, as a page does, with no turn-error alert, and the answer
//        is in the file once and reaches the pane live.
async function t21l() {
  const label = "t21l";
  const { path, s } = await newChat();
  await turn({ path, s }, "say ok");
  const f0 = s.got.length;
  prompt(s, `/btw [btw #${label}] a side question`);
  const row = await s
    .until((m) => m.type === "append" && JSON.stringify(m.items ?? []).includes(`BTW-ANSWER ${label}`), 60000, "the btw row", f0)
    .catch(() => null);
  const saved = entries(path).some((e) => e.customType === "btw-note" && JSON.stringify(e).includes(`BTW-ANSWER ${label}`));
  R.check(row && saved, `${label} (F10): the /btw answer reached the open pane live (${row ? "append" : "no append"}; in the file: ${saved})`);
  {
    // The drive's step: the parent idle, /btw sent, and at once an outside SIGTERM to the parent's
    // process (an exit, not a reload).
    const pid1 = chatPid(path);
    const unit1 = record(path)?.unit;
    const alert = (m) => /not reachable|turn stopped with an error/i.test(JSON.stringify(m));
    const f1 = s.got.length;
    const cidX = prompt(s, `/btw [btw #${label}x] a side question across the exit`);
    process.kill(pid1, "SIGTERM");
    // The page's reconnect: at once, then its first commands, while the replacement may still be coming.
    await s.until((m) => m.type === "error" || m.type === "reloaded", 15000, "the pane hears of the reload", f0).catch(() => null);
    // A page keeps its socket until the server ends it: a refusal may follow the first notice.
    await waitFor(() => s.closed(), 5000, 100);
    s.close();
    const s2 = await chat(c, path, 60000);
    s2.send({ type: "set_model", ref: "trial/m1" });
    await waitFor(() => chatPid(path) && chatPid(path) !== pid1, 30000);
    await sleep(5000);
    const btwX = `BTW-ANSWER ${label}x`;
    // F14: the question sent as the process stops is never lost in silence: either it is answered (once,
    // shown live), or the pane gets it back: a refusal naming it, or (the architect's ruling) no send_ack
    // for it before an error:reloaded on the socket it was sent on, upon which ChatView restores every
    // unacked send into the draft (its own unit test covers the restore; a socket can't see a draft).
    // Acked and then lost, or answered twice, fails.
    const refusal = refusedFor([...s.got.slice(f1), ...s2.got], cidX);
    const acked = s.got.slice(f1).some((m) => m.type === "send_ack" && m.clientId === cidX);
    const reloadedOn = s.got.slice(f1).some((m) => m.type === "error" && m.code === "reloaded");
    // ...and only for a prompt never taken: a taken-but-unacked one would run and then be restored, asked
    // twice. Not taken: no model call carries it, and the closing process logged it refused.
    const asked = mockLog(mock.log).filter((e) => e.scenario && ((e.hashes ?? []).includes(`${label}x`) || (e.userText ?? "").includes(`#${label}x`))).length;
    const sid = entries(path)[0]?.id ?? "";
    const procLog = procLogOf(path, { unit: unit1, pid: pid1 });
    const refusedInLog = /came while closing: refused/.test(procLog);
    const restored = !acked && reloadedOn && asked === 0 && refusedInLog;
    const live = refusal ? null : await s2.until((m) => m.type === "append" && JSON.stringify(m.items ?? []).includes(btwX), 60000, "the btw row after the exit").catch(() => null);
    await sleep(2000);
    const notes = entries(path).filter((e) => e.customType === "btw-note" && JSON.stringify(e).includes(btwX)).length;
    const shown = live || s.got.slice(f1).some((m) => m.type === "append" && JSON.stringify(m.items ?? []).includes(btwX));
    R.check((notes === 1 && shown && !(!acked && reloadedOn)) || (notes === 0 && (refusal || restored)), `${label} (F10/F14 across the exit): the /btw sent as the process stopped is answered once and shown live (and acked, so ChatView never restores it: answered and restorable would ask it twice), refused back to the pane, or not taken and left unacked before error:reloaded (ChatView restores it) (${refusal ? `refused: ${JSON.stringify(refusal).slice(0, 120)}` : `in the file ${notes}×, ${shown ? "shown live" : "not shown"}, ${acked ? "acked" : "not acked"}, ${reloadedOn ? "error:reloaded" : "no error:reloaded"} on its socket, the model asked ${asked}×, ${refusedInLog ? "refused while closing (process log)" : "no refusal in the process log"}; pane frames after the send: ${[...s.got.slice(f1), ...s2.got].map((m) => m.type + (m.code ? `:${m.code}` : "") + (m.type === "ui_request" ? `(${m.request?.method ?? "?"}: ${String(m.request?.title ?? m.request?.statusKey ?? m.request?.widgetKey ?? "").slice(0, 80)}${m.request?.fireAndForget ? ", fire-and-forget" : ""})` : m.type === "error" ? `(${String(m.message ?? "").slice(0, 100)})` : "")).join(",").slice(0, 1200)}`})`);
    const bad = [...s.got.slice(f1), ...s2.got].filter(alert);
    R.check(chatPid(path) !== pid1 && bad.length === 0, `${label} (F11): after /btw and an exit of the idle parent's process the pane reconnects with no turn-error alert (pid ${pid1} → ${chatPid(path)}; ${bad.map((m) => JSON.stringify(m).slice(0, 160)).join(" | ") || "none"})`);
    await turn({ path, s: s2 }, "say ok after");
    s2.close();
  }
}

// T21r (F15) and T21rx (F14 and F15, either order): a pane attached to an idle chat on older code (set up so
// the automatic reload can't move it first: see the setup below), Reload now, and a prompt.
// t21r: the prompt is sent as the pane hears "reloading" (the rollout starting the replacement), before the
//   drain, which waits for the replacement: the drain finds the chat busy and is refused ("not quiet any
//   more"), the Reload now stays pending and the chat reloads as that reply ends, within seconds, never after
//   the attached pane's 5-min dwell. (A prompt before Reload now would only make it pending, with no drain.)
// t21rx: Reload now and the prompt at once, either order valid, the one that happened printed:
//   (a) the drain wins: the closing process refuses the prompt back to its pane (an error, code refused,
//       naming its clientId), the old process never ran it, the chat reloads, and the prompt, sent again
//       as the page does from the restored draft, runs once on the new process;
//   (b) the prompt wins: as t21r.
//   Lost (neither refused nor run), run twice, or no reload fails. (The refusal on a reload's close has no
//   unit test: F14's covers an operator close.)
async function t21r(variant = "f15") {
  const label = variant === "f15" ? "t21r" : "t21rx";
  // A reply of ~10 s (25 parts at the mock's 400 ms): a short one could end before the replacement booted, and
  // the drain then found the chat quiet again, so neither branch's race was run (seen on systemd).
  const text = `[long 25 #${label}d] DURING-RELOAD ${label}`;
  await teardown();
  await boot({ build: "trial-a" });
  const first = await newChat();
  const path = first.path;
  await turn(first, "say ok");
  const logFile = join(scratch, `server-${n}.log`);
  const logLen = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").length : 0);
  const sid = entries(path)[0]?.id ?? "";
  // Setup: the chat older than the server, quiet, a pane attached. An unattended quiet chat reloads by
  // itself at once after a restart (that raced Reload now before), so a long reply holds it busy across the
  // restart and the pane reattaches while it runs; once the reply ends, the attached pane makes the
  // automatic rule wait its 5-min dwell. If the chat moved anyway, the setup is redone on new code.
  let s = first.s;
  let p = null;
  let pid1 = 0;
  let logFrom = 0;
  for (const [k, build] of [[1, "trial-b"], [2, "trial-c"]]) {
    prompt(s, `[long 40 #${label}h${k}] hold the chat across the restart`);
    await s.until(delta(/part 2\//), 30000, "the holding reply streams");
    pid1 = chatPid(path);
    logFrom = logLen();
    s.close();
    await restart({ [KNOBS.build]: build });
    p = await chat(c, path, 60000);
    await waitFor(() => mockLog(mock.log).some((e) => e.event === "done" && e.tag === `${label}h${k}`), 60000);
    await sleep(1500);
    // Held: the same process, its record still on the build before this restart's, and no reload of it logged since the offset.
    const since = readFileSync(logFile, "utf8").slice(logFrom).split("\n").filter((l) => l.includes(sid));
    const moved = chatPid(path) !== pid1 || record(path)?.build === build || since.some((l) => /reloading|reloaded into/.test(l));
    if (!moved) break;
    R.note(`${label}: setup ${k}: the chat reloaded by itself before Reload now (pid ${pid1} → ${chatPid(path)}); again on new code`);
    s = p;
    p = null;
  }
  if (!R.check(p, p ? `${label}: setup held: the chat is on the old build (${record(path)?.build}), quiet, its pane attached, not reloaded before Reload now` : `${label}: setup race: auto-reloaded before Reload now (twice)`)) {
    await teardown();
    await boot();
    return;
  }
  const from = p.got.length;
  // The window under test: from just before the restart that made the chat older (its reload lines).
  const chatLog = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").slice(logFrom) : "").split("\n").filter((l) => sid && l.includes(sid));
  p.send({ type: "reload_code" });
  if (variant === "f15") {
    const reloadingSeen = await p.until((m) => m.type === "code" && m.state === "reloading", 15000, "the reloading state", from).then(() => true, () => false);
    R.note(`${label}: the prompt is sent ${reloadingSeen ? "as the pane heard 'reloading' (the replacement starting)" : "after 15 s with no 'reloading' frame"}`);
  }
  const cid = prompt(p, text);
  // When the prompt's reply ended (if it ran) and when the chat moved to a new process.
  let tEnd = 0;
  let tRel = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 90000 && !(tRel && (tEnd || refusedFor(p.got.slice(from), cid)))) {
    if (!tEnd && turnAssistants(path, text).length) tEnd = Date.now();
    if (!tRel && chatPid(path) && chatPid(path) !== pid1) tRel = Date.now();
    await sleep(250);
  }
  const p2 = await chat(c, path, 60000);
  await sleep(5000);
  const refusal = refusedFor([...p.got.slice(from), ...p2.got], cid);
  const ran = userEntriesWith(path, text);
  const askedOf = () => mockLog(mock.log).filter((e) => e.scenario && (e.userText ?? "").includes(text));
  const asked = askedOf().length;
  const lines = chatLog();
  R.note(`${label}: the chat's rollout lines: ${lines.map((l) => l.slice(0, 160)).join(" | ") || "none"}`);
  R.check(chatPid(path) && chatPid(path) !== pid1 && lines.some((l) => /reloaded into/.test(l)), `${label} (F15): the chat reloaded (pid ${pid1} → ${chatPid(path)}; 'reloaded into' in the log: ${lines.some((l) => /reloaded into/.test(l))})`);
  const promptWon = ran === 1 && !refusal;
  const drainWon = !!refusal;
  if (variant === "either") R.note(`${label}: order: ${drainWon ? "(a) the drain won: the prompt came back refused" : promptWon ? "(b) the prompt won: it was taken first" : "neither: the prompt was neither refused nor run once"}`);
  R.check((promptWon && asked === 1) || (drainWon && ran === 0 && asked === 0), `${label} (F14): a prompt sent as the reload began ran once or was refused back to the pane, never lost or doubled (${refusal ? `refused: ${JSON.stringify(refusal).slice(0, 120)}` : `in the file ${ran}×, the model asked ${asked}×`})`);
  if (promptWon) {
    const notQuiet = lines.some((l) => /not quiet any more/.test(l));
    R.check(notQuiet, `${label} (F15): the prompt was taken first: the drain was refused and logged ('not quiet any more': ${notQuiet})`);
    R.check(tEnd && tRel && tRel - tEnd <= 15000, `${label} (F15): the pending Reload now reloaded as the reply ended, no 5-min dwell (${tEnd && tRel ? `${Math.round((tRel - tEnd) / 1000)} s after the reply's end` : `reply end ${tEnd ? "seen" : "not seen"}, reload ${tRel ? "seen" : "not seen"} within 90 s`})`);
  } else if (variant === "f15") R.check(false, `${label} (F15): not exercised: the drain won the race (the prompt came back refused, F14's branch); the prompt is sent on the 'reloading' frame so the drain should find the chat busy`);
  else if (drainWon) {
    // (a): the refusal names the prompt, and the old process never ran it; the page sends it again from the
    // restored draft, and it runs once, on the new process.
    R.check(refusal.code === "refused" && (refusal.clientId === cid || JSON.stringify(refusal).includes(cid)), `${label} (F14): the closing process refused the prompt back to its pane by clientId (${JSON.stringify(refusal).slice(0, 120)})`);
    const newPid = chatPid(path);
    const before = askedOf().length;
    const f2 = p2.got.length;
    prompt(p2, text);
    await p2.until(isEvent("run.settled"), 60000, "the re-sent prompt settles", f2).catch(() => null);
    await sleep(1000);
    const again = askedOf().slice(before);
    R.check(userEntriesWith(path, text) === 1 && again.length === 1 && again[0].pid === newPid, `${label} (F14): sent again from the restored draft, it runs once, on the new process (in the file ${userEntriesWith(path, text)}×; asked ${again.length}× by ${again.map((e) => e.pid).join(", ") || "none"}, new process ${newPid})`);
  }
  p.close();
  p2.close();
  await nextServer();
}

/** Three long turns: more than pi's keepRecentTokens (20k), so a compaction has something to summarize. */
async function longHistory(o, ms = 90000) {
  for (const i of [1, 2, 3]) await turn(o, `turn ${i}: ${"lorem ipsum dolor sit amet ".repeat(2500)}`, ms);
}
/** The /compact-handoff run rows of the session, oldest first. */
const handoffRows = (path) => entries(path).filter((e) => e.customType === "compact-handoff-run").map((e) => e.data?.status);
/** Whether a compaction entry comes after the newest "saved" run row. */
function compactedAfterSaved(path) {
  const es = entries(path);
  const saved = es.findLastIndex((e) => e.customType === "compact-handoff-run" && e.data?.status === "saved");
  return saved >= 0 && es.slice(saved + 1).some((e) => e.type === "compaction");
}

// T21h (stage 5, F8): /compact-handoff on a Claude Code parent (the fake claude): the fork resumes the
// parent's live CLI session (--resume --fork-session) as a hidden chat, its note is saved, the parent
// compacts, and the fork's usage is recorded under the parent as that hidden chat.
async function t21h() {
  const { path, s } = await newChat("claude-code-cli/claude-sonnet-5-5");
  const o = { path, s };
  // F12: on a short session the command refuses up front: a warning, no fork, no run row.
  await turn(o, "say ok", 90000);
  const f0 = s.got.length;
  prompt(s, "/compact-handoff too early");
  const early = await s.until((m) => m.type === "ui_request" && /nothing can be compacted yet/.test(m.request?.message ?? ""), 30000, "the refusal", f0).catch(() => null);
  await sleep(3000);
  R.check(early && !workerRecords(path).some((r) => r.kind === "handoff") && handoffRows(path).length === 0, `t21h: on a short session /compact-handoff refuses up front, with no fork and no row (${early ? "notice seen" : "no notice"}; forks ${workerRecords(path).filter((r) => r.kind === "handoff").length})`);
  // Enough history that pi has something to compact beyond the kept recent turns.
  await longHistory(o);
  const sid = entries(path)[0]?.id;
  const before = new Set(usageRecords().map((r) => r.key));
  const calls0 = (() => {
    try {
      return readFileSync(join(scratch, "fake-claude-calls.log"), "utf8").split("\n").filter(Boolean).length;
    } catch {
      return 0;
    }
  })();
  prompt(s, "/compact-handoff the fake focus");
  const ho = await workerOf(path, (r) => r.kind === "handoff", 60000);
  R.check(ho, `t21h: /compact-handoff started a hidden chat (${JSON.stringify(workerRecords(path).map((r) => r.kind))})`);
  const note = join(agent, "compact-handoffs", `${sid}.md`);
  await waitFor(() => existsSync(note), 90000);
  R.check(existsSync(note), `t21h: the note was saved (${existsSync(note) ? readFileSync(note, "utf8").slice(0, 120) : "none"})`);
  const runs = () => entries(path).filter((e) => e.customType === "compact-handoff-run").map((e) => e.data ?? {});
  await waitFor(() => runs().some((r) => r.status !== "running"), 60000);
  R.note(`t21h: run rows ${runs().map((r) => `${r.status}${r.error ? `: ${r.error}` : ""}`).join(", ")}`);
  R.check(runs().some((r) => r.status === "saved"), "t21h: the run's row settled as saved");
  await waitFor(() => compactedAfterSaved(path), 90000);
  R.check(compactedAfterSaved(path), `t21h: a compaction entry follows the run's "saved" row (${handoffRows(path).join(", ")})`);
  R.note(`t21h: the parent's notifications: ${s.got.filter((m) => m.type === "ui_request" && /notify/.test(m.request?.method ?? "")).map((m) => JSON.stringify(m.request).slice(0, 200)).join(" | ") || "none"}`);
  const calls = (() => {
    try {
      return readFileSync(join(scratch, "fake-claude-calls.log"), "utf8").split("\n").filter(Boolean).slice(calls0);
    } catch {
      return [];
    }
  })();
  R.note(`t21h: claude calls since the command: ${calls.map((l) => l.slice(0, 160)).join(" | ")}`);
  R.check(calls.some((l) => / --resume /.test(l) && / --fork-session/.test(l)), "t21h: the fork resumed the parent's CLI session (--resume --fork-session)");
  const hoId = ho?.parent?.workerId;
  await waitFor(() => usageRecords().some((r) => !before.has(r.key) && r.parent === sid && r.worker === hoId), 30000);
  const fresh = usageRecords().filter((r) => !before.has(r.key) && (r.parent === sid || r.owner === sid));
  R.note(`t21h: new usage under the parent: ${fresh.map((r) => `${r.worker ?? "(parent)"}:${r.src}/${r.model} out ${r.output}`).join(", ") || "none"}`);
  R.check(fresh.some((r) => hoId && r.worker === hoId && /^claude/.test(r.src)), `t21h: the fork's Claude Code usage is recorded under the parent as its hidden chat ${hoId}`);
  noRpc("t21h");
  s.close();
}

// T23: idle stop of a waiting worker: its process exits (no death), agent_list still says waiting,
// a steer reopens it and is answered once.
async function t23() {
  await teardown();
  await boot({ idleMs: 4000 });
  const { path, s } = await newChat();
  const o = { path, s };
  prompt(s, "[spawn 1 3 #t23w] start a short worker");
  const done = await workerDone(s, "trial-t23w", 60000);
  R.check(done?.outcome === "success", `t23: the worker finished its task (outcome ${done?.outcome})`);
  const w = await workerWith(path, "#t23w");
  if (!R.check(w, "t23: the server records the worker")) return;
  const pid1 = record(w.path)?.pid;
  await waitFor(() => !alive(pid1), 30000);
  R.check(pid1 && !alive(pid1), `t23: the waiting worker's process stopped when idle (${pid1})`);
  R.check(deaths(w.path).length === 0, "t23: an idle stop is no death");
  // The quiet parent closed too, its pane attached (§app.chat-processes/idle-stop): the pane
  // connects again to send, which opens it again.
  await reawaken(o);
  const me = (await agentList(o)).find((a) => a.name === "trial-t23w");
  R.check(me?.status === "waiting" && !me.restored, `t23: agent_list still says waiting (${me?.status}${me?.restored ? ", restored" : ""})`);
  if (me) await turn(o, `[call agent_steer ${JSON.stringify({ id: me.id, message: "STEER-T23 say ok" })}]`);
  await waitFor(() => asksWith("STEER-T23").length > 0, 60000);
  await sleep(4000);
  const pid2 = asksWith("STEER-T23")[0]?.pid;
  R.check(pid2 && pid2 !== pid1, `t23: the steer reopened the worker in a new process (${pid1} → ${pid2})`);
  R.check(asksWith("STEER-T23").length === 1 && userEntriesWith(w.path, "STEER-T23") === 1, "t23: the steer was answered once");
  s.close();
  await nextServer();
}

/** Every live record (<agent>/sessions/live/*): its pid, session file, heartbeat and presence.llm. */
function liveDump() {
  const dir = join(agent, "sessions", "live");
  let files = [];
  try {
    files = readdirSync(dir);
  } catch {}
  return files.map((f) => {
    const r = readJson(join(dir, f)) ?? {};
    const llm = r.presence?.llm;
    return `${f}: ${baseName(r.session?.sessionFile ?? r.sessionFile)} hb ${r.heartbeat} llm ${llm ? JSON.stringify({ producer: llm.producer, active: llm.active, folded: llm.folded }) : "-"}`;
  });
}

// T24: llm-inflight: during a worker's model call (its parent idle), /ws/watch?feed=llm counts it
// once, never twice through a live record; after the worker ends its tokens stay in the ring.
async function t24() {
  const feed = c.socket("/ws/watch?feed=llm");
  const seen = [];
  feed.ws.on("message", (d) => {
    try {
      const m = JSON.parse(String(d));
      if (m.type === "llm_local") seen.push({ at: Date.now(), count: m.local?.count, approximate: m.local?.approximate ?? 0, live: liveDump() });
    } catch {}
  });
  await feed.opened;
  const t0 = Date.now();
  const { path, s } = await newChat();
  prompt(s, "[spawn 1 30 #t24w] start a worker");
  await settled(s, 0, 60000);
  await waitFor(() => mockLog(mock.log).some((e) => e.tag === "t24w"), 60000);
  const from = feed.got.length;
  await sleep(6000);
  // Exact calls only: a `claude -p` one-shot (the parent's topic outline, on the fake claude) is
  // counted approximate, spawn to exit.
  const exact = (m) => (m.local?.count ?? 0) - (m.local?.approximate ?? 0);
  const counts = feed.got.slice(from).filter((m) => m.type === "llm_local").map(exact);
  const last = exact(feed.got.filter((m) => m.type === "llm_local").at(-1));
  R.note(`t24: counts while the worker's call runs: ${counts.join(", ") || "(no change)"}; latest ${last}`);
  R.check(last === 1 && counts.every((n) => n <= 1), `t24: the worker's one call is counted once (exact calls: latest ${last}, max ${Math.max(0, ...counts)})`);
  const oneShots = (() => {
    try {
      return readFileSync(join(scratch, "fake-claude-calls.log"), "utf8").split("\n").filter((l) => / -p( |$)/.test(l));
    } catch {
      return [];
    }
  })();
  const status = await c.api("/api/settings/claude-status").catch((e) => ({ error: String(e.message ?? e) }));
  R.check(/fake/i.test(status?.version ?? ""), `t24: the server's claude is the fake one (${JSON.stringify(status).slice(0, 160)})`);
  if (seen.some((x) => x.approximate)) R.check(oneShots.length >= 1, `t24: the approximate one-shot (the parent's topic outline) ran on the fake claude (${oneShots.length} -p calls logged by its shim${oneShots.length ? `: ${oneShots.at(-1).slice(0, 100)}` : ""})`);
  else R.note(`t24: no approximate one-shot this time; -p calls on the fake: ${oneShots.length}`);
  // What was asked of the model meanwhile, beside each count over one: who else had a call open.
  const asks = mockLog(mock.log).filter((e) => e.scenario && Date.parse(e.at) >= t0).map((e) => `${e.at.slice(11, 23)} pid ${e.pid} ${e.scenario}${e.tag ? ` #${e.tag}` : ""}${e.afterTool ? " (after a tool)" : ""}`);
  R.note(`t24: counts over time (server ${srv.pid()}, parent ${chatPid(path)}): ${seen.map((x) => `${new Date(x.at).toISOString().slice(11, 23)}=${x.count}${x.approximate ? ` (${x.approximate} approximate)` : ""}`).join(", ")}`);
  for (const x of seen) R.note(`t24: live at ${new Date(x.at).toISOString().slice(11, 23)} (count ${x.count}): ${x.live.join(" | ") || "none"}`);
  R.note(`t24: model calls since the feed opened: ${asks.join("; ")}`);
  const done = await workerDone(s, "trial-t24w");
  R.check(done?.outcome === "success", `t24: the worker finished (outcome ${done?.outcome})`);
  const sum = (m) => (m?.local?.tokens?.out ?? []).reduce((a, b) => a + b, 0);
  await sleep(3000);
  const after = sum(feed.got.filter((m) => m.type === "llm_local").at(-1));
  const w = await workerWith(path, "#t24w");
  const wid = (await agentList({ path, s })).find((a) => a.name === "trial-t24w")?.id;
  if (wid) await turn({ path, s }, `[call agent_kill ${JSON.stringify({ id: wid })}]`);
  await waitFor(() => w && !chatPid(w.path), 20000);
  await sleep(4000);
  const kept = sum(feed.got.filter((m) => m.type === "llm_local").at(-1));
  R.check(after > 0 && kept >= after, `t24: the worker's tokens stay in the ring after its process ended (${after} → ${kept})`);
  feed.close();
  s.close();
}

// ── stage 5 (stage5-design.md) ──────────────────────────────────────────────────────────────────

// T25 (stage5-design.md §A-3, G-tests): per-chat code generations. The server runs from a scratch git
// clone of the trial's commit, so the clone can be edited while chats run. A marker in a tool
// description of a pi-config extension (look_at_image's, vision-delegate) shows which code a chat's
// extensions came from: the mock logs the markers each request's tools carry.
//   (a) a chat's process runs from <code root>/<id>; (f) its model call is counted once on the llm feed;
//   (b) the clone edited, no restart: a runtime rebuild (a mode switch) in the running chat and a new
//       chat both keep the old marker;
//   (c) a restart on the edited clone: two quiet unattended chats reload one after the other (the
//       rollout log), each then shows the new marker and no badge; (g) a worker spawned meanwhile by
//       an attached chat still on the older code runs on the current one, its extensions mapped there;
//   (e) once no record names the first generation it is collected;
//   (h) a chat reloaded in an earlier server life reloads again into a unit of its own;
//   (d) a restart whose new code fails to boot (SOVA_CHAT_TEST_FAIL_BOOT=<its id>): the first
//       replacement fails, the rollout halts, the next chat is never tried, every chat keeps its
//       process, one shows "failed"; (e) the generation those chats run is kept meanwhile.
const T25_FILE = "pi-config/extensions/vision-delegate/index.ts";
const T25_ANCHOR = '"Ask a vision model about an image file on disk';
async function t25() {
  // The clone, at the commit the trial runs (a snapshot's .trial-rev), from the repository it came from.
  const src = existsSync(join(ROOT, ".trial-repo")) ? readFileSync(join(ROOT, ".trial-repo"), "utf8").trim() : ROOT;
  const rev = existsSync(join(ROOT, ".trial-rev")) ? readFileSync(join(ROOT, ".trial-rev"), "utf8").trim() : execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const clone = join(scratch, "t25-clone");
  rmSync(clone, { recursive: true, force: true });
  const git = (...a) => execFileSync("git", ["-C", clone, "-c", "user.name=trial", "-c", "user.email=trial@example.invalid", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  execFileSync("git", ["clone", "-q", "--no-checkout", src, clone], { stdio: "pipe" });
  git("checkout", "-q", "--detach", rev);
  symlinkSync(realpathSync(join(ROOT, "node_modules")), join(clone, "node_modules"));
  const mark = (m, commit) => {
    const f = join(clone, T25_FILE);
    const text = readFileSync(f, "utf8").replace(/"GEN-MARK-\w+ /, '"');
    if (!text.includes(T25_ANCHOR)) throw new Error(`${T25_FILE} no longer holds ${T25_ANCHOR}`);
    writeFileSync(f, text.replace(T25_ANCHOR, `"GEN-MARK-${m} ${T25_ANCHOR.slice(1)}`));
    if (commit) git("commit", "-q", "-am", `trial: GEN-MARK-${m}`);
  };
  mark("one", true);
  // The agent dir's links into pi-config name the clone's for this check (put back at its end).
  const relink = (from, to) => {
    for (const d of [agent, join(agent, "extensions")])
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        let target;
        try {
          target = readlinkSync(p);
        } catch {
          continue;
        }
        if (!target.startsWith(`${from}/pi-config/`)) continue;
        unlinkSync(p);
        symlinkSync(to + target.slice(from.length), p);
      }
  };
  const rootReal = realpathSync(ROOT);
  relink(rootReal, clone);
  try {
    // The copies go on the checkout's filesystem (hardlinked node_modules, cloned files), never in the
    // scratch on tmpfs (~350 MB a copy there): in trialCodeRoot. This server's alone, so it collects
    // there (SOVA_CHAT_CODE_GC=on); removed at the end.
    const codeDir = trialCodeRoot(tag);
    rmSync(codeDir, { recursive: true, force: true });
    const codes = () => {
      try {
        return readdirSync(codeDir).join(", ");
      } catch {
        return "no code root";
      }
    };
    const runsFrom = (pid) => {
      try {
        return /\S*server\/chat-runtime\/main\.ts/.exec(cmdOf(pid))?.[0] ?? "";
      } catch {
        return "";
      }
    };
    const genOf = (pid) => {
      const m = runsFrom(pid);
      return m.startsWith(`${codeDir}/`) ? (/^([^/]+)\/server\/chat-runtime\/main\.ts$/.exec(m.slice(codeDir.length + 1))?.[1] ?? null) : null;
    };
    /** Markers the mock saw in the tools of requests made by `pid` (since mock log line `from`). */
    const marksBy = (pid, from = 0) => [...new Set(mockLog(mock.log).slice(from).filter((e) => e.scenario && e.pid === pid).flatMap((e) => e.marks ?? []))];
    const rollLines = () => {
      try {
        return readFileSync(join(scratch, `server-${n}.log`), "utf8").split("\n").filter((l) => l.includes("[chat-rollout]"));
      } catch {
        return [];
      }
    };
    const waitMoved = (path, oldPid, ms = 90000) => waitFor(() => chatPid(path) && chatPid(path) !== oldPid, ms);
    const grace = { SOVA_CHAT_CODE_GRACE_MIN: "0.05", [KNOBS.codeRoot]: codeDir, [KNOBS.codeGc]: "on" };
    await teardown();
    await boot({ root: clone, build: null, extra: grace });
    // The copy is made while the server already answers (chats wait, the HTTP server doesn't).
    let health = null;
    await waitFor(async () => (health = await c.api("/api/health").catch(() => null))?.chatHost?.code, 60000);
    R.check(health?.chatHost?.code === "copy", `t25: the server's chats run from a copy of its code (health chatHost ${JSON.stringify(health?.chatHost)?.slice(0, 160)})`);

    // (a), (f)
    const feed = c.socket("/ws/watch?feed=llm");
    await feed.opened;
    const A = await newChat();
    const m0 = mockLog(mock.log).length;
    prompt(A.s, "[long 16 #t25f] a reply");
    await A.s.until(delta(/part 6\//), 30000, "A streams");
    const exact = (m) => (m.local?.count ?? 0) - (m.local?.approximate ?? 0);
    const counts = feed.got.filter((m) => m.type === "llm_local").map(exact);
    await settled(A.s, 0, 60000);
    feed.close();
    const pidA = chatPid(A.path);
    const gen1 = record(A.path)?.build;
    R.check(gen1 && genOf(pidA) === gen1 && existsSync(join(codeDir, gen1, ".complete")), `t25(a): the chat runs from <code root>/<id> (${runsFrom(pidA) || "no main.ts"}; build ${gen1})`);
    // The copy's files as made (its directories stay writable, so the copy can go): checked again after
    // chats have run on it, at (c).
    const filesOf = (dir) => {
      const out = [];
      const walk = (d, rel) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          if (!rel && e.name === "node_modules") continue;
          if (e.isDirectory()) walk(join(d, e.name), `${rel}${e.name}/`);
          else out.push(`${rel}${e.name}`);
        }
      };
      try {
        walk(dir, "");
      } catch {}
      return new Set(out);
    };
    const gen1Files = filesOf(join(codeDir, gen1));
    R.check(marksBy(pidA, m0).join() === "GEN-MARK-one", `t25(a): its extensions are the copy's (markers ${marksBy(pidA, m0).join(", ") || "none"})`);
    R.check(counts.length && Math.max(...counts) === 1, `t25(f): its model call was counted once on the llm feed (exact counts ${counts.join(", ") || "none"})`);

    // (b)
    mark("two", false);
    const m1 = mockLog(mock.log).length;
    const switched = await post(`/api/mode?path=${encodeURIComponent(A.path)}`, { mode: "delegate" }).then(() => "ok", (e) => String(e.message ?? e));
    await turn(A, "say ok after the mode switch");
    R.check(chatPid(A.path) === pidA && marksBy(pidA, m1).join() === "GEN-MARK-one", `t25(b): a runtime rebuild (mode switch ${switched}) in the running chat keeps the old code (markers ${marksBy(pidA, m1).join(", ") || "none"})`);
    await post(`/api/mode?path=${encodeURIComponent(A.path)}`, { mode: "normal" }).catch(() => {});
    const B = await newChat();
    await turn(B, "say ok");
    const pidB = chatPid(B.path);
    R.check(record(B.path)?.build === gen1 && marksBy(pidB, m1).join() === "GEN-MARK-one", `t25(b): a chat started after the edit starts on the server's code, not the clone's (build ${record(B.path)?.build}, markers ${marksBy(pidB, m1).join(", ") || "none"})`);
    const C = await newChat();
    await turn(C, "say ok");
    const pidC = chatPid(C.path);
    B.s.close();
    C.s.close();

    const grown = [...filesOf(join(codeDir, gen1))].filter((p) => !gen1Files.has(p));
    R.check(gen1Files.size > 0 && grown.length === 0, `t25: no file appeared in the copy while chats ran on it (${gen1Files.size} files; new: ${grown.slice(0, 8).join(", ") || "none"}${grown.length > 8 ? ` +${grown.length - 8}` : ""})`);
    // (c), (g): A stays attached (it waits for its dwell), B and C are quiet and unattended.
    const r0 = rollLines().length;
    await restart();
    // A's page comes straight back, as a browser does: attached, it waits for its dwell.
    A.s.close();
    const A2 = await chat(c, A.path);
    await waitFor(() => record(B.path)?.build && record(B.path).build !== gen1, 120000);
    const gen2 = record(B.path)?.build;
    await waitMoved(C.path, pidC);
    // Both reloads' ends in the rollout log (a record moves a moment before its line).
    await waitFor(() => rollLines().slice(r0).filter((l) => / reloaded into /.test(l)).length >= 2, 30000);
    const lines = rollLines().slice(r0);
    R.note(`t25(c): rollout log: ${lines.map((l) => l.replace(/.*\[chat-rollout\] /, "")).join(" | ")}`);
    // One at a time: each "reloading" is followed by its own end before the next "reloading".
    let open = null;
    let overlap = false;
    for (const l of lines) {
      const m = /\] (\S+): (reloading|reloaded|could not start)/.exec(l);
      if (!m) continue;
      if (m[2] === "reloading") {
        if (open) overlap = true;
        open = m[1];
      } else if (open === m[1]) open = null;
    }
    const reloaded = lines.filter((l) => / reloaded into /.test(l)).length;
    // Each end has its start in the log (else "never overlapping" would hold for want of starts).
    const starts = lines.filter((l) => /: reloading/.test(l)).length;
    const ends = reloaded + lines.filter((l) => /could not start/.test(l)).length;
    R.check(gen2 && gen2 !== gen1 && reloaded >= 2 && starts === ends && !overlap, `t25(c): two quiet chats reloaded one after the other, never overlapping (${reloaded} reloads, ${starts} starts for ${ends} ends, onto ${gen2})`);
    const pidB2 = chatPid(B.path);
    const pidC2 = chatPid(C.path);
    const m2 = mockLog(mock.log).length;
    const B2 = await chat(c, B.path);
    const C2 = await chat(c, C.path);
    await turn({ path: B.path, s: B2 }, "say ok on new code");
    await turn({ path: C.path, s: C2 }, "say ok on new code");
    await sleep(1000);
    R.check(genOf(pidB2) === gen2 && genOf(pidC2) === gen2 && marksBy(pidB2, m2).join() === "GEN-MARK-two" && marksBy(pidC2, m2).join() === "GEN-MARK-two", `t25(c): each reloaded chat runs the new code (markers B ${marksBy(pidB2, m2).join(",") || "none"}, C ${marksBy(pidC2, m2).join(",") || "none"})`);
    R.check([...codeMsgs(B2), ...codeMsgs(C2)].every((m) => m.state !== "older"), "t25(c): neither shows the older-code badge");
    B2.close();
    C2.close();
    // (g): A, attached through the restart, is still on gen1; its worker starts on gen2.
    R.check(chatPid(A.path) === pidA && record(A.path)?.build === gen1, `t25(g): the attached chat is still on the older code (${record(A.path)?.build})`);
    const m3 = mockLog(mock.log).length;
    // A worker with a Sova extension named (through the agent dir's link, so the clone's pi-config): it
    // must load from the worker's own copy.
    const vd = join(agent, "extensions", "vision-delegate", "index.ts");
    prompt(A2, `[call agent_spawn ${JSON.stringify({ prompt: "[long 6 #t25g] worker", model: "trial/m1", name: "trial-t25g", extensions: [vd] })}]`);
    const w = await workerWith(A.path, "#t25g");
    const wpid = w && (await waitFor(() => chatPid(w.path), 30000), chatPid(w.path));
    await waitFor(() => mockLog(mock.log).slice(m3).some((e) => e.tag === "t25g"), 60000);
    R.check(wpid && genOf(wpid) === gen2, `t25(g): the worker runs on the current code (${runsFrom(wpid) || "no process"})`);
    R.check(wpid && marksBy(wpid, m3).join() === "GEN-MARK-two", `t25(g): the worker's extensions are mapped to that code (markers ${marksBy(wpid, m3).join(", ") || "none"})`);
    R.check((await workerDone(A2, "trial-t25g"))?.outcome === "success", "t25(g): the worker ran to its end");

    // (e): A reloads (Reload now) onto gen2; then no record names gen1, and the collection after the
    // rollout's batch removes it.
    A2.send({ type: "reload_code" });
    await waitMoved(A.path, pidA);
    await waitFor(() => !existsSync(join(codeDir, gen1)), 60000);
    R.check(!existsSync(join(codeDir, gen1)) && existsSync(join(codeDir, gen2)), `t25(e): the first generation was collected once no chat ran it (${codes()})`);
    A2.close();

    // (h): a chat reloaded in an earlier server life reloads again: B runs a replacement unit of the last
    // life; after new code and a restart its new replacement never takes the live one's unit or socket
    // (it once did: -r<n> restarted per life). The others move too, each at its quiet moment.
    // B goes first (the collision needed it): the idle worker is stopped and A and C are mid-reply across
    // the restart, so B is the only quiet chat when the new server's rollout starts.
    const oa = await chat(c, A.path);
    const wid = (await agentList({ path: A.path, s: oa })).find((a) => a.name === "trial-t25g")?.id;
    if (wid) await turn({ path: A.path, s: oa }, `[call agent_kill ${JSON.stringify({ id: wid })}]`);
    await waitFor(() => !w || !chatPid(w.path), 20000);
    const oc = await chat(c, C.path);
    // Held by the mock until B has moved: A and C stay mid-reply across the restart however long it takes
    // (they streamed 16 s for that before).
    await mock.hold("t25ha");
    await mock.hold("t25hc");
    prompt(oa, "[long 5 #t25ha] a long reply");
    prompt(oc, "[long 5 #t25hc] a long reply");
    await oa.until(delta(/part 3\//), 30000, "A streams");
    await oc.until(delta(/part 3\//), 30000, "C streams");
    mark("twob", true);
    const genB = git("rev-parse", "HEAD");
    const unitB = record(B.path)?.unit;
    const pidB3 = chatPid(B.path);
    const rh = rollLines().length;
    await restart();
    oa.close();
    oc.close();
    await waitMoved(B.path, pidB3);
    await waitFor(() => rollLines().slice(rh).some((l) => / reloaded into /.test(l)), 30000);
    await mock.hold("t25ha", false);
    await mock.hold("t25hc", false);
    const hl = rollLines().slice(rh).map((l) => l.replace(/.*\[chat-rollout\] /, ""));
    R.note(`t25(h): rollout log: ${hl.join(" | ")}`);
    const firstId = /^(\S+): reloading/.exec(hl.find((l) => /: reloading/.test(l)) ?? "")?.[1];
    R.check(firstId && firstId === record(B.path)?.chatId, `t25(h): B was the first chat the new server reloaded (${firstId})`);
    R.check(chatPid(B.path) && chatPid(B.path) !== pidB3 && record(B.path)?.build === genB && record(B.path)?.unit !== unitB && !hl.some((l) => /could not start/.test(l)), `t25(h): a chat reloaded in an earlier server life reloads again into a unit of its own (${unitB} → ${record(B.path)?.unit}, pid ${pidB3} → ${chatPid(B.path)})`);
    // A and C move once their replies end; (d) starts from every chat on genB.
    await waitFor(() => [A, C].every((x) => record(x.path)?.build === genB && chatPid(x.path)), 120000);

    // (d): new code that fails to boot. Its id is the clone's next one: committed, so the commit.
    mark("three", true);
    const gen3 = git("rev-parse", "HEAD");
    const pids = { A: chatPid(A.path), B: chatPid(B.path), C: chatPid(C.path) };
    const r1 = rollLines().length;
    await restart({ [KNOBS.failBoot]: gen3 });
    // The rollout's own verdicts, not a fixed 45 s: one chat's replacement fails (its ready wait gives up
    // after 30 s), and each other quiet chat's automatic reload is skipped ("no automatic reload"), which
    // also proves no other chat was tried. Each starts once the server took the chat back (up to 60 s).
    const ids3 = [A, B, C].map((x) => record(x.path)?.chatId).filter(Boolean);
    const verdicts3 = () => {
      const ls = rollLines().slice(r1);
      return ids3.filter((id) => ls.some((l) => l.includes(`${id}: could not start on new code`) || l.includes(`${id}: no automatic reload`))).length;
    };
    await waitFor(() => verdicts3() >= ids3.length, 180000);
    // An absence: no reload after the verdicts (the rollout halted for this server's life).
    await sleep(2000);
    // From this server's first line naming the failing code (a reload of the last life may still log its end).
    const all = rollLines().slice(r1).map((l) => l.replace(/.*\[chat-rollout\] /, ""));
    const dl = all.slice(Math.max(0, all.findIndex((l) => l.includes(gen3))));
    R.note(`t25(d): rollout log: ${dl.join(" | ")}`);
    const tried = dl.filter((l) => /: reloading/.test(l)).length;
    R.check(tried === 1 && !dl.some((l) => / reloaded into /.test(l)) && dl.some((l) => l.includes(`could not start on new code (${gen3})`)), `t25(d): the first replacement failed, the rollout halted, no other chat was tried (${tried} tried)`);
    R.check(chatPid(A.path) === pids.A && chatPid(B.path) === pids.B && chatPid(C.path) === pids.C, `t25(d): every chat keeps its process (${JSON.stringify(pids)} → A ${chatPid(A.path)}, B ${chatPid(B.path)}, C ${chatPid(C.path)})`);
    const panes = await Promise.all([A, B, C].map((x) => chat(c, x.path)));
    await sleep(2000);
    const states = panes.map((p) => codeMsgs(p).at(-1)?.state);
    // The chat the rollout tried first (any chat with a process, a worker too) shows "failed"; the rest "older".
    const failedId = /^(\S+): could not start/.exec(dl.find((l) => /could not start/.test(l)) ?? "")?.[1];
    const want = [A, B, C].map((x) => (record(x.path)?.chatId === failedId ? "failed" : "older"));
    R.check(states.join() === want.join(), `t25(d): the chat that failed shows "failed", the others "older" (${states.join(", ")}; failed chat ${failedId})`);
    for (const p of panes) p.close();
    R.check(existsSync(join(codeDir, genB)), `t25(e): the generation the chats run is kept while the new code fails (${codes()})`);
    await teardown();
  } finally {
    relink(clone, rootReal);
    rmSync(trialCodeRoot(tag), { recursive: true, force: true });
  }
  // Torn down above (before the links went back); a server again only for a check after this one.
  if (anotherCheck) await boot();
}

// T27 (stage5-design.md Part B/C, B1): a broken deploy. The server runs from a scratch git clone (each
// empty commit a new code id) on a code root of its own.
//   (1) no last good copy yet and the current code fails to start: a new chat's open is refused with
//       the reason;
//   (2) a chat ran on code A (A is last good); code B fails to start: a new chat opens on A and shows
//       the failure banner, and the chat already on A keeps its process;
//   (3) a reload whose open fails relaunches the chat on its previous code. It needs a knob that fails
//       an open (asked of core); without it this part is noted, not run.
async function t27() {
  const src = existsSync(join(ROOT, ".trial-repo")) ? readFileSync(join(ROOT, ".trial-repo"), "utf8").trim() : ROOT;
  const rev = existsSync(join(ROOT, ".trial-rev")) ? readFileSync(join(ROOT, ".trial-rev"), "utf8").trim() : execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const clone = join(scratch, "t27-clone");
  const codeDir = trialCodeRoot(`t27-${tag}`);
  rmSync(clone, { recursive: true, force: true });
  rmSync(codeDir, { recursive: true, force: true });
  const git = (...a) => execFileSync("git", ["-C", clone, "-c", "user.name=trial", "-c", "user.email=trial@example.invalid", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  execFileSync("git", ["clone", "-q", "--no-checkout", src, clone], { stdio: "pipe" });
  git("checkout", "-q", "--detach", rev);
  symlinkSync(realpathSync(join(ROOT, "node_modules")), join(clone, "node_modules"));
  const next = (m) => (git("commit", "-q", "--allow-empty", "-m", `trial: ${m}`), git("rev-parse", "HEAD"));
  const code = { [KNOBS.codeRoot]: codeDir, [KNOBS.codeGc]: "on" };
  const codeFrames = (s) => s.got.filter((m) => m.type === "code").map((m) => m.state);
  try {
    // (1)
    const genA = next("A");
    await teardown();
    await boot({ root: clone, build: null, extra: { ...code, [KNOBS.failBoot]: genA } });
    const refused = await newChat().then(
      (x) => (x.s.close(), null),
      (e) => String(e.message ?? e),
    );
    R.check(refused && /didn.t start|did not start|could not start/i.test(refused), `t27(1): with no last good copy, a chat on code that fails to start is refused with the reason (${refused?.slice(0, 200) ?? "it opened"})`);
    // (2)
    await teardown();
    await boot({ root: clone, build: null, extra: code });
    const X = await newChat();
    await turn(X, "say ok");
    const pidX = chatPid(X.path);
    R.check(record(X.path)?.build === genA, `t27(2): a chat runs on code A (${record(X.path)?.build})`);
    X.s.close();
    const genB = next("B");
    await restart({ [KNOBS.failBoot]: genB });
    const Y = await newChat();
    await turn(Y, "say ok on a broken deploy");
    await sleep(2000);
    R.check(record(Y.path)?.build === genA && chatPid(Y.path), `t27(2): a new chat opens on the last good code A while B fails (${record(Y.path)?.build})`);
    R.check(codeFrames(Y.s).includes("failed"), `t27(2): it shows the failure banner (code frames ${JSON.stringify(codeFrames(Y.s))})`);
    R.check(chatPid(X.path) === pidX, `t27(2): the chat already on A keeps its process (${pidX} → ${chatPid(X.path)})`);
    Y.s.close();
    // (3) A reload whose open fails: new code C boots but refuses every open (SOVA_CHAT_TEST_FAIL_OPEN). Reload
    // now on the quiet chat X (on A), its pane attached, moves it toward C; C's open fails, and X starts again on the code it ran
    // before, A, with the failure shown; no death, and it answers.
    const genC = next("C");
    const logFile = join(scratch, `server-${n}.log`);
    const logFrom = existsSync(logFile) ? readFileSync(logFile, "utf8").length : 0;
    const xid = entries(X.path)[0]?.id ?? "";
    await restart({ [KNOBS.failBoot]: "", [KNOBS.failOpen]: genC });
    const X3 = await chat(c, X.path, 60000);
    const pidX3 = chatPid(X.path);
    // With a pane attached the automatic path waits the dwell (5 min): Reload now takes the same
    // failed-open → restart-on-old-code path at once (core-2).
    X3.send({ type: "reload_code" });
    const tried = () => {
      const log = existsSync(logFile) ? readFileSync(logFile, "utf8").slice(logFrom) : "";
      return log.split("\n").filter((l) => xid && l.includes(xid) && /chat-rollout|reload/i.test(l));
    };
    await waitFor(() => codeFrames(X3).includes("failed") || tried().some((l) => /could not|fail|previous|last good/i.test(l)), 90000);
    await sleep(3000);
    R.note(`t27(3): X's rollout lines: ${tried().map((l) => l.slice(0, 200)).join(" | ") || "none"}`);
    R.check(tried().length > 0 || codeFrames(X3).length > 0, `t27(3): Reload now tried to move the quiet chat to C (code frames ${JSON.stringify(codeFrames(X3))})`);
    const X4 = await chat(c, X.path, 60000).catch(() => null);
    const Xo = { path: X.path, s: X4 ?? X3 };
    await turn(Xo, "say ok after a failed open");
    const recX = record(X.path);
    R.check(recX?.build === genA && chatPid(X.path), `t27(3): after C's open failed, X runs on the code it ran before, A (build ${recX?.build}, pid ${pidX} → ${pidX3} → ${chatPid(X.path) || "none"})`);
    R.check([...codeFrames(X3), ...(X4 ? codeFrames(X4) : [])].includes("failed"), `t27(3): X's pane shows the failure (code frames ${JSON.stringify([...codeFrames(X3), ...(X4 ? codeFrames(X4) : [])])})`);
    R.check(deaths(X.path).length === 0, `t27(3): no death recorded for X (${deaths(X.path).length})`);
    X3.close();
    X4?.close?.();
  } finally {
    await teardown();
    rmSync(codeDir, { recursive: true, force: true });
  }
  await boot();
}

// Trestart (Part C, C1): a restart with no busy gate. A scratch project whose slot 0 adopts the trial's
// own stand-in unit (never sova-runtime.service); while a chat is mid-reply and another's worker runs,
// the operator's confirmed Apply on slot 0 is not refused as busy, schedules the unit's restart in a few
// seconds, and the server restarts then: both chats and the worker keep their processes, the reply ends
// once, the worker's completion arrives once, nothing is resumed and no restart-gate log is written.
async function trestart() {
  if (mode !== "unit") return R.note("trestart: not run: Apply restarts the adopted unit, so it needs --mode unit");
  const root = join(scratch, "trestart-proj");
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, ".sova"), { recursive: true });
  const port = Number(new URL(base).port);
  // The contract wants a <name>.service everywhere; on darwin Sova strips it for the launchd label.
  const adopted = srv.unit.endsWith(".service") ? srv.unit : `${srv.unit}.service`;
  const def = {
    version: 1,
    slots: { cap: 2 },
    services: { server: { cmd: ["node", "-e", "setInterval(()=>{},1e9)"], ports: { http: { base: (await freePort()) + 10, stride: 10 } }, ready: { http: "http", path: "/api/health" }, adopt: { unit: adopted, ports: { http: port } } } },
  };
  writeFileSync(join(root, ".sova", "project.json"), JSON.stringify(def));
  const git = (...a) => execFileSync("git", ["-C", root, "-c", "user.name=trial", "-c", "user.email=trial@example.invalid", ...a], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "trestart fixture");
  const verb = (v, body) => fetch(`${base}/api/project-services/${v}`, { method: "POST", headers: { "x-sova-token": tokenOf(agent), "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const sanitized = srv.unit.replace(/\.service$/, "").replace(/[^A-Za-z0-9_.-]/g, "_");
  try {
    const cr = await verb("create", { project: root });
    if (!R.check(cr?.ok !== false, `trestart: create records the scratch project's slot 0, adopting ${adopted} (${cr?.error?.message ?? cr?.state ?? "ok"})`)) return;
    const main = cr.instance;
    // Busy: a chat mid-reply, another chat with a working worker.
    const A = await newChat();
    prompt(A.s, "[long 60 #trs] a long reply");
    await A.s.until(delta(/part 3\//), 30000, "A streams");
    const P = await newChat();
    prompt(P.s, "[spawn 1 60 #trsw] start a worker");
    await P.s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
    const w = await workerWith(P.path, "#trsw");
    if (!R.check(w, "trestart: the worker is recorded")) return;
    await waitFor(() => mockLog(mock.log).some((e) => e.tag === "trsw"), 60000);
    const pa = chatPid(A.path);
    const pp = chatPid(P.path);
    const pw = chatPid(w.path);
    const before = srv.pid();
    const started0 = (await c.api("/api/health"))?.startedAt;
    A.s.close();
    P.s.close();
    const t0 = Date.now();
    const ap = await verb("apply", { instance: main, confirm: true });
    const step = ap?.steps?.find((x) => x.id === "restart:server");
    R.check(ap?.ok === true && ap?.error?.code !== "busy", `trestart: with a reply and a worker running, the confirmed Apply is not refused as busy (${ap?.error ? `${ap.error.code}: ${ap.error.message}` : "ok"})`);
    R.check(step && /restart scheduled/.test(step.detail ?? "") && !/busy/.test(step.detail ?? ""), `trestart: it schedules the unit's restart, no busy condition (${step?.detail ?? JSON.stringify(ap)?.slice(0, 200)})`);
    const moved = await waitFor(() => {
      const p = srv.pid();
      return p && p !== before;
    }, 60000);
    const took = Math.round((Date.now() - t0) / 1000);
    R.check(moved, `trestart: the server restarted while busy, ${took} s after Apply (pid ${before} → ${srv.pid() || "none"})`);
    await healthy(base);
    const started1 = (await c.api("/api/health"))?.startedAt;
    R.check(started0 && started1 && started1 !== started0, `trestart: /api/health's startedAt moved (${started0} → ${started1})`);
    R.note(`trestart: restart ${took} s after Apply`);
    R.check(alive(pa) && chatPid(A.path) === pa, `trestart: the chat mid-reply kept its process (${pa} → ${chatPid(A.path) || "none"})`);
    R.check(alive(pp) && chatPid(P.path) === pp, `trestart: the worker's parent kept its process (${pp} → ${chatPid(P.path) || "none"})`);
    R.check(alive(pw) && chatPid(w.path) === pw, `trestart: the worker kept its process (${pw} → ${chatPid(w.path) || "none"})`);
    const a2 = await chat(c, A.path);
    await settled(a2, 0);
    await sleep(1500);
    const msgs = turnAssistants(A.path, "#trs]");
    R.check(msgs.length === 1 && msgs[0].stopReason !== "aborted" && msgs[0].stopReason !== "error" && /REPLY-DONE/.test(textOfMsg(msgs[0])), `trestart: the reply ran to its end once (${msgs.map((m) => m.stopReason).join(", ") || "none"})`);
    R.check(mockLog(mock.log).filter((e) => e.tag === "trs" && e.scenario).length === 1, "trestart: the model was asked for the reply once");
    const p2 = await chat(c, P.path);
    const done = await workerDone(p2, "trial-trsw");
    R.check(done?.outcome === "success", `trestart: the worker finished on its own (${done?.outcome}${done?.error ? `: ${done.error}` : ""})`);
    await sleep(5000);
    R.check(completions(P.path, w.path) === 1, `trestart: the worker's completion reached the parent once (${completions(P.path, w.path)})`);
    noResume(A.path, "trestart (reply)");
    noResume(P.path, "trestart (parent)");
    R.check(deaths(A.path).length + deaths(P.path).length + deaths(w.path).length === 0, "trestart: no death recorded");
    const gateLog = join(sova, "project-services", "logs", "restart-gate.log");
    R.check(!existsSync(gateLog) && !existsSync(join(ROOT, "scripts", "sova-restart-gate.mjs")), `trestart: no restart gate: no gate script, no gate log (${gateLog})`);
    a2.close();
    p2.close();
  } finally {
    // The scheduled restart's own transient units (sova-restart-<state hash>-<our unit>-*), never another's.
    if (!darwin)
      try {
        const units = execFileSync("systemctl", ["--user", "list-units", "--all", "--plain", "--no-legend", "sova-restart-*"], { encoding: "utf8" })
          .split("\n")
          .map((l) => l.trim().split(/\s+/)[0])
          .filter((u) => u && u.includes(`-${sanitized}-`));
        for (const u of units)
          try {
            sc("stop", u);
          } catch {}
      } catch {}
    rmSync(root, { recursive: true, force: true });
  }
}

// Tdefault (Part B/C, B4 and B1): chats in processes of their own by default, with no in-server path:
// no switch set, and then the old switch-off value set (now ignored), the server reports a chat driver, an
// ordinary chat and its worker each run in a process of their own, and neither is the server's child.
async function tdefault() {
  for (const [label, extra] of [["no switch", {}], ["SOVA_CHAT_HOST=off", { [KNOBS.switch]: "off" }]]) {
    await teardown();
    await boot({ extra: { [KNOBS.driver]: "detached", ...extra } });
    const h = await c.api("/api/health").catch(() => null);
    R.check(h?.chatHost?.driver === "detached" && h?.chatHost?.bun !== false && !("mode" in (h?.chatHost ?? {})), `tdefault (${label}): health reports the chat driver, no in/out mode (${JSON.stringify(h?.chatHost)?.slice(0, 120)})`);
    const { path, s } = await newChat();
    prompt(s, "[spawn 1 6 #tdw] start a worker");
    const w = await workerWith(path, "#tdw");
    await waitFor(() => w && chatPid(w.path), 30000);
    const pp = chatPid(path);
    const wp = w && chatPid(w.path);
    const server = srv.pid();
    // The detached driver starts each chat with setsid: its parent is the server until that exits, but it
    // has a session and process group of its own, so a stop of the server's group never reaches it.
    // (Under systemd a chat is a unit, never in the server's tree: t1/t17 check that.)
    const apart = (pid) => {
      const me = info(pid);
      const sv = info(server);
      return me && sv && pid !== server && me.pgid !== sv.pgid && (darwin || me.sid !== sv.sid);
    };
    const fmt = (pid) => `${pid || "none"} pgid ${info(pid)?.pgid} sess ${info(pid)?.sid}; server ${server} pgid ${info(server)?.pgid} sess ${info(server)?.sid}`;
    R.check(pp && apart(pp), `tdefault (${label}): the chat runs in a process of its own, a session and process group apart from the server (${fmt(pp)})`);
    R.check(wp && wp !== pp && apart(wp), `tdefault (${label}): its worker too (${fmt(wp)})`);
    await workerDone(s, "trial-tdw");
    s.close();
  }
  await nextServer();
}

// Tmcp: a new chat's MCP list, which it asks the server for while it opens (server/harness/pi/mcp.ts session_start),
// is answered during the open (server/chat-host.ts openOn): an unanswered ask held the open for its 10 s and left the
// chat with no servers until its first message.
async function tmcp() {
  const stub = join(ROOT, "server", "harness", "pi", "testing", "mcp-stub.fixture.mjs");
  const log = join(scratch, "tmcp-stub.log");
  // Add and Check, as the operator's page does (it approves what it adds): the page's cookie, no token header.
  const res = await fetch(`${base}/api/mcp/servers`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: pageCookie(agent, tokenOf(agent)) },
    body: JSON.stringify({ way: "command", name: "stub", command: `node ${stub} --name stub --log ${log} --tools echo` }),
  });
  const row = await res.json().catch(() => null);
  if (!R.check(res.ok && row?.state === "connected", `tmcp: the stub server is added, approved and checked (${res.status} ${row?.state ?? JSON.stringify(row)?.slice(0, 200)})`)) return;
  try {
    const { path } = await c.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: proj }) });
    const t0 = Date.now();
    const s = await chat(c, path, 40000);
    const openMs = Date.now() - t0;
    // How long it took is only noted: a busy machine's chat start can pass any fixed bound. Whether the
    // open waited on the list is the log check below (an unanswered ask writes that line).
    R.note(`tmcp: the new chat opened in ${(openMs / 1000).toFixed(1)} s`);
    const said = procLogOf(path, { unit: record(path)?.unit, pid: chatPid(path) });
    R.check(!/ask mcp\.list unanswered/.test(said), `tmcp: its log has no unanswered MCP list ask`, said.split("\n").filter((l) => /unanswered/.test(l)).join("; ").slice(0, 300));
    const tools = await c.api(`/api/sessions/tools?path=${encodeURIComponent(path)}`);
    const names = tools?.state === "ok" ? tools.tools.map((t) => t.name) : [];
    R.check(names.includes("mcp__stub__echo"), `tmcp: before its first message it declares the stub's tool (${names.filter((n) => n.startsWith("mcp__")).join(", ") || tools?.state + " " + (tools?.reason ?? "none")})`);
    s.close();
  } finally {
    await fetch(`${base}/api/mcp/rows/${row.id}`, { method: "DELETE", headers: { cookie: pageCookie(agent, tokenOf(agent)) } }).catch(() => {});
  }
}

// Tserverless (Part B 5e(a)): chats with no server. Idle-stop shortened (SOVA_CHAT_IDLE_MIN=0.05). The
// server stops for good, chats left running (systemctl stop of its unit, or a launchd bootout on darwin);
// a quiet chat with no controller then exits by itself after the idle time, a chat mid-reply keeps
// running until its reply ends, and the next server reads each end as orderly: no death, no resume, and
// the chat reopens on attach.
async function tserverless() {
  await teardown();
  await boot({ idleMs: 3000 });
  const Q = await newChat();
  await turn(Q, "say ok");
  const L = await newChat();
  prompt(L.s, "[long 60 #tsl] a long reply");
  await L.s.until(delta(/part 3\//), 30000, "L streams");
  const pq = chatPid(Q.path);
  const pl = chatPid(L.path);
  Q.s.close();
  L.s.close();
  await srv.down();
  R.note(`tserverless: the server stopped; quiet chat ${pq}, chat mid-reply ${pl}`);
  await sleep(8000);
  R.check(alive(pl), `tserverless: a chat mid-reply keeps running with no server (${pl})`);
  const quietGone = await waitFor(() => !alive(pq), 60000);
  R.check(quietGone, `tserverless: a quiet chat with no server exited by itself after the idle time (${pq})`);
  const longGone = await waitFor(() => !alive(pl), 90000);
  R.check(longGone && mockLog(mock.log).some((e) => e.event === "done" && e.tag === "tsl"), `tserverless: the chat mid-reply finished its reply, then exited (${pl}: ${alive(pl) ? "still running" : "gone"})`);
  srv.up();
  await healthy(base);
  await sleep(3000);
  R.check(deaths(Q.path).length === 0 && deaths(L.path).length === 0, `tserverless: the next server reads both ends as orderly, not deaths (${deaths(Q.path).length + deaths(L.path).length} deaths)`);
  R.check(resumeDecisions(Q.path).length === 0 && resumeDecisions(L.path).length === 0 && userEntriesWith(L.path, RESUME_TEXT) + userEntriesWith(L.path, CRASH_RESUME_TEXT) === 0, "tserverless: nothing is resumed");
  const q2 = await chat(c, Q.path, 60000);
  await turn({ path: Q.path, s: q2 }, "say ok again");
  R.check(chatPid(Q.path) && chatPid(Q.path) !== pq, `tserverless: the quiet chat reopens on attach in a new process (${pq} → ${chatPid(Q.path)})`);
  q2.close();
  await nextServer();
}

// Tstopchats (Part B 5e(b)): scripts/stop-chats.ts. A quiet chat, one mid-reply and a parent with a working
// worker are left running and the server stops for good; `bun scripts/stop-chats.ts --agent-dir <trial's>`
// stops every chat process the state root records (never by name), each as an operator stop: none is left,
// a second run finds none, and the next server reads no death. Its only cover is this check.
async function tstopchats() {
  await teardown();
  await boot();
  const Q = await newChat();
  await turn(Q, "say ok");
  const L = await newChat();
  prompt(L.s, "[long 80 #tsc] a long reply");
  await L.s.until(delta(/part 3\//), 30000, "L streams");
  const P = await newChat();
  prompt(P.s, "[spawn 1 80 #tscw] start a worker");
  await P.s.until((m) => m.type === "workers" && m.working >= 1, 60000, "a working worker");
  const w = await workerWith(P.path, "#tscw");
  await waitFor(() => w && chatPid(w.path), 30000);
  const pids = { quiet: chatPid(Q.path), "mid-reply": chatPid(L.path), parent: chatPid(P.path), worker: w ? chatPid(w.path) : 0 };
  for (const o of [Q, L, P]) o.s.close();
  await srv.down();
  await sleep(2000);
  R.check(Object.values(pids).every((p) => p && alive(p)), `tstopchats: with the server stopped, the chats and the worker still run (${JSON.stringify(pids)})`);
  const bun = process.env.SOVA_BUN || (() => {
    try {
      return execFileSync("mise", ["which", "bun"], { cwd: ROOT, encoding: "utf8" }).trim();
    } catch {
      return "bun";
    }
  })();
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SOVA_") && k !== "PI_CODING_AGENT_DIR")), ...(driver === "systemd" ? { [KNOBS.slice]: slice } : {}) };
  const stop = () => {
    try {
      return { code: 0, out: execFileSync(bun, [join(ROOT, "scripts", "stop-chats.ts"), "--agent-dir", agent], { cwd: ROOT, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120000 }) };
    } catch (e) {
      return { code: e.status ?? -1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  };
  // What the mid-reply chat's file held just before the stop: the reopened history holds at least that.
  const lHeld = entries(L.path).filter((e) => e.type === "message").length;
  // Its unit, for its journal under systemd: stop-chats removes the record.
  const lUnit = record(L.path)?.unit;
  // The model's requests from here on (one mock log serves every check of the run).
  const mockAt = mockLog(mock.log).length;
  const first = stop();
  R.note(`tstopchats: stop-chats said: ${first.out.trim().split("\n").slice(-6).join(" | ").slice(0, 400)}`);
  R.check(first.code === 0 && /\d+ chat process(es)? stopped/.test(first.out), `tstopchats: stop-chats ran and stopped chat processes (exit ${first.code})`);
  const gone = await waitFor(() => Object.values(pids).every((p) => !p || !alive(p)), 30000);
  R.check(gone, `tstopchats: every chat process is stopped, the worker's too (${Object.entries(pids).filter(([, p]) => p && alive(p)).map(([k, p]) => `${k} ${p}`).join(", ") || "none left"})`);
  const left = strays(agent, { mock: false });
  R.check(left.length === 0, `tstopchats: no process of the trial's state root is left (${left.map((p) => `${p.pid} ${p.cmd.slice(0, 60)}`).join("; ") || "none"})`);
  const recs = allRecords().filter((r) => alive(r.pid));
  R.check(recs.length === 0, `tstopchats: no record names a running chat (${recs.map((r) => r.unit).join(", ") || "none"})`);
  const again = stop();
  R.check(again.code === 0 && /no chat process was recorded as running/.test(again.out), `tstopchats: a second run finds nothing to stop (${again.out.trim().slice(0, 120)})`);
  srv.up();
  await healthy(base);
  await sleep(3000);
  const ds = [Q.path, L.path, P.path, ...(w ? [w.path] : [])].flatMap((p) => deaths(p));
  R.check(ds.length === 0, `tstopchats: the next server reads each stop as orderly, no death (${ds.length})`);
  // The chat stopped mid-reply (the architect, from §app.chat-processes/crash, /supervision, /idle-stop and
  // §app.overseer/auto-resume): an operator stop, announced, never a death, never resumed; it reopens on
  // demand with its history. Its cut reply's partial text is whatever was written: no finish asserted.
  const lLog = procLogOf(L.path, { unit: lUnit, pid: pids["mid-reply"] });
  if (!R.check(/exit operator/.test(lLog), `tstopchats (mid-reply): its process announced an operator exit ('exit operator' in its log; last lines: ${lLog.trim().split("\n").slice(-3).join(" | ").slice(0, 200)})`))
    R.note("tstopchats (mid-reply): no announced exit: a stop-chats stop that ends unannounced (killed past its grace) is a defect for the architect");
  R.check(deaths(L.path).length === 0, `tstopchats (mid-reply): no entry for it in chats/deaths.jsonl (${deaths(L.path).length})`);
  R.check(userEntriesWith(L.path, CRASH_RESUME_TEXT) === 0 && userEntriesWith(L.path, RESUME_TEXT) === 0, "tstopchats (mid-reply): no crash-resume or resume text in its session file");
  R.check(!mockLog(mock.log).slice(mockAt).some((e) => e.tag === "resume" || /stopped unexpectedly and cut off your last turn/.test(e.userText ?? "")), "tstopchats (mid-reply): no crash-resume text reached the model");
  const resumed = resumeDecisions(L.path).filter((a) => a.outcome === "ok" || /resumed/.test(JSON.stringify(a)));
  R.check(resumed.length === 0, `tstopchats (mid-reply): no auto_resume resumed it (${fmtDecisions(resumeDecisions(L.path))})`);
  const l2 = await chat(c, L.path, 60000);
  await sleep(1500);
  const unexpected = l2.got.filter((m) => /stopped unexpectedly/i.test(JSON.stringify(m)));
  R.check(unexpected.length === 0, `tstopchats (mid-reply): its pane shows no 'stopped unexpectedly' (${unexpected.map((m) => JSON.stringify(m).slice(0, 120)).join(" | ") || "none"})`);
  await turn({ path: L.path, s: l2 }, "say ok after stop-chats");
  const lpid = chatPid(L.path);
  const msgs = entries(L.path).filter((e) => e.type === "message");
  R.check(lpid && lpid !== pids["mid-reply"] && msgs.length >= lHeld && userEntriesWith(L.path, "[long 80 #tsc]") === 1, `tstopchats (mid-reply): it reopens on demand in a new process with its history (${pids["mid-reply"]} → ${lpid || "none"}; ${lHeld} messages before the stop, ${msgs.length} now; the original prompt there ${userEntriesWith(L.path, "[long 80 #tsc]")}×)`);
  l2.close();
  await sleep(3000);
  R.check(deaths(L.path).length === 0 && resumeDecisions(L.path).filter((a) => a.outcome === "ok").length === 0 && userEntriesWith(L.path, CRASH_RESUME_TEXT) === 0, "tstopchats (mid-reply): still no death or resume after it reopened");
  const q2 = await chat(c, Q.path, 60000);
  await turn({ path: Q.path, s: q2 }, "say ok after stop-chats");
  R.check(chatPid(Q.path) && chatPid(Q.path) !== pids.quiet, `tstopchats: the quiet chat reopens on attach in a new process (${pids.quiet} → ${chatPid(Q.path)})`);
  q2.close();
  await nextServer();
}

// hermetic: hermeticity. The server runs with HOME set to a tripwire home: its ~/.pi/agent, ~/.claude,
// ~/.claude.json and ~/.codex hold decoy files, and its ~/.local/bin/claude (also last on PATH) is a
// decoy claude that logs each call. Through ordinary chats, a pi worker, a claude-code worker, /btw, a
// parent on claude-code-cli, look_at_image, the Claude Code bridge's debug log, a server restart and
// every page's data, nothing is read or written there (inotify; a bare stat makes no event) and the
// decoy claude never runs; the fake claude did (each path that needs a claude reached the trial's own).
// One exception, by decision (coordinator, stage 5): the Overseer's redactor (overseer-redact.ts
// secretSources) reads the user's own credential files to mask their values; those four files, read
// only, during GET /api/overseer, are allowed and each is noted.
const T25_GETS = [
  "/api/auth/status", "/api/claude/accounts", "/api/extensions", "/api/explanations", "/api/insights/agents", "/api/insights/usage",
  "/api/mode", "/api/models", "/api/monitor", "/api/overseer", "/api/overseer/attention", "/api/profiles", "/api/projects", "/api/provider-limits/waiting", "/api/schedules",
  "/api/sessions", "/api/settings", "/api/settings/align", "/api/settings/claude-status", "/api/settings/decisions", "/api/settings/delegate", "/api/settings/delegate/options", "/api/settings/memory",
  "/api/settings/models", "/api/settings/overseer", "/api/settings/provider-limits", "/api/settings/session-titles", "/api/settings/spec", "/api/settings/subagents", "/api/settings/summarizer",
  "/api/settings/team", "/api/settings/team/options", "/api/targets", "/api/themes", "/api/usage/costs", "/api/usage/prices", "/api/usage/today", "/api/voice",
];
const REDACTOR_HOME = new Set(["~/.pi/agent/auth.json", "~/.pi/agent/models.json", "~/.claude/.credentials.json", "~/.claude.json"]);
const REDACTOR_STEP = "GET /api/overseer";
async function hermetic() {
  const home = join(scratch, "tripwire-home");
  const decoys = [".pi/agent", ".claude", ".codex", ".local/bin"];
  for (const d of decoys) mkdirSync(join(home, d), { recursive: true });
  const decoy = (rel, text) => writeFileSync(join(home, rel), text);
  for (const f of ["settings.json", "models.json", "auth.json", "topic-outline.json", "vision-delegate.json", "usage-status.json", "team-defaults.json", "subagent-profiles.json"]) decoy(join(".pi/agent", f), JSON.stringify({ tripwire: true }));
  mkdirSync(join(home, ".pi/agent/extensions"), { recursive: true });
  mkdirSync(join(home, ".pi/agent/cache"), { recursive: true });
  decoy(".claude/.credentials.json", JSON.stringify({ claudeAiOauth: { accessToken: "tripwire", refreshToken: "tripwire", expiresAt: Date.now() + 3600_000 } }));
  decoy(".claude.json", JSON.stringify({ tripwire: true }));
  decoy(".codex/auth.json", JSON.stringify({ tripwire: true }));
  const decoyCalls = join(scratch, "decoy-claude-calls.log");
  writeFileSync(join(home, ".local/bin/claude"), `#!/bin/sh\necho "$$ $*" >> ${decoyCalls}\nexit 1\n`, { mode: 0o755 });
  // The watch: every open, read or write of a decoy (a directory listing is an open too), stamped
  // with the step running when it arrived (inotify gives no pid).
  const { spawn } = await import("node:child_process");
  const watched = [...decoys.map((d) => join(home, d)), join(home, ".claude.json")];
  // darwin has no inotify (fs_usage needs root): there a listing of the tripwire home (names, sizes,
  // mtimes) before and after the run shows writes; reads go unseen, and the result says so.
  const listing = () => {
    const out = new Map();
    const walk = (p) => {
      let st;
      try {
        st = statSync(p);
      } catch {
        return;
      }
      out.set(p.replace(`${home}/`, "~/"), `${st.size} ${st.mtimeMs}`);
      if (st.isDirectory()) for (const n of readdirSync(p)) walk(join(p, n));
    };
    for (const w of watched) walk(w);
    return out;
  };
  const before = darwin ? listing() : null;
  const ino = darwin ? null : spawn("inotifywait", ["-m", "-r", "-e", "open,access,modify,close_write,create,delete,moved_to,moved_from,attrib", "--format", "%w%f|%e", ...watched], { stdio: ["ignore", "pipe", "pipe"] });
  let step = "setup";
  const hits = [];
  ino?.stdout.on("data", (d) => {
    for (const l of String(d).split("\n").filter(Boolean)) {
      const [file, ev] = l.split("|");
      hits.push({ file: file.replace(`${home}/`, "~/"), ev, step });
    }
  });
  const ready = darwin || (await new Promise((ok) => {
    let err = "";
    ino.stderr.on("data", (d) => ((err += String(d)), /Watches established/.test(err) && ok(true)));
    ino.once("exit", () => ok(false));
    setTimeout(() => ok(false), 10000);
  }));
  if (!R.check(ready, darwin ? "hermetic: the tripwire home's listing is taken (darwin: no inotify)" : "hermetic: the inotify watch on the tripwire home is up")) return;
  // Mise's shims find their tools through HOME: name the installs directly.
  const bins = [process.execPath, (() => {
    try {
      return execFileSync("mise", ["which", "bun"], { encoding: "utf8" }).trim();
    } catch {
      return "";
    }
  })()].filter(Boolean).map((b) => b.replace(/\/[^/]+$/, ""));
  const fakeCalls = () => {
    try {
      return readFileSync(join(scratch, "fake-claude-calls.log"), "utf8").split("\n").filter(Boolean).length;
    } catch {
      return 0;
    }
  };
  const fake0 = fakeCalls();
  await teardown();
  // PI_CLAUDE_CODE_DEBUG: the Claude Code bridge writes its debug log (to the agent dir, never ~/.pi/agent).
  const env = { HOME: home, PATH: `${claudeBin}:${bins.join(":")}:${process.env.PATH}:${join(home, ".local/bin")}`, PI_CLAUDE_CODE_DEBUG: "1" };
  // A 1x1 png for look_at_image (the mock model sees no images; the tool reads the usage cache first).
  writeFileSync(join(proj, "t25.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  try {
    step = "boot";
    await boot({ extra: env });
    step = "a chat's turn";
    const { path, s } = await newChat();
    const o = { path, s };
    await turn(o, "say ok");
    step = "a pi worker";
    prompt(s, "[spawn 1 10 #t25w] start a worker");
    R.check((await workerDone(s, "trial-t25w"))?.outcome === "success", "hermetic: a pi worker ran to its end");
    step = "a claude-code worker";
    prompt(s, "[spawn-claude 2000 #t25c] start a claude worker");
    R.check((await workerDone(s, "trial-claude"))?.outcome === "success", "hermetic: a claude-code worker ran to its end");
    step = "/btw";
    prompt(s, "/btw [btw #t25b] a side question");
    R.check(await waitFor(() => entries(path).some((e) => e.customType === "btw-note" && JSON.stringify(e).includes("BTW-ANSWER t25b")), 60000), "hermetic: /btw answered");
    step = "a parent on claude-code-cli";
    const cc = await newChat("claude-code-cli/claude-sonnet-5-5");
    await turn(cc, "say ok", 90000);
    step = "look_at_image";
    await turn(o, `[call look_at_image ${JSON.stringify({ path: "t25.png", question: "what colour" })}]`);
    s.close();
    cc.s.close();
    step = "restart";
    await restart();
    const s2 = await chat(c, path);
    await turn({ path, s: s2 }, "say ok again");
    s2.close();
    // Every page's data, as the browser asks for it (no mesh, peer, outreach or editor routes: those reach out).
    const answers = [];
    for (const r of T25_GETS) {
      step = `GET ${r}`;
      answers.push(`${r} ${await c.api(r).then(() => "ok", (e) => String(e.message ?? e).slice(0, 40))}`);
      await sleep(300);
    }
    R.note(`hermetic: GET ${answers.join("; ")}`);
    step = "after";
    await sleep(5000);
  } finally {
    ino?.kill("SIGTERM");
  }
  if (darwin) {
    const after = listing();
    for (const [p, v] of after) if (before.get(p) !== v) hits.push({ file: p, ev: before.has(p) ? "MODIFY" : "CREATE", step: "the run (darwin listing)" });
    for (const p of before.keys()) if (!after.has(p)) hits.push({ file: p, ev: "DELETE", step: "the run (darwin listing)" });
    R.note("hermetic: darwin compares listings, so only writes are seen; a read of a decoy goes unnoticed");
  }
  const write = (h) => !/^(OPEN|ACCESS|CLOSE_NOWRITE)/.test(h.ev.replace(/,ISDIR/, ""));
  const allowed = (h) => !write(h) && REDACTOR_HOME.has(h.file) && h.step === REDACTOR_STEP;
  const fmt = (hs) => [...new Set(hs.map((h) => `${h.file} ${h.ev} (${h.step})`))];
  const ok = fmt(hits.filter(allowed));
  for (const a of ok) R.note(`hermetic: allowed, the Overseer's redactor reading a home secret to mask it: ${a}`);
  const bad = fmt(hits.filter((h) => !allowed(h)));
  R.check(bad.length === 0, `hermetic: nothing else read or wrote anything in the tripwire home (~/.pi/agent, ~/.claude, ~/.claude.json, ~/.codex, ~/.local/bin): ${bad.slice(0, 12).join("; ") || "none"}${bad.length > 12 ? ` (+${bad.length - 12})` : ""}`);
  const decoyRan = existsSync(decoyCalls) ? readFileSync(decoyCalls, "utf8").trim() : "";
  R.check(!decoyRan, `hermetic: the decoy ~/.local/bin/claude never ran (${decoyRan.slice(0, 160) || "no call"})`);
  R.check(fakeCalls() > fake0, `hermetic: the claude paths ran on the trial's fake claude (${fakeCalls() - fake0} calls)`);
  // The next check gets a server with the trial's usual HOME.
  await nextServer();
}

// serve (only when asked): the trial's hermetic server, left up for a person with a browser (the
// real-model drive, tmp/browser-drive.md). With --model, new chats start on it. Prints the page's
// unlock URL and the scratch paths, then waits for ^C or SIGTERM, which stop everything it started.
async function serve() {
  if (opt("model")) {
    const [provider, ...id] = opt("model").split("/");
    const f = join(agent, "settings.json");
    writeFileSync(f, JSON.stringify({ ...readJson(f), defaultProvider: provider, defaultModel: id.join("/") }, null, 2));
    await teardown();
    await boot();
  }
  console.log(`\nserve: open ${base}/#t=${tokenOf(agent)}`);
  console.log(`serve: agent dir ${agent}; server log ${join(scratch, `server-${n}.log`)}; project ${proj}`);
  console.log("serve: ^C (or SIGTERM to this pid) stops the server and every chat process it started");
  await new Promise(() => {});
}

// ── run ─────────────────────────────────────────────────────────────────────────────────────────

// Wake nudges with no tab open (§chat/wake-nudges, the plan's a8): a short idle stop, a keeper ticking
// every second. Each check drives real chat processes; what can't be shortened (a 3-try count, a
// 30-fire chain) has its rule in server/wake-keeper.test.ts and subagents/wake-nudge.test.ts.
const WAKE_KNOBS = { SOVA_WAKE_TICK_MS: "1000", SOVA_WAKE_LEAD_MS: "1500", SOVA_WAKE_CONFIRM_MS: "6000", SOVA_WAKE_GAPS_MS: "1000,2000" };
/** `waitFor`, whose timeout fails the check: what follows is meaningless without it. */
const wakeWait = async (cond, ms) => {
  await waitFor(cond, ms);
  if (!cond()) throw new Error(`timed out after ${ms} ms: ${String(cond).slice(0, 120)}`);
};
const wakeBoot = async (idleMs = 4000) => {
  await teardown();
  await boot({ idleMs, extra: WAKE_KNOBS });
};
const scheduleNudge = (delay, reason, id) => `[call wake_nudge ${JSON.stringify({ action: "schedule", delay, reason })}]${id ? ` #${id}` : ""}`;
const fires = (path, id) => entries(path).filter((e) => e.type === "message" && e.message?.role === "user" && JSON.stringify(e.message.content).includes(`[wake_nudge ${id}]`));
const wakeLog = () => readdirSync(scratch).filter((f) => /^server-\d+\.log$/.test(f)).flatMap((f) => readFileSync(join(scratch, f), "utf8").split("\n")).filter((l) => l.includes("[wake-keeper]"));
/** Every wake record's file name: the state root's folder, and each home's wakes/ (a homed chat's, §app.chat-homes/layout). */
const wakeRecords = () => {
  const dirs = [join(agent, "sova", "wake-nudges")];
  try {
    for (const h of readdirSync(homesOf(agent))) dirs.push(join(homesOf(agent), h, "wakes"));
  } catch {}
  return dirs.flatMap((dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : []));
};
/** Set a nudge, close the tab, and wait for the idle stop. Its process, and when the nudge is due. */
async function nudgeThenShutDown(o, delay, reason) {
  const r = await turn(o, scheduleNudge(delay, reason));
  R.check(r.length === 1 && !r[0].message.isError, `the nudge was set (${resultText(r[0])})`);
  const pid = chatPid(o.path);
  o.s.close();
  await wakeWait(() => !alive(pid), 30000);
  return { pid, due: r[0].message.details.nudge.fireAt, id: r[0].message.details.nudge.id };
}

// tw1: no tab, on time. A busy chat gets its nudge after the reply, never during it. A short turn restarts the idle clock.
async function tw1() {
  await wakeBoot();
  const a = await newChat();
  const { pid, due, id } = await nudgeThenShutDown(a, "14s", "NO-TAB");
  R.check(Date.now() < due, "tw1: the chat shut down before its nudge came due");
  R.check(wakeRecords().length === 1, `tw1: its due time is on record with Sova (${wakeRecords().join()})`);
  await wakeWait(() => fires(a.path, id).length > 0, 30000);
  const fired = Date.parse(fires(a.path, id)[0].timestamp);
  R.check(chatPid(a.path) && chatPid(a.path) !== pid, `tw1: Sova brought the chat back, no tab open (pid ${pid} → ${chatPid(a.path)})`);
  R.check(Math.abs(fired - due) < 6000, `tw1: it fired on time (${fired - due} ms from due)`);
  R.check(!JSON.stringify(fires(a.path, id)[0].message.content).includes("Overdue"), "tw1: not marked late");
  await wakeWait(() => wakeRecords().length === 0, 15000);
  R.check(wakeRecords().length === 0, "tw1: its record left the list once the message was on the branch");
  // The mock replies at once: the idle clock restarts at the turn's end (the repro's early close).
  const restarted = chatPid(a.path);
  const started = Date.now();
  await wakeWait(() => !alive(restarted), 30000);
  const quiet = Date.now() - Math.max(fired, started);
  R.check(Date.now() - fired >= 3500, `tw1: the idle stop counts from the end of the short turn (${Date.now() - fired} ms after the fire, ${quiet} ms here)`);
  await sleep(3000); // two ticks and more: nothing starts it again
  R.check(!chatPid(a.path) && fires(a.path, id).length === 1, `tw1: it fired once and nothing brought it back (${fires(a.path, id).length})`);

  const b = await newChat();
  const set = await turn(b, scheduleNudge("11s", "BUSY"));
  const nid = set[0].message.details.nudge.id;
  await mock.hold("tw1busy");
  prompt(b.s, "[long 8 #tw1busy] a long reply");
  await b.s.until(delta(/part 2\//), 30000, "streaming");
  await sleep(Math.max(0, set[0].message.details.nudge.fireAt - Date.now()) + 2000);
  R.check(fires(b.path, nid).length === 0, "tw1: past its time, a busy chat's nudge waits for the reply");
  await mock.hold("tw1busy", false);
  await wakeWait(() => fires(b.path, nid).length > 0, 30000);
  const order = entries(b.path).filter((e) => e.type === "message");
  const replyAt = order.findIndex((e) => JSON.stringify(e.message.content).includes("REPLY-DONE tw1busy"));
  const fireAt = order.findIndex((e) => e.message.role === "user" && JSON.stringify(e.message.content).includes(`[wake_nudge ${nid}]`));
  R.check(replyAt !== -1 && replyAt < fireAt, `tw1: it came after the reply, as no interruption (${replyAt}, ${fireAt})`);
  R.check(fires(b.path, nid).length === 1, "tw1: once");
  b.s.close();
  await nextServer();
}

// tw2: Sova off at the due time: it catches up; two chats, each started once.
async function tw2() {
  await wakeBoot();
  const a = await newChat();
  const b = await newChat();
  const [one, two] = await Promise.all([nudgeThenShutDown(a, "12s", "RESTART-A"), nudgeThenShutDown(b, "12s", "RESTART-B")]);
  await srv.down();
  await sleep(Math.max(0, Math.max(one.due, two.due) - Date.now()) + 2000);
  R.check(fires(a.path, one.id).length === 0 && fires(b.path, two.id).length === 0, "tw2: with Sova off, nothing fired");
  srv.up();
  await healthy(base);
  await wakeWait(() => fires(a.path, one.id).length > 0 && fires(b.path, two.id).length > 0, 40000);
  await sleep(2000); // a keeper ticking each second: a second start would be in its log by now
  R.check(fires(a.path, one.id).length === 1 && fires(b.path, two.id).length === 1, "tw2: each fired once after Sova came back");
  const starts = wakeLog().filter((l) => l.includes("bringing it back"));
  R.check(starts.length === 2, `tw2: one start per chat (${starts.length})`);
  await nextServer();
}

// tw3: archived while shut down, then unarchived and opened: nothing fires, and `list` shows nothing.
async function tw3() {
  await wakeBoot();
  const a = await newChat();
  const { due, id } = await nudgeThenShutDown(a, "11s", "ARCHIVED");
  await post("/api/sessions/archive", { path: a.path, archived: true });
  R.check(wakeRecords().length === 0, `tw3: archiving took it off the list (${wakeRecords().join()})`);
  await sleep(Math.max(0, due - Date.now()) + 3000);
  R.check(!chatPid(a.path) && fires(a.path, id).length === 0, "tw3: an archived chat is never brought back");
  await post("/api/sessions/archive", { path: a.path, archived: false });
  await sleep(2500); // past a few ticks: unarchiving wakes nothing
  R.check(!chatPid(a.path), "tw3: unarchiving starts nothing");
  a.s = await chat(c, a.path);
  a.s.send({ type: "set_model", ref: "trial/m1" });
  // An absence: an overdue nudge fires 2 s after a start. The review's check holds it 10 s.
  await sleep(10000);
  R.check(fires(a.path, id).length === 0, "tw3: opening it fires nothing");
  await reawaken(a);
  const listed = await turn(a, '[call wake_nudge {"action":"list"}]');
  R.check(/No pending nudges/.test(resultText(listed[0])), `tw3: list shows none (${resultText(listed[0])})`);
  a.s.close();
  await nextServer();
}

// tw4: a chat that starts and doesn't fire (its extension turned off in the agent dir's settings: Sova loads its own
// extensions whatever the agent dir links, so unlinking it no longer takes it away, and an "off" stays off):
// one start, the record dropped, no loop; the nudge waits and fires at the next open with the extension
// back on. A record the chat doesn't know costs one start and goes.
async function tw4() {
  await wakeBoot();
  const a = await newChat();
  const { id } = await nudgeThenShutDown(a, "12s", "NO-EXTENSION");
  const settings = join(agent, "settings.json");
  const had = existsSync(settings) ? readFileSync(settings, "utf8") : null;
  // As `pi config` writes an "off" for a loose file in the agent dir (pi's `-` pattern).
  writeFileSync(settings, JSON.stringify({ ...(readJson(settings) ?? {}), extensions: ["-extensions/wake-nudge.ts"] }, null, 2));
  try {
    await wakeWait(() => wakeLog().some((l) => l.includes("doesn't know it")), 60000);
    R.check(wakeLog().filter((l) => l.includes("bringing it back")).length === 1, `tw4: a start that fired nothing, once (${wakeLog().length})`);
    R.check(wakeRecords().length === 0 && fires(a.path, id).length === 0, "tw4: the stale record is gone, nothing fired");
    const pid = chatPid(a.path);
    if (pid) await waitFor(() => !alive(pid), 30000);
    await sleep(3000);
    R.check(!chatPid(a.path), "tw4: the shut-down chat stays down: it can't loop");
  } finally {
    if (had === null) rmSync(settings, { force: true });
    else writeFileSync(settings, had);
  }
  // Nudges from a record no chat holds: one start, gone.
  const b = await newChat();
  await turn(b, "say ok");
  const id2 = entries(b.path)[0].id;
  const pid2 = chatPid(b.path);
  b.s.close();
  await wakeWait(() => !alive(pid2), 30000);
  const before = wakeLog().filter((l) => l.includes("bringing it back")).length;
  writeFileSync(join(agent, "sova", "wake-nudges", `${encodeURIComponent(id2)}.nudges.json`), JSON.stringify({ v: 1, source: "nudges", sessionId: id2, path: b.path, items: [{ id: "n9", at: Date.now() - 1000 }], syncedAt: 1 }));
  await wakeWait(() => wakeRecords().length === 0, 30000);
  await sleep(3000);
  R.check(wakeLog().filter((l) => l.includes("bringing it back")).length === before + 1, "tw4: a record for a nudge the chat doesn't have cost one start");
  R.check(userEntriesWith(b.path, "[wake_nudge") === 0, "tw4: and fired nothing");
  // With the extension back, opening the first chat fires what it still holds.
  a.s = await chat(c, a.path);
  await wakeWait(() => fires(a.path, id).length > 0, 30000);
  R.check(fires(a.path, id).length === 1, "tw4: it fires at the next open");
  a.s.close();
  await nextServer();
}

// tw5: a worker, stopped with its parent: the parent comes back, then the worker, which fires its own nudge.
async function tw5() {
  await wakeBoot();
  const a = await newChat();
  const task = `${scheduleNudge("16s", "WORKER-NUDGE")} #tw5w`;
  // A worker has the tool when its spawn names the extension.
  const r = await turn(a, `[call agent_spawn ${JSON.stringify({ prompt: task, model: "trial/m1", name: "trial-tw5", extensions: [join(agent, "extensions", "wake-nudge.ts")] })}]`);
  R.check(r.length === 1 && !r[0].message.isError, `tw5: spawned (${resultText(r[0])})`);
  const w = await workerWith(a.path, "#tw5w");
  if (!R.check(w, "tw5: the server records the worker")) return;
  await wakeWait(() => toolResults(w.path).some((e) => e.message?.toolName === "wake_nudge"), 60000);
  const set = toolResults(w.path).find((e) => e.message?.toolName === "wake_nudge");
  R.check(!set.message.isError, `tw5: the worker set its nudge (${resultText(set)})`);
  const { id, fireAt } = set.message.details.nudge;
  const workerPid = record(w.path)?.pid;
  const parentPid = chatPid(a.path);
  a.s.close();
  await wakeWait(() => !alive(workerPid) && !alive(parentPid), 30000);
  R.check(Date.now() < fireAt, "tw5: parent and worker both stopped before it came due");
  await wakeWait(() => fires(w.path, id).length > 0, 40000);
  const parentNow = chatPid(a.path);
  R.check(parentNow && parentNow !== parentPid, `tw5: the parent came back first (pid ${parentPid} → ${parentNow})`);
  R.check(record(w.path)?.pid !== workerPid, "tw5: the worker runs in a new process");
  await sleep(3000);
  R.check(fires(w.path, id).length === 1, "tw5: its nudge reached it once");
  await wakeWait(() => wakeRecords().length === 0, 15000);
  R.check(wakeRecords().length === 0, "tw5: its record left the list");
  await nextServer();
}

// tw6: a paused team with no member running: the parent comes back and the monitor gets the nudge.
async function tw6() {
  await wakeBoot();
  const monitorText = '[call team_msg {"to":"coordinator","message":"zai 5h at 95%","notice":"pause"}][call wake_nudge {"action":"schedule","delay":"20s","reason":"NUDGE-TW6"}]';
  const teams = {
    coordinator: { role: "coordinator", primary: { backend: "pi", model: "trial/m1" }, fallback: null, instructions: "" },
    monitor: { role: "monitor", primary: { backend: "pi", model: "trial/m1" }, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 5 }, instructions: monitorText },
    handover: { retireTimeoutMinutes: 10 },
  };
  const file = join(agent, "subagent-profiles.json");
  const legacy = join(agent, "team-defaults.json");
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const defaultProfile = (lib) => lib.profiles.find((x) => x.id === readJson(join(agent, "subagent-profiles-default.json"))?.default) ?? lib.profiles[0];
  if (before !== null) {
    const lib = JSON.parse(before);
    defaultProfile(lib).teams = teams;
    writeFileSync(file, JSON.stringify(lib, null, 2));
  } else trialLibrary(teams);
  try {
    const team = { name: "tw6", objective: "trial team", members: [{ role: "worker", model: "trial/m1", prompt: "say ok #tw6dev" }] };
    const o = await newChat();
    const r = await turn(o, `[call team_create ${JSON.stringify(team)}]`);
    R.check(r.length === 1 && !r[0].message.isError, `tw6: team_create answered (${resultText(r[0])})`);
    const mon = await workerWith(o.path, "NUDGE-TW6");
    if (!R.check(mon, "tw6: the monitor is a worker chat")) return;
    await wakeWait(() => toolResults(mon.path).some((e) => e.message?.toolName === "wake_nudge"), 60000);
    const set = toolResults(mon.path).find((e) => e.message?.toolName === "wake_nudge");
    R.check(!set.message.isError, `tw6: the monitor set its nudge (${resultText(set)})`);
    const parentPid = chatPid(o.path);
    o.s.close();
    await wakeWait(() => !alive(parentPid) && workerRecords(o.path).every((w) => !alive(record(w.path)?.pid)), 40000);
    R.check(wakeRecords().length === 1, `tw6: the parent is on record for the team's nudge (${wakeRecords().join()})`);
    R.check(userEntriesWith(mon.path, "[wake_nudge") === 0, "tw6: every member stopped, nothing fired yet");
    await wakeWait(() => userEntriesWith(mon.path, "[wake_nudge") > 0, 60000);
    R.check(chatPid(o.path) && chatPid(o.path) !== parentPid, `tw6: Sova brought the parent back (pid ${parentPid} → ${chatPid(o.path)})`);
    await sleep(3000);
    R.check(userEntriesWith(mon.path, "[wake_nudge") === 1, `tw6: the monitor got it once (${userEntriesWith(mon.path, "[wake_nudge")})`);
    await wakeWait(() => wakeRecords().length === 0, 15000);
    R.check(wakeRecords().length === 0, "tw6: delivered, it left the list");
  } finally {
    if (before !== null) writeFileSync(file, before);
    else {
      rmSync(legacy, { force: true });
      rmSync(file, { force: true });
      rmSync(join(agent, "subagent-profiles-default.json"), { force: true });
    }
  }
  await nextServer();
}

// tw7: a chain near the limit, a message from another chat partway: it doesn't reset, the 30th wake says stop, and the count holds across each idle stop.
async function tw7() {
  await wakeBoot();
  // The other chat first: its start (a process, then another for its profile) can outlast the 4 s idle stop,
  // and a chat stopped behind this tab would never answer the nudge's prompt.
  const pw = await powersChat();
  await turn(pw, "say ok");
  const a = await newChat();
  await turn(a, "say ok");
  const id = entries(a.path)[0].id;
  const third = scheduleNudge("10s", "LAST");
  const second = scheduleNudge("10s", `SECOND ${third}`);
  const { pid } = await nudgeThenShutDown(a, "15s", `FIRST ${second}`);
  // 27 wakes behind it, as this chat's own entry says, written while it is down. Nothing typed from here on.
  appendFileSync(a.path, `${JSON.stringify({ type: "custom", customType: "wake-nudge-count", data: { n: 27 }, id: "counted0", parentId: entries(a.path).at(-1).id, timestamp: new Date().toISOString() })}\n`);
  // Older than the write guard's window: this hand's edit is no foreign writer's.
  const old = new Date(Date.now() - 600_000);
  utimesSync(a.path, old, old);
  await wakeWait(() => userEntriesWith(a.path, "[wake_nudge") >= 1, 40000);
  R.check(chatPid(a.path) !== pid, "tw7: brought back for the first nudge of the chain");
  await reawaken(pw);
  await turn(pw, `[call session_send {"session":"${id}","text":"FROM-ANOTHER-CHAT say ok"}]`);
  await wakeWait(() => userEntriesWith(a.path, "FROM-ANOTHER-CHAT") > 0, 30000);
  await wakeWait(() => userEntriesWith(a.path, "Wake limit (30) reached without user input: do not schedule") > 0, 120000);
  R.check(userEntriesWith(a.path, "[wake_nudge") === 3, `tw7: fires 28, 29 and 30, the other chat's message partway (${userEntriesWith(a.path, "[wake_nudge")})`);
  await wakeWait(() => wakeRecords().length === 0, 15000);
  // A message from another chat is no reset: the chat's schedule is refused.
  await reawaken(pw);
  await turn(pw, `[call session_send {"session":"${id}","text":${JSON.stringify(scheduleNudge("10s", "REFUSED"))}}]`);
  await wakeWait(() => toolResults(a.path).some((e) => e.message?.isError && resultText(e).includes("Wake limit (30)")), 40000);
  const stopped = chatPid(a.path);
  if (stopped) await waitFor(() => !alive(stopped), 30000);
  // The count held across that stop, and a typed message opens it again.
  a.s = await chat(c, a.path);
  const again = await turn(a, scheduleNudge("1h", "AFTER-TYPING"));
  R.check(again.length === 1 && !again[0].message.isError, `tw7: a typed message opens the chain again (${resultText(again[0])})`);
  a.s.close();
  pw.s.close();
  await nextServer();
}

// tw8: the Overseer shuts down and comes back for its nudge as any chat does.
async function tw8() {
  await wakeBoot();
  const ov = await openOn(await overseer());
  const { pid, due, id } = await nudgeThenShutDown(ov, "12s", "OVERSEER-NUDGE");
  R.check(Date.now() < due, "tw8: the Overseer shut down before its nudge came due");
  await wakeWait(() => fires(ov.path, id).length > 0, 40000);
  R.check(chatPid(ov.path) && chatPid(ov.path) !== pid, `tw8: Sova brought it back, no tab open (pid ${pid} → ${chatPid(ov.path)})`);
  R.check(fires(ov.path, id).length === 1, "tw8: it fired once");
  await wakeWait(() => wakeRecords().length === 0, 15000);
  await nextServer();
}


// Background jobs (§app/background-jobs, the plan's a11): systemd only (a chat's unit and the jobs slice),
// a short idle stop, the job keeper polling what no watch follows each second.
const JOB_KNOBS = { ...WAKE_KNOBS, SOVA_JOBS_TICK_MS: "1000" };
const jobsRoot = () => join(agent, "sova", "background-jobs");
const jobsOf = (path) => {
  // From the file's name, never its content: an archived chat is compressed at Archive, its file gone.
  const id = basename(path, ".jsonl").split("_").pop();
  const dir = join(jobsRoot(), encodeURIComponent(id ?? ""));
  if (!id || !existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^j\d+\.json$/.test(f)).map((f) => readJson(join(dir, f))).sort((x, y) => Number(x.id.slice(1)) - Number(y.id.slice(1)));
};
const jobById = (path, id) => jobsOf(path).find((j) => j.id === id);
const jobPids = (j) => {
  try {
    return readFileSync(join(j.cgroup, "cgroup.procs"), "utf8").split("\n").filter(Boolean).map(Number);
  } catch {
    return [];
  }
};
const fullText = (e) => (Array.isArray(e?.message?.content) ? e.message.content.map((c) => c.text ?? "").join("") : String(e?.message?.content ?? ""));
const jobCards = (path, id) => entries(path).filter((e) => e.type === "message" && e.message?.role === "user" && new RegExp(`^\\[job [^\\]]*\\b${id}\\b`).test(fullText(e)));
const jobBoot = async (extra = {}) => {
  await teardown();
  await boot({ idleMs: 4000, extra: { ...JOB_KNOBS, ...extra } });
};
const needSystemd = (name) => {
  if (driver === "systemd") return true;
  R.check(false, `${name} needs --driver systemd (chat units and the jobs slice)`);
  return false;
};

// tj1: two commands side by side, a failed command that left a job, a job with no output file; an idle
// stop leaves the jobs running; a job's end wakes the chat with no tab; Stop wakes nothing; archiving stops the rest.
async function tj1() {
  if (!needSystemd("tj1")) return;
  await jobBoot();
  const a = await newChat();
  const f1 = join(scratch, "tj1-setsid.out");
  const fg = join(scratch, "tj1-fg.out");
  const both = await turn(a, `[par-bash ${JSON.stringify([`sleep 4; echo FG-DONE > ${fg}`, `setsid sleep 300 > ${f1} 2>&1 &`])}]`);
  const fgRes = both.find((e) => fullText(e).includes("") && e.message.toolCallId?.endsWith("_0"));
  const bgRes = both.find((e) => e.message.toolCallId?.endsWith("_1"));
  R.check(both.length === 2, `tj1: two calls ran side by side (${both.length})`);
  R.check(bgRes && /background job j1/.test(fullText(bgRes)), `tj1: the call that left a job says so (${fullText(bgRes).slice(-200)})`);
  R.check(fgRes && !/background job/.test(fullText(fgRes)), `tj1: the slow foreground call is no job (${fullText(fgRes).slice(-200)})`);
  R.check(existsSync(fg), "tj1: the foreground run finished untouched");
  let jobs = jobsOf(a.path);
  R.check(jobs.length === 1 && jobs[0].output === f1, `tj1: one job, its output where the command sent it (${JSON.stringify(jobs.map((j) => [j.id, j.output]))})`);
  const j1pids = jobPids(jobs[0]);
  R.check(j1pids.length === 1, `tj1: the job's scope holds its process (${j1pids})`);

  const f2 = join(scratch, "tj1-false.out");
  const failed = await turn(a, `[call bash ${JSON.stringify({ command: `sleep 300 > ${f2} 2>&1 & false` })}]`);
  const unitProcs = () => {
    try {
      return readFileSync(join(cgroupDirOf(chatPid(a.path)), "cgroup.procs"), "utf8").split("\n").filter(Boolean).map((p) => {
        let env = "";
        try {
          env = readFileSync(`/proc/${p}/environ`, "utf8").split("\0").find((l) => l.startsWith("SOVA_JOB_CALL=")) ?? "-";
        } catch {}
        let cmd = "";
        try {
          cmd = readFileSync(`/proc/${p}/cmdline`, "utf8").replace(/\0/g, " ").slice(0, 60);
        } catch {}
        return `${p}:${cmd}:${env}`;
      }).join(" | ");
    } catch (e) {
      return String(e);
    }
  };
  R.check(failed[0]?.message?.isError && /background job j2/.test(fullText(failed[0])), `tj1: a failed command that left something running leaves a job (${fullText(failed[0]).slice(-200)}) [unit: ${unitProcs()}]`);

  const after = join(scratch, "tj1-after");
  const dead = await turn(a, `[call bash ${JSON.stringify({ command: `(sleep 5; echo x; touch ${after}) &` })}]`);
  R.check(/has no output file and will die the first time it writes/.test(fullText(dead[0])), `tj1: a job with no output file is flagged (${fullText(dead[0]).slice(-200)})`);
  // Kept: a job is made only for what was still running at the call's return. Its processes aren't read here: it is
  // meant to die about 5 s after it started, which a slow turn can outlast; its recorded end is waited for below.
  const j3 = jobById(a.path, "j3");
  R.check(j3?.kind === "kept" && j3.noOutput === true, `tj1: alive at return, and kept (${JSON.stringify(j3 && { kind: j3.kind, noOutput: j3.noOutput })})`);

  const pid = chatPid(a.path);
  a.s.close();
  await wakeWait(() => !alive(pid), 30000);
  R.check(j1pids.every(alive), "tj1: the idle stop left the jobs running");
  // The dead-pipe job dies at its first write; its end brings the chat back with its card.
  await wakeWait(() => jobCards(a.path, "j3").length > 0, 40000);
  R.check(!existsSync(after), "tj1: its first write killed it: the file after the write never appeared");
  const j3end = jobById(a.path, "j3")?.ended;
  R.check(j3end?.how === "exited", `tj1: recorded as ended (${JSON.stringify(j3end)})`);
  R.check(j3 && j3end && j3end.at >= j3.startedAt, `tj1: its recorded end follows its keeping (${j3?.startedAt} → ${j3end?.at})`);
  R.check(/no output file/.test(fullText(jobCards(a.path, "j3")[0])), "tj1: its card says it had no output file");
  await sleep(2000); // two keeper ticks: a second card would be on the branch by now
  R.check(jobCards(a.path, "j3").length === 1, "tj1: one card");

  // Stop: no card, no start.
  await wakeWait(() => !chatPid(a.path), 30000);
  await post("/api/sessions/jobs/stop", { path: a.path, id: "j1" });
  await wakeWait(() => jobById(a.path, "j1")?.ended, 30000);
  R.check(jobById(a.path, "j1").ended.how === "stopped" && !j1pids.some(alive), `tj1: Stop ended it (${JSON.stringify(jobById(a.path, "j1").ended)})`);
  await sleep(3000); // past three ticks: a wake would have started the chat by now
  R.check(!chatPid(a.path) && jobCards(a.path, "j1").length === 0, "tj1: Stop sent no card and started nothing");
  const listed = await c.api(`/api/sessions/jobs?path=${encodeURIComponent(a.path)}`);
  R.check(listed.jobs?.map((j) => j.id).join() === "j2", `tj1: the list shows the job still running (${JSON.stringify(listed.jobs?.map((j) => j.id))})`);

  // The chat learns of the stop on its next run.
  a.s = await chat(c, a.path);
  a.s.send({ type: "set_model", ref: "trial/m1" });
  await turn(a, "hello");
  const noted = entries(a.path).some((e) => e.type === "custom_message" && /\[job j1 stopped\]/.test(JSON.stringify(e.content)));
  R.check(noted, "tj1: its next run carried the stop's note");
  a.s.close();

  const j2pids = jobPids(jobById(a.path, "j2"));
  await post("/api/sessions/archive", { path: a.path, archived: true });
  await wakeWait(() => jobById(a.path, "j2")?.ended, 40000);
  R.check(jobById(a.path, "j2").ended.how === "archived" && !j2pids.some(alive), "tj1: archiving stopped its job");
  R.check(jobCards(a.path, "j2").length === 0, "tj1: archiving sent no card");
  await nextServer();
}

// tj2: the limit at 1, and what a kept job survives: a reload onto new code, a chat crash, a Sova restart.
async function tj2() {
  if (!needSystemd("tj2")) return;
  await jobBoot({ SOVA_JOBS_MAX: "1" });
  const a = await newChat();
  const f1 = join(scratch, "tj2-1.out");
  await turn(a, `[call bash ${JSON.stringify({ command: `sleep 300 > ${f1} 2>&1 &` })}]`);
  const j1 = jobById(a.path, "j1");
  const pids = jobPids(j1);
  R.check(pids.length === 1, "tj2: the first job is kept");
  const over = await turn(a, `[call bash ${JSON.stringify({ command: `SOVA_TJ2=over sleep 300 > ${f1}.2 2>&1 &` })}]`);
  R.check(/already keeps 1 background jobs, so it wasn't kept/.test(fullText(over[0])), `tj2: past the limit the result says so (${fullText(over[0]).slice(-220)})`);
  R.check(jobsOf(a.path).length === 1, "tj2: no record for it");
  const unitDir = cgroupDirOf(chatPid(a.path));
  const unit = basename(unitDir);
  const overPid = Number(readFileSync(join(unitDir, "cgroup.procs"), "utf8").split("\n").filter(Boolean).find((p) => { try { return readFileSync(`/proc/${p}/environ`, "utf8").includes("SOVA_TJ2=over"); } catch { return false; } }));
  R.check(overPid > 0, "tj2: it stays in the chat's unit");
  // A crash: the chat's own process killed.
  const pid = chatPid(a.path);
  process.kill(pid, "SIGKILL");
  await wakeWait(() => !alive(pid), 15000);
  await wakeWait(() => !alive(overPid), 15000);
  R.check(pids.every(alive), "tj2: a chat crash leaves its kept job running, and ends the one it didn't keep");
  // A Sova restart, then a reload onto a new build.
  await srv.down();
  R.check(pids.every(alive), "tj2: a Sova stop leaves it running");
  await teardown(srv, agent, { keepJobs: true });
  await boot({ idleMs: 4000, build: "trial-next", extra: { ...JOB_KNOBS, SOVA_JOBS_MAX: "1" } });
  a.s = await chat(c, a.path);
  a.s.send({ type: "set_model", ref: "trial/m1" });
  await turn(a, "hello");
  R.check(pids.every(alive), "tj2: a Sova restart and a reload leave it running");
  // Sova stopped for good: scripts/stop-chats.ts stops its jobs with its chats.
  a.s.close();
  await srv.down();
  R.check(pids.every(alive), "tj2: still running with the server stopped");
  const bun = process.env.SOVA_BUN || (() => {
    try {
      return execFileSync("mise", ["which", "bun"], { cwd: ROOT, encoding: "utf8" }).trim();
    } catch {
      return "bun";
    }
  })();
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SOVA_") && k !== "PI_CODING_AGENT_DIR")), [KNOBS.slice]: slice };
  let out = "";
  try {
    out = execFileSync(bun, [join(ROOT, "scripts", "stop-chats.ts"), "--agent-dir", agent], { cwd: ROOT, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120000 });
  } catch (e) {
    out = `exit ${e.status}: ${e.stdout ?? ""}${e.stderr ?? ""}`;
  }
  R.check(/stopping job j1 /.test(out) && /1 background job stopping/.test(out), `tj2: stop-chats names the job it stops (${out.trim().slice(-300)})`);
  await wakeWait(() => !pids.some(alive), 30000);
  R.check(!pids.some(alive), "tj2: stop-chats ended the job");
  await nextServer();
}

// tj3: background_job end to end: a chat's job passes and its card says so; a worker's job fails and its
// card, delivered in the worker, gives the exit code; stopping the worker stops its other job, with no card.
async function tj3() {
  if (!needSystemd("tj3")) return;
  await jobBoot();
  const a = await newChat();
  const pout = join(scratch, "tj3-parent.out");
  const r = await turn(a, `[call background_job ${JSON.stringify({ command: `sleep 1; echo PARENT > ${pout}` })}] #tj3p`);
  R.check(r.length === 1 && !r[0].message.isError && /Started background job j1/.test(fullText(r[0])), `tj3: background_job started a job (${fullText(r[0]).slice(0, 200)})`);
  const asked = mockLog(mock.log).filter((e) => e.scenario && /#tj3p/.test(e.userText ?? ""));
  R.check(asked.length > 0 && asked.every((e) => e.jobTool && e.jobGuide), `tj3: the chat is offered background_job and told to send output to a file (${JSON.stringify(asked.map((e) => [e.jobTool ?? false, e.jobGuide ?? false]))})`);
  const pj = jobById(a.path, "j1");
  R.check(pj?.kind === "requested" && jobPids(pj).length > 0 || pj?.ended, `tj3: recorded as requested, in its unit (${JSON.stringify(pj && { kind: pj.kind, cgroup: pj.cgroup })})`);
  await wakeWait(() => jobCards(a.path, "j1").length > 0, 40000);
  const pcard = fullText(jobCards(a.path, "j1")[0]);
  R.check(/It passed \(exit code 0\)/.test(pcard) && pcard.includes(pj?.output ?? "?"), `tj3: its card says it passed and where its output is (${pcard.slice(0, 300)})`);
  R.check(readFileSync(pout, "utf8").trim() === "PARENT", "tj3: the job ran outside the chat");

  const task = `[call background_job ${JSON.stringify({ command: "sleep 2; echo W; exit 4" })}] [call background_job ${JSON.stringify({ command: "sleep 300" })}] #tj3w`;
  const sp = await turn(a, `[call agent_spawn ${JSON.stringify({ prompt: task, model: "trial/m1", name: "trial-tj3" })}]`);
  R.check(sp.length === 1 && !sp[0].message.isError, `tj3: spawned (${resultText(sp[0])})`);
  const afterSpawn = a.s.got.length;
  const w = await workerWith(a.path, "#tj3w");
  if (!R.check(w, "tj3: the server records the worker")) return;
  await wakeWait(() => jobsOf(w.path).length === 2, 60000);
  const wj = jobsOf(w.path);
  R.check(wj.length === 2 && wj.every((j) => j.kind === "requested" && j.worker), `tj3: the worker's two jobs, each naming the worker (${JSON.stringify(wj.map((j) => [j.id, j.kind, j.worker]))})`);
  await wakeWait(() => jobCards(w.path, "j1").length > 0, 60000);
  const wcard = fullText(jobCards(w.path, "j1")[0]);
  R.check(/It failed \(exit code 4\)/.test(wcard), `tj3: the worker's card says it failed, with its exit code (${wcard.slice(0, 300)})`);
  R.check(!toolResults(w.path).some((e) => e.message?.toolName === "wake_nudge") && jobCards(a.path, "j1").length === 1, "tj3: the worker got its own card; the parent's card stayed one");
  const j2pids = jobPids(jobById(w.path, "j2"));
  R.check(j2pids.length > 0, `tj3: the worker's long job runs (${j2pids})`);
  // Its task's end reaches the parent as a turn of its own: kill it once that settled.
  const done = await workerDone(a.s, "trial-tj3");
  R.check(done?.outcome, `tj3: the worker's task ended (${done?.outcome})`);
  // The parent may have stopped while idle: open it again to ask for the kill.
  await waitFor(() => a.s.got.slice(afterSpawn).some(isEvent("run.settled")) || !chatPid(a.path), 30000);
  a.s.close();
  a.s = await chat(c, a.path);
  a.s.send({ type: "set_model", ref: "trial/m1" });
  await a.s.until((m) => m.type === "model" || m.type === "error", 15000, "set_model answer");
  const t0 = new Date().toISOString();
  const wid = w.parent?.workerId;
  try {
    await turn(a, `[call agent_kill ${JSON.stringify({ id: wid })}]`);
  } catch (e) {
    R.note(`tj3: the parent's model calls since: ${mockLog(mock.log).filter((x) => x.scenario && x.at >= t0).map((x) => `${x.pid} ${x.scenario} ${x.userText.slice(0, 80)}`).join(" | ")}`);
    throw e;
  }
  await wakeWait(() => jobById(w.path, "j2")?.ended, 40000);
  R.check(jobById(w.path, "j2")?.ended?.how === "worker-stopped" && !j2pids.some(alive), `tj3: stopping the worker stopped its job (${JSON.stringify(jobById(w.path, "j2")?.ended)})`);
  await sleep(3000);
  R.check(jobCards(w.path, "j2").length === 0, "tj3: no card for it");
  a.s.close();
  await nextServer();
}

// tj4: deleting a chat (archive, then delete) stops its job and sends no card; a Claude Code chat's bash
// (the fake claude calling Sova's bash over MCP) keeps a job as a pi chat's does; a sandboxed chat keeps
// nothing (its command's leftovers end with the call) and background_job refuses it.
async function tj4() {
  if (!needSystemd("tj4")) return;
  await jobBoot();
  // A Claude Code chat: its bash runs through pi's tool loop in the chat, so the call is marked and kept.
  const cc = await newChat("claude-code-cli/claude-sonnet-5-5");
  const cout = join(scratch, "tj4-claude.out");
  const cr = await turn(cc, `[fake-tool bash ${JSON.stringify({ command: `setsid sleep 300 > ${cout} 2>&1 &` })}]`, 90000);
  R.check(cr.length === 1 && cr[0].message?.toolName === "bash" && /background job j1/.test(fullText(cr[0])), `tj4: a Claude Code chat's bash keeps a job and says so (${cr.map((e) => `${e.message?.toolName}: ${fullText(e).slice(-200)}`).join(" | ")})`);
  const cj = jobById(cc.path, "j1");
  const cpids = cj ? jobPids(cj) : [];
  R.check(cj?.output === cout && cpids.length === 1, `tj4: one job in its own unit, its output recorded (${JSON.stringify(cj && { output: cj.output, cgroup: cj.cgroup })})`);
  const fakeSaid = entries(cc.path).filter((e) => e.type === "message" && e.message?.role === "assistant").map(fullText).join(" ");
  R.check(/Fake tool result: [\s\S]*background job j1/.test(fakeSaid), "tj4: the CLI got the result with the job's line");

  // Delete: a chat that isn't archived is refused and keeps its job; archived and deleted, its job stops, with no card.
  const refused = await post("/api/sessions/cleanup", { mode: "paths", paths: [cc.path], dryRun: false });
  R.check(existsSync(cc.path) && cpids.every(alive), `tj4: delete of an unarchived chat is refused, its job runs (${JSON.stringify(refused).slice(0, 200)})`);
  cc.s.close();
  const sid = entries(cc.path)[0]?.id;
  await post("/api/sessions/archive", { path: cc.path, archived: true });
  // A chat written to in the last two minutes is skipped by delete: make it older (Archive may have compressed it, its
  // file gone: a compressed chat's Delete waits for nothing).
  const old = new Date(Date.now() - 10 * 60_000);
  if (existsSync(cc.path)) utimesSync(cc.path, old, old);
  const del = await post("/api/sessions/cleanup", { mode: "paths", paths: [cc.path], dryRun: false });
  R.check(!existsSync(cc.path), `tj4: the chat is deleted (${JSON.stringify(del).slice(0, 200)})`);
  const recDir = join(jobsRoot(), encodeURIComponent(sid ?? ""));
  const rec = () => (existsSync(join(recDir, "j1.json")) ? readJson(join(recDir, "j1.json")) : null);
  await wakeWait(() => rec()?.ended || !cpids.some(alive), 40000);
  await wakeWait(() => rec()?.ended, 20000);
  R.check(!cpids.some(alive) && rec()?.ended?.how === "archived", `tj4: deleting stopped its job (${JSON.stringify(rec()?.ended)})`);
  await sleep(2000);
  R.check(!existsSync(join(recDir, "j1.card")) || readFileSync(join(recDir, "j1.card"), "utf8").trim() !== "sent", "tj4: no card was sent");

  // A sandboxed chat: nothing kept, and background_job refused with its reason.
  const sb = await newChat();
  const on = await c.api(`/api/sandbox?path=${encodeURIComponent(sb.path)}`, { method: "POST", body: JSON.stringify({ on: true }) });
  R.check(on && !on.error, `tj4: the chat's sandbox is on (${JSON.stringify(on).slice(0, 200)})`);
  const sout = join(scratch, "tj4-sandboxed.out");
  const sr = await turn(sb, `[call bash ${JSON.stringify({ command: `setsid sleep 300 > ${sout} 2>&1 & echo started` })}]`);
  if (/Sandbox unavailable/.test(fullText(sr[0]))) {
    // Where the sandbox can't enforce (its probe fails: a scratch home under an allowed tmp), nothing runs at all.
    R.note(`tj4: the sandbox can't enforce here, so a sandboxed command's leftovers aren't exercised (${fullText(sr[0]).slice(0, 160)})`);
    R.check(!existsSync(sout) && !/background job/.test(fullText(sr[0])), "tj4: nothing ran, and nothing is kept");
  } else R.check(sr.length === 1 && /started/.test(fullText(sr[0])) && !/background job/.test(fullText(sr[0])), `tj4: a sandboxed chat's command ran and its leftover is not kept (${fullText(sr[0]).slice(-200)})`);
  R.check(jobsOf(sb.path).length === 0, "tj4: no job record for it");
  const br = await turn(sb, `[call background_job ${JSON.stringify({ command: "sleep 300" })}]`);
  R.check(br.length === 1 && br[0].message?.isError && /sandbox/i.test(fullText(br[0])), `tj4: background_job refuses a sandboxed chat, saying why (${fullText(br[0]).slice(0, 240)})`);
  R.check(jobsOf(sb.path).length === 0, "tj4: still no job");
  sb.s.close();
  await nextServer();
}

// tj5: a worker's process crashes (SIGKILL) mid-run with a kept job and a requested job running: both keep
// running, neither is recorded as ended and neither sends a card; the worker's run is resumed once
// (§app.chat-processes/worker-crash). What its last bash call was still running ends with the process.
async function tj5() {
  if (!needSystemd("tj5")) return;
  await jobBoot();
  const a = await newChat();
  const kout = join(scratch, "tj5-kept.out");
  const task = [
    `[call bash ${JSON.stringify({ command: `setsid sleep 300 > ${kout} 2>&1 &` })}]`,
    `[call background_job ${JSON.stringify({ command: "sleep 300" })}]`,
    `[call bash ${JSON.stringify({ command: "SOVA_TJ5=inflight sleep 120" })}]`,
    "#tj5w",
  ].join(" ");
  const sp = await turn(a, `[call agent_spawn ${JSON.stringify({ prompt: task, model: "trial/m1", name: "trial-tj5" })}]`);
  R.check(sp.length === 1 && !sp[0].message.isError, `tj5: spawned (${resultText(sp[0])})`);
  const w = await workerWith(a.path, "#tj5w");
  if (!R.check(w, "tj5: the server records the worker")) return;
  await wakeWait(() => jobsOf(w.path).length === 2, 60000);
  const jobs = jobsOf(w.path);
  R.check(jobs.map((j) => j.kind).join() === "kept,requested", `tj5: the worker keeps one job and asked for one (${JSON.stringify(jobs.map((j) => [j.id, j.kind]))})`);
  const pids = jobs.flatMap(jobPids);
  R.check(jobs.every((j) => jobPids(j).length > 0), `tj5: each job's unit holds its processes (${jobs.map((j) => `${j.id}: ${jobPids(j)}`).join("; ")})`);
  // Mid-run: its third call is still running in the worker's own unit.
  const inflight = () => {
    const pid = chatPid(w.path);
    if (!pid) return 0;
    try {
      return Number(readFileSync(join(cgroupDirOf(pid), "cgroup.procs"), "utf8").split("\n").filter(Boolean).find((p) => { try { return readFileSync(`/proc/${p}/environ`, "utf8").includes("SOVA_TJ5=inflight"); } catch { return false; } }) ?? 0);
    } catch {
      return 0;
    }
  };
  await wakeWait(() => inflight() > 0, 60000);
  const callPid = inflight();
  R.check(callPid > 0, "tj5: the worker is mid-run, its last bash call running in its unit");
  const pid1 = chatPid(w.path);
  process.kill(pid1, "SIGKILL");
  R.note(`tj5: killed the worker's process ${pid1}`);
  await wakeWait(() => !alive(pid1), 15000);
  await wakeWait(() => !alive(callPid), 15000);
  R.check(!alive(callPid), "tj5: the call still running ends with the worker's process");
  // The crash resume: a new process, the crash "continue" once.
  await wakeWait(() => userEntriesWith(w.path, CRASH_RESUME_TEXT) >= 1, 60000);
  R.check(chatPid(w.path) && chatPid(w.path) !== pid1, `tj5: the worker reopened in a new process (pid ${pid1} → ${chatPid(w.path) || "none"})`);
  // Several keeper sweeps (1 s each) after the death: the jobs still run, and none is recorded as ended.
  await sleep(5000);
  R.check(pids.every(alive), `tj5: both jobs survive the worker's crash (${pids.map((p) => `${p}:${alive(p)}`)})`);
  R.check(jobsOf(w.path).every((j) => !j.ended), `tj5: neither is recorded as ended (${JSON.stringify(jobsOf(w.path).map((j) => j.ended ?? null))})`);
  R.check(jobCards(w.path, "j1").length === 0 && jobCards(w.path, "j2").length === 0, "tj5: no card for either");
  R.check(userEntriesWith(w.path, CRASH_RESUME_TEXT) === 1, `tj5: one crash "continue" (${userEntriesWith(w.path, CRASH_RESUME_TEXT)})`);
  a.s.close();
  await nextServer();
}

// tj6 / tj6b: a worker that finished, woken by its own job's end, reports again (§app.background-jobs/end-card).
// A real worker process, a real job held until the worker's first report is in, and the parent's view of it:
// its second completion with that reply, the worker idle, a wait that ends at once, the job still running
// named. tj6: every process stays up, so the wake comes from inside the worker's own process: the lost report.
// tj6b: short idle times, so the worker's and the parent's processes have stopped by then; the job's end reopens
// the worker and the parent, reopened, picks it back up. Before the fix the outcome there depended on timing: a
// parent attached while the run went got the reply from the feed; one attached after the settle sent "(no output
// for this task)". worker-settle-order.test.ts forces each ordering; this one runs whichever comes.
async function jobWakesWorker(name, idleMs) {
  if (!needSystemd(name)) return;
  await teardown();
  await boot({ idleMs, extra: JOB_KNOBS });
  const a = await newChat();
  const go = join(scratch, `${name}-go`);
  const out = join(scratch, `${name}.out`);
  const held = `until [ -f ${go} ]; do sleep 0.2; done; echo DONE > ${out}`;
  const task = `[call background_job ${JSON.stringify({ command: held })}] [call background_job ${JSON.stringify({ command: "sleep 300" })}] #${name}w`;
  const sp = await turn(a, `[call agent_spawn ${JSON.stringify({ prompt: task, model: "trial/m1", name: `trial-${name}` })}]`);
  R.check(sp.length === 1 && !sp[0].message.isError, `${name}: spawned (${resultText(sp[0])})`);
  const w = await workerWith(a.path, `#${name}w`);
  if (!R.check(w, `${name}: the server records the worker`)) return;
  const wid = w.parent?.workerId;
  await wakeWait(() => jobsOf(w.path).length === 2, 60000);
  await waitFor(() => completions(a.path, w.path) >= 1, 60000);
  R.check(completions(a.path, w.path) === 1, `${name}: the task's own report reached the parent (${completions(a.path, w.path)})`);
  R.check(!jobById(w.path, "j1")?.ended && !existsSync(out), `${name}: its job is still held, so the wake comes after the report`);
  const manifests = () => entries(a.path).filter((e) => e.customType === "subagents-worker-manifest" && e.data?.workerId === wid && e.data.status).map((e) => e.data);
  const lastStatus = () => manifests().at(-1)?.status;
  await waitFor(() => lastStatus() === "waiting", 15000);
  R.check(lastStatus() === "waiting", `${name}: the worker is idle after its first report (${lastStatus()})`);
  const pid1 = chatPid(w.path);
  if (idleMs < 30000) {
    await waitFor(() => !chatPid(w.path), 30000);
    R.check(!chatPid(w.path), `${name}: the worker's process stopped idle (it was ${pid1})`);
  } else R.check(pid1 && alive(pid1), `${name}: the worker's process stays up, idle (${pid1})`);

  // The worker's reply to the card is scripted by the untagged-message rule: the card names no tag.
  await mock.plain(`[long 2 #${name}card]`);
  writeFileSync(go, "");
  const reply = `REPLY-DONE ${name}card`;
  await wakeWait(() => jobCards(w.path, "j1").length > 0, 60000);
  const said = () => entries(w.path).some((e) => e.type === "message" && e.message?.role === "assistant" && fullText(e).includes(reply));
  await wakeWait(said, 60000);
  R.check(said(), `${name}: the worker replied to its job's end`);
  if (idleMs >= 30000) R.check(chatPid(w.path) === pid1, `${name}: in the same process (${pid1} → ${chatPid(w.path)})`);
  else if (!chatPid(a.path)) {
    // The parent's process stopped too: opening it picks the worker back up and delivers what it missed.
    a.s.close();
    a.s = await chat(c, a.path);
  }

  await waitFor(() => completions(a.path, w.path, reply) >= 1, 60000);
  R.check(completions(a.path, w.path, reply) === 1, `${name}: the parent got a second completion with the reply (${completions(a.path, w.path)} completions, ${completions(a.path, w.path, reply)} with it)`);
  const second = entries(a.path).filter((e) => e.customType === "subagent-complete").at(-1);
  const text = fullText({ message: { content: second?.content } });
  R.check(!text.includes("(no output for this task)"), `${name}: never "(no output for this task)" (${text.slice(0, 300)})`);
  R.check(/Still running: j2 \(sleep 300\)/.test(text) && text.indexOf(reply) < text.indexOf("Still running"), `${name}: it names the job still running, after the reply (${text.slice(-300)})`);
  await waitFor(() => lastStatus() === "waiting", 15000);
  R.check(lastStatus() === "waiting", `${name}: status waiting in the parent's record (${JSON.stringify(manifests().slice(-3).map((r) => r.status))})`);
  // The parent's file, not the mock's log: that keeps a request's first 300 characters, and the report's header
  // (its session path, as long as the scratch dir makes it) can push the reply past them. The turn that report
  // started: the next message after it is the parent's answer, with the scripted reply, no prompt between.
  const turnOnReport = () => {
    const es = entries(a.path);
    const at = es.findLastIndex((e) => e.customType === "subagent-complete" && JSON.stringify(e).includes(reply));
    const next = at >= 0 ? es.slice(at + 1).find((e) => e.type === "message") : undefined;
    return next?.message?.role === "assistant" && fullText(next).includes(reply);
  };
  await waitFor(turnOnReport, 30000);
  R.check(turnOnReport(), `${name}: the reply started a turn in the parent`);
  R.note(`${name}: the reply starts ${text.indexOf(reply)} characters into the report; the mock's 300-character log held it: ${asksWith(reply).length > 0}`);

  // The parent's own turn on that report ends with its scripted reply in its file. Only then is the script
  // cleared. With short idle times its process then stops: a prompt sent as it stops reaches nobody, so wait
  // for the stop and open the chat again, as tj3 does.
  const parentReplied = () => entries(a.path).some((e) => e.type === "message" && e.message?.role === "assistant" && fullText(e).includes(reply));
  if (turnOnReport()) await wakeWait(parentReplied, 60000);
  await mock.plain("");
  if (idleMs < 30000) {
    await wakeWait(() => !chatPid(a.path), 30000);
    a.s.close();
    a.s = await chat(c, a.path);
  }
  a.s.send({ type: "set_model", ref: "trial/m1" });
  await a.s.until((m) => m.type === "model" || m.type === "error", 15000, "set_model answer");
  const waited = await turn(a, `[call agent_wait ${JSON.stringify({ ids: [wid], timeoutSeconds: 5 })}]`);
  R.check(/All requested tasks settled/.test(fullText(waited[0])), `${name}: a wait on the worker ends at once (${fullText(waited[0]).slice(0, 200)})`);
  R.check(fullText(waited[0]).includes(reply) && /Still running: j2/.test(fullText(waited[0])), `${name}: and carries the reply and the job's line (${fullText(waited[0]).slice(0, 500)})`);
  await turn(a, `[call agent_kill ${JSON.stringify({ id: wid })}]`);
  await wakeWait(() => jobById(w.path, "j2")?.ended, 40000);
  a.s.close();
  await nextServer();
}
const tj6 = () => jobWakesWorker("tj6", 120000);
const tj6b = () => jobWakesWorker("tj6b", 4000);

// ---- the review tool, served by the server (server/review-callers.ts, server/spec-work/) ----------------------------
// Who is offered `spec_review`, whose call the server takes it for, and a reviewer's seat through everything that ends
// or replaces a process. What each operation says and saves is server/spec-work's own tests'.
const RV_DRAFT = "rules";
/** A project with a draft that changes two promises under one agreed line, in the trial's folder: made by the spec tools, so they take it. */
function reviewProject(root = proj, { draft = true, name = RV_DRAFT } = {}) {
  const put = (rel, body) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  };
  const words = (at, more) => { for (const n of ["prices", "tax"]) put(`${at}/claims/shop/${n}.md`, `# \u00a7shop/${n} \u2014 ${n}\n\nThe ${n} is shown${more}.\n`); };
  put(`.sova/spec/${ROOT_FILE}`, `${JSON.stringify({ formatVersion: 2, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, claims: CLAIMS_POINTER }, null, 2)}\n`);
  for (const n of ["prices", "tax"]) {
    put(`${n}.txt`, n);
    put(`.sova/spec/claims/shop/${n}.json`, `${JSON.stringify({ [`\u00a7shop/${n}`]: { kind: "behavior", authority: "accepted", code: [`${n}.txt`], requires: [] } }, null, 2)}\n`);
  }
  words(".sova/spec", "");
  if (!draft) return;
  execFileSync(process.execPath, [join(ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), "new", name, "--root", root, "--json", "--write"], { stdio: ["ignore", "ignore", "inherit"] });
  const at = `.sova/spec/drafts/${name}`;
  words(`${at}/spec`, " in words");
  put(`${at}/agreed.md`, 'Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-000000000001.\n\n- A1. You said (bbbb2222): "in words".\n');
}
const rv = (o) => `[call spec_review ${JSON.stringify(o)}]`;
const rvText = (e) => (e ? `${e.message.isError ? "ERROR " : ""}${(e.message.content ?? []).map((x) => x.text ?? "").join("")}` : "no result");
const rvShort = (e) => rvText(e).replace(/\s+/g, " ").slice(0, 200);
const rvResults = (path) => toolResults(path).filter((e) => e.message.toolName === "spec_review");
const rvSpec = (path, on) => post(`/api/mode?path=${encodeURIComponent(path)}`, { minorModes: on ? ["spec"] : [] });
/** Whether the chat's process was offered the tool, by its newest model request. */
const rvOffered = (path) => mockLog(mock.log).filter((e) => e.scenario && e.pid === chatPid(path)).at(-1)?.reviewTool === true;
const rvLines = () => {
  const dir = join(sova, "spec-work");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("wk_")).flatMap((f) => readLines(join(dir, f))) : [];
};
const rvById = (path, id, ms = 30000) => workerOf(path, (x) => x.parent?.workerId === id && existsSync(x.path), ms);
async function rvChat(on = true) {
  const o = await newChat();
  if (on) await rvSpec(o.path, true);
  return o;
}
async function rvSpawn(o, spec, id) {
  const t = await turn(o, `[call agent_spawn ${JSON.stringify({ model: "trial/m1", ...spec })}]`);
  if (!t[0] || t[0].message.isError) return { refused: rvText(t[0]) };
  return rvById(o.path, id);
}
/** The chat steers a worker; the results its review calls then had. */
async function rvSteer(o, w, text, n = 1) {
  const had = rvResults(w.path).length;
  const t = await turn(o, `[call agent_steer ${JSON.stringify({ id: w.parent.workerId, message: text })}]`);
  if (t[0]?.message.isError) return [t[0]];
  await waitFor(() => rvResults(w.path).length >= had + n, 60000, 200);
  return rvResults(w.path).slice(had);
}
const rvDone = (w, n) => waitFor(() => rvResults(w.path).length >= n, 60000, 200);
const versionIn = (e) => /report with version ([\w-]+)/.exec(rvText(e))?.[1];
const rvReport = (version) => rv({ op: "report", version, result: "matches", tried: [{ how: "read", what: "prices.txt" }] });
const seatOf = (path, id) => workerRecords(path).findLast((x) => x.parent.workerId === id)?.spec.served?.seat;

async function trv1() {
  reviewProject();
  const o = await rvChat(false);
  let r = await turn(o, rv({ op: "plan" }));
  R.check(!rvOffered(o.path) && /not found/i.test(rvText(r[0])), `trv1: Spec off, the chat has no review tool (${rvShort(r[0])})`);
  await rvSpec(o.path, true);
  r = await turn(o, `${rv({ op: "plan" })} ${rv({ op: "take" })}`);
  R.check(rvOffered(o.path) && !r[0].message.isError, `trv1: Spec on, the chat divides the review (${rvShort(r[0])})`);
  R.check(r[1]?.message.isError, `trv1: the chat itself takes no work (${rvShort(r[1])})`);

  const b = await rvSpawn(o, { name: "builder", prompt: `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}` }, "ag_01");
  await rvDone(b, 2);
  r = rvResults(b.path);
  R.check(r[0]?.message.isError && versionIn(r[1]), `trv1: a builder takes nothing, and may begin a review of its own (${rvShort(r[0])} | ${rvShort(r[1])})`);
  R.check(seatOf(o.path, "ag_01") === undefined, "trv1: a builder has no seat on its record");
  // A change made by shell is the builder's own once it says so with its reason, and only then.
  const changes = () => entries(b.path).filter((e) => e.type === "custom" && e.customType === "sova-spec-history" && e.data?.kind === "change");
  const claim = join(proj, `.sova/spec/drafts/${RV_DRAFT}/spec/claims/shop/tax.md`);
  await turn(o, `[call agent_steer ${JSON.stringify({ id: "ag_01", message: `[call bash ${JSON.stringify({ command: `printf '\\nWithout cents.\\n' >> '${claim}'` })}]` })}]`);
  await waitFor(() => /Without cents/.test(readFileSync(claim, "utf8")), 30000, 200);
  await sleep(1500);
  const before = changes().length, why = rv({ op: "intent", draft: RV_DRAFT, id: "\u00a7shop/tax", reason: "It was agreed.", authored: true });
  r = await rvSteer(o, b, `${why} ${why}`, 2);
  await sleep(500);
  R.check(before === 0 && !r[0]?.message.isError && changes().length === 1 && /Without cents/.test(changes()[0].data.after), `trv1: a change by shell is on the builder's record once it says it made it (${before} then ${changes().length}; ${rvShort(r[0])})`);

  await post(`/api/sandbox?path=${encodeURIComponent(o.path)}`, { state: "on" });
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: rv({ op: "take" }) }, "ag_02");
  if (!R.check(v && !v.refused, `trv1: a sandboxed reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 1);
  R.check(!rvResults(v.path)[0]?.message.isError && seatOf(o.path, "ag_02")?.duty === "alone", `trv1: it takes the work from its seat (${rvShort(rvResults(v.path)[0])})`);
  R.check(v.spec.builtins && !v.spec.builtins.includes("edit") && !v.spec.builtins.includes("write"), `trv1: it has no tool that edits (${v.spec.builtins})`);
  r = await rvSteer(o, v, rv({ op: "begin", id: "\u00a7shop/prices" }));
  const version = versionIn(r[0]);
  R.check(version, `trv1: it begins what it was given (${rvShort(r[0])})`);
  // Another worker reports under that version: it is the reviewer's.
  r = await rvSteer(o, b, rvReport(version));
  R.check(r[0]?.message.isError, `trv1: nobody reports what another began (${rvShort(r[0])})`);
  r = await rvSteer(o, v, `${rvReport(version)} ${rvReport(version)}`, 2);
  const saved = rvLines().filter((l) => l.kind === "review");
  R.check(!r[0]?.message.isError && saved.length === 1 && saved[0].by.worker === "ag_02" && saved[0].by.duty === "alone", `trv1: its report is saved once, as its own (${r.map(rvShort).join(" | ")}; ${saved.length} saved, by ${JSON.stringify(saved[0]?.by)})`);

  // What can't be started is the call's own answer, and leaves nothing behind.
  const had = workerRecords(o.path).length;
  const tries = [["a fork", { fork: true }], ["a draft that isn't there", { review: "prices" }], ["the worktree's own config", { useWorktreeConfig: true }]];
  for (const [what, more] of tries) {
    const x = await rvSpawn(o, { name: "no", review: RV_DRAFT, prompt: "go", ...more }, "ag_99");
    R.check(x?.refused && workerRecords(o.path).length === had, `trv1: ${what}: refused at once, no worker (${String(x?.refused).slice(0, 160)})`);
  }
  // A chat in a folder without the draft asks for a review of it.
  const other = join(scratch, "other");
  reviewProject(other, { draft: false });
  const { path } = await c.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: other }) });
  const p = await openOn(path);
  await rvSpec(path, true);
  const x = await rvSpawn(p, { name: "stranger", review: RV_DRAFT, prompt: "go" }, "ag_01");
  R.check(x?.refused && workerRecords(path).length === 0, `trv1: a chat that doesn't have the draft gets no reviewer (${String(x?.refused).slice(0, 160)})`);

  // A worker of a chat with Spec off, and a Claude Code reviewer.
  const q = await rvChat(false);
  const w = await rvSpawn(q, { name: "off", prompt: rv({ op: "begin", id: "\u00a7shop/tax" }) }, "ag_01");
  await waitFor(() => rvResults(w.path).length || toolResults(w.path).length, 60000);
  R.check(!rvOffered(w.path) && !versionIn(toolResults(w.path)[0]), `trv1: a worker of a chat with Spec off has none (${rvShort(toolResults(w.path)[0])})`);
  const cc = await rvSpawn(o, { name: "claude", backend: "claude-code", model: undefined, review: RV_DRAFT, prompt: '[fake-tool spec_review {"op":"begin","id":"\u00a7shop/tax"}]' }, "ag_03");
  await rvDone(cc, 1);
  R.check(rvResults(cc.path).length === 1 && seatOf(o.path, "ag_03")?.duty === "alone", `trv1: a Claude Code reviewer's call arrives as its own (${rvShort(rvResults(cc.path)[0])})`);
}

async function trv2() {
  reviewProject();
  trialLibrary({
    coordinator: { role: "coordinator", primary: { backend: "pi", model: "trial/m1" }, fallback: null, instructions: "" },
    monitor: { role: "monitor", primary: { backend: "pi", model: "trial/m1" }, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 5 }, instructions: rv({ op: "status" }) },
    handover: { retireTimeoutMinutes: 1 },
  });
  const o = await rvChat();
  await turn(o, rv({ op: "plan" }));
  const t = await turn(o, `[call team_create ${JSON.stringify({ name: "check", objective: "review", review: RV_DRAFT, members: [{ role: "alpha", model: "trial/m1" }, { role: "omega", model: "trial/m1", last: true }] })}]`);
  if (!R.check(!t[0]?.message.isError, `trv2: a review team is created (${rvShort(t[0])})`)) return;
  await waitFor(() => workerRecords(o.path).length === 4, 30000);
  const roleOf = (x) => JSON.parse(x.spec.env.PI_SUBAGENTS_TEAM_MEMBER ?? "{}").role;
  const byRole = (role) => workerRecords(o.path).find((x) => roleOf(x) === role);
  const duties = Object.fromEntries(workerRecords(o.path).map((x) => [roleOf(x), x.spec.served?.seat?.duty ?? null]));
  R.check(duties.coordinator === "coordinator" && duties.alpha === "reviewer" && duties.omega === "last" && duties.monitor === null, `trv2: each member's part is on its record (${JSON.stringify(duties)})`);
  const co = byRole("coordinator"), al = byRole("alpha"), mo = byRole("monitor");
  let r = await rvSteer(o, co, `${rv({ op: "status" })} ${rv({ op: "take" })}`, 2);
  R.check(!r[0]?.message.isError && r[1]?.message.isError, `trv2: the coordinator reads how far it is and takes no work (${r.map(rvShort).join(" | ")})`);
  await waitFor(() => toolResults(mo.path).length, 20000);
  R.check(!rvOffered(mo.path) && !rvResults(mo.path).some((e) => !e.message.isError), `trv2: the monitor has no review tool (${rvShort(toolResults(mo.path)[0])})`);
  r = await rvSteer(o, al, `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}`, 2);
  const version = versionIn(r[1]);
  R.check(version, `trv2: a member takes a group with its first instruction (${r.map(rvShort).join(" | ")})`);

  // Its successor: a seat of its own, and the old one's work is free for it.
  await turn(o, `[call agent_kill ${JSON.stringify({ id: al.parent.workerId })}]`);
  await turn(o, `[call agent_steer ${JSON.stringify({ id: co.parent.workerId, message: '[call team_succeed {"role":"alpha"}]' })}]`);
  const a2 = await workerOf(o.path, (x) => roleOf(x) === "alpha-2", 60000);
  if (!R.check(a2, "trv2: the reviewer's successor starts")) return;
  const old = seatOf(o.path, al.parent.workerId), next = seatOf(o.path, a2.parent.workerId);
  R.check(next && next.id !== old.id && next.replaces === old.id && next.duty === "reviewer", `trv2: with a new seat that replaces the old one (${JSON.stringify(next)})`);
  await sleep(3000);
  r = await rvSteer(o, a2, `${rvReport(version)} ${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}`, 3);
  R.check(r[0]?.message.isError && !r[1]?.message.isError && versionIn(r[2]), `trv2: it can't finish what the old one began, and takes the same work anew (${r.map(rvShort).join(" | ")})`);

  await turn(o, `[call agent_kill ${JSON.stringify({ id: co.parent.workerId })}]`);
  const ts = await turn(o, '[call team_succeed {"team":"check","role":"coordinator"}]');
  const c2 = await workerOf(o.path, (x) => roleOf(x) === "coordinator-2", 60000);
  if (!R.check(c2, `trv2: the coordinator's successor starts (${rvShort(ts[0])})`)) return;
  await sleep(3000);
  r = await rvSteer(o, c2, rv({ op: "status" }));
  R.check(!r[0]?.message.isError && seatOf(o.path, c2.parent.workerId)?.duty === "coordinator", `trv2: it runs the review (${rvShort(r[0])})`);
}

async function trv3() {
  reviewProject();
  let o = await rvChat();
  await turn(o, rv({ op: "plan" }));
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: rv({ op: "take" }) }, "ag_01");
  if (!R.check(v && !v.refused, `trv3: a reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 1);
  const seat = seatOf(o.path, "ag_01")?.id, pid = chatPid(v.path);
  const again = async (when, id) => {
    const r = await rvSteer(o, v, rv({ op: "begin", id }));
    R.check(versionIn(r[0]) && seatOf(o.path, "ag_01")?.id === seat, `trv3: ${when}: the reviewer goes on in its seat (${rvShort(r[0])})`);
    return versionIn(r[0]);
  };
  const reopen = async () => {
    o.s.close();
    return { path: o.path, s: await chat(c, o.path) };
  };
  const first = await again("before anything", "\u00a7shop/prices");
  await quietReload(o.path, chatPid(o.path));
  o = await reopen();
  R.check(await again("after its chat reloaded", "\u00a7shop/prices") === first && chatPid(v.path) === pid, "trv3: in the same process, with the version it had");
  o.s.close();
  await restart();
  o = { path: o.path, s: await chat(c, o.path) };
  R.check(await again("after the server restarted", "\u00a7shop/prices") === first && chatPid(v.path) === pid, "trv3: in the same process, with the version it had");
  let r = await turn(o, rv({ op: "status" }));
  R.check(!r[0]?.message.isError, `trv3: its chat goes on too (${rvShort(r[0])})`);
  process.kill(chatPid(v.path), "SIGKILL");
  await sleep(4000);
  await again("after its process was killed", "\u00a7shop/tax");
  await turn(o, '[call agent_kill {"id":"ag_01"}]');
  await quietReload(o.path, chatPid(o.path));
  o = await reopen();
  r = await turn(o, '[call agent_resume {"id":"ag_01"}]', 120000);
  R.check(!r[0]?.message.isError, `trv3: it is resumed (${rvShort(r[0])})`);
  await again("resumed", "\u00a7shop/tax");
  // Spec turned off: the chat has the tool no more, without a new process.
  await rvSpec(o.path, false);
  r = await turn(o, rv({ op: "status" }));
  R.check(!rvOffered(o.path) && r[0]?.message.isError, `trv3: Spec off again, the chat has none (${rvShort(r[0])})`);
}

const rvAlign = (...ops) => `[call align ${JSON.stringify({ ops })}]`;
const rvDiffers = (built) => ({ kind: "differs", line: "A1", agreed: "in words", built, why: "Nobody built it." });
const rvAsk = (topic, finding) => ({ topic, ask: "Fine?", spec: "\u00a7shop/prices", finding, options: [{ label: "Accept it as built", tradeoff: "It stays.", outcome: "accept" }, { label: "Change it", tradeoff: "It takes a while.", outcome: "change" }], recommendation: { choice: "Change it", why: "It was agreed." } });
const rvCard = (ids) => ({ op: "create", title: `${ids.length} places where this work differs from what you agreed`, summary: "Matches 1 of 2.", differences: RV_DRAFT, questions: ids.map((f, i) => rvAsk(["Numbers", "Icons", "Colors"][i], f)) });
/** What the work's record has of its card, in order. */
const rvKinds = () => rvLines().flatMap((l) => (l.kind === "answer" ? l.items.map((x) => x.step) : ["card", "sent"].includes(l.kind) ? [l.kind] : []));
const rvFinds = () => rvLines().filter((l) => l.kind === "review").flatMap((l) => (l.found ?? []).map((f) => f.id));

/** A card of differences, from a review's finding to the worker who changes it, and into the work's record. */
async function trv4() {
  reviewProject();
  const o = await rvChat(false);
  const modes = (...on) => post(`/api/mode?path=${encodeURIComponent(o.path)}`, { minorModes: on });
  await modes("align", "spec");
  // The list names another chat, so the draft is this one's only once it changed it itself.
  await turn(o, "say ok");
  await sleep(1500);
  R.check(rvLines().length === 0, "trv4: a turn of a chat that only looks on saves nothing of the draft");
  await turn(o, `[call write ${JSON.stringify({ path: join(proj, `.sova/spec/drafts/${RV_DRAFT}/spec/claims/shop/tax.md`), content: "# \u00a7shop/tax \u2014 tax\n\nThe tax is shown in full words.\n" })}]`);
  R.check(await waitFor(() => rvLines().some((l) => l.kind === "snapshot"), 15000, 200), "trv4: what the draft holds is saved at the end of the turn that changed it");
  await turn(o, rv({ op: "plan" }));
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}` }, "ag_01");
  if (!R.check(v && !v.refused, `trv4: a reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 2);
  let r = await rvSteer(o, v, rv({ op: "report", version: versionIn(rvResults(v.path)[1]), result: "differs", tried: [{ how: "read", what: "prices.txt" }], found: ["numbers", "icons", "colors"].map(rvDiffers) }));
  const finds = rvFinds();
  if (!R.check(!r[0]?.message.isError && finds.length === 3, `trv4: it finds three differences (${rvShort(r[0])})`)) return;

  r = await turn(o, rvAlign(rvCard(["find_none-such"])));
  R.check(r[0]?.message.isError && rvKinds().length === 0, `trv4: a question about no difference of this work: no card, nothing on record (${rvShort(r[0])})`);
  r = await turn(o, rvAlign(rvCard(finds)));
  if (!R.check(!r[0]?.message.isError && rvKinds().join() === "card,asked,asked,asked", `trv4: the card is made and on record (${rvShort(r[0])}; ${rvKinds()})`)) return;
  r = await turn(o, rvAlign(rvCard(finds)));
  R.check(r[0]?.message.isError && /al_1/.test(rvText(r[0])), `trv4: a second card for the same work is refused, naming the first (${rvShort(r[0])})`);

  // A partial go-ahead, then a later answer: only the released one is handed over.
  await turn(o, rvAlign({ op: "decide", q: "q1", decision: "Change it: whole words", basis: "stated", outcome: "change" }, { op: "status", to: "implementing" }));
  await turn(o, rvAlign({ op: "decide", q: "q2", decision: "Change it: no icons at all", basis: "stated", outcome: "change" }));
  R.check(rvKinds().slice(4).join() === "given,released,given", `trv4: the released answer is on record as released, the later one as given (${rvKinds().slice(4)})`);
  const b = await rvSpawn(o, { name: "Ann", prompt: "say ok" }, "ag_02");
  const t = await turn(o, `[call team_create ${JSON.stringify({ name: "fixers", objective: "fix", members: [{ role: "hands", model: "trial/m1" }] })}]`);
  const co = await workerOf(o.path, (x) => JSON.parse(x.spec.env.PI_SUBAGENTS_TEAM_MEMBER ?? "{}").role === "coordinator", 30000);
  for (const [who, w] of [["a single worker", b], ["a team's coordinator", co]]) {
    const has = JSON.stringify(w?.spec ?? {});
    R.check(has.includes("Change it: whole words") && has.includes(finds[0]) && /waiting for the user's go-ahead/.test(has) && !has.includes("no icons at all"), `trv4: ${who} is handed the released answer whole, the later one only as waiting (${w ? "started" : `none: ${rvShort(t[0])}`})`);
  }
  // Who has the change, by the record, and its result as that fix.
  r = await turn(o, rvAlign({ op: "fix", q: "q2", step: "sent", worker: "ag_02" }));
  R.check(r[0]?.message.isError, `trv4: no fix for an answer that isn't released (${rvShort(r[0])})`);
  r = await turn(o, rvAlign({ op: "fix", q: "q1", step: "sent", worker: "ag_77" }));
  R.check(r[0]?.message.isError && !rvKinds().includes("sent"), `trv4: nor for a worker nobody knows (${rvShort(r[0])})`);
  r = await turn(o, rvAlign({ op: "fix", q: "q1", step: "sent", worker: "reviewer" }));
  R.check(/reviewer reviews this work, so it can't have a change to make/.test(rvText(r[0])) && r[0]?.message.isError && !rvKinds().includes("sent"), `trv4: nor for the one who reviews the work (${rvShort(r[0])})`);
  r = await turn(o, rvAlign({ op: "fix", q: "q1", step: "sent", worker: "ag_02" }));
  const sent = rvLines().filter((l) => l.kind === "sent");
  R.check(!r[0]?.message.isError && sent.length === 1 && sent[0].items[0].name === "Ann", `trv4: the change is on record as Ann's (${rvShort(r[0])}; ${JSON.stringify(sent[0]?.items)})`);
  // Given to a worker in the very turn that starts it, before the chat's list has it: by its name all the same.
  r = await turn(o, `[call agent_spawn ${JSON.stringify({ model: "trial/m1", name: "Cleo", prompt: "say ok" })}] ${rvAlign({ op: "fix", q: "q1", step: "sent", worker: "Cleo" })}`);
  const names = () => rvLines().filter((l) => l.kind === "sent").map((l) => l.items[0].name).join();
  R.check(!r[1]?.message.isError && names() === "Ann,Cleo", `trv4: a worker started in the same turn has it by its name (${names()}; ${rvShort(r[1])})`);
  await turn(o, rvAlign({ op: "fix", q: "q1", step: "sent", worker: "ag_02" }));
  r = await rvSteer(o, b, rv({ op: "result", results: [{ id: "\u00a7shop/prices", result: "met", fixes: finds[0] }] }));
  R.check(!r[0]?.message.isError, `trv4: Ann records her result as that fix (${rvShort(r[0])})`);
  r = await rvSteer(o, b, rv({ op: "result", results: [{ id: "\u00a7shop/prices", result: "met", fixes: finds[1] }] }));
  R.check(r[0]?.message.isError, `trv4: and not as a fix nobody gave her (${rvShort(r[0])})`);

  // Spec off: the card is align's, and still goes on record.
  await modes("align");
  await turn(o, rvAlign({ op: "decide", q: "q3", decision: "Accept it as built", basis: "stated", outcome: "accept" }));
  R.check(rvKinds().at(-1) === "released" && rvKinds().filter((k) => k === "released").length === 3, `trv4: with Spec off the last answer releases all, on record too (${rvKinds().slice(-4)})`);
  await modes("align", "spec");

  // A record nobody can read: what is there is still answered, and what only the record can judge isn't taken.
  const file = join(sova, "spec-work", readdirSync(join(sova, "spec-work")).find((f) => f.startsWith("wk_")));
  appendFileSync(file, "not a line\n");
  r = await turn(o, `${rvAlign({ op: "edit_doc", summary: "Matches 1 of 2, 3 differ." })} ${rvAlign({ op: "fix", q: "q2", step: "sent", worker: "ag_02" })} ${rv({ op: "status" })}`);
  R.check(!r[0]?.message.isError && /not in the record of its work/.test(rvText(r[0])), `trv4: a damaged record: the card is saved and says it isn't on record (${rvShort(r[0])})`);
  R.check(r[1]?.message.isError && /can't be checked/.test(rvText(r[1])), `trv4: who has a change isn't taken (${rvShort(r[1])})`);
  const had = workerRecords(o.path).length;
  const x = await rvSpawn(o, { name: "late", review: RV_DRAFT, prompt: "go" }, "ag_99");
  R.check(x?.refused && workerRecords(o.path).length === had, `trv4: no reviewer is started on it: the server's own answer, no worker (${String(x?.refused).slice(0, 200)})`);
}

/** A report whose answer was lost with the server: unknown to the reviewer, saved once however often it is made. */
async function trv5() {
  await teardown();
  await boot({ extra: { SOVA_CHAT_TEST_SERVED: "1", SOVA_CHAT_TEST_ACT_DELAY_MS: "4000" } });
  reviewProject();
  const o = await rvChat();
  await turn(o, rv({ op: "plan" }));
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}` }, "ag_01");
  if (!R.check(v && !v.refused, `trv5: a reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 2);
  const version = versionIn(rvResults(v.path)[1]);
  const saved = () => rvLines().filter((l) => l.kind === "review").length;
  prompt(o.s, `[call agent_steer ${JSON.stringify({ id: "ag_01", message: rvReport(version) })}]`);
  await waitFor(() => saved() === 1, 60000, 50);
  o.s.close();
  await restart();
  await rvDone(v, 3);
  R.check(/outcome is unknown/.test(rvText(rvResults(v.path)[2])), `trv5: the server went after the review was saved: its outcome is unknown to the reviewer (${rvShort(rvResults(v.path)[2])})`);
  const p = { path: o.path, s: await chat(c, o.path) };
  const r = await rvSteer(p, v, rvReport(version));
  R.check(!r[0]?.message.isError && saved() === 1, `trv5: made again it gets its answer, and one review is on record (${rvShort(r[0])}; ${saved()})`);
}

/** The same card over time: an answer changed, a second round, the chat rewound, and a difference that was never one. */
async function trv6() {
  reviewProject();
  const o = await rvChat(false);
  await post(`/api/mode?path=${encodeURIComponent(o.path)}`, { minorModes: ["align", "spec"] });
  await turn(o, rv({ op: "plan" }));
  const read = { tried: [{ how: "read", what: "prices.txt" }] };
  const begins = `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}`;
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: begins }, "ag_01");
  if (!R.check(v && !v.refused, `trv6: a reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 2);
  await rvSteer(o, v, rv({ op: "report", version: versionIn(rvResults(v.path)[1]), result: "differs", ...read, found: ["numbers", "icons"].map(rvDiffers) }));
  const [one, two] = rvFinds();
  let r;
  for (const id of ["\u00a7shop/tax", "A1", "journey"]) {
    r = await rvSteer(o, v, `${rv({ op: "take" })} ${rv({ op: "begin", id })}`, 2);
    await rvSteer(o, v, rvReport(versionIn(r[1])));
  }
  r = await turn(o, rvAlign(rvCard([one, two])));
  if (!R.check(!r[0]?.message.isError && two, `trv6: a card for its two differences (${rvShort(r[0])})`)) return;
  const said = (q, decision, outcome = "change") => rvAlign({ op: "decide", q, decision, basis: "stated", outcome });
  const go = rvAlign({ op: "status", to: "implementing" });
  const handed = async (id) => JSON.stringify((await rvSpawn(o, { name: `w-${id}`, prompt: "say ok" }, id))?.spec ?? {});

  // Changed after its go-ahead: it waits again.
  await turn(o, `${said("q1", "Change it: whole words")} ${go}`);
  r = await turn(o, `${rvAlign({ op: "reopen", q: "q1" })} ${said("q1", "Change it: short words")}`);
  let has = await handed("ag_02");
  R.check(!has.includes("short words") && !has.includes("whole words") && /waiting for the user's go-ahead/.test(has), `trv6: an answer changed after its go-ahead waits again, and no worker gets either (${r.map(rvShort).join(" | ")}; ${rvKinds()})`);
  await turn(o, go);
  has = await handed("ag_03");
  R.check(has.includes("short words"), "trv6: after another go-ahead a worker gets it");

  // Fixed, found again, asked again: a second round, with the first kept.
  await turn(o, rvAlign({ op: "fix", q: "q1", step: "sent", worker: "ag_03" }));
  const w = await rvById(o.path, "ag_03");
  r = await rvSteer(o, w, rv({ op: "result", results: [{ id: "\u00a7shop/prices", result: "met", fixes: one }] }));
  R.check(!r[0]?.message.isError, `trv6: the fix is recorded (${rvShort(r[0])})`);
  writeFileSync(join(proj, "prices.txt"), "prices, in short words");
  await turn(o, rv({ op: "again" }));
  r = await rvSteer(o, v, begins, 2);
  r = await rvSteer(o, v, rv({ op: "report", version: versionIn(r[1]), result: "differs", ...read, still: [one, two] }));
  R.check(!r[0]?.message.isError, `trv6: the next review finds the same difference (${rvShort(r[0])})`);
  r = await turn(o, `${rvAlign({ op: "reopen", q: "q1" })} ${rv({ op: "status" })}`);
  const at = entries(o.path).filter((e) => e.message?.role === "user").length;
  await turn(o, said("q1", "Accept it as built", "accept"));
  const round = () => rvLines().flatMap((l) => (l.kind === "answer" ? l.items : [])).filter((x) => x.find === one).at(-1);
  R.check(round()?.round === 2 && round()?.step === "given", `trv6: its question is reopened and answered in round 2 (${JSON.stringify(round())}; ${rvShort(r[0])})`);

  // Rewound to before that answer, and answered otherwise: the record goes on, and keeps both.
  const users = entries(o.path).filter((e) => e.message?.role === "user");
  const from = o.s.got.length;
  o.s.send({ type: "rewind", id: "rv", entryId: users[at].id });
  const back = await o.s.until((m) => m.type === "rewound" || m.type === "rewind_refused", 15000, "the rewind");
  R.check(back.type === "rewound" && o.s.got.length > from, `trv6: the chat is rewound (${JSON.stringify(back).slice(0, 200)})`);
  // That card has the question open; the record has the answer it lacks. A worker is told what the record has.
  has = await handed("ag_04");
  R.check(/Answered, waiting for the user's go-ahead[^-]*- q1 /.test(has) && !/Open \(not decided[^-]*- q1 /.test(has), `trv6: gone back, a worker is told q1 is answered and waits, as the record has it (${/Decided with the user[\s\S]{0,500}|Answered, waiting[\s\S]{0,300}/.exec(has)?.[0]})`);
  r = await turn(o, `${rvAlign({ op: "drop_question", q: "q1", reason: "Not needed." })} ${rvAlign({ op: "get" })}`);
  R.check(r[0]?.message.isError && /q1 can't be dropped from here: the record of this work has the user's answer "Accept it as built"/.test(rvText(r[0])) && /Decided: Accept it as built [^\n]*waits for the user's go-ahead/.test(rvText(r[1])) && round()?.step === "given", `trv6: gone back, the question can't be dropped over that answer, and get shows it (${r.map(rvShort).join(" | ")})`);
  r = await turn(o, said("q1", "Change it: once more"));
  const steps = rvLines().flatMap((l) => (l.kind === "answer" ? l.items : [])).filter((x) => x.find === one && x.round === 2).map((x) => x.step);
  R.check(!r[0]?.message.isError && steps.join() === "asked,given,replaced,given", `trv6: answered otherwise there, the first answer is on record as replaced (${steps}; ${rvShort(r[0])})`);

  // A second look says the other was never a difference: its question is to be dropped.
  r = await turn(o, rv({ op: "second_look", difference: two }));
  R.check(!r[0]?.message.isError, `trv6: the chat asks for a second look (${rvShort(r[0])})`);
  const v2 = await rvSpawn(o, { name: "other", review: RV_DRAFT, prompt: begins }, "ag_05");
  if (!R.check(v2 && !v2.refused, `trv6: another reviewer starts (${v2?.refused ?? ""})`)) return;
  await rvDone(v2, 2);
  r = await rvSteer(o, v2, rv({ op: "report", version: versionIn(rvResults(v2.path)[1]), result: "differs", ...read, still: [one], mistaken: [{ difference: two, why: "The icons were there before." }] }));
  R.check(!r[0]?.message.isError, `trv6: it says why it never was one (${rvResults(v2.path).map(rvShort).join(" | ")})`);
  r = await turn(o, `${rvAlign({ op: "edit_doc", summary: "Matches 1 of 2; one was no difference." })} ${rvAlign({ op: "drop_question", q: "q2", reason: "The icons were there before." })}`);
  R.check(/Drop each with drop_question and its reason, and name it in your reply: q2 \(The icons were there before\)/.test(rvText(r[0])) && !r[1]?.message.isError && !/Found by mistake/.test(rvText(r[1])), `trv6: the card's next call says so, until its question is dropped (${rvShort(r[0])} | ${rvShort(r[1])})`);
}

/** Alignment cards off: the reply asks, the user answers there, and the record has both. */
async function trv7() {
  reviewProject();
  const o = await rvChat();
  await turn(o, rv({ op: "plan" }));
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}` }, "ag_01");
  if (!R.check(v && !v.refused, `trv7: a reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 2);
  await rvSteer(o, v, rv({ op: "report", version: versionIn(rvResults(v.path)[1]), result: "differs", tried: [{ how: "read", what: "prices.txt" }], found: ["numbers", "icons"].map(rvDiffers) }));
  const finds = rvFinds();
  let r = await turn(o, rv({ op: "shown", questions: finds.map((difference) => ({ difference })) }));
  const asked = rvLines().find((l) => l.kind === "answer");
  const reply = entries(o.path).findLast((e) => e.message?.role === "assistant");
  const tied = () => rvLines().filter((l) => l.kind === "reply");
  await waitFor(() => tied().length, 10000, 100);
  R.check(!r[0]?.message.isError && asked && tied().length === 1 && tied()[0].of === asked.seq && tied()[0].entry === reply.id, `trv7: what the reply asks is on record, tied to that reply (${rvShort(r[0])}; ${JSON.stringify(tied())}, ${reply?.id})`);
  // The user's own message carries the call here: the scripted model has no other way to be told.
  r = await turn(o, rv({ op: "answer", answers: [{ difference: finds[0], choice: "change", text: "Change it", released: true }, { difference: finds[1], choice: "accept", text: "Keep it" }] }));
  const said = rvLines().filter((l) => l.kind === "answer").flatMap((l) => l.items).filter((x) => x.step !== "asked");
  const mine = entries(o.path).findLast((e) => e.message?.role === "user");
  R.check(!r[0]?.message.isError && said.map((x) => x.step).join() === "given,released,given" && said.every((x) => x.source.from === "reply" && JSON.stringify(x.source).includes(mine.id)), `trv7: each answer is on record with the user's message it came from (${rvShort(r[0])}; ${JSON.stringify(said.map((x) => [x.step, x.source]))})`);
  r = await turn(o, `${rv({ op: "sent", differences: [finds[1]], to: "me" })} ${rv({ op: "sent", differences: [finds[0]], to: "me" })}`);
  R.check(r[0]?.message.isError && !r[1]?.message.isError, `trv7: only a released change is given to somebody (${r.map(rvShort).join(" | ")})`);
  await sleep(1500);
  R.check(tied().length === 1, "trv7: later turns tie nothing more");

  // The accept, once the user goes ahead: the decision goes on the promise with the command the answer gives, and that settles it.
  const listed = () => JSON.parse(readFileSync(join(proj, `.sova/spec/drafts/${RV_DRAFT}/spec/claims/shop/prices.json`), "utf8"))["\u00a7shop/prices"];
  r = await turn(o, rv({ op: "write_open" }));
  R.check(finds.every((f) => listed().openFindings?.includes(f)), `trv7: both stand as open on the promise's record (${JSON.stringify(listed().openFindings)}; ${rvShort(r[0])})`);
  r = await turn(o, rv({ op: "answer", answers: [{ difference: finds[1], choice: "accept", text: "Keep it", released: true }] }));
  const command = rvText(r[0]).match(/node "\$core\/sova-spec-draft\.mjs" decision .*--write/)?.[0];
  if (!R.check(command, `trv7: a released accept comes with the command that records it (${rvShort(r[0])})`)) return;
  const openNow = async () => /Open differences:[\s\S]*/.exec(rvText((await turn(o, rv({ op: "status" })))[0]))?.[0] ?? "";
  let open = await openNow();
  R.check(open.includes(finds[1]), `trv7: accepted, and not settled before its decision is on the promise (${open.replace(/\s+/g, " ").slice(0, 300)})`);
  const ran = await turn(o, `[call bash ${JSON.stringify({ command: `core='${join(ROOT, "pi-config/extensions/spec/core")}'; ${command}` })}]`);
  R.check(!ran[0]?.message.isError && listed().decisions?.length === 1, `trv7: the chat runs it as it stands (${rvShort(ran[0])})`);
  open = await openNow();
  R.check(open.includes(finds[0]) && !open.includes(finds[1]), `trv7: that settles it, and only it (${open.replace(/\s+/g, " ").slice(0, 300)})`);
  await turn(o, rv({ op: "write_open" }));
  R.check(listed().openFindings?.join() === finds[0], `trv7: and it is off the promise's list (${JSON.stringify(listed().openFindings)})`);

  // The work's folder cleaned away: the other is answered anew all the same, and its decision waits for a follow-up's draft.
  rmSync(join(proj, `.sova/spec/drafts/${RV_DRAFT}`), { recursive: true, force: true });
  r = await turn(o, `${rv({ op: "shown", questions: [{ difference: finds[0] }] })} ${rv({ op: "answer", answers: [{ difference: finds[0], choice: "accept", text: "Leave it", released: true }] })}`);
  const last = rvLines().flatMap((l) => (l.kind === "answer" ? l.items : [])).filter((x) => x.find === finds[0]).at(-1);
  R.check(!r[0]?.message.isError && /draft is gone, so its decision has no place yet/.test(rvText(r[1])) && last?.step === "released" && last.choice === "accept", `trv7: with the draft gone the user's answer is still taken (${r.map(rvShort).join(" | ")})`);
}

/** Two chats on one draft, and a card a worker's task only names. */
async function trv8() {
  reviewProject();
  const two = async () => {
    const o = await rvChat(false);
    await post(`/api/mode?path=${encodeURIComponent(o.path)}`, { minorModes: ["align", "spec"] });
    return o;
  };
  const o = await two();
  await turn(o, rv({ op: "plan" }));
  const v = await rvSpawn(o, { name: "reviewer", review: RV_DRAFT, prompt: `${rv({ op: "take" })} ${rv({ op: "begin", id: "\u00a7shop/prices" })}` }, "ag_01");
  if (!R.check(v && !v.refused, `trv8: a reviewer starts (${v?.refused ?? ""})`)) return;
  await rvDone(v, 2);
  await rvSteer(o, v, rv({ op: "report", version: versionIn(rvResults(v.path)[1]), result: "differs", tried: [{ how: "read", what: "prices.txt" }], found: ["numbers", "icons", "colors"].map(rvDiffers) }));
  const finds = rvFinds(), said = (q, decision) => rvAlign({ op: "decide", q, decision, basis: "stated", outcome: "change" });
  let r = await turn(o, rvAlign(rvCard(finds)));
  if (!R.check(!r[0]?.message.isError && finds.length === 3, `trv8: the first chat's card (${rvShort(r[0])})`)) return;

  // Named for reference: once the card is no longer being acted on, only a task that names it brings it.
  await turn(o, `${said("q1", "Change it: whole words")} ${rvAlign({ op: "status", to: "implementing" })}`);
  await turn(o, `${said("q2", "Change it: no icons at all")} ${rvAlign({ op: "status", to: "open" })}`);
  const handed = async (id, prompt) => JSON.stringify((await rvSpawn(o, { name: `w-${id}`, prompt }, id))?.spec ?? {});
  let has = await handed("ag_02", "say ok");
  R.check(has.length > 2 && !has.includes("whole words") && !has.includes("no icons at all"), "trv8: a worker whose task doesn't name the card gets none of it");
  has = await handed("ag_03", "Look at al_1, then say ok");
  R.check(/for reference only: not a build instruction/.test(has) && has.includes("Change it: whole words") && /waiting for the user's go-ahead/.test(has) && !has.includes("no icons at all"), "trv8: one whose task names it gets it for reference, the released answer whole and the later one only as waiting");
  const t = await turn(o, `[call team_create ${JSON.stringify({ name: "readers", objective: "Read al_1", members: [{ role: "hands", model: "trial/m1" }] })}]`);
  const role = (x) => JSON.parse(x.spec.env.PI_SUBAGENTS_TEAM_MEMBER ?? "{}").role;
  const co = await workerOf(o.path, (x) => role(x) === "coordinator", 30000), member = workerRecords(o.path).find((x) => role(x) === "hands");
  has = JSON.stringify(co?.spec ?? {});
  R.check(/for reference only: not a build instruction/.test(has) && has.includes("Change it: whole words") && !has.includes("no icons at all"), `trv8: so does a team's coordinator (${rvShort(t[0])})`);
  has = JSON.stringify(member?.spec ?? {});
  R.check(has.includes("for reference only and not to build from") && !has.includes("whole words"), "trv8: and its member only hears who holds it");

  // Another chat on the same draft: no card of its own while the first is there.
  const p = await two(), lines = rvLines().length;
  r = await turn(p, rvAlign(rvCard(finds)));
  R.check(r[0]?.message.isError && /Another chat has this work's card of differences \(al_1\)/.test(rvText(r[0])) && rvLines().length === lines, `trv8: a second chat's card is refused, naming the first, and nothing is on record (${rvShort(r[0])})`);
  await post("/api/sessions/archive", { path: o.path, archived: true });
  r = await turn(p, rvAlign(rvCard(finds)));
  const cards = rvLines().filter((l) => l.kind === "card");
  R.check(!r[0]?.message.isError && cards.length === 2 && cards[1].session !== cards[0].session, `trv8: once the first chat is archived the second takes the card over (${rvShort(r[0])})`);
  r = await turn(p, said("q1", "Change it: short words"));
  R.check(!r[0]?.message.isError, `trv8: and its answers count (${rvShort(r[0])})`);
  // The first chat comes back with its older card.
  await post("/api/sessions/archive", { path: o.path, archived: false });
  const back = await openOn(o.path), had = rvLines().length;
  r = await turn(back, said("q3", "Change it: no colors"));
  R.check(r[0]?.message.isError && /Another chat has this work's card/.test(rvText(r[0])) && rvLines().filter((l) => l.kind === "answer").flatMap((l) => l.items).every((x) => x.text !== "Change it: no colors"), `trv8: the first chat's answer on its replaced card is refused (${rvShort(r[0])}; ${rvLines().length - had} new lines)`);
}

/** A team started outside the worktrees that hold the agreed lists (two, each with a draft of its own): what its answer says, and what doing that gives. */
async function trv9() {
  reviewProject(proj, { draft: false });
  const git = (...a) => execFileSync("git", ["-C", proj, "-c", "user.name=trial", "-c", "user.email=trial@example.invalid", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "start");
  trialLibrary({
    coordinator: { role: "coordinator", primary: { backend: "pi", model: "trial/m1" }, fallback: null, instructions: "" },
    monitor: { role: "monitor", primary: { backend: "pi", model: "trial/m1" }, fallback: null, contextPct: 60, everyMinutes: 10, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 5 }, instructions: "" },
    handover: { retireTimeoutMinutes: 1 },
  });
  const o = await rvChat();
  const made = await turn(o, '[call worktree {"action":"create","name":"one"}] [call worktree {"action":"create","name":"two"}]');
  const trees = git("worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9)).slice(1);
  if (!R.check(trees.length === 2, `trv9: the chat has two worktrees (${made.map(rvShort).join(" | ")})`)) return;
  const [one, two] = trees;
  reviewProject(one);
  reviewProject(two, { name: "signs" });
  const roleOf = (x) => JSON.parse(x.spec.env.PI_SUBAGENTS_TEAM_MEMBER ?? "{}").role;
  const said = (e) => rvText(e).split("\n").filter((l) => /^Nothing of an agreed list/.test(l));
  const has = (x) => /A1\. You said/.test(JSON.stringify(x?.spec ?? {}));
  const team = async (name, members) => {
    const t = await turn(o, `[call team_create ${JSON.stringify({ name, objective: `Build what was agreed in ${one} and ${two}`, members: members.map((m) => ({ model: "trial/m1", ...m })) })}]`);
    await waitFor(() => workerRecords(o.path).some((x) => x.spec.env.PI_SUBAGENTS_TEAM_MEMBER?.includes(`"${name}"`) && roleOf(x) === "monitor"), 30000);
    return { t: t[0], of: (role) => workerRecords(o.path).find((x) => x.spec.env.PI_SUBAGENTS_TEAM_MEMBER?.includes(`"${name}"`) && roleOf(x) === role) };
  };
  const crew = await team("crew", [{ role: "alpha" }, { role: "beta" }]);
  let [line, ...more] = said(crew.t);
  R.check(line && !more.length && /handed to ag_01, ag_02, ag_03, /.test(line) && line.includes(`draft rules has one, in ${one}; draft signs has one, in ${two}.`) && /stop all its members/.test(line), `trv9: a team started outside both is told once that it got nothing, and where the lists are (${line ?? rvShort(crew.t)})`);
  R.check(!["coordinator", "alpha", "beta"].some((x) => has(crew.of(x))), "trv9: and none of them has a list");
  let r = await rvSteer(o, crew.of("alpha"), rv({ op: "result", draft: "rules", results: [{ id: "\u00a7shop/prices", result: "met" }] }));
  R.check(!r[0]?.message.isError && rvLines().some((l) => l.kind === "result"), `trv9: one that keeps running can record what it finished by naming the draft (${rvShort(r[0])})`);

  // What the line says to do: all of them stopped, and the team anew with the folders; one member is left outside again.
  r = await turn(o, '[call agent_kill {"ids":["ag_01","ag_02","ag_03","ag_04"]}]', 120000);
  R.check(!r[0]?.message.isError, `trv9: the whole team is stopped (${rvShort(r[0])})`);
  const again = await team("crew-2", [{ role: "alpha", cwd: one }, { role: "beta", cwd: two }, { role: "gamma" }]);
  const co = again.of("coordinator"), al = again.of("alpha"), be = again.of("beta"), ga = again.of("gamma");
  if (!R.check(co && al && be && ga, `trv9: the team anew (${rvShort(again.t)})`)) return;
  [line, ...more] = said(again.t);
  R.check(line && !more.length && line.includes(`handed to ${ga.parent.workerId}, `) && /stop that member, then add it anew/.test(line), `trv9: only the member left outside is named now (${line ?? rvShort(again.t)})`);
  R.check(has(co) && has(al) && has(be) && !has(ga) && /rules, signs/.test(rvText(again.t)), "trv9: its coordinator and the members in the folders have their list");
  // Its coordinator's briefs, and what the members then hold.
  const brief = (to) => `[call team_steer ${JSON.stringify({ to, message: "Build \u00a7shop/prices" })}]`;
  await turn(o, `[call agent_steer ${JSON.stringify({ id: co.parent.workerId, message: `${brief("alpha")} ${brief("beta")}` })}]`);
  const text = (x) => (existsSync(x.path) ? readFileSync(x.path, "utf8") : "");
  await waitFor(() => [al, be].every((x) => text(x).includes("Build \u00a7shop/prices")), 60000, 200);
  for (const [x, name] of [[al, "rules"], [be, "signs"]])
    R.check(text(x).includes(`draft=\\"${name}\\"`) && text(x).includes("The prices is shown in words.") && !text(x).includes("The tax is shown in words."), `trv9: ${roleOf(x)}'s brief brings its promise's words, from draft ${name} (${rvShort(toolResults(co.path)[0])})`);
  const late = await turn(o, `[call team_add ${JSON.stringify({ team: "crew-2", members: [{ role: "gamma-b", model: "trial/m1", cwd: one }] })}]`);
  await waitFor(() => again.of("gamma-b"), 20000);
  R.check(!said(late[0]).length && has(again.of("gamma-b")), `trv9: a member added anew in the folder has the list, and nothing more is said (${rvShort(late[0])})`);
}

const table = { tyourclick, trv9, trv1, trv2, trv3, trv4, trv5, trv6, trv7, trv8, t1: () => t1(), t1b, t1c, t1d, t1e, t2, t3, t4, t4fail, t6, t7, t8, t9, t10, t11, t11b, t11c, t12a, t12b, t12c, t12d, t13, t14, t15, t16, t17: () => t17(), t17c: () => t17(true), t18, t18b, t19, t19n, t20, t21, t21c, t21h, t21l, t21r: () => t21r(), t21rx: () => t21r("either"), tsend, tlost, t23, t24, t25, t27, trestart, tdefault, tmcp, tserverless, tstopchats, tw1, tw2, tw3, tw4, tw5, tw6, tw7, tw8, tj1, tj2, tj3, tj4, tj5, tj6, tj6b, hermetic, tprofile, plumbing, serve, real: () => t1(opt("model")) };
let code = 0;
let finished = null;
/** Stops the server, every chat process and the mock, and writes results.json; once. */
const finish = () =>
  (finished ??= (async () => {
    await teardown().catch(() => {});
    if (driver === "systemd")
      try {
        execFileSync("systemctl", ["--user", "stop", slice]);
      } catch {}
    mock.stop();
    await new Promise((ok) => (mock.child.exitCode !== null ? ok() : (mock.child.once("exit", ok), setTimeout(ok, 3000))));
    // Anything of the scratch dir still running (another agent dir a check made, the mock).
    const left = await sweep(scratch).catch(() => []);
    if (left.length) R.note(`end: stopped ${left.length} process(es) left under the scratch dir: ${left.map((p) => `${p.pid} ${p.cmd.slice(0, 80)}`).join("; ")}`);
    const file = R.save({ asked: checks, mode, driver, slice: driver === "systemd" ? slice : null, knobs: KNOBS });
    console.log(`\nresults: ${file}`);
    if (!argv.includes("--keep") && code === 0 && R.checks.every((x) => x.ok !== false)) rmSync(join(scratch, "agent"), { recursive: true, force: true });
  })());
// A runner stopped from outside (the integration test's timeout, ^C) still stops what it started:
// before, a check cut off this way left its chat and worker processes running (report-s4 item 9).
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"])
  process.once(sig, () => {
    if (!checks.includes("serve")) R.check(false, `the runner ran to its end`, `stopped by ${sig}`);
    console.log(`\nchat-runtime-trial: ${sig}, stopping what the trial started`);
    finish().finally(() => process.exit(code || (checks.includes("serve") && R.checks.every((x) => x.ok !== false) ? 0 : 1)));
  });
// And one whose parent is gone: run-tests.mjs SIGKILLs a test file that runs past its limit, which
// kills the integration test but not this runner (spawnSync's child). Orphaned, the runner stops what
// it started, and its output (a pipe to the dead test) never crashes it first (EPIPE).
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});
const parentAtStart = process.ppid;
setInterval(() => {
  if (process.ppid === parentAtStart) return;
  R.check(false, "the runner ran to its end", `its parent (${parentAtStart}) is gone`);
  finish().finally(() => process.exit(code || 1));
}, 2000).unref();
// So does one that throws where no check catches it (a full disk under a socket's handler, say).
process.once("uncaughtException", (e) => {
  R.check(false, "the runner ran to its end", String(e instanceof Error ? e.stack : e).slice(0, 400));
  finish().finally(() => process.exit(2));
});
try {
  await boot();
  for (const [i, name] of checks.entries()) {
    anotherCheck = i < checks.length - 1;
    console.log(`\n== ${name}`);
    const t0 = Date.now();
    try {
      await table[name]();
    } catch (e) {
      R.check(false, `${name}: ran to its end`, e instanceof Error ? e.message : String(e));
      // A check that threw may leave anything behind: start the next from a clean server.
      await teardown().catch(() => {});
      await boot().catch((err) => R.note(`reboot failed: ${err}`));
    }
    R.note(`${name}: ${Math.round((Date.now() - t0) / 1000)} s`);
  }
} catch (e) {
  console.error(`chat-runtime-trial: ${e instanceof Error ? e.stack : String(e)}`);
  code = 2;
} finally {
  await finish();
}
const failed = R.checks.filter((x) => x.ok === false).length;
console.log(failed ? `\n${failed} check(s) failed` : "\nevery check passed");
process.exit(code || (failed ? 1 : 0));

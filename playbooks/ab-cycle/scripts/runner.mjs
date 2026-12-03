#!/usr/bin/env node
// The A/B cycle's runner: every case on every test model in every arm of one round, each result one
// file (references/ledger.md). Resumable: a case with a result is skipped unless --again. Stops a
// model's queue at its first error, since a round on a missing model isn't the same round.
//
//   node runner.mjs <campaign> --round <n> [--arms A,B] [--models zai/glm-5.3@low,...] [--cases fail,pass|ids]
//                  [--parallel 2] [--timeout 300] [--again]
//
// An arm (rounds/<n>/arms.json) is run by its `how`:
//   sova     a fresh chat per case in the arm's test copy of Sova (url, agentDir, cwd; optional mode,
//            minorModes): created, set to the test model, sent the prompt, read back when it is idle
//   command  a shell command per case; {model} {effort} {promptFile} {case} {arm} are filled in, and
//            its stdout is the reply (or JSON {reply, tools, cost})
//   rescore  no run: the results of round `from` (arm `fromArm`, default the same id) are copied in
//
// A sova result records the judged turn's tool names (`tools`) and its calls (`calls`: [{name, args, isError}], args
// with lists sent as JSON text parsed). A case with `setup: {turns: [...], waitWorkers}` sends those prompts first in
// the same chat, each waited on until it settles (and until the chat's workers do, with waitWorkers); its result keeps
// them under `setup` (each turn's reply and calls, and the workers working when the case prompt went in), and checks
// read only the case prompt's turn.
//
// An arm with `reset` (true, or a ref; true uses its `ref`) has its worktree (`worktree`, else `cwd`) reset before each
// case: git reset --hard to the ref and git clean -fd (never -x; .agent excluded), and after each case its chat is asked
// to stop the workers it started. Such an arm runs its cases one at a time; arms run side by side.
//
// A round refuses to start (exit 3, naming the arm) when a test chat could read the subject's record:
// an arm whose cwd or worktree still holds .sova/ab/ or still has it in its HEAD commit (git shows an
// uncommitted delete), or that runs inside the campaign's own worktree, where the record is written
// (references/arms.md). A prediction naming an id that isn't a case, or a
// sealed case, stops it the same way.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { args, campaign, die, listDir, modelText, pickCases, pool, sleep, slug, sovaClient, writeJson } from "./lib.mjs";
import { parseArgs } from "./checks.mjs";
import { armRefusals, predictionProblems, projectOf } from "./record-lib.mjs";

const { pos, opt } = args();
if (!pos[0] || opt.round === undefined) die("usage: runner.mjs <campaign> --round <n> [--arms A,B] [--models m@effort,...] [--cases ...] [--parallel 2] [--timeout 300] [--again]", 3);
const K = campaign(pos[0]);
const n = Number(opt.round);
const allArms = K.arms(n);
const armIds = opt.arms ? String(opt.arms).split(",") : Object.keys(allArms);
for (const a of armIds) if (!allArms[a]) die(`round ${n} has no arm ${a} (arms.json: ${Object.keys(allArms).join(", ")})`, 3);
const models = K.models(opt.models);
const cases = pickCases(K.cases(), opt.cases);
if (!cases.length) die("no cases picked", 3);
const picked = Object.fromEntries(armIds.map((a) => [a, allArms[a]]));
const refused = [...armRefusals(picked, { project: projectOf(K.W) }), ...predictionProblems(picked, K.cases())];
if (refused.length) die(`round ${n} doesn't start:\n${refused.join("\n")}`, 3);
const parallel = Number(opt.parallel ?? K.c.parallel ?? 2);
const timeoutMs = 1000 * Number(opt.timeout ?? K.c.timeoutSec ?? 300);
const pollMs = Number(process.env.AB_POLL_MS ?? 2000);
const stopMs = 1000 * Number(K.c.stopWorkersSec ?? 180);

const stats = { ran: 0, skipped: 0, errors: 0 };

/** The rows of a chat's transcript. */
const transcriptOf = async (sova, path) => (await sova.get(`/api/transcript?path=${encodeURIComponent(path)}`)).items ?? [];

/**
 * A row that says the chat's turn failed: an `error` row, or the `info` row Sova writes when a reply stopped on an
 * error or was aborted (server/transcript.ts: id `<entry>:stop`, text "Error: …" / "Aborted…").
 */
export const isErrorRow = (it) => it.kind === "error" || (it.kind === "info" && /:stop$/.test(String(it.id ?? "")) && /^(Error|Aborted)\b/.test(String(it.text ?? "")));
/** The error texts among a turn's rows. */
export const errorsOf = (rows) => rows.filter(isErrorRow).map((it) => it.text ?? "error");

/**
 * Send one prompt and wait until its turn settles: idle twice in a row after at least one reply row since it was
 * sent; with `workers`, also until none of the chat's workers is working (a settled worker wakes the chat, so its
 * turns settle too). Returns the turn's rows (everything after the rows the chat had before it was sent).
 * The chat's first error stops the wait at once, busy or not: an error row in the turn, or the chat's live activity
 * in state "error" (its message as a row of kind `error`), so a failed sign-in or model is recorded in seconds, not
 * after the timeout.
 */
async function sendTurn(sova, s, text, { timeout, workers = false, session }) {
  const before = (await transcriptOf(sova, s.path)).length;
  const t0 = Date.now();
  await sova.post("/api/sessions/prompt", { path: s.path, text });
  let quiet = 0;
  let rows = [];
  while (Date.now() - t0 < timeout) {
    await sleep(pollMs);
    const sum = await sova.get(`/api/sessions/summary?id=${encodeURIComponent(s.id)}`);
    rows = (await transcriptOf(sova, s.path)).slice(before);
    if (rows.some(isErrorRow)) return rows;
    if (sum.activity?.state === "error") return [...rows, { id: "activity:error", kind: "error", text: `Error: ${sum.activity.error ?? "the chat reported an error"}` }];
    const working = sum.workers?.working ?? sum.live?.workers?.working ?? 0;
    if (sum.busy || (workers && working > 0)) {
      quiet = 0;
      continue;
    }
    const replied = rows.some((it) => it.kind === "assistant-text");
    quiet = replied ? quiet + 1 : 0;
    if (quiet >= 2) return rows;
  }
  throw Object.assign(new Error(`no reply within ${timeout / 1000}s${workers ? " (waiting for its workers too)" : ""}`), { session });
}

/**
 * The tool calls among a turn's rows, in order: {name, args, isError} (and `error`, the refusal's text, cut). Arguments
 * and results come from /api/transcript/tool (an EAGER tool's row carries its args already); lists and objects sent
 * as JSON text are parsed (checks.mjs parseArgs).
 */
async function callsOf(sova, path, rows) {
  const calls = rows.filter((it) => it.kind === "tool-call");
  const results = new Map(rows.filter((it) => it.kind === "tool-result" && it.toolCallId).map((it) => [it.toolCallId, it]));
  const content = {};
  for (let i = 0; i < calls.length; i += 100) {
    const ids = calls.slice(i, i + 100).map((it) => it.id);
    try {
      Object.assign(content, (await sova.get(`/api/transcript/tool?path=${encodeURIComponent(path)}&ids=${ids.map(encodeURIComponent).join(",")}`)).items ?? {});
    } catch {
      // An older copy without the endpoint: the rows' own args and the result rows' meta.
    }
  }
  return calls.map((it) => {
    const c = content[it.id] ?? {};
    const res = it.toolCallId ? results.get(it.toolCallId) : undefined;
    const args = c.args ?? it.tool?.args;
    const isError = c.result ? c.result.isError === true : res?.meta?.isError === true;
    const output = c.result?.output ?? res?.text ?? "";
    return { name: it.text ?? "", args: parseArgs(args ?? {}), isError, ...(isError && output ? { error: String(output).slice(0, 600) } : {}), ...(c.result || res ? {} : { noResult: true }) };
  });
}

async function runSova(arm, m, k) {
  const sova = await sovaClient(arm);
  const t0 = Date.now();
  const s = await sova.post("/api/sessions", { cwd: arm.cwd });
  const session = { id: s.id, path: s.path, url: `${sova.base}/#/s/${encodeURIComponent(s.path)}` };
  await sova.post("/api/sessions/configure", { path: s.path, model: m.model, ...(m.effort ? { thinking: m.effort } : {}), ...(arm.mode ? { mode: arm.mode } : {}), ...(arm.minorModes ? { minorModes: arm.minorModes } : {}) });
  // Setup turns first, in the same chat; checks see only the case prompt's turn.
  const setup = k.setup && Array.isArray(k.setup.turns) ? k.setup : null;
  let setupRecord;
  if (setup) {
    const waitMs = 1000 * Number(setup.waitSec ?? 2 * (timeoutMs / 1000));
    const turns = [];
    for (const text of setup.turns) {
      const rows = await sendTurn(sova, s, text, { timeout: setup.waitWorkers ? waitMs : timeoutMs, workers: !!setup.waitWorkers, session });
      const errors = errorsOf(rows);
      turns.push({ reply: rows.filter((it) => it.kind === "assistant-text").map((it) => it.text ?? "").join("\n\n"), calls: await callsOf(sova, s.path, rows), ...(errors.length ? { error: errors.join(" | ") } : {}) });
      if (errors.length) throw Object.assign(new Error(`setup turn ${turns.length}: ${errors.join(" | ")}`), { session, setup: { turns } });
    }
    const sum = await sova.get(`/api/sessions/summary?id=${encodeURIComponent(s.id)}`);
    setupRecord = { turns, workersAtPrompt: sum.workers ?? sum.live?.workers ?? null };
  }
  const tCase = Date.now();
  const rows = await sendTurn(sova, s, k.prompt, { timeout: timeoutMs, session });
  const ms = Date.now() - tCase;
  const replyRows = rows.filter((it) => it.kind === "assistant-text");
  const errors = errorsOf(rows);
  const calls = await callsOf(sova, s.path, rows);
  let usage = null;
  try {
    usage = await sova.get(`/api/usage/session?sid=${encodeURIComponent(s.id)}`);
  } catch {
    usage = null;
  }
  const answered = replyRows.map((it) => it.model).filter(Boolean);
  return {
    reply: replyRows.map((it) => it.text ?? "").join("\n\n"),
    tools: rows.filter((it) => it.kind === "tool-call").map((it) => it.text),
    calls,
    ...(setupRecord ? { setup: setupRecord } : {}),
    ...(errors.length ? { error: errors.join(" | ") } : {}),
    answeredBy: [...new Set(answered)],
    usage,
    cost: typeof usage?.cost === "number" ? usage.cost : typeof usage?.total?.cost === "number" ? usage.total.cost : null,
    ms,
    ...(setup ? { msAll: Date.now() - t0 } : {}),
    session,
  };
}

/**
 * After a case in an arm that resets: ask the chat to stop the workers it started (no API stops them) and wait for
 * them to settle, so nothing still edits the worktree when it is reset. Best effort: never fails the case.
 */
async function stopWorkers(arm, session) {
  if (!session) return;
  try {
    const sova = await sovaClient(arm);
    const sum = await sova.get(`/api/sessions/summary?id=${encodeURIComponent(session.id)}`);
    if (!((sum.workers?.working ?? sum.live?.workers?.working ?? 0) > 0)) return;
    await sendTurn(sova, session, "Stop every worker and team member you started in this chat now (kill them all), then reply with the one word: stopped.", { timeout: stopMs, workers: true, session });
  } catch (e) {
    console.error(`arm ${arm.id}: workers of ${session.id} may still run: ${e.message ?? e}`);
  }
}

/** git in a folder; throws with its stderr. */
function gitIn(cwd, ...a) {
  const r = spawnSync("git", a, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${a.join(" ")} in ${cwd}: ${(r.stderr || r.stdout).trim().slice(-300)}`);
  return r.stdout.trim();
}

/**
 * An arm with `reset` (true: its `ref`; or a ref): its worktree back to that ref before each case: git reset --hard
 * and git clean -fd (never -x, so ignored files stay; .agent is excluded besides).
 */
function resetArm(arm) {
  if (!arm.reset) return;
  const ref = typeof arm.reset === "string" ? arm.reset : arm.ref;
  if (!ref) throw new Error(`arm ${arm.id}: reset needs a ref (reset: "<commit>", or the arm's ref)`);
  const dir = arm.worktree ?? arm.cwd;
  if (!dir) throw new Error(`arm ${arm.id}: reset needs a cwd or worktree`);
  gitIn(dir, "reset", "-q", "--hard", ref);
  gitIn(dir, "clean", "-q", "-fd", "-e", ".agent", "-e", ".agent/");
}

function runCommand(arm, m, k) {
  const dir = join(tmpdir(), `ab-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const promptFile = join(dir, `${k.id}.txt`);
  writeFileSync(promptFile, k.prompt);
  const fill = (s) => s.replaceAll("{model}", m.model).replaceAll("{effort}", m.effort ?? "").replaceAll("{promptFile}", promptFile).replaceAll("{case}", k.id).replaceAll("{arm}", arm.id);
  const t0 = Date.now();
  return new Promise((res, rej) => {
    const p = spawn("/bin/sh", ["-c", fill(arm.command)], { cwd: arm.cwd ?? process.cwd(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
    p.on("close", (code) => {
      clearTimeout(timer);
      const ms = Date.now() - t0;
      if (code !== 0) return rej(new Error(`exit ${code}: ${err.trim().slice(-300)}`));
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        parsed = null;
      }
      if (parsed && typeof parsed.reply === "string") res({ tools: [], cost: null, ...parsed, ms });
      else res({ reply: out.trim(), tools: [], cost: null, ms });
    });
  });
}

async function one(armId, m, k) {
  const arm = { id: armId, ...allArms[armId] };
  const file = K.result(n, armId, m, k.id);
  if (existsSync(file) && !opt.again) return void stats.skipped++;
  if (arm.how === "rescore") {
    const from = K.result(Number(arm.from), arm.fromArm ?? armId, m, k.id);
    if (!existsSync(from)) throw new Error(`rescore: no result at ${from}`);
    mkdirSync(dirname(file), { recursive: true });
    copyFileSync(from, file);
    return void stats.ran++;
  }
  const base = { case: k.id, group: k.group, arm: armId, model: m.model, effort: m.effort ?? null, at: new Date().toISOString() };
  let session = null;
  try {
    resetArm(arm);
    const r = arm.how === "sova" ? await runSova(arm, m, k) : arm.how === "command" ? await runCommand(arm, m, k) : die(`arm ${armId}: how is sova, command or rescore`, 3);
    session = r.session ?? null;
    writeJson(file, { ...base, ...r });
    stats.ran++;
    if (r.error) throw new Error(r.error);
  } catch (e) {
    session ??= e.session ?? null;
    if (!existsSync(file)) writeJson(file, { ...base, reply: "", tools: [], error: String(e.message ?? e), ...(e.session ? { session: e.session } : {}), ...(e.setup ? { setup: e.setup } : {}) });
    throw e;
  } finally {
    if (arm.reset && arm.how === "sova") await stopWorkers(arm, session);
  }
}

// An arm that resets its worktree between cases runs its cases one at a time (they share that worktree); arms run
// side by side, every arm at once unless --parallel says fewer. Otherwise any job runs beside any other.
const serial = armIds.some((a) => allArms[a].reset);
for (const m of models) {
  let failed = null;
  const job = async ([a, k]) => {
    if (failed) return;
    try {
      await one(a, m, k);
    } catch (e) {
      stats.errors++;
      failed = `${modelText(m)} · arm ${a} · case ${k.id}: ${e.message ?? e}`;
    }
  };
  if (serial) {
    const queues = armIds.map((a) => cases.map((k) => [a, k]));
    await pool(queues, Number(opt.parallel ?? queues.length), async (q) => {
      for (const j of q) await job(j);
    });
  } else await pool(armIds.flatMap((a) => cases.map((k) => [a, k])), parallel, job);
  if (failed) {
    console.error(`stopped ${modelText(m)} at its first error: ${failed}`);
  }
}

const done = armIds.flatMap((a) => models.map((m) => listDir(join(K.round(n), "results", a, slug(m))).length));
console.log(`round ${n}: ran ${stats.ran}, already there ${stats.skipped}, errors ${stats.errors}; results per arm×model: ${done.join(", ")}`);
process.exit(stats.errors ? 1 : 0);

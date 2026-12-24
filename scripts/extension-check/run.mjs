// The extension's program, run twice in throwaway copies: once on empty data, then from another folder and port on the
// data the first run left, as after a move or an update. And a project's landing check, run with none of it there.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { ASKER_HEADER, SOVA_ASKS } from "../../shared/extension-asks.ts";
import { screenPath } from "../../shared/extension-offers.ts";
import { readsChats } from "../../shared/extension-loader.ts";
import { resolveProgram } from "../../server/extension-program-word.ts";
import { copyExtension, copyProject, filesIn, left, removeCopy, sleep, start, stop, throwawayEnv, within, workFolder, writtenIn } from "./copies.mjs";
import { LOOK, mayStart, reasonsSaid } from "./places.mjs";

/** What a program and a landing check may take. */
export const LIMITS = { healthMs: 30_000, stopMs: 10_000, landingMs: 60_000 };
/** Sova waits 2 s for a place; the check waits longer, on a busy computer, and says when it was past Sova's. */
const ANSWER_MS = 10_000;
const SOVA_WAITS_MS = 2_000;
const ANSWER_MAX = 4 * 1024 * 1024;
const WRITTEN_MAX = 8;
/** Kept nowhere for long, on any computer: losing it loses nothing. */
const CACHE = /^(\.cache|\.npm|\.bun\/install\/cache|Library\/Caches)\//;

const freePort = (not) =>
  new Promise((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => (port === not ? freePort(not).then(done, fail) : done(port)));
    });
  });

/** An address where Sova isn't: it is held, so nothing else answers there, and hangs up on every call. */
const noSova = () =>
  new Promise((done, fail) => {
    const s = createServer((c) => c.on("error", () => {}).destroy());
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
  });

/** The last lines a program printed, as one line, without a stack's places: the error is what tells. */
const said = (program) => {
  const lines = program.output().split("\n").map((l) => l.trim()).filter((l) => l && !/^at |^\^+$|^Node\.js v/.test(l));
  const text = lines.slice(-4).join(" / ").slice(-400);
  return text ? ` It printed: ${text}` : " It printed nothing.";
};

/** What Sova asks a program to read it: its health, each place it names, the files it covers. And what the author adds. */
export function questions(entry, project, asked) {
  const you = { [ASKER_HEADER]: "you" };
  const session = "00000000-0000-4000-8000-000000000000";
  const perChat = new Set(["reply", "session-tab"]);
  return [
    { path: "/api/health", headers: SOVA_ASKS },
    ...(entry.screens ?? []).map((place) => ({ path: screenPath(place) + (perChat.has(place) ? `?session=${session}` : ""), headers: you, place, declared: `the place ${place}` })),
    ...((entry.asks ?? []).includes("edit") ? [{ path: `/api/asks/edit?project=${encodeURIComponent(project)}`, headers: SOVA_ASKS, declared: "asks: edit" }] : []),
    ...asked.map((path) => ({ path, headers: you, declared: "--ask" })),
  ];
}

async function ask(port, { path, headers }, ms = ANSWER_MS) {
  const from = Date.now();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers, redirect: "manual", signal: AbortSignal.timeout(ms) });
    return { status: res.status, body: (await res.text()).slice(0, ANSWER_MAX), took: Date.now() - from };
  } catch (err) {
    return { status: null, body: "", took: Date.now() - from, why: err?.name === "TimeoutError" ? `nothing within ${ms / 1000} s` : `no answer (${err?.cause?.code ?? err?.code ?? err?.message ?? err})` };
  }
}

/** An answer with this copy's own folder and port taken out: what is left names neither, or is the same in every copy. */
const plain = (a, copy, port) => (a.status === null ? a.why : `${a.status} ${a.body.replaceAll(copy, "<its folder>").replace(new RegExp(`:${port}\\b`, "g"), ":<its port>")}`);

/** Where two answers part, short. */
function apart(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const cut = (t) => `${i > 30 ? "…" : ""}${t.slice(Math.max(0, i - 30), i + 60)}${t.length > i + 60 ? "…" : ""}`.replace(/\s+/g, " ");
  return `first ${cut(a)}, then ${cut(b)}`;
}

/** Whether Sova can read a place's answer at all: JSON with an object in it. The list's places may say "nothing" with a 204 or null. */
function readable(q, { status, body }) {
  const nothing = ["list", "list-top", "labels"].includes(q.place);
  if (nothing && status === 204) return true;
  try {
    const v = JSON.parse(body);
    return v === null ? nothing : typeof v === "object" && !Array.isArray(v);
  } catch {
    return false;
  }
}

/** One run in one copy: started, asked everything twice, stopped, and its folder looked over. */
async function runOnce({ copy: looked, name, entry, asked, sova, notPort, say, limits }) {
  const work = workFolder();
  const copy = copyExtension(looked, name);
  const before = filesIn(copy);
  const home = join(work, "home");
  const homeBefore = filesIn(home);
  const port = await freePort(notPort);
  const project = join(work, "project");
  const chats = join(work, "chats");
  const data = join(work, "data");
  const keyFile = join(work, "key");
  for (const d of [project, chats, data]) mkdirSync(d, { recursive: true });
  // A made-up key: Sova always hands one over, and this one opens nothing.
  if (!existsSync(keyFile)) writeFileSync(keyFile, `${randomBytes(24).toString("hex")}\n`, { mode: 0o600 });
  const env = throwawayEnv({ PORT: String(port), SOVA_URL: sova, SOVA_EXTENSION_ID: entry.id, SOVA_EXTENSION_KEY_FILE: keyFile, SOVA_EXTENSION_DATA_DIR: data, ...(readsChats(entry) ? { SOVA_CHATS_DIR: chats } : {}) });
  const out = { copy, port, problem: null, answers: [], written: [], home: [], stop: null };
  const exe = resolveProgram(entry.run[0], copy, { ...env, SOVA_NODE: process.env.SOVA_NODE });
  if (!exe) {
    out.problem = { what: `${entry.run[0]} can't be found`, fix: "It must be a program people have on their PATH, or a file in the folder that may be run." };
    return out;
  }
  say(`  ${name}: ${entry.run.join(" ")}`);
  const program = start(exe, entry.run.slice(1), { cwd: copy, env });
  const until = Date.now() + limits.healthMs;
  let health = null;
  while (Date.now() < until && !program.ended) {
    health = await ask(port, { path: "/api/health", headers: SOVA_ASKS }, 1_500);
    left();
    if (health.status >= 200 && health.status < 300) break;
    await Promise.race([sleep(150), program.exited]);
  }
  const healthy = !program.ended && health?.status >= 200 && health?.status < 300;
  if (program.ended) {
    const { code, signal, error } = program.ended;
    out.problem = { what: `the program ended by itself (${error ?? (signal ? `signal ${signal}` : `exit ${code}`)}).${said(program)}`, fix: "It must keep running, with empty data and while Sova doesn't answer too." };
  } else if (!healthy) {
    out.problem = { what: `GET /api/health gave ${health?.status ? `HTTP ${health.status}` : health?.why} within ${limits.healthMs / 1000} s.${said(program)}`, fix: "Listen on 127.0.0.1 at the port in PORT, and answer 2xx there, with no Sova to talk to as well." };
  } else {
    for (const q of questions(entry, project, asked)) {
      const twice = [await ask(port, q), await ask(port, q)];
      out.answers.push({ q, twice, texts: twice.map((a) => plain(a, copy, port)) });
    }
    if (program.ended) out.problem = { what: `the program ended while it was asked (${program.ended.signal ?? `exit ${program.ended.code}`}).${said(program)}`, fix: "No question may bring it down." };
  }
  const ended = !!program.ended;
  out.stop = { ...(await stop(program, limits.stopMs)), ended };
  out.written = writtenIn(copy, before, looked.folder);
  out.home = writtenIn(home, homeBefore, home).filter((w) => !w.rel.endsWith("/") && !CACHE.test(w.rel));
  return out;
}

/** Both runs, and what they show. `copy`: what `mayStart` lets start (places.mjs). `at`: the description's line for `backend`, where a finding has no file of its own. */
export async function checkProgram({ copy, entry, asked, say, at, limits = LIMITS }) {
  const findings = [];
  const notes = [];
  const notChecked = [];
  const sova = await noSova();
  const runs = [];
  try {
    for (const name of ["first-copy", "moved/second-copy"]) {
      const run = await runOnce({ copy, name, entry, asked, sova: sova.url, notPort: runs[0]?.port, say, limits });
      runs.push(run);
      // Gone before the next: a program that still leans on its old folder then finds nothing there.
      removeCopy(run.copy);
      if (run.problem) break;
    }
  } finally {
    sova.close();
  }
  const [first, second] = runs;
  const broken = runs.at(-1).problem;
  if (broken) findings.push({ ...at, what: second ? `it ran from its first folder, and not from another one on the data it had left: ${broken.what}` : broken.what, fix: second ? `${broken.fix} A move or an update does just this.` : broken.fix });
  if (!second) notChecked.push("how it runs after a move, since it didn't run at all");
  if (runs.some((r) => r.stop && !r.stop.ended && !r.stop.inTime)) findings.push({ ...at, what: `the program was still running ${limits.stopMs / 1000} s after it was asked to stop (SIGTERM)`, fix: "End on SIGTERM, with what it was writing written: Sova stops it so at an update, a move and Turn Off, and then kills it." });
  if (runs.some((r) => r.stop?.others > 0)) findings.push({ ...at, what: "the program stopped and left another one it had started running", fix: "Stop what it starts before it ends: nothing else will on every computer." });

  const written = new Map();
  for (const r of runs) for (const w of r.written) if (!written.has(w.rel)) written.set(w.rel, w.how);
  for (const [rel, how] of [...written].slice(0, WRITTEN_MAX)) findings.push({ file: rel, what: `was ${how} by the program in its own folder`, fix: "Write in SOVA_EXTENSION_DATA_DIR: here it is lost at a move or an update, and outside data/ and logs/ it makes the extension read Changed." });
  if (written.size > WRITTEN_MAX) findings.push({ file: ".", what: `${written.size - WRITTEN_MAX} more files were written by the program in its own folder`, fix: "" });

  const inHome = new Map();
  for (const r of runs) for (const w of r.home) if (!inHome.has(w.rel)) inHome.set(w.rel, w.how);
  for (const [rel, how] of [...inHome].slice(0, WRITTEN_MAX)) findings.push({ file: `~/${rel}`, what: `was ${how} by the program in the home folder`, fix: "Keep it in SOVA_EXTENSION_DATA_DIR: only that is the extension's own, and goes when it is removed with its data." });
  if (inHome.size > WRITTEN_MAX) findings.push({ file: "~", what: `${inHome.size - WRITTEN_MAX} more files were written by the program in the home folder`, fix: "" });

  for (const { q, twice, texts } of first.answers) {
    const [a] = twice;
    const health = q.path === "/api/health";
    const ok = a.status >= 200 && a.status < 300;
    // A 5xx may be right with no Sova there: noted below.
    if (!health && (a.status === null || a.status < 500) && (!ok || (q.declared !== "--ask" && !readable(q, a)))) {
      findings.push({ ...at, what: `GET ${q.path} (${q.declared}) gave ${a.status ? `HTTP ${a.status}` : a.why}${ok ? " and no JSON object" : ""}`, fix: q.declared === "--ask" ? "It must answer the paths you name." : "Answer what the description declares, 2xx with JSON, or take it out there: Sova draws nothing from this." });
      continue;
    }
    if (a.status >= 500) notes.push(`GET ${q.path} gave HTTP ${a.status} on empty data with no Sova. Right if it needs either, and people see nothing from it until then.`);
    if (Math.min(...twice.map((t) => t.took)) > SOVA_WAITS_MS) notes.push(`GET ${q.path} took over ${SOVA_WAITS_MS / 1000} s. Sova drops an answer that late.`);
    // Sova reads of its health only that it answers.
    if (health) continue;
    if (texts[0] !== texts[1]) {
      notes.push(`GET ${q.path} answers differently each time it is asked, so the two copies weren't compared: ${apart(...texts)}.`);
      continue;
    }
    const later = second?.answers.find((x) => x.q.path === q.path);
    if (!later) continue;
    if (later.texts[0] !== later.texts[1]) notes.push(`GET ${q.path} answers differently each time it is asked in the second copy, so the two weren't compared: ${apart(...later.texts)}.`);
    else if (later.texts[0] !== texts[0]) findings.push({ ...at, what: `GET ${q.path} answers differently from another folder and port, on the same data: ${apart(texts[0], later.texts[0])}`, fix: "An answer must not hang on where the program runs, nor on how often it started: keep it in the data folder, or work it out from what Sova hands over." });
  }
  return { findings, notes, notChecked };
}

/** What Node, Python, sh, make and the package managers say of a script that isn't there (126 and 127 are the shell's own). */
const NOTHING_RAN = /Cannot find module '[^']*'|can't open file|Module not found|No module named|cannot open \S+: No such file|missing script|script not found|couldn't find a script|no rule to make target|ERR_PNPM_(NO_SCRIPT|RECURSIVE_EXEC_FIRST_FAIL|NO_IMPORTER_MANIFEST_FOUND)|enoent.*package\.json|command "[^"]*" not found/i;

/** The landing check in a copy of each project folder that `mayStart` lets it run in. `cases`: `{folder, lands}`. `notChecked`: where it wasn't run. */
export async function checkLanding({ command, cases, extension, say, limits = LIMITS }) {
  const notChecked = [];
  if (extension.some((p) => command.includes(p))) return { findings: [{ what: "the landing check's command names the extension's own folder, so it wasn't run", fix: "Keep the check in the project: where it lands, that folder may not be there." }], notChecked };
  const findings = [];
  for (const { folder, lands } of cases) {
    const name = lands ? "passes" : "stops";
    const { copy: looked, reasons } = await mayStart(folder, LOOK, true);
    if (!looked) {
      notChecked.push(`the landing check in ${folder}, which wasn't run: ${reasonsSaid(reasons)}. From a copy it could still reach real files of yours: name a project without that, such as a fresh clone`);
      continue;
    }
    const copy = copyProject(looked, name);
    say(`  landing check, in a copy of the --${name} folder: ${command}`);
    const run = start("/bin/sh", ["-c", command], { cwd: copy, env: throwawayEnv({ SOVA_CHECKOUT: copy, SOVA_PROJECT: copy, SOVA_MAIN: copy }) });
    const ended = await within(run.exited, limits.landingMs);
    const last = said(run);
    await stop(run, ended ? limits.stopMs : 1_000);
    const where = `the landing check, in ${folder}`;
    if (!ended) findings.push({ what: `${where}, didn't end within ${limits.landingMs / 1000} s.${last}`, fix: "Give it a time limit of its own, and stop the landing when that passes." });
    else if (ended.code === 126 || ended.code === 127 || (ended.code !== 0 && NOTHING_RAN.test(run.output()))) findings.push({ what: `${where}, couldn't be run (exit ${ended.code}), so it judged nothing.${last}`, fix: "The command must work in a fresh copy of the project, with only what is committed there." });
    else if (lands && ended.code !== 0) findings.push({ what: `${where}, stops a landing it should let through (${ended.signal ?? `exit ${ended.code}`}).${last}`, fix: "If it can't judge without its program, name only --stops." });
    else if (!lands && ended.code === 0) findings.push({ what: `${where}, lets a landing through that it should stop (exit 0).${last}`, fix: "End with anything but 0 when something is wrong, and when it can't get an answer." });
    else say(`    ${lands ? "lets it land" : "stops it"}, as it should (${ended.signal ?? `exit ${ended.code}`}).${last}`);
    removeCopy(copy);
  }
  return { findings, notChecked };
}

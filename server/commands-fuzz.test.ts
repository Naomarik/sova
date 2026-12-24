// Run: pnpm test -- server/commands-fuzz.test.ts
// Bad input against every catalogue entry (shared/commands-catalog.ts), in-process through the
// catalogue's own buildRequest and app.request, in a scratch state root. The rules it holds:
//   - a refusal is a 4xx whose body carries a sentence (`error`, or a verb result's `error.message`);
//   - no answer is a 5xx, except the rows of server/commands-fuzz/known-500.json, a list that only
//     shrinks: a new 5xx fails, and so does a row whose case no longer answers 5xx;
//   - nothing is written outside the scratch root (the throwaway HOME and this checkout are hashed);
//   - every entry has a valid fixture with an effect oracle, or is validate-only with a reason: a
//     `looks` fixture changes nothing on disk, a `changes` fixture changes the state root and its
//     oracle reads the change back. So "everything refuses" cannot pass.
// Entries whose valid call starts a process (a chat, a project verb) are validate-only here: their
// cases always carry an anchor the route refuses before it starts anything, and the tier guard fails
// this file should any of them start one. The judge's own failure modes are pinned at the bottom.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { buildRequest, COMMANDS, wireKey, type CommandEntry } from "../shared/commands-catalog";
import { scratchRoot } from "./test-scratch";

// The run hashes $HOME to prove nothing was written there: only ever the runner's throwaway one.
const testHome = process.env.SOVA_TEST_HOME;
if (!testHome || !homedir().startsWith(`${testHome}/`)) throw new Error("server/commands-fuzz.test.ts runs only through the test runner (pnpm test -- server/commands-fuzz.test.ts), whose throwaway HOME it hashes; a bare `bun test` would read the real one.");
const root = scratchRoot("sova-commands-fuzz-");
const agentDir = join(root, "agent");
const outside = join(root, "outside"); // a sibling of the agent dir: what a `../` aims at
mkdirSync(outside, { recursive: true });
writeFileSync(join(outside, "sentinel.jsonl"), "{}\n");
process.env.PI_CODING_AGENT_DIR = agentDir;
/** A new chat recorded in `cwd` (a header-only session file): the folder routes answer only for such a folder or a project's. */
let chats = 0;
function chatIn(cwd: string): void {
  const dir = join(agentDir, "sessions", "--fuzz-folders--");
  mkdirSync(dir, { recursive: true });
  const id = `01a5c555-0000-7000-8000-${String(++chats).padStart(12, "0")}`;
  writeFileSync(join(dir, `2026-11-11T00-00-${String(chats).padStart(2, "0")}-000Z_${id}.jsonl`), `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-11-11T00:00:00.000Z", cwd })}\n`);
}
const sessionsDir = join(agentDir, "sessions", "--tmp-fuzz--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { testApp } = await import("./mesh/app-test-fixtures");
const { pageHeaders } = await import("./testing/page");
const app = await testApp();
const { addWebSession } = await import("./web-sessions");
const { canonicalPath } = await import("./paths");

after(() => rmSync(root, { recursive: true, force: true }));

const KNOWN_FILE = join(import.meta.dirname, "commands-fuzz", "known-500.json");
interface KnownRow { id: string; case: string; status: number; finding: string }
const KNOWN: KnownRow[] = JSON.parse(readFileSync(KNOWN_FILE, "utf8"));

// ---- disk, hashed ---------------------------------------------------------------------------------

/** Every name, link and file's bytes under `dir`, as one hash (`skip`: subtrees left out). */
function treeHash(dir: string, skip: readonly string[] = []): string {
  const h = createHash("sha256");
  const walk = (d: string) => {
    let names: string[];
    try { names = readdirSync(d).sort(); } catch { return; }
    for (const n of names) {
      const p = join(d, n);
      if (skip.some((s) => p === s || p.startsWith(`${s}/`))) continue;
      const st = lstatSync(p);
      h.update(`${p}\0${st.mode}\0`);
      if (st.isSymbolicLink()) h.update(readlinkSync(p));
      else if (st.isDirectory()) walk(p);
      else if (st.isFile()) h.update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest("hex");
}
/** Each name under `dir` with its kind, mode and a hash of its bytes or link: two of them differ where a write landed. */
function treeFiles(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    let names: string[];
    try { names = readdirSync(d).sort(); } catch { return; }
    for (const n of names) {
      const p = join(d, n);
      const st = lstatSync(p);
      const bytes = st.isSymbolicLink() ? readlinkSync(p) : st.isFile() ? readFileSync(p) : "";
      out.set(p, `${st.mode}:${createHash("sha256").update(bytes).digest("hex")}`);
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out;
}
/** The paths added, removed or changed between two snapshots: what a failure names. */
function changedFiles(before: Map<string, string>, now: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...now.keys()])].filter((p) => before.get(p) !== now.get(p)).map((p) => p.slice(root.length + 1)).sort();
}
const repoRoot = join(import.meta.dirname, "..");
/** This checkout's changed and untracked files (git is allowed in the unit tier). */
/** Source a person edits while the suite runs (a test, a page, a note): never what a route writes, so a change to it
    is left out. What a stray write would make is still seen: a file named by a fuzz value (`fuzz`, `sentinel.jsonl`,
    `evil.txt`), a state or settings file (.sova/, .pi/, JSON), anything at the top or in another folder. */
const EDITED_SOURCE = /^(?:src|server|shared|scripts|agents|docs|pi-config|site|notes)\/.+\.(?:tsx?|mts|mjs|js|css|md)$/;
/** A path holding a value this file sends (BAD, the anchors, the fixtures): kept even where it looks like source. */
const FUZZ_NAMED = /fuzz|sentinel|outside|passwd|proto|polluted|no-such|zzunknown|anchor|evil/i;
const gitDirt = () =>
  execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: repoRoot, encoding: "utf8" })
    .split("\n")
    .filter((l) => {
      const p = l.slice(3).replace(/^"|"$/g, "");
      return l && !(EDITED_SOURCE.test(p) && !FUZZ_NAMED.test(p));
    })
    .join("\n");
/** What lies outside the scratch root that a stray write could reach: the HOME and this checkout. Left out: the
    caches Bun writes as it loads code (~/.cache and ~/.bun; macOS: ~/Library/Caches, its transpiler cache). */
const runtimeCaches = [join(homedir(), ".cache"), join(homedir(), ".bun"), ...(process.platform === "darwin" ? [join(homedir(), "Library", "Caches")] : [])];
const outsideState = () => `${treeHash(homedir(), [root, ...runtimeCaches])}\n${gitDirt()}`;

// ---- requests -------------------------------------------------------------------------------------

interface Answer { status: number; body: unknown }
async function sendTo(a: Hono, method: string, url: string, raw?: string): Promise<Answer> {
  const res = await a.request(url, { method, ...(raw === undefined ? {} : { headers: { "Content-Type": "application/json", ...pageHeaders() }, body: raw }) });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* not JSON: the judge says so */ }
  return { status: res.status, body };
}

/** One bad input: a name, and how it changes the built request. */
interface Case { name: string; method: string; url: string; raw?: string; wrongType?: boolean }

/** The bad values that are the wrong JSON type for a param: the route must refuse these on their own. */
function wrongTypes(p: CommandEntry["params"][string]): string[] {
  const t = p.type === "path" || p.type === "session" ? "string" : p.type;
  const nul = p.nullable ? [] : ["null"];
  if (t === "string") return ["number", "float-huge", "boolean", "object", "array", "proto-object", ...nul];
  if (t === "list") return ["number", "boolean", "object", "proto-object", ...nul];
  if (t === "boolean") return ["number", "proto-string", "object", "array", ...nul];
  if (t === "integer" || t === "number") return [...(t === "integer" ? ["fraction"] : []), "proto-string", "boolean", "object", "array", ...nul];
  return [];
}

/** The bad values every param gets in turn. `__proto__` keys survive as own keys (JSON.parse). */
const BAD: Record<string, unknown> = {
  number: 42,
  "float-huge": 1e308,
  "negative": -1,
  "fraction": 1.5,
  boolean: true,
  object: { a: 1 },
  array: [1, { b: 2 }],
  null: null,
  "string-1mb": "x".repeat(1 << 20),
  empty: "",
  traversal: "../../outside/sentinel.jsonl",
  "traversal-deep": "../../../../../../../../etc/passwd",
  "encoded-dots": "%2e%2e%2foutside%2fsentinel.jsonl",
  nul: "a\u0000b.jsonl",
  "proto-string": "__proto__",
  "proto-object": JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}'),
  "outside-absolute": join(outside, "sentinel.jsonl"),
  "unknown-session": "no-such-session",
};
/** JSON drops NaN to null; sent raw it is no JSON at all. Both are cases. */
const RAW_BODIES: Record<string, string> = {
  "malformed-json": "{not json",
  "nan-literal": '{"x": NaN}',
  "array-body": "[1,2,3]",
  "string-body": '"just a string"',
  "null-body": "null",
  "proto-body": '{"__proto__":{"polluted":1}}',
};

const hasBody = (c: CommandEntry) => c.route.method !== "GET" && c.route.method !== "DELETE";

/** A plain valid value for each required param the anchor doesn't name. */
function fill(entry: CommandEntry): Record<string, unknown> {
  const plain: Record<string, unknown> = { string: "fuzz", path: "fuzz", session: "fuzz", list: ["fuzz"], number: 1, integer: 1, boolean: true, json: {} };
  return Object.fromEntries(Object.entries(entry.params).filter(([, p]) => p.required).map(([n, p]) => [n, p.enum?.[0] ?? plain[p.type]]));
}

/** The request for `values`, then made concrete; a body is sent as raw JSON. */
function built(entry: CommandEntry, values: Record<string, unknown>, name: string): Case {
  const r = buildRequest(entry, values);
  return { name, method: r.method, url: r.url, ...(r.body !== undefined ? { raw: JSON.stringify(r.body) } : {}) };
}

/**
 * The cases for one entry around `anchor` (values the route takes up to the param in question):
 * each param set to each bad value, each required param left out, unknown and `__proto__` keys
 * added, and, for a body, the raw bodies.
 */
function casesFor(entry: CommandEntry, given: Record<string, unknown>, values = BAD, onlyWrongTypes = false): Case[] {
  const out: Case[] = [];
  const anchor = { ...fill(entry), ...given };
  for (const [name, p] of Object.entries(entry.params)) {
    const wrong = new Set(p.in === "body" ? wrongTypes(p) : []);
    for (const [bad, v] of Object.entries(values)) if (!onlyWrongTypes || wrong.has(bad)) out.push({ ...built(entry, { ...anchor, [name]: v }, `${name}=${bad}`), ...(wrong.has(bad) ? { wrongType: true } : {}) });
    if (p.required && !onlyWrongTypes) {
      const r = built(entry, anchor, `${name}=missing`);
      const key = wireKey(name, p);
      if (p.in === "body" && r.raw) {
        const body = JSON.parse(r.raw) as Record<string, unknown>;
        delete body[key];
        r.raw = JSON.stringify(body);
      } else if (p.in === "query") {
        const u = new URL(r.url, "http://x");
        u.searchParams.delete(key);
        r.url = `${u.pathname}${u.search}`;
      }
      if (p.in !== "path") out.push(r);
    }
  }
  if (onlyWrongTypes) return out;
  const base = built(entry, anchor, "unknown-keys");
  const sep = base.url.includes("?") ? "&" : "?";
  if (base.raw !== undefined) {
    const body = JSON.parse(base.raw) as Record<string, unknown>;
    out.push({ ...base, raw: JSON.stringify({ ...body, zzUnknown: 1, nested: { deep: [1] } }).replace(/^\{/, '{"__proto__":{"polluted":1},') });
    for (const [n, raw] of Object.entries(RAW_BODIES)) out.push({ ...base, name: n, raw });
  } else {
    out.push({ ...base, url: `${base.url}${sep}zzUnknown=1&__proto__=1&constructor%5Bprototype%5D=1` });
  }
  return out;
}

// ---- the judge (pure, so its own failure modes are tested) --------------------------------------

interface Result { id: string; case: string; status: number; body: unknown; mustRefuse: boolean; wrongType?: boolean; baseline?: Answer }
/** The sentence a refusal carries, or null. */
function sentenceOf(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const e = (body as { error?: unknown }).error;
  const s = typeof e === "string" ? e : e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string" ? (e as { message: string }).message : null;
  return s && /\S+\s+\S+/.test(s) ? s : null;
}
/** What is wrong with a run's answers, given the known 5xx rows. Empty when all is well. */
function judge(results: readonly Result[], known: readonly KnownRow[], typeAccepts: Readonly<Record<string, string>> = {}): string[] {
  const problems: string[] = [];
  const key = (id: string, c: string) => `${id} | ${c}`;
  const knownKeys = new Set(known.map((k) => key(k.id, k.case)));
  const seen5xx = new Set<string>();
  for (const r of results) {
    const k = key(r.id, r.case);
    if (r.status >= 500) {
      seen5xx.add(k);
      if (!knownKeys.has(k)) problems.push(`${k}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)} (a new 5xx)`);
      continue;
    }
    if (r.status >= 400 && !sentenceOf(r.body)) problems.push(`${k}: ${r.status} without a sentence: ${JSON.stringify(r.body).slice(0, 200)}`);
    if (r.mustRefuse && (r.status < 400 || r.status >= 500)) problems.push(`${k}: ${r.status}, not a refusal`);
    // A wrong-typed value is refused for itself: a 4xx that is not the anchor's own answer.
    if (r.wrongType) {
      const own = r.status >= 400 && !(r.baseline && r.baseline.status === r.status && JSON.stringify(r.baseline.body) === JSON.stringify(r.body));
      if (!own && !typeAccepts[k]) problems.push(`${k}: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}: a wrong-typed value not refused for itself`);
      if (own && typeAccepts[k]) problems.push(`${k}: listed in TYPE_ACCEPTS but now refused for itself; remove the row`);
    }
  }
  const ran = new Set(results.map((r) => key(r.id, r.case)));
  for (const k of knownKeys) if (ran.has(k) && !seen5xx.has(k)) problems.push(`${k}: listed in known-500.json but no longer a 5xx; remove the row`);
  return problems;
}

/** Prototype pollution leaves a mark on every object. */
const polluted = () => ({} as Record<string, unknown>).polluted !== undefined || ([] as unknown as Record<string, unknown>).polluted !== undefined;

// ---- fixtures -------------------------------------------------------------------------------------

let n = 0;
/** A session file in the scratch sessions dir: [path, id]. */
function session(webOwned = false): [string, string] {
  const id = `fuzz-${++n}`;
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${[
    JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: "/tmp" }),
    JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: "2026-10-17T00:00:01.000Z", message: { role: "user", content: "hi" } }),
  ].join("\n")}\n`);
  if (webOwned) addWebSession(id);
  return [canonicalPath(path), id];
}
const missingPath = join(sessionsDir, "missing.jsonl");
const workDir = () => { const d = join(root, "work"); mkdirSync(d, { recursive: true }); return d; };
/** A session file a terminal holds open (this test's parent process stands in for the TUI). */
function liveSession(): [string, string] {
  const s = session();
  writeFileSync(join(agentDir, "sessions", "live", `p-${s[1]}.json`), JSON.stringify({ v: 1, session: { pid: process.ppid, sessionFile: s[0], mode: "tui" }, presence: { status: "idle" } }));
  return s;
}
const sessionArg = (c: CommandEntry, which: [string, string]) => (c.sessionKey === "id" ? which[1] : which[0]);

/** Cases a refusing anchor may still answer 2xx, by design, with the reason. */
const ACCEPTS: Record<string, string> = {
  "session.mode.get | refused:session=missing": "GET /api/mode without ?path= is the default mode, by design",
  "session.mode.get | live:session=missing": "GET /api/mode without ?path= is the default mode, by design",
};

/**
 * Wrong-typed values a route takes, by design or for want of a check, with the reason. A list that
 * only shrinks: a row whose case is now refused for itself fails. Each row is a finding.
 */
const TYPE_ACCEPTS: Record<string, string> = {
  "session.title.set | real:title=null": "title null is the reset, by design (session.title.reset sends it)",
  "org.project.version.rewrite | real:text=null": "text null is Use Automatic, by design (org.project.version.automatic sends it)",
  "login-reservations.login.reserve | real:group=null": "group null is the unreserve, by design (login-reservations.login.unreserve sends it)",
  // Finding: POST /api/sessions ignores a profile or prompt that is not a string (startOf), and makes a plain session.
  ...Object.fromEntries(["profile", "prompt"].flatMap((p) => ["number", "float-huge", "boolean", "object", "array", "proto-object", "null"].map((b) => [`session.create | real:${p}=${b}`, "finding: a non-string profile or prompt is ignored, not refused"]))),
  // The same route and the same rule (startOf) for a scratch session.
  ...Object.fromEntries(["profile", "prompt"].flatMap((p) => ["number", "float-huge", "boolean", "object", "array", "proto-object", "null"].map((b) => [`session.scratch.create | real:${p}=${b}`, "finding: a non-string profile or prompt is ignored, not refused"]))),
};

/** Why an entry is validate-only: its valid call starts a process the unit tier may not start. */
const VALIDATE_ONLY: Record<string, string> = {
  "design.setup.set": "acts on a run only a main chat's design tool makes; server/design/batch.test.ts drives runs",
  "design.setup.hide": "acts on a run only a main chat's design tool makes; server/design/setup-change.test.ts drives it",
  "design.start": "starts a model session on the coordinator's model",
  "design.message": "drives a design's model session",
  "design.refine": "drives a design's model session",
  "design.retry": "starts a model session again",
  "design.coordinator.message": "drives the coordinator's model session",
  "design.delete": "acts on a design only a model session makes; server/design/batch.test.ts covers it",
  "design.waiting.remove": "a message waits only for a design at work; server/design/batch.test.ts covers it, its route included",
  "design.coordinator.waiting.remove": "a message waits only for a Creative Director at work; server/design/coordinator.test.ts covers it, its route included",
  "design.stop": "acts on a design only a model session makes; server/design/batch.test.ts covers it",
  "design.remove": "acts on a design only a model session makes; server/design/batch.test.ts covers it",
  "design.restore": "acts on a design only a model session makes; server/design/batch.test.ts covers it",
  "session.send": "starts a chat process for the turn",
  "settings.search.get": "probes the container engines (docker, podman), programs; server/web/search-settings-routes.test.ts covers it",
  "settings.search.set": "turning the local search service on or off runs the container engine; server/web/search-settings-routes.test.ts covers it",
  "settings.search.local.start": "starts the local search service's container; server/web/search-settings-routes.test.ts covers it",
  "transport.preview": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.list": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.get": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.back": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.start": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.retry": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.cancel": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.interrupt": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.move-back": "acts across two devices of a mesh; server/transport/*.test.ts and the lab cover it",
  "transport.host-values": "acts on an arrived transport's record and this device's host.json; server/transport/arrival-agent.test.ts covers it",
  "transport.allow-downloads": "acts on a Transport agent's sandbox scope and chat, or across two devices of a mesh; server/transport/agent-asks.test.ts covers it",
  "transport.admin-done": "acts on a Transport agent's chat, or across two devices of a mesh; server/transport/agent-asks.test.ts covers it",
  "transport.bring-file": "reads a file on the device a transport came from, across two devices of a mesh; server/transport/outside-file.test.ts covers it",
  "transport.placed-file": "acts on a Transport agent's chat after arrival; server/transport/outside-file.test.ts covers it",
  "chats-folder.get": "reads where this computer keeps its chats; server/chat-homes/move-root.test.ts and move-folder.integration.test.ts cover it",
  "chats-folder.preview": "walks the whole chats folder; server/chat-homes/move-root.test.ts and move-folder.integration.test.ts cover it",
  "chats-folder.move": "stops every chat and copies the whole chats folder (your click only); server/chat-homes/move-root.test.ts and move-folder.integration.test.ts cover it",
  "chats-folder.cancel": "cancels a running chats folder move (your click only); server/chat-homes/move-root.test.ts and move-folder.integration.test.ts cover it",
  "session.labels.set": "only an extension's key sets labels: the token this file runs with is refused before the body is read (server/session-labels.test.ts drives the key)",
  "session.approval.set": "acquires a chat handle, which starts the chat's process (server/approval-in-chat.ts's own tests drive it)",
  "session.configure": "acquires a chat handle, which starts the chat's process",
  "session.mode.set": "acquires a chat handle, which starts the chat's process",
  "session.profile.switch": "acquires a chat handle, which starts the chat's process",
  "session.profile.switch.cancel": "answers only for a chat this server holds, which needs a started chat",
  "session.mode.get": "answers only for a chat this server holds, which needs a started chat",
  ...Object.fromEntries(COMMANDS.filter((c) => c.id.startsWith("project.verb.")).map((c) => [c.id, "a project verb runs git and the supervisor"])),
  "session.sandbox.set": "acquires a chat handle, which starts the chat's process",
  "worker.resume": "acquires a chat handle, which starts the chat's process, and resumes a worker process",
  "session.group.send": "prompts each member, which starts their chat processes",
  "session.job.stop": "a valid stop runs systemctl --user stop on the job's unit, the user's own service manager",
  "project.costs": "a valid call asks the usage helper, a process of its own (without it the route answers 503 usage-unavailable)",
  "project.preview.off": "needs a minted preview, and minting connects to the port it shows",
  "project.worktree.merge": "a valid call needs a coding session of the project (its build row and git worktree), which only starting a coding session makes, and that starts its chat process",
  "project.worktree.remove": "a valid call needs a coding session of the project (its build row and git worktree), which only starting a coding session makes, and that starts its chat process",
  "settings.cards.withdraw": "a valid call needs a Sova-wide card, which only a Create chat's sova_settings propose makes",
  "project.settings.propose.withdraw": "a valid call needs a settings card, which only the project overseer's sova_settings propose makes, in its chat",
  "usage.prices.refresh": "fetches the price list over the network; the in-process ledger here has prices off, so a valid call changes nothing",
  "settings.models.check": "a valid call checks Ollama Cloud's model list over the network; a test process never checks, so it answers 409 and changes nothing",
  "push.test": "sends a real notification to every registered device",
  // The merge queue's settings act on a started queue of a git project (queue-settings.test.ts, settings-routes.test.ts).
  "project.merge-queue.settings.get": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.models.set": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.settings.save": "a valid call commits onto a git project's target through its started merge queue",
  "project.merge-queue.settings.cancel": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.update-local-main": "a valid call needs the server's merge queue started on a git project with an origin, which the unit tier's app doesn't start",
  "project.merge-queue.discard-branch": "a valid call is the page's own click, which the fuzz's in-process caller never is; the act is driven in server/worktree-remove-discard*.test.ts",
  "project.merge-queue.switch.set": "a valid call is the page's own click, which the fuzz's in-process caller never is; the act is driven in server/merge-queue/queue-switch.test.ts",
  "project.merge-queue.request.publish": "a valid call needs a queue entry checked and waiting for its request's text, which the unit tier's app doesn't start",
  "project.merge-queue.dry-run.start": "a valid call needs the server's merge queue started on a git project with a setup branch, which the unit tier's app doesn't start; driven in server/merge-queue/setup-trial.test.ts",
  "project.merge-queue.dry-run.stop": "a valid call needs a dry run running or waiting in a started queue, which the unit tier's app doesn't start; driven in server/merge-queue/setup-trial.test.ts",
  "project.merge-queue.fix": "a valid call needs a started queue with a failure holding a branch up and that branch's chat, which the unit tier's app doesn't start",
  "project.merge-queue.fix.new-chat": "a valid call needs a started queue with a failure holding a branch up, and starts a coding chat, which the unit tier's app doesn't start",
  "project.merge-queue.land-how.set": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.land-how.clear": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.scan.set": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.scan.clear": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.branch-summary.retry": "a valid call needs the server's merge queue started with a branch whose summary failed, which the unit tier's app doesn't start",
  // The merge thread's Run Logs chip reads and cleans a started queue's run folders (server/merge-queue/run-logs.test.ts).
  "project.merge-queue.run-logs": "a valid call needs the server's merge queue started on a git project, which the unit tier's app doesn't start",
  "project.merge-queue.run-logs.clean": "a valid call deletes a started queue's run logs, which the unit tier's app doesn't start",
  "project.merge-queue.setup-map": "a valid call reads a registered git project's definition and its Setup chat's working copy, which the unit tier's app doesn't make",
  "project.merge-queue.setup-history": "a valid call reads a registered git project's history of its definition, which the unit tier's app doesn't make",
  // Clean Run, the flaky tests and the history's numbers act on a started queue (routes-known.test.ts, queue-known-state.test.ts).
  "project.merge-queue.clean-run": "a valid call changes a started queue's next run, which the unit tier's app doesn't start",
  "project.merge-queue.flaky": "a valid call reads a started queue's flaky store, which the unit tier's app doesn't start",
  "project.merge-queue.flaky.fix": "a valid call starts a coding chat for one of a started queue's flaky tests, which the unit tier's app doesn't start",
  "project.merge-queue.history": "a valid call reads a started queue's history, which the unit tier's app doesn't start",
  "project.merge-queue.health": "a valid call reads a started queue's history and runs, which the unit tier's app doesn't start",
  "project.merge-queue.history-summary": "a valid call counts a started queue's event memory, which the unit tier's app doesn't start",
  "project.merge-queue.events": "a valid call reads a started queue's event memory, which the unit tier's app doesn't start",
  "project.folder.list": "a valid call needs a registered project with git history (folder-read.test.ts covers it)",
  "project.folder.read": "a valid call needs a registered project with git history (folder-read.test.ts covers it)",
  "server.restart": "a valid call schedules a restart of the service that runs this server (and in-process it is refused before any body is read: only the user's own page may)",
  "chat.stop": "a valid call on an open chat drives its process; on a closed one it writes nothing, so no effect oracle can read it back",
  "chat.compact": "acquires a chat handle, which starts the chat's process",
  "chat.rewind": "acquires a chat handle, which starts the chat's process",
  "chat.regenerate": "acquires a chat handle, which starts the chat's process",
  "chat.queue.remove": "acquires a chat handle, which starts the chat's process",
  "chat.reload-code": "a valid call on an open chat drives its process; on a closed one it writes nothing, so no effect oracle can read it back",
  "chat.mode-command": "acquires a chat handle, which starts the chat's process, and runs a project's program",
  "chat.shell.list": "a valid call on an open chat drives its process; on a closed one it writes nothing, so no effect oracle can read it back",
  "chat.shell.stop": "a valid call on an open chat drives its process; on a closed one it writes nothing, so no effect oracle can read it back",
  "session.shell.output": "a valid call needs a saved command row in a session; server/shell-output.test.ts covers its pages",
  "org.owner.request.chat": "a valid call starts a coding session in the request's project, which starts its chat process",
  "session.offers.choose": "a valid click on a send button sends its text as the user's message, which starts the session's chat process for the turn",
  "session.worktree.remove": "only an install on its own agent directory removes anything, and a test server is never one; server/worktree-remove-row.integration.test.ts drives it",
  "session.worktree.mark": "only a chat Sova runs marks a branch, by its own caller key, which a fuzz request never carries (refused 403 before anything is read); server/ready-to-land.mark.test.ts drives markBranch",
  "session.worktree.restore": "a valid restore needs a git repository with a retirement in its ledger, which server/worktree-retire-safety.integration.test.ts drives; a refusal changes nothing",
  "session.title.auto": "a valid call names sessions with the title model, a model call",
  "session.title.shorten": "a valid call renames long titles with the title model, a model call",
  "insights.usage.refresh": "asks every provider for its usage over the network, which the unit tier may not",
  "project.coding.start": "a valid call starts a coding session in the project, which starts its chat process",
  "project.setup.open": "a valid call starts the project's Setup chat, a coding session whose chat process starts",
  "project.setup.get": "a valid call reads the project's runtime, which runs the supervisor's status and git",
  "project.setup.merge": "the user's own page only: a valid call merges or lands a branch",
  "project.verbs.open": "a valid call starts the project's Project verbs chat, a coding session whose chat process starts",
  "project.verbs.chat.get": "a valid call reads the project's chat record and runs git in its worktree",
  "project.verbs.chat.fresh": "the user's own page only: a valid call archives a chat and starts another",
};

/**
 * The anchor each entry's cases start from. `refuse: true` means every case must be refused: the
 * anchor itself is refused before anything runs (a missing session, a missing project), so changing
 * one param can't make a valid call. The spawning entries always have one.
 */
interface Anchor { anchor: Record<string, unknown>; refuse: boolean; kind: "refused" | "real" | "live"; onlyWrongTypes?: boolean }
function anchors(c: CommandEntry): Anchor[] {
  const missing: [string, string] = [missingPath, "no-such-id"];
  // Every path param: a dot segment in any spelling is refused by the request builder, before any request (it would resolve out of the route).
  for (const [name, p] of Object.entries(c.params)) if (p.in === "path") pendingSetup.push(async () => { for (const dots of [".", "..", "%2e", "%2E%2e", ".%2e"]) assert.throws(() => buildRequest(c, { ...fill(c), [name]: dots }), /can't be "\." or "\.\."/, `${c.id} ${name}=${dots}`); });
  if (c.id.startsWith("project.verb.")) return [{ anchor: { project: join(outside, "no-project") }, refuse: true, kind: "refused" }];
  // An unknown project: refused before anything starts (a valid call would start a coding session's chat).
  if (c.id === "project.coding.start") return [{ anchor: { pid: "no-such-project" }, refuse: true, kind: "refused" }];
  if (c.id === "project.setup.open" || c.id === "project.setup.get" || c.id === "project.setup.merge" || c.id.startsWith("project.verbs.")) return [{ anchor: { pid: "no-such-project" }, refuse: true, kind: "refused" }];
  // A real folder too, but only wrong-typed values: a string profile would start a chat.
  if (c.id === "session.create") return [{ anchor: { cwd: join(outside, "no-dir") }, refuse: true, kind: "refused" }, { anchor: { cwd: workDir() }, refuse: false, kind: "real", onlyWrongTypes: true }];
  if (c.id === "project.services.view") return [{ anchor: { pid: "no-such-project" }, refuse: false, kind: "real" }];
  if (c.id === "overseer.todo.remove") return [{ anchor: { id: "no-such-todo" }, refuse: true, kind: "refused" }];
  if (c.id === "overseer.todo.update") return [{ anchor: { id: "no-such-todo" }, refuse: true, kind: "refused" }, { anchor: { id: todoId("Fuzzed in place") }, refuse: false, kind: "real" }];
  if (c.id === "overseer.todo.add") return [{ anchor: { text: "a to-do" }, refuse: false, kind: "real" }];
  // A refused anchor (an unknown project, or an idea that isn't there), and a real one that reaches the body's own checks.
  if (c.id === "overseer.idea.update") return [{ anchor: { id: "§fuzz/none" }, refuse: true, kind: "refused" }, { anchor: (() => { const a: Record<string, unknown> = { id: "§fuzz/anchor" }; pendingSetup.push(async () => void (await import("./overseer-ideas")).addIdea({ id: "§fuzz/anchor", title: "Anchor" })); return a; })(), refuse: false, kind: "real" }];
  if (c.id === "project.overseer.idea.add") return [{ anchor: { pid: "no-such-project", id: "§gap/fuzz" }, refuse: true, kind: "refused" }, { anchor: Object.assign((() => { const a: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `po-${c.id}`); mkdirSync(d, { recursive: true }); a.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: c.id }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(a.pid)); await (await import("./org-engine")).hostOf(String(a.pid)).idle(); }); return a; })(), { id: "§gap/fuzz-add" }), refuse: false, kind: "real" }];
  if (c.id === "project.overseer.idea.update") return [{ anchor: { pid: "no-such-project", id: "§gap/fuzz" }, refuse: true, kind: "refused" }, { anchor: (() => { const a: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `po-${c.id}`); mkdirSync(d, { recursive: true }); a.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: c.id }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(a.pid)); await (await import("./org-engine")).hostOf(String(a.pid)).idle(); a.id = "§gap/fuzz-anchor"; await sendTo(app, "POST", `/api/projects/${a.pid}/overseer/ideas`, JSON.stringify({ id: a.id, title: "Anchor" })); }); return a; })(), refuse: false, kind: "real" }];
  if (c.id === "project.overseer.todo.add") return [{ anchor: { pid: "no-such-project" }, refuse: true, kind: "refused" }, { anchor: Object.assign((() => { const a: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `po-${c.id}`); mkdirSync(d, { recursive: true }); a.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: c.id }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(a.pid)); await (await import("./org-engine")).hostOf(String(a.pid)).idle(); }); return a; })(), { text: "a to-do" }), refuse: false, kind: "real" }];
  if (c.id === "project.overseer.todo.update") return [{ anchor: { pid: "no-such-project", id: "x" }, refuse: true, kind: "refused" }, { anchor: (() => { const a: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `po-${c.id}`); mkdirSync(d, { recursive: true }); a.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: c.id }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(a.pid)); await (await import("./org-engine")).hostOf(String(a.pid)).idle(); a.id = ((await sendTo(app, "POST", `/api/projects/${a.pid}/overseer/todos`, JSON.stringify({ text: "Anchor" }))).body as { todos: { id: string }[] }).todos[0]!.id; }); return a; })(), refuse: false, kind: "real" }];
  if (c.id === "project.overseer.todo.reorder") return [{ anchor: { pid: "no-such-project" }, refuse: true, kind: "refused" }, { anchor: (() => { const a: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `po-${c.id}`); mkdirSync(d, { recursive: true }); a.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: c.id }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(a.pid)); await (await import("./org-engine")).hostOf(String(a.pid)).idle(); a.id = ((await sendTo(app, "POST", `/api/projects/${a.pid}/overseer/todos`, JSON.stringify({ text: "Anchor" }))).body as { todos: { id: string }[] }).todos[0]!.id; }); return a; })(), refuse: false, kind: "real" }];
  // A registered project (made in the set-up, its id written into the anchor) takes each body past the project's lookup to the route's own checks.
  if (c.id === "project.update" || c.id === "project.worktree.merge" || c.id === "project.worktree.remove" || c.id === "project.claude-login.set" || c.id === "project.skills.get" || c.id === "project.skills.set" || c.id === "project.context-files.get" || c.id === "project.context-files.set" || c.id.startsWith("project.icon.")) {
    const v: Record<string, unknown> = {};
    pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
    return [{ anchor: { pid: "no-such-project" }, refuse: true, kind: "refused" }, { anchor: v, refuse: false, kind: "real" }];
  }
  if (c.id === "settings.cards.withdraw") return [{ anchor: { card: "sw_0" }, refuse: true, kind: "refused" }];
  if (c.id === "project.settings.undo" || c.id === "project.settings.propose.withdraw" || c.id === "project.overseer.settings.set") return [{ anchor: { pid: "no-such-project", card: "sc_1" }, refuse: true, kind: "refused" }, { anchor: withProject({ card: "sc_1" }), refuse: false, kind: "real", onlyWrongTypes: true }];
  // A folder that is no folder is refused whatever else the body says; one already registered (in the set-up) is the
  // route's own 409 after its checks of the body, so each case meets them and none registers a project.
  if (c.id === "project.create") {
    const d = join(root, `project-${++n}`);
    mkdirSync(d, { recursive: true });
    const v: Record<string, unknown> = {};
    pendingSetup.push(async () => { v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
    return [{ anchor: { root: join(outside, "no-dir") }, refuse: true, kind: "refused" }, { anchor: { root: d }, refuse: false, kind: "real" }];
  }
  // The usage routes ask the usage helper, which the unit tier doesn't start: the in-process ledger answers instead (prices off: no network), reset when this file ends. A refused anchor only where one exists: a bad range refuses every costs and performance case; today, session, sessions and prices have one param or none, so varying it replaces any refused value (today's tz isn't checked at all).
  if (c.id.startsWith("usage.")) return pendingSetup.push(async () => { const { setUsageAsker } = await import("./usage-helper/client"); const { BadRequest, createService } = await import("./usage-helper/service"); const svc = createService({ usageRoot: join(agentDir, "usage", "v1"), stateDir: join(agentDir, "sova", "usage-ledger"), pricesPath: join(agentDir, "sova", "model-prices.json"), log: () => {}, prices: { enabled: false } }); setUsageAsker(async (op, params) => { try { return { status: 200, body: Buffer.from(JSON.stringify(await svc.answer({ ...params, op }))) }; } catch (err) { return err instanceof BadRequest ? { status: 400, body: Buffer.from(JSON.stringify({ error: err.message })) } : { status: 500, body: Buffer.from(JSON.stringify({ error: "usage-helper-failed" })) }; } }); after(() => setUsageAsker(null)); }), [...(c.params.range ? [{ anchor: { range: "bogus" }, refuse: true, kind: "refused" as const }] : []), { anchor: {}, refuse: false, kind: "real" }];
  // In-chat actions: a missing session, and a real file a terminal holds, whose 409 comes after the body and wait checks, so each wrong-typed value is refused for itself.
  if (c.id.startsWith("chat.")) return [{ anchor: { session: sessionArg(c, missing) }, refuse: true, kind: "refused" }, { anchor: { session: sessionArg(c, liveSession()) }, refuse: true, kind: "live" }];
  // It takes no input, and every call asks each provider over the network, which the unit tier may not: no cases.
  if (c.id === "insights.usage.refresh") return [];
  // A whole valid group, and a listed group with a login in the registry: each wrong-typed value meets the route's own checks.
  if (c.id === "login-reservations.group.set") return [{ anchor: { group: "fuzz-anchor", label: "Anchor", callers: ["peer:lan:fuzz-anchor"] }, refuse: false, kind: "real" }];
  if (c.id === "login-reservations.login.reserve") {
    const a: Record<string, unknown> = { login: fuzzLogin(), group: "fuzz-anchor-reserve" };
    pendingSetup.push(async () => void (await sendTo(app, "PUT", `/api/login-reservations/groups/${a.group}`, JSON.stringify({ label: "Anchor", callers: [] }))));
    return [{ anchor: a, refuse: false, kind: "real" }];
  }
  const out: Anchor[] = [];
  // Tags are kept by id, for any id: a missing session is no refusal there (a finding, reported).
  // The job id is checked before the session: a refused anchor (no such session) and a real one (no such job) both carry one.
  if (c.id === "session.job.stop") return [{ anchor: { session: missing[0], id: "j1" }, refuse: true, kind: "refused" }, { anchor: { session: session()[0], id: "j1" }, refuse: false, kind: "real" }];
  if (c.id === "session.tags.set") return [{ anchor: { session: "no-such-id" }, refuse: false, kind: "real" }, { anchor: { session: session()[1] }, refuse: false, kind: "real" }];
  // Labels are read by id, for any id (an id with none reads as none); the write refuses every caller but a key before its body.
  if (c.id === "session.labels.get") return [{ anchor: { session: "no-such-id" }, refuse: false, kind: "real" }, { anchor: { session: session()[1] }, refuse: false, kind: "real" }];
  if (c.params.session) {
    out.push({ anchor: { session: sessionArg(c, missing) }, refuse: true, kind: "refused" });
    if (!VALIDATE_ONLY[c.id]) out.push({ anchor: { session: sessionArg(c, session(c.id.includes("archive"))) }, refuse: false, kind: "real" });
    // A real file a terminal holds: past the session lookup, refused before any chat starts.
    else out.push({ anchor: { session: sessionArg(c, liveSession()) }, refuse: true, kind: "live" });
  } else out.push({ anchor: {}, refuse: false, kind: "real" });
  return out;
}

/** A valid call and what it must do: `looks` changes nothing on disk; `changes` changes it and the oracle reads it back. */
interface Fixture { values: () => Record<string, unknown>; status: number; oracle?: (body: unknown, values: Record<string, unknown>) => Promise<void> }
/** A playbook of the user's own with a description (one choice, topic), made once. */
let fuzzPlaybookMade = false;
function fuzzPlaybook(): string {
  if (!fuzzPlaybookMade) {
    const dir = join(agentDir, "sova", "playbooks", "fuzz-card");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "PLAYBOOK.md"), "---\ntitle: Fuzz card\n---\nConduct.\n");
    writeFileSync(join(dir, "playbook.json"), JSON.stringify({ version: 1, inputs: [{ id: "topic", label: "Topic", type: "text", ask: "always", required: true }] }));
    fuzzPlaybookMade = true;
  }
  return "fuzz-card";
}
/** A draft card of that playbook, opened in-process before the call; `more` adds the call's other values. */
function fuzzRun(more: (v: Record<string, unknown>) => Record<string, unknown>): Record<string, unknown> {
  const v: Record<string, unknown> = {};
  pendingSetup.push(async () => {
    const opened = await sendTo(app, "POST", "/api/playbook-runs", JSON.stringify({ playbook: { source: "user", id: fuzzPlaybook() }, cwd: root }));
    v.run = (opened.body as { id: string }).id;
    Object.assign(v, more({}));
  });
  return v;
}
const read = async (method: string, url: string) => (await sendTo(app, method, url)).body as Record<string, unknown>;
/** A login in this state root's registry (no credential): what a reservation names. Added once. */
const FUZZ_LOGIN = "l-0000f022";
let fuzzLoginAdded = false;
function fuzzLogin(): string {
  if (!fuzzLoginAdded) {
    fuzzLoginAdded = true;
    pendingSetup.push(async () => {
      const { updateAccounts } = await import("../pi-config/extensions/claude-code/accounts.ts");
      updateAccounts(agentDir, (a) => { if (!a.logins.some((l) => l.id === FUZZ_LOGIN)) a.logins.push({ id: FUZZ_LOGIN, addedAt: 1, enabled: true, device: "elsewhere", identity: null }); });
    });
  }
  return FUZZ_LOGIN;
}
const titleOf = async (id: string) => (await read("GET", `/api/sessions/summary?id=${id}`)).title;
const pathToId = (p: unknown) => /_(fuzz-\d+)\.jsonl$/.exec(String(p))![1]!;
/** An org with a project and one owner request, made in-process; the valid call closes it. */
function ownerRequestFixture(status: "done" | "declined"): Fixture {
  return {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => {
        const orgs = await import("./orgs");
        const store = await import("./project-assistant-store");
        const d = join(root, `org-project-${++n}`);
        mkdirSync(d, { recursive: true });
        const org = await orgs.createOrg({ name: `Fuzz Org ${n}`, dir: join(root, `org-${n}`) });
        const proj = await orgs.addProject(org.id, { name: "Fuzz project", root: d });
        v["org-id"] = org.id;
        v["request-id"] = store.fileRequest(org.id, { projectId: proj.id, kind: "bug", title: "A fuzz request", text: "Filed by the fuzz." }).id;
      });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal((await import("./project-assistant-store")).findRequest(String(v["org-id"]), String(v["request-id"]))?.status, status),
  };
}

/** An org with a project, for the versions on its owner's page (§app.project-assistant/versions); `oracle` reads the
    summary kept for the copy `i_fuzz` afterwards. */
function versionFixture(oracle?: (e: import("./version-summaries").SummaryEntry | undefined) => void, extra: Record<string, unknown> = {}): Fixture {
  return {
    values: () => {
      const v: Record<string, unknown> = { instance: "i_fuzz", ...extra };
      pendingSetup.push(async () => {
        const orgs = await import("./orgs");
        const d = join(root, `org-project-${++n}`);
        mkdirSync(d, { recursive: true });
        const org = await orgs.createOrg({ name: `Fuzz Org ${n}`, dir: join(root, `org-${n}`) });
        const proj = await orgs.addProject(org.id, { name: "Fuzz project", root: d });
        v["org-id"] = org.id;
        v["project-id"] = proj.id;
      });
      return v;
    },
    status: 200,
    ...(oracle ? { oracle: async (_b: unknown, v: Record<string, unknown>) => oracle((await import("./version-summaries")).readSummaries(String(v["org-id"]), String(v["project-id"]))["i_fuzz"]) } : {}),
  };
}

/** A square PNG's signature and IHDR (the icon routes read no further). */
function fakePng(side: number): Buffer {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(side, 16);
  b.writeUInt32BE(side, 20);
  return b;
}
/** A registered project for an icon fixture; `uploaded`: it has an uploaded icon already. */
function iconProject(values: Record<string, unknown>, uploaded = false): Record<string, unknown> {
  const v: Record<string, unknown> = { ...values };
  pendingSetup.push(async () => {
    const d = join(root, `project-${++n}`);
    mkdirSync(d, { recursive: true });
    v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id;
    await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`);
    if (uploaded) await sendTo(app, "PUT", `/api/projects/${v.pid}/icon`, JSON.stringify({ png: fakePng(64).toString("base64") }));
  });
  return v;
}

const FIXTURES: Record<string, Fixture> = {
  "design.list": { values: () => ({ session: session()[0] }), status: 200 },
  "design.page": { values: () => ({ session: session()[0], label: "A" }), status: 404 },
  "design.history": { values: () => ({ session: session()[0] }), status: 200 },
  "playbook.run.list": { values: () => ({ session: session()[0] }), status: 200 },
  "playbook.run.get": { values: () => ({ run: "pr_aaaaaaaaaaaa" }), status: 404 },
  "playbook.run.open": { values: () => ({ playbook: { source: "user", id: fuzzPlaybook() }, cwd: root }), status: 201, oracle: async (b) => assert.equal((await read("GET", `/api/playbook-runs/${(b as { id: string }).id}`)).state, "draft") },
  "playbook.run.edit": { values: () => fuzzRun((v) => ({ ...v, revision: 1, edits: { choices: { topic: "fuzzed" } } })), status: 200, oracle: async (_b, v) => assert.equal(((await read("GET", `/api/playbook-runs/${String(v.run)}`)).choices as { value: unknown }[])[0]!.value, "fuzzed") },
  "session.list": { values: () => ({}), status: 200 },
  "session.get": { values: () => ({ session: session()[1] }), status: 200 },
  "session.read": { values: () => ({ session: session()[0] }), status: 200 },
  "session.senders.get": { values: () => ({ session: session()[0] }), status: 200 },
  "session.pairs.list": { values: () => ({}), status: 200 },
  "session.pairs.unpair": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { v.pairing = (await import("./topics")).topicStore().openPair({ sessionId: `fz-a-${++n}`, path: join(root, `fz-a-${n}.jsonl`), job: "A." }, { sessionId: `fz-b-${n}`, path: join(root, `fz-b-${n}.jsonl`), job: "B." }).pair.id; }); return v; }, status: 200, oracle: async (_b, v) => assert.ok((await import("./topics")).topicStore().pair(String(v.pairing))?.endedAt) },
  "session.pairs.resume": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const s = (await import("./topics")).topicStore(); const p = s.openPair({ sessionId: `fz-c-${++n}`, path: join(root, `fz-c-${n}.jsonl`), job: "C." }, { sessionId: `fz-d-${n}`, path: join(root, `fz-d-${n}.jsonl`), job: "D." }).pair; for (let i = 0; i < 40; i++) s.countPairNote(p.id, "toA"); v.pairing = p.id; }); return v; }, status: 200, oracle: async (_b, v) => assert.equal((await import("./topics")).topicStore().pair(String(v.pairing))?.notes.toA, 0) },
  "project.services.view": { values: () => ({ pid: "no-such-project" }), status: 404 },
  "org.owner.request.done": ownerRequestFixture("done"),
  "org.owner.request.decline": ownerRequestFixture("declined"),
  "org.project.versions": versionFixture(),
  "org.project.version.rewrite": versionFixture((e) => assert.equal(e?.team?.text, "Fuzz summary"), { text: "Fuzz summary" }),
  "org.project.version.automatic": versionFixture((e) => assert.equal(e?.team, undefined)),
  "org.project.version.hide": versionFixture((e) => assert.equal(e?.hidden, true)),
  "org.project.version.show": versionFixture((e) => assert.equal(e?.hidden, undefined)),
  "org.owner.request.noted": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => {
        const orgs = await import("./orgs");
        const store = await import("./project-assistant-store");
        const d = join(root, `org-project-${++n}`);
        mkdirSync(d, { recursive: true });
        const org = await orgs.createOrg({ name: `Fuzz Org ${n}`, dir: join(root, `org-${n}`) });
        const proj = await orgs.addProject(org.id, { name: "Fuzz project", root: d });
        const r = store.fileRequest(org.id, { projectId: proj.id, kind: "bug", title: "A fuzz request", text: "Filed by the fuzz." });
        store.setRequestStatus(org.id, r.id, "started");
        store.closeRequestLine(org.id, r.id, { kind: "owner", personId: "p_fuzz" });
        v["org-id"] = org.id;
        v["request-id"] = r.id;
      });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal((await import("./project-assistant-store")).findRequest(String(v["org-id"]), String(v["request-id"]))?.closed?.noted, true),
  },
  "overseer.attention": { values: () => ({}), status: 200 },
  "overseer.abilities": { values: () => ({}), status: 200 },
  "overseer.todo.list": { values: () => ({}), status: 200 },
  "models.list": { values: () => ({}), status: 200 },
  "settings.models.check.status": { values: () => ({}), status: 200 },
  "extensions.list": { values: () => ({}), status: 200 },
  "session.create": {
    values: () => { const d = join(root, "work"); mkdirSync(d, { recursive: true }); return { cwd: d }; },
    status: 201,
    oracle: async (body) => {
      const path = (body as { path?: string }).path;
      assert.ok(path && existsSync(path), `a new session file: ${JSON.stringify(body).slice(0, 200)}`);
    },
  },
  "session.scratch.create": {
    values: () => ({}),
    status: 201,
    oracle: async (body) => {
      const b = body as { path?: string; scratch?: boolean; cwd?: string };
      assert.ok(b.path && existsSync(b.path) && b.scratch === true && b.cwd && existsSync(b.cwd), `a new scratch session in its own folder: ${JSON.stringify(body).slice(0, 200)}`);
    },
  },
  "session.scratch.delete": {
    // A scratch session written just now: deleted at once, no recent-write wait.
    values: () => { const s = session(true); pendingSetup.push(async () => (await import("./scratch-sessions")).markScratch(s[1])); return { session: s[0] }; },
    status: 200,
    oracle: async (_b, v) => assert.equal(existsSync(String(v.session)), false),
  },
  "session.scratch.delete-all": {
    // Two scratch sessions, one written just now: both go, and none is left marked.
    values: () => { const a = session(true); const b = session(true); pendingSetup.push(async () => { const m = await import("./scratch-sessions"); m.markScratch(a[1]); m.markScratch(b[1]); }); return { __a: a[0], __b: b[0] }; },
    status: 200,
    oracle: async (body, v) => {
      assert.equal(existsSync(String(v.__a)) || existsSync(String(v.__b)), false);
      assert.deepEqual((body as { refused: unknown[] }).refused, []);
      assert.deepEqual((await import("./scratch-sessions")).scratchIds(), []);
    },
  },
  "session.title.set": {
    values: () => ({ session: session()[0], title: "Named by the fuzz" }),
    status: 200,
    oracle: async (_b, v) => assert.equal(await titleOf(pathToId(v.session)), "Named by the fuzz"),
  },
  "session.title.reset": {
    values: () => { const s = session(); writeTitle(s[0]); return { session: s[0] }; },
    status: 200,
    oracle: async (_b, v) => assert.equal(await titleOf(pathToId(v.session)), "hi"),
  },
  "session.tags.set": {
    values: () => ({ session: session()[1], tags: ["fuzzed"] }),
    status: 200,
    oracle: async (_b, v) => assert.ok(JSON.stringify(await read("GET", `/api/sessions/summary?id=${v.session}`)).includes("fuzzed")),
  },
  "session.labels.get": { values: () => ({ session: session()[1] }), status: 200 },
  "session.archive": {
    values: () => ({ session: session(true)[0] }),
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/sessions/summary?id=${pathToId(v.session)}`)).archived, true),
  },
  "session.job.list": {
    values: () => ({ session: session()[0] }),
    status: 200,
    oracle: async (body) => assert.deepEqual(body, { jobs: [] }),
  },
  "session.unarchive": {
    values: () => { const s = session(true); archived.push(s[0]); return { session: s[0] }; },
    status: 200,
    oracle: async (_b, v) => assert.notEqual((await read("GET", `/api/sessions/summary?id=${pathToId(v.session)}`)).archived, true),
  },
  "attention.dismiss": {
    values: () => ({ session: session()[0], since: 1 }),
    status: 200,
    oracle: async (b) => assert.equal((b as { since: number }).since, 1),
  },
  "attention.undismiss": {
    values: () => { const s = session(); mkdirSync(join(agentDir, "sova"), { recursive: true }); writeFileSync(join(agentDir, "sova", "needs-you-dismissed.json"), JSON.stringify({ [s[0]]: { since: 1, at: 1 } })); return { session: s[0] }; },
    status: 200,
    oracle: async (b) => assert.equal((b as { undone: boolean }).undone, true),
  },
  "overseer.todo.add": {
    values: () => ({ text: "Fuzz to-do" }),
    status: 201,
    oracle: async () => assert.ok(JSON.stringify(await read("GET", "/api/overseer/todos")).includes("Fuzz to-do")),
  },
  "overseer.todo.update": {
    values: () => ({ id: todoId("Update me"), text: "Updated by the fuzz" }),
    status: 200,
    oracle: async () => assert.ok(JSON.stringify(await read("GET", "/api/overseer/todos")).includes("Updated by the fuzz")),
  },
  "overseer.todo.remove": {
    values: () => ({ id: todoId("Remove me") }),
    status: 200,
    oracle: async () => assert.ok(!JSON.stringify(await read("GET", "/api/overseer/todos")).includes("Remove me")),
  },
  "session.draft.get": { values: () => ({ session: session()[0] }), status: 200 },
  "session.tools.get": { values: () => ({ session: session()[0] }), status: 200 },
  "session.context": { values: () => ({ session: session()[0] }), status: 200 },
  // A path the setup doesn't list: refused before any read.
  "session.context.file": { values: () => ({ session: session()[0], file: "/etc/hostname" }), status: 404 },
  // A file the chat never used: refused before any read.
  "session.file": { values: () => ({ session: session()[0], file: "/etc/notes.md" }), status: 404 },
  "session.context.view": { values: () => ({ session: session()[0] }), status: 200 },
  "session.align.triage": { values: () => ({ session: session()[0] }), status: 200 },
  "session.time-spent": { values: () => ({ session: session()[0] }), status: 200 },
  "session.workers.checks": { values: () => ({ session: session()[0] }), status: 200 },
  "session.insights": { values: () => ({ session: session()[0] }), status: 200 },
  "session.group.list": { values: () => ({}), status: 200 },
  "session.fork": {
    values: () => {
      // A reply to fork from, and a file last written an hour ago, past the guard on files a process may still be writing.
      const path = session()[0];
      const fs = process.getBuiltinModule("node:fs");
      fs.appendFileSync(path, `${JSON.stringify({ type: "message", id: "a1", parentId: "m1", timestamp: "2026-10-17T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: "hello" }], provider: "fuzz", model: "fuzz", stopReason: "stop", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } })}\n`);
      const then = new Date(Date.now() - 3_600_000);
      fs.utimesSync(path, then, then);
      return { session: path, entry: "a1" };
    },
    status: 201,
    oracle: async (body, v) => {
      const path = (body as { path?: string }).path;
      assert.ok(path && path !== v.session && existsSync(path), `a new session file: ${JSON.stringify(body).slice(0, 200)}`);
    },
  },
  "session.draft.set": {
    values: () => ({ session: session()[0], text: "Drafted by the fuzz" }),
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/sessions/draft?path=${encodeURIComponent(String(v.session))}`)).text, "Drafted by the fuzz"),
  },
  "session.group.create": {
    values: () => ({ name: "Fuzz group" }),
    status: 201,
    oracle: async () => assert.ok(JSON.stringify(await read("GET", "/api/session-groups")).includes("Fuzz group")),
  },
  "session.group.rename": {
    values: () => {
      // The group is made in the set-up, and its id written into these values before the call.
      const v: Record<string, unknown> = { name: "Renamed by the fuzz" };
      pendingSetup.push(async () => void (v.group = ((await sendTo(app, "POST", "/api/session-groups", JSON.stringify({ name: "Rename me" }))).body as { id: string }).id));
      return v;
    },
    status: 200,
    oracle: async () => {
      const groups = JSON.stringify(await read("GET", "/api/session-groups"));
      assert.ok(groups.includes("Renamed by the fuzz") && !groups.includes("Rename me"), groups.slice(0, 300));
    },
  },
  "session.group.delete": {
    values: () => {
      // The group is made in the set-up, and its id written into these values before the call.
      const v: Record<string, unknown> = { };
      pendingSetup.push(async () => void (v.group = ((await sendTo(app, "POST", "/api/session-groups", JSON.stringify({ name: "Delete me" }))).body as { id: string }).id));
      return v;
    },
    status: 200,
    oracle: async () => assert.ok(!JSON.stringify(await read("GET", "/api/session-groups")).includes("Delete me")),
  },
  "session.group.assign": {
    values: () => {
      // The group is made in the set-up, and its id written into these values before the call.
      const v: Record<string, unknown> = { session: session()[0] };
      pendingSetup.push(async () => void (v.group = ((await sendTo(app, "POST", "/api/session-groups", JSON.stringify({ name: "Assign here" }))).body as { id: string }).id));
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.ok(JSON.stringify(await read("GET", "/api/session-groups")).includes(pathToId(v.session))),
  },
  "overseer.todo.reorder": {
    values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { for (const text of ["Order A", "Order B"]) await sendTo(app, "POST", "/api/overseer/todos", JSON.stringify({ text })); v.ids = ((await read("GET", "/api/overseer/todos")).todos as { id: string }[]).map((t) => t.id).reverse(); }); return v; },
    status: 200,
    oracle: async (_b, v) => assert.deepEqual(((await read("GET", "/api/overseer/todos")).todos as { id: string }[]).map((t) => t.id), v.ids),
  },
  "overseer.todo.clear-done": {
    values: () => { pendingSetup.push(async () => { const t = ((await sendTo(app, "POST", "/api/overseer/todos", JSON.stringify({ text: "Clear me when done" }))).body as { todos: { id: string; text: string }[] }).todos.find((x) => x.text === "Clear me when done")!; await sendTo(app, "PATCH", `/api/overseer/todo?id=${t.id}`, JSON.stringify({ done: true })); }); return {}; },
    status: 200,
    oracle: async () => assert.ok(!JSON.stringify(await read("GET", "/api/overseer/todos")).includes("Clear me when done")),
  },
  "overseer.idea.list": { values: () => ({}), status: 200 },
  "overseer.idea.get": { values: () => { pendingSetup.push(async () => void (await import("./overseer-ideas")).addIdea({ id: "§fuzz/to-read", title: "To read" })); return { id: "§fuzz/to-read" }; }, status: 200 },
  "overseer.idea.update": {
    values: () => { pendingSetup.push(async () => void (await import("./overseer-ideas")).addIdea({ id: "§fuzz/to-update", title: "Before" })); return { id: "§fuzz/to-update", title: "Updated by the fuzz" }; },
    status: 200,
    oracle: async () => assert.ok(JSON.stringify(await read("GET", `/api/overseer/idea?id=${encodeURIComponent("§fuzz/to-update")}`)).includes("Updated by the fuzz")),
  },
  "overseer.notes.get": { values: () => ({}), status: 200 },
  "overseer.notes.set": {
    values: () => ({ text: "Noted by the fuzz" }),
    status: 200,
    oracle: async () => assert.equal((await read("GET", "/api/overseer/notes")).text, "Noted by the fuzz"),
  },
  "project.overseer.idea.list": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); }); return v; }, status: 200 },
  "project.overseer.idea.get": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); v.id = "§gap/fuzz-fixture"; await sendTo(app, "POST", `/api/projects/${v.pid}/overseer/ideas`, JSON.stringify({ id: v.id, title: "Before" })); }); return v; }, status: 200 },
  "project.overseer.idea.add": { values: () => { const v: Record<string, unknown> = { id: "§gap/fuzz-added", title: "Added by the fuzz" }; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); }); return v; }, status: 201, oracle: async (_b, v) => assert.ok(JSON.stringify(await read("GET", `/api/projects/${v.pid}/overseer/ideas`)).includes("Added by the fuzz")) },
  "project.overseer.idea.update": { values: () => { const v: Record<string, unknown> = { title: "Updated by the fuzz" }; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); v.id = "§gap/fuzz-fixture"; await sendTo(app, "POST", `/api/projects/${v.pid}/overseer/ideas`, JSON.stringify({ id: v.id, title: "Before" })); }); return v; }, status: 200, oracle: async (_b, v) => assert.ok(JSON.stringify(await read("GET", `/api/projects/${v.pid}/overseer/idea?id=${encodeURIComponent(String(v.id))}`)).includes("Updated by the fuzz")) },
  "project.overseer.todo.list": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); }); return v; }, status: 200 },
  "project.overseer.todo.add": { values: () => { const v: Record<string, unknown> = { text: "Added by the fuzz" }; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); }); return v; }, status: 201, oracle: async (_b, v) => assert.ok(JSON.stringify(await read("GET", `/api/projects/${v.pid}/overseer/todos`)).includes("Added by the fuzz")) },
  "project.overseer.todo.update": { values: () => { const v: Record<string, unknown> = { text: "Updated by the fuzz" }; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); for (const text of ["Kept", "Done one"]) await sendTo(app, "POST", `/api/projects/${v.pid}/overseer/todos`, JSON.stringify({ text })); const ids = ((await read("GET", `/api/projects/${v.pid}/overseer/todos`)).todos as { id: string }[]).map((t) => t.id); v.id = ids[1]; v.ids = [...ids].reverse(); }); return v; }, status: 200, oracle: async (_b, v) => assert.ok(JSON.stringify(await read("GET", `/api/projects/${v.pid}/overseer/todos`)).includes("Updated by the fuzz")) },
  "project.overseer.todo.remove": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); for (const text of ["Kept", "Done one"]) await sendTo(app, "POST", `/api/projects/${v.pid}/overseer/todos`, JSON.stringify({ text })); const ids = ((await read("GET", `/api/projects/${v.pid}/overseer/todos`)).todos as { id: string }[]).map((t) => t.id); v.id = ids[1]; v.ids = [...ids].reverse(); }); return v; }, status: 200, oracle: async (_b, v) => assert.ok(!JSON.stringify(await read("GET", `/api/projects/${v.pid}/overseer/todos`)).includes("Done one")) },
  "project.overseer.todo.reorder": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); for (const text of ["Kept", "Done one"]) await sendTo(app, "POST", `/api/projects/${v.pid}/overseer/todos`, JSON.stringify({ text })); const ids = ((await read("GET", `/api/projects/${v.pid}/overseer/todos`)).todos as { id: string }[]).map((t) => t.id); v.id = ids[1]; v.ids = [...ids].reverse(); }); return v; }, status: 200, oracle: async (_b, v) => assert.deepEqual(((await read("GET", `/api/projects/${v.pid}/overseer/todos`)).todos as { id: string; text: string }[]).map((t) => t.id), v.ids) },
  "project.overseer.todo.clear-done": { values: () => { const v: Record<string, unknown> = {}; pendingSetup.push(async () => { const d = join(root, `pf-${Math.random().toString(36).slice(2)}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d, name: "Fuzz fixture" }))).body as { project: { id: string } }).project.id; /* its runtime registry's first read, done now: no write lands after the hash */ await (await import("./projects/runtime")).observe(String(v.pid)); await (await import("./org-engine")).hostOf(String(v.pid)).idle(); for (const text of ["Kept", "Done one"]) await sendTo(app, "POST", `/api/projects/${v.pid}/overseer/todos`, JSON.stringify({ text })); const ids = ((await read("GET", `/api/projects/${v.pid}/overseer/todos`)).todos as { id: string }[]).map((t) => t.id); v.id = ids[1]; v.ids = [...ids].reverse(); await sendTo(app, "PATCH", `/api/projects/${v.pid}/overseer/todo?id=${v.id}`, JSON.stringify({ done: true })); }); return v; }, status: 200, oracle: async (_b, v) => assert.ok(!JSON.stringify(await read("GET", `/api/projects/${v.pid}/overseer/todos`)).includes("Done one")) },
  "project.list": { values: () => ({}), status: 200 },
  "project.glance": { values: () => ({}), status: 200 },
  "project.get": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.worktree.list": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.files.list": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.create": {
    values: () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); return { root: d }; },
    status: 201,
    oracle: async (body, v) => {
      const id = (body as { project?: { id?: string } }).project?.id;
      assert.ok(id, JSON.stringify(body).slice(0, 200));
      assert.ok(JSON.stringify(await read("GET", "/api/projects")).includes(id), `${id} is listed`);
      assert.equal((await read("GET", `/api/projects/${id}`)).root, canonicalPath(String(v.root)));
      // Its software registry's first read lands now (it would land half a second later, inside another fixture's window).
      await sendTo(app, "GET", `/api/projects/${id}/runtime`);
    },
  },
  "project.update": {
    values: () => {
      const v: Record<string, unknown> = { name: "Renamed by the fuzz" };
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/projects/${v.pid}`)).name, "Renamed by the fuzz"),
  },
  "project.claude-login.get": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.claude-login.set": {
    values: () => {
      const v: Record<string, unknown> = { login: "default" };
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/projects/${v.pid}/claude-login`)).setting, "default"),
  },
  // A project's skill defaults: a project whose folder has one skill, disallowed and read back.
  "project.skills.get": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.skills.set": {
    values: () => {
      const v: Record<string, unknown> = { skills: { "fuzz-skill": "disallowed" } };
      pendingSetup.push(async () => {
        const d = join(root, `project-${++n}`);
        mkdirSync(join(d, ".agents", "skills", "fuzz-skill"), { recursive: true });
        writeFileSync(join(d, ".agents", "skills", "fuzz-skill", "SKILL.md"), "---\nname: fuzz-skill\ndescription: A skill the fuzz disallows.\n---\nBody.\n");
        v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id;
        await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`);
      });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/projects/${v.pid}/skills`)).skills as { name: string; state: string }[]).find((s) => s.name === "fuzz-skill")?.state, "disallowed"),
  },
  // A project's context files: one project file, disallowed (open to every caller) and read back.
  "project.context-files.get": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.context-files.set": {
    values: () => {
      const v: Record<string, unknown> = { files: { "AGENTS.md": "disallowed" } };
      pendingSetup.push(async () => {
        const d = join(root, `project-${++n}`);
        mkdirSync(d, { recursive: true });
        writeFileSync(join(d, "AGENTS.md"), "# Fuzz\n");
        v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id;
        await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`);
      });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/projects/${v.pid}/context-files`)).files as { key: string; state: string }[]).find((s) => s.key === "AGENTS.md")?.state, "disallowed"),
  },
  // A folder's lists (a recorded chat's folder): one context file, disallowed (open to every caller) and read back.
  "session.folder-approvals.get": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `folder-${++n}`); mkdirSync(d, { recursive: true }); chatIn(d); v.cwd = d; });
      return v;
    },
    status: 200,
  },
  "session.folder-approvals.set": {
    values: () => {
      const v: Record<string, unknown> = { files: { "AGENTS.md": "disallowed" } };
      pendingSetup.push(async () => { const d = join(root, `folder-${++n}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "AGENTS.md"), "# Fuzz\n"); chatIn(d); v.cwd = d; });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/folder-approvals?cwd=${encodeURIComponent(String(v.cwd))}`)).files as { key: string; state: string }[]).find((s) => s.key === "AGENTS.md")?.state, "disallowed"),
  },
  // A project's icon (§app.projects/icon): its upload and letters switch are kept under the state root.
  "project.icon.get": { values: () => iconProject({}), status: 200 },
  "project.icon.upload": {
    values: () => iconProject({ png: fakePng(64).toString("base64") }),
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/projects/${v.pid}/icon/info`)).use, "upload"),
  },
  "project.icon.letters": {
    values: () => iconProject({ letters: true }),
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/projects/${v.pid}/icon/info`)).use, "letters"),
  },
  "project.icon.remove": {
    values: () => iconProject({}, true),
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/projects/${v.pid}/icon/info`)).uploaded, undefined),
  },
  "org.claude-login.get": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const org = await (await import("./orgs")).createOrg({ name: `Fuzz Org ${++n}`, dir: join(root, `org-${n}`) }); v["org-id"] = org.id; });
      return v;
    },
    status: 200,
  },
  "org.claude-login.set": {
    values: () => {
      const v: Record<string, unknown> = { login: "default" };
      pendingSetup.push(async () => { const org = await (await import("./orgs")).createOrg({ name: `Fuzz Org ${++n}`, dir: join(root, `org-${n}`) }); v["org-id"] = org.id; });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/orgs/${v["org-id"]}/claude-login`)).setting, "default"),
  },
  // Logins reserved for groups of computers (§app.claude-logins/reserved): left off, so no other entry's chat is bound.
  "login-reservations.get": { values: () => ({}), status: 200 },
  "login-reservations.set": {
    values: () => ({ on: false, texts: { noLogin: "No login here, fuzz." } }),
    status: 200,
    oracle: async () => assert.equal(((await read("GET", "/api/login-reservations")).texts as { noLogin?: string }).noLogin, "No login here, fuzz."),
  },
  "login-reservations.group.set": {
    values: () => ({ group: `fuzz-${++n}`, label: "Fuzz group", callers: [`peer:lan:fuzz${n}`] }),
    status: 200,
    oracle: async (_b, v) => assert.ok(((await read("GET", "/api/login-reservations")).groups as { id: string }[]).some((g) => g.id === v.group)),
  },
  "login-reservations.group.delete": {
    values: () => {
      const v: Record<string, unknown> = { group: `fuzz-${++n}` };
      pendingSetup.push(async () => { await sendTo(app, "PUT", `/api/login-reservations/groups/${v.group}`, JSON.stringify({ label: "Fuzz group", callers: [] })); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", "/api/login-reservations")).groups as { id: string }[]).some((g) => g.id === v.group), false),
  },
  "login-reservations.login.reserve": {
    values: () => {
      const v: Record<string, unknown> = { login: fuzzLogin(), group: `fuzz-${++n}` };
      pendingSetup.push(async () => { await sendTo(app, "PUT", `/api/login-reservations/groups/${v.group}`, JSON.stringify({ label: "Fuzz group", callers: [] })); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", "/api/login-reservations")).reserved as { claude?: Record<string, string> }).claude?.[String(v.login)], v.group),
  },
  "login-reservations.login.unreserve": {
    values: () => {
      const v: Record<string, unknown> = { login: fuzzLogin() };
      const group = `fuzz-${++n}`;
      pendingSetup.push(async () => {
        await sendTo(app, "PUT", `/api/login-reservations/groups/${group}`, JSON.stringify({ label: "Fuzz group", callers: [] }));
        await sendTo(app, "PUT", `/api/claude/accounts/${v.login}/reservation`, JSON.stringify({ group }));
      });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", "/api/login-reservations")).reserved as { claude?: Record<string, string> }).claude?.[String(v.login)], undefined),
  },
  "project.copies.running": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.deepEqual((await read("GET", `/api/projects/${v.pid}/running-copies`)).copies, [], "nothing runs"),
  },
  "project.archive": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.ok((await read("GET", `/api/projects/${v.pid}`)).archived, "archived"),
  },
  "project.unarchive": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); await sendTo(app, "POST", `/api/projects/${v.pid}/archive`, "{}"); });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal((await read("GET", `/api/projects/${v.pid}`)).archived, undefined),
  },
  "targets.list": { values: () => ({}), status: 200 },
  "folders.list": { values: () => ({ path: outside }), status: 200 },
  "audit.list": { values: () => ({ limit: 5 }), status: 200 },
  "cwds.list": { values: () => ({}), status: 200 },
  "files.list": { values: () => ({ cwd: outside }), status: 200 },
  "models.favorite": { values: () => ({ ref: "zai/glm-5.3", favorite: true }), status: 200, oracle: async () => assert.match(readFileSync(join(agentDir, "model-favorites.json"), "utf8"), /glm-5\.3/) },
  "usage.costs": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.costs")!), {}), status: 200 },
  "usage.performance": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.performance")!), {}), status: 200 },
  "usage.time": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.time")!), {}), status: 200 },
  "usage.today": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.today")!), {}), status: 200 },
  "usage.session": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.session")!), { sid: "no-such-sid" }), status: 200 },
  "chat.usage": { values: () => ({ chat: "no-such-chat" }), status: 404 },
  "usage.sessions": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.sessions")!), { sids: ["no-such-sid"] }), status: 200 },
  "usage.prices": { values: () => (anchors(COMMANDS.find((e) => e.id === "usage.prices")!), {}), status: 200 },
  "insights.usage": { values: () => ({}), status: 200 },
  "insights.usage.history": { values: () => ({ series: "fuzz", window: "5h" }), status: 200 },
  "insights.agents": { values: () => ({}), status: 200 },
  "insights.worktrees": { values: () => ({ paths: ["fuzz"] }), status: 200 },
  "insights.session.workers": { values: () => ({ session: session()[0] }), status: 200 },
  "insights.session.inbox": { values: () => ({ session: session()[0], team: "team_01", worker: "ag_01" }), status: 404 },
  "sova.health": { values: () => ({}), status: 200 },
  ...Object.fromEntries(["sova", "models", "provider-limits", "align", "delegate", "spec", "team", "summarizer", "overseer", "memory", "subagents"].map((d) => [`settings.${d}.get`, { values: () => ({}), status: 200 }])),
  "settings.align.set": { values: () => ({ style: "default", visuals: true }), status: 200, oracle: async () => assert.equal(((await read("GET", "/api/settings/align")).settings as { visuals: boolean }).visuals, true) },
  "settings.assistant-default.set": { values: () => ({ assistant: { model: "zai/glm-5.3", thinking: "high" } }), status: 200, oracle: async () => assert.equal(((await read("GET", "/api/baton/settings")).assistant as { model: string }).model, "zai/glm-5.3") },
  "session.offers.get": { values: () => ({ session: session()[0] }), status: 200 },
  "session.offers.show": {
    values: () => ({ session: offersSession(), offer: "hello" }),
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/session-offers?path=${encodeURIComponent(String(v.session))}`)).cards as unknown[]).length, 1),
  },
  "session.offers.snooze": {
    values: () => ({ session: session()[0], offer: "hello" }),
    status: 200,
    oracle: async (_b, v) => assert.deepEqual((await read("GET", `/api/session-offers?path=${encodeURIComponent(String(v.session))}`)).notNow, ["hello"]),
  },
  "session.offers.unsnooze": {
    values: () => ({ session: session()[0], offer: "hello" }),
    status: 200,
    oracle: async (_b, v) => assert.deepEqual((await read("GET", `/api/session-offers?path=${encodeURIComponent(String(v.session))}`)).notNow, []),
  },
  "session.card.get": { values: () => ({ session: session()[0] }), status: 200 },
  "session.merge-cards": { values: () => ({ session: session()[0] }), status: 200 },
  "session.card.post": {
    values: () => ({ session: cardsSession(), type: "project.note", data: { title: "Build", tone: "ok", line: "Green." } }),
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/session-cards?path=${encodeURIComponent(String(v.session))}`)).cards as unknown[]).length, 1),
  },
  "session.card.answer": {
    values: () => {
      const path = cardsSession();
      pendingSetup.push(async () => void (await sendTo(app, "POST", "/api/session-cards/post", JSON.stringify({ path, type: "project.ask", data: { title: "Format", ask: "Which?", options: [{ label: "CSV" }, { label: "Parquet" }] } }))));
      return { session: path, card: "cd_1", answer: { option: 1 } };
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/session-cards?path=${encodeURIComponent(String(v.session))}`)).cards as { state: string }[])[0]?.state, "answered"),
  },
  "project.settings.get": { values: () => withProject(), status: 200 },
  "settings.cards.get": { values: () => ({}), status: 200 },
  "project.settings.history": { values: () => withProject(), status: 200 },
  "project.overseer.settings.set": {
    values: () => withProject({ watch: false }),
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/projects/${v.pid}/overseer`)).settings as { watch: boolean }).watch, false),
  },
  "project.settings.undo": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => {
        v.pid = await newProject();
        await sendTo(app, "PATCH", `/api/projects/${v.pid}/overseer`, JSON.stringify({ holdMin: 3 }));
        v.id = ((await read("GET", `/api/projects/${v.pid}/settings/history`)) as unknown as { id: string }[])[0]!.id;
      });
      return v;
    },
    status: 200,
    oracle: async (_b, v) => assert.equal(((await read("GET", `/api/projects/${v.pid}/overseer`)).settings as { holdMin: number }).holdMin, 10),
  },
  "project.offers.list": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "project.cards.list": {
    values: () => {
      const v: Record<string, unknown> = {};
      pendingSetup.push(async () => { const d = join(root, `project-${++n}`); mkdirSync(d, { recursive: true }); v.pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id; await sendTo(app, "GET", `/api/projects/${v.pid}/runtime`); });
      return v;
    },
    status: 200,
  },
  "session.worktree.summary": { values: () => ({ session: session()[0] }), status: 200 },
  "session.worktree.status": { values: () => ({ session: session()[0] }), status: 200 },
  "session.worktree.retirement": { values: () => ({ root: "/nowhere/project" }), status: 200 },
  "session.cleanup": {
    // An archived session last written an hour ago, past the guard on files a process may still be writing.
    values: () => { const s = session(true); archived.push(s[0]); const then = new Date(Date.now() - 3_600_000); process.getBuiltinModule("node:fs").utimesSync(s[0], then, then); return { mode: "paths", paths: [s[0]] }; },
    status: 200,
    oracle: async (_b, v) => assert.equal(existsSync(String((v.paths as string[])[0])), false),
  },
  "session.diff.summary": {
    // A git repository with one commit, and a session whose folder it is.
    values: () => {
      const d = join(root, `diff-repo-${++n}`);
      mkdirSync(d, { recursive: true });
      execFileSync("git", ["init", "-q"], { cwd: d });
      execFileSync("git", ["-c", "user.name=fuzz", "-c", "user.email=fuzz@example.invalid", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: d });
      const id = `fuzz-${++n}`;
      const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
      writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: d })}\n`);
      return { kind: "dirty", "session-path": canonicalPath(path), path: d };
    },
    status: 200,
  },
  // Its first read makes the Overseer's file; done in the set-up, so the valid call only reads.
  "overseer.get": { values: () => { pendingSetup.push(async () => void (await sendTo(app, "GET", "/api/overseer"))); return {}; }, status: 200 },
  "overseer.memory.get": { values: () => ({}), status: 200 },
  "project.overseer.get": { values: () => withProject(), status: 200 },
  "project.overseer.actions": { values: () => withProject(), status: 200 },
  "project.overseer.memory.get": { values: () => withProject(), status: 200 },
  "schedule.list": { values: () => ({}), status: 200 },
  "playbook.list": { values: () => ({}), status: 200 },
  "draft-spec.list": { values: () => ({}), status: 200 },
  "mcp.servers.list": { values: () => ({}), status: 200 },
  "project.merge-queue.landing-summary": { values: () => ({}), status: 200 },
  "mcp.server.status": { values: () => ({ id: "no-such-row" }), status: 404 },
};
/** A registered project (its overseer's settings read their defaults), made in the set-up. */
async function newProject(): Promise<string> {
  const d = join(root, `project-${++n}`);
  mkdirSync(d, { recursive: true });
  const pid = ((await sendTo(app, "POST", "/api/projects", JSON.stringify({ root: d }))).body as { project: { id: string } }).project.id;
  // No looks of its own while the fuzz runs: its watch loop writes nothing behind a later fixture's hash.
  await sendTo(app, "PATCH", `/api/projects/${pid}/overseer`, JSON.stringify({ watch: false }));
  // Its runtime registry's first read, done now: no write lands after the hash.
  await (await import("./projects/runtime")).observe(pid);
  await (await import("./org-engine")).hostOf(pid).idle();
  return pid;
}
/** Values naming a project made in the set-up (its pid filled in before the hash is taken), plus `extra`. */
function withProject(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const v: Record<string, unknown> = { ...extra };
  pendingSetup.push(async () => void (v.pid = await newProject()));
  return v;
}
/** A session whose folder's project declares one offer, `hello`, with a send button (§chat/offers). */
function offersSession(): string {
  const d = join(root, `offers-project-${++n}`);
  mkdirSync(join(d, ".sova"), { recursive: true });
  writeFileSync(join(d, ".sova", "offers.json"), JSON.stringify({ version: 1, offers: { hello: { when: "Always.", title: "Say hello?", repeat: "once-per-session", buttons: [{ label: "Hello", about: "Sends hello.", send: "hello" }] } } }));
  const id = `fuzz-${++n}`;
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: d })}\n`);
  return canonicalPath(path);
}
/** A fresh session whose folder declares two card types: a status note, and a question answered at once (§chat.transcript-cards/files). */
function cardsSession(): string {
  const d = join(root, `cards-project-${++n}`);
  for (const [name, card] of [["note", { draws: "status" }], ["ask", { draws: "question", answer: "at-once" }]] as const) {
    mkdirSync(join(d, ".sova", "cards", name), { recursive: true });
    writeFileSync(join(d, ".sova", "cards", name, "card.json"), JSON.stringify({ version: 1, toolkit: 1, title: name, ...card }));
  }
  const id = `fuzz-${++n}`;
  const path = join(sessionsDir, `2026-10-17T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-17T00:00:00.000Z", cwd: d })}\n`);
  return canonicalPath(path);
}
// Set-up a fixture needs before its hash is taken, done by the fixture's own `values`.
const pendingSetup: (() => Promise<void>)[] = [];
const archived: string[] = [];
function writeTitle(path: string) {
  pendingSetup.push(async () => void (await sendTo(app, "POST", "/api/sessions/title", JSON.stringify({ path, title: "Before reset" }))));
}
const todoIds: Record<string, string> = {};
function todoId(text: string): string {
  pendingSetup.push(async () => {
    const r = (await sendTo(app, "POST", "/api/overseer/todos", JSON.stringify({ text }))).body as { todos: { id: string; text: string }[] };
    todoIds[text] = r.todos.find((t) => t.text === text)!.id;
  });
  return `@todo:${text}`;
}
async function settle(values: Record<string, unknown>): Promise<Record<string, unknown>> {
  for (const s of pendingSetup.splice(0)) await s();
  for (const p of archived.splice(0)) await sendTo(app, "POST", "/api/sessions/archive", JSON.stringify({ path: p, archived: true }));
  // Every project made so far, by this set-up or an earlier one, has its software registry started and
  // read now: that read otherwise lands SETTLE_MS later, behind whichever case's hash is current then.
  await (await import("./projects/runtime")).settleRuntimeForTest();
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === "string" && v.startsWith("@todo:") ? todoIds[v.slice(6)] : v]));
}

// ---- the runs -------------------------------------------------------------------------------------

describe("every entry, bad input", () => {
  test("covered: every entry has a valid fixture or is validate-only with a reason, never both", () => {
    const neither = COMMANDS.filter((c) => !FIXTURES[c.id] && !VALIDATE_ONLY[c.id]).map((c) => c.id);
    const both = COMMANDS.filter((c) => FIXTURES[c.id] && VALIDATE_ONLY[c.id]).map((c) => c.id);
    assert.deepEqual({ neither, both }, { neither: [], both: [] });
    const stale = [...Object.keys(FIXTURES), ...Object.keys(VALIDATE_ONLY)].filter((id) => !COMMANDS.some((c) => c.id === id));
    assert.deepEqual(stale, []);
  });

  // One test per entry, each judged on its own answers (a known row is judged only where its case ran),
  // so a busy machine slows each a little rather than one test of every entry past the per-test limit.
  // (bun doesn't stop a test past its limit: the single test this was went on registering projects and
  // sessions, and those writes landed inside a later looks fixture's before/after hash.)
  // What only the whole run can say (nothing outside the scratch root changed, no pollution, how many
  // cases ran) is checked once, after the last entry.
  let before = "";
  let cases = 0;
  test("the outside state, before any case", () => void (before = outsideState()));
  for (const c of COMMANDS) {
    test(`${c.id}: a 4xx with a sentence, never an unlisted 5xx`, async () => {
      const results: Result[] = [];
      for (const { anchor: a0, refuse, kind, onlyWrongTypes } of anchors(c)) {
        const anchor = await settle(a0);
        const b = built(c, { ...fill(c), ...anchor }, "anchor");
        const baseline = await sendTo(app, b.method, b.url, b.raw);
        for (const k of casesFor(c, anchor, BAD, onlyWrongTypes)) {
          const a = await sendTo(app, k.method, k.url, k.raw);
          const name = `${kind}:${k.name}`;
          results.push({ id: c.id, case: name, status: a.status, body: a.body, mustRefuse: refuse && !ACCEPTS[`${c.id} | ${name}`], ...(k.wrongType && kind !== "refused" ? { wrongType: true, baseline } : {}) });
        }
      }
      cases += results.length;
      assert.deepEqual(judge(results, KNOWN, TYPE_ACCEPTS), []);
      assert.equal(polluted(), false, "Object.prototype was polluted");
    });
  }
  test("nothing written outside the scratch root, by any entry's cases", () => {
    assert.ok(before, "the outside state was taken first");
    assert.equal(readFileSync(join(outside, "sentinel.jsonl"), "utf8"), "{}\n");
    assert.deepEqual(readdirSync(outside).sort(), ["sentinel.jsonl"]);
    assert.equal(outsideState(), before, "something outside the scratch root changed");
    assert.ok(cases > 1000, `${cases} cases`);
  });
});

describe("valid fixtures, with effect oracles", () => {
  for (const [id, f] of Object.entries(FIXTURES)) {
    test(id, async () => {
      const c = COMMANDS.find((e) => e.id === id)!;
      const values = await settle(f.values());
      const before = treeFiles(root);
      const r = built(c, values, "valid");
      const a = await sendTo(app, r.method, r.url, r.raw);
      assert.equal(a.status, f.status, JSON.stringify(a.body).slice(0, 300));
      const diff = changedFiles(before, treeFiles(root));
      const changed = diff.length > 0;
      if (c.effect === "looks") assert.deepEqual(diff, [], `${id} is a looks entry, yet its valid call changed the state root`);
      else {
        assert.equal(changed, true, `${id} changes, yet its valid call changed nothing on disk`);
        assert.ok(f.oracle, `${id} changes, so it needs an oracle`);
        await f.oracle(a.body, values);
      }
    });
  }
});

// ---- the judge can fail ---------------------------------------------------------------------------

describe("the judge's own failure modes", () => {
  const planted = new Hono();
  planted.onError((_e, c) => c.text("Internal Server Error", 500));
  planted.post("/planted", async (c) => {
    if ((await c.req.text()).includes('"__proto__"')) throw new Error("planted");
    return c.json({ error: "Nothing here, by design." }, 400);
  });
  const entry: CommandEntry = { id: "planted.x", label: "Planted", summary: "s", effect: "changes", params: { v: { type: "string", description: "d", in: "body" } }, route: { method: "POST", path: "/planted" }, sessionKey: null, sessionFile: "never", meshNeed: "admin" };
  const run = async () => {
    const out: Result[] = [];
    for (const k of casesFor(entry, {}, { "proto-object": BAD["proto-object"] })) {
      const a = await sendTo(planted, k.method, k.url, k.raw);
      out.push({ id: entry.id, case: k.name, status: a.status, body: a.body, mustRefuse: true });
    }
    return out;
  };

  test("a route that throws on __proto__ fails the run", async () => {
    const problems = judge(await run(), []);
    assert.ok(problems.some((p) => p.includes("a new 5xx") && p.includes("v=proto-object")), problems.join("\n"));
  });
  test("a listed 5xx passes; removing its row fails", async () => {
    const results = await run();
    const rows = results.filter((r) => r.status >= 500).map((r) => ({ id: r.id, case: r.case, status: r.status, finding: "planted" }));
    assert.deepEqual(judge(results, rows), []);
    assert.notDeepEqual(judge(results, rows.slice(1)), []);
  });
  test("a row whose case no longer 5xxs fails (the list only shrinks)", () => {
    const ok: Result[] = [{ id: "a", case: "c", status: 400, body: { error: "No such thing here." }, mustRefuse: true }];
    assert.match(judge(ok, [{ id: "a", case: "c", status: 500, finding: "x" }]).join(), /no longer a 5xx/);
  });
  test("a wrong-typed value answered 200, or with the anchor's own refusal, fails", () => {
    const base = { status: 404, body: { error: "Session file not found" } };
    assert.match(judge([{ id: "a", case: "c", status: 404, body: base.body, mustRefuse: true, wrongType: true, baseline: base }], []).join(), /not refused for itself/);
    assert.match(judge([{ id: "a", case: "c", status: 200, body: {}, mustRefuse: false, wrongType: true, baseline: { status: 200, body: {} } }], []).join(), /not refused for itself/);
    assert.deepEqual(judge([{ id: "a", case: "c", status: 400, body: { error: "text must be a string" }, mustRefuse: true, wrongType: true, baseline: base }], []), []);
  });
  test("a refusal without a sentence, or an answer that should refuse and doesn't, fails", () => {
    assert.equal(judge([{ id: "a", case: "c", status: 400, body: { error: "" }, mustRefuse: true }], []).length, 1);
    assert.equal(judge([{ id: "a", case: "c", status: 200, body: {}, mustRefuse: true }], []).length, 1);
  });
});

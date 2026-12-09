import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

/**
 * Who gets Search and Read (server/web/offered.ts): a new chat, or one that started with them; a worker or
 * hidden fork only when its parent has them; never a chat that started without them (an open chat keeps its
 * tool set). A spawn that named the retired pi-web-access add-on gets the new tools, none of the old.
 */

const agentDir = mkdtempSync(join(tmpdir(), "sova-web-offered-agent-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before chat-manager computes its paths

const { webInTranscript, webOffered, workerWeb, resetWebOffered, WEB_NAMES, LOOKALIKE_WEB_TOOLS, lookalikesInTranscript, lookalikesHidden } = await import("./offered");
const { WEB_TOOL_NAMES } = await import("./tools");
const { CAPABILITY_TOOLS } = await import("../../shared/profiles");
const { WEB_TOOLS } = await import("../../pi-config/extensions/subagents/fork/mirror.ts");
const { workerServed, workerServedNow } = await import("../chat-host");
const { setServedTools, workerExtensionFactories } = await import("../chat-manager");

after(() => {
  setServedTools(null);
  rmSync(agentDir, { recursive: true, force: true });
});
beforeEach(() => resetWebOffered());

const line = (v: unknown) => JSON.stringify(v);
const header = line({ type: "session", version: 3, id: "s", timestamp: "2026-12-06T00:00:00.000Z", cwd: "/w" });
const system = (...names: string[]) => line({ type: "message", id: `sys-${names.join("-")}`, message: { role: "system", content: "", toolsAdded: names.map((name) => ({ name, description: name, parameters: {} })) } });
const user = line({ type: "message", id: "u", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
const answer = line({ type: "message", id: "a", message: { role: "assistant", content: [{ type: "text", text: "ok" }] } });
let n = 0;
/** A session file of these lines. */
function file(...lines: string[]): string {
  const path = join(agentDir, `s${++n}.jsonl`);
  writeFileSync(path, lines.join("\n") + "\n");
  return path;
}

test("one list of names: the server's tools, the profile's Web capability and the fork policy agree", () => {
  assert.deepEqual([...WEB_NAMES], [...WEB_TOOL_NAMES]);
  assert.deepEqual([...WEB_TOOLS], [...WEB_TOOL_NAMES]);
  for (const name of WEB_TOOL_NAMES) assert.ok(CAPABILITY_TOOLS.web.includes(name), `Web removes ${name}`);
  // A chat from before them keeps Web off when its profile says so.
  for (const name of ["web_search", "fetch_content", "get_search_content", "source_check"]) assert.ok(CAPABILITY_TOOLS.web.includes(name), name);
});

test("a transcript is fresh until a request is recorded, then with or without for good", () => {
  assert.equal(webInTranscript(header), "fresh");
  assert.equal(webInTranscript([header, user].join("\n")), "fresh", "a message not yet answered");
  assert.equal(webInTranscript([header, user, system("read", "bash")].join("\n")), "without");
  assert.equal(webInTranscript([header, user, answer].join("\n")), "without", "a chat from before pi recorded its tools");
  assert.equal(webInTranscript([header, system("read", "search_web", "read_link"), user, answer].join("\n")), "with");
  assert.equal(webInTranscript([header, system("read"), user, answer, system("read_link")].join("\n")), "with");
  // The retired add-on's names are not Search and Read.
  assert.equal(webInTranscript([header, system("web_search", "fetch_content"), answer].join("\n")), "without");
  assert.equal(webInTranscript([header, system("read"), '{"type":"message","message":{"role":"sys'].join("\n")), "without", "a line cut mid-append is skipped");
});

test("the look-alike web tools are left out while a transcript is fresh or declared none of them; kept once it declared any", () => {
  assert.deepEqual([...LOOKALIKE_WEB_TOOLS].sort(), ["fetch_content", "get_search_content", "source_check", "web_fetch", "web_search"]);
  const hide = (...lines: string[]) => lookalikesInTranscript(lines.join("\n")).hide;
  assert.equal(hide(header), true, "fresh");
  assert.equal(hide(header, user), true, "a message not yet answered");
  assert.equal(hide(header, system("read", "search_web", "read_link"), user, answer), true, "declared none");
  assert.equal(hide(header, system("read", "bash"), user, answer), true, "Web off: declared none");
  for (const name of LOOKALIKE_WEB_TOOLS) assert.equal(hide(header, system("read", "search_web", "read_link", name), user, answer), false, `declared ${name}`);
  assert.equal(hide(header, system("read"), user, answer, system("web_fetch")), false, "declared later in the file, on any branch");
  assert.equal(hide(header, user, answer), false, "a chat from before pi recorded its tools: nothing taken away");
});

test("a chat's look-alike answer is fixed once it started: a reload, a later request or a fork's copy answers the same", async () => {
  // Fresh, then its first request declared Search and Read only: hidden before and after, and remembered.
  const later = file(header, system("read", "search_web", "read_link"), user, answer);
  assert.equal(await lookalikesHidden(join(agentDir, "not-written-yet-2.jsonl")), true);
  assert.equal(await lookalikesHidden(later), true);
  writeFileSync(later, [header, system("read", "search_web", "read_link", "web_fetch"), user, answer].join("\n") + "\n");
  assert.equal(await lookalikesHidden(later), true, "settled: what the file says later never changes it");
  // A chat that declared web_fetch keeps it, through a reload (a new process reads the file again).
  const kept = file(header, system("read", "search_web", "read_link", "web_fetch"), user, answer);
  assert.equal(await lookalikesHidden(kept), false);
  resetWebOffered();
  assert.equal(await lookalikesHidden(kept), false, "after a reload");
  // A fork's file carries its parent's declarations: it answers as its parent does.
  const fork = file(header, system("read", "search_web", "read_link", "web_fetch"), user, answer, line({ type: "message", id: "u2", message: { role: "user", content: [{ type: "text", text: "explain" }] } }));
  assert.equal(await lookalikesHidden(fork), false);
});

test("an ordinary chat: offered while new or once it declared them; never once it started without", async () => {
  assert.equal(await webOffered(join(agentDir, "not-written-yet.jsonl")), true);
  assert.equal(await webOffered(file(header, user)), true);
  assert.equal(await webOffered(file(header, system("read", "search_web"), answer)), true);
  assert.equal(await webOffered(file(header, system("read", "web_search"), answer)), false);
});

test("a worker needs its parent to have them; a hidden fork its policy too; a Lookbook session never", async () => {
  const withWeb = file(header, system("read", "search_web", "read_link"), answer);
  const without = file(header, system("read", "web_search"), answer);
  const fresh = join(agentDir, "fresh-worker.jsonl");
  const explain = { PI_FORK_POLICY: JSON.stringify({ label: "The /explain worker", web: true }) };
  const handoff = { PI_FORK_POLICY: JSON.stringify({ label: "The handoff writer" }) };
  assert.equal(await workerWeb({ kind: "worker", parent: { path: withWeb } }, fresh), true);
  assert.equal(await workerWeb({ kind: "worker", parent: { path: without } }, fresh), false, "a parent without them (Web off, or an old chat)");
  assert.equal(await workerWeb({ kind: "worker" }, fresh), false, "no parent named");
  assert.equal(await workerWeb({ kind: "worker", parent: { path: withWeb } }, file(header, system("read"), answer)), false, "a worker resumed from before keeps going without");
  assert.equal(await workerWeb({ kind: "explain", parent: { path: withWeb }, env: explain }, fresh), true);
  assert.equal(await workerWeb({ kind: "explain", parent: { path: without }, env: explain }, fresh), false);
  assert.equal(await workerWeb({ kind: "handoff", parent: { path: withWeb }, env: handoff }, fresh), false, "a policy without web");
  assert.equal(await workerWeb({ kind: "btw", parent: { path: withWeb }, env: { PI_FORK_POLICY: "not json" } }, fresh), false);
  for (const kind of ["design", "design-coordinator", "design-describer"]) assert.equal(await workerWeb({ kind, parent: { path: withWeb }, env: explain }, fresh), false, kind);
});

test("a spawn that named npm:pi-web-access is served Search and Read and loads them, none of the old tools", async () => {
  // The subagents extension left the add-on out of its loadout (its own test); the server serves the new tools.
  const parent = file(header, system("read", "bash", "search_web", "read_link"), answer);
  const path = join(agentDir, "spawned.jsonl");
  const served = await workerServedNow({ kind: "worker", parent: { sessionId: "p", path: parent, workerId: "ag_01" }, flags: {} }, path, "w");
  const names = served.map((d) => d.name);
  for (const name of WEB_TOOL_NAMES) assert.ok(names.includes(name), name);
  for (const old of ["web_search", "fetch_content", "get_search_content", "source_check"]) assert.ok(!names.includes(old), old);
  setServedTools(served);
  const factories = workerExtensionFactories({ kind: "worker" }, path);
  assert.ok(factories.some((f) => f.name === "sova-web"), "the worker loads them");
  assert.equal(factories.at(-1)!.name, "sova-spec", "the spec tool stays last");
});

test("a hidden fork is served Search and Read only with them; a worker of a chat without them gets project_verbs and background_job alone", async () => {
  const parent = file(header, system("read", "search_web", "read_link"), answer);
  const env = { PI_FORK_POLICY: JSON.stringify({ label: "The /explain worker", web: true }) };
  const fork = await workerServedNow({ kind: "explain", parent: { sessionId: "p", path: parent, workerId: "x" }, env }, join(agentDir, "fork.jsonl"), "f");
  assert.deepEqual(fork.map((d) => d.name), [...WEB_TOOL_NAMES]);
  setServedTools(fork);
  assert.deepEqual(workerExtensionFactories({ kind: "explain" }, join(agentDir, "fork.jsonl")).map((f) => f.name), ["sova-shell-guard", "sova-deeper-context", "sova-web"]);
  const old = file(header, system("read", "web_search"), answer);
  const plain = await workerServedNow({ kind: "worker", parent: { sessionId: "p", path: old, workerId: "ag_02" }, flags: {} }, join(agentDir, "w2.jsonl"), "w2");
  assert.deepEqual(plain.map((d) => d.name), ["project_verbs", "background_job"]);
  assert.deepEqual(workerServed({ kind: "explain" }, join(agentDir, "f2.jsonl")), [], "nothing without the decision");
});

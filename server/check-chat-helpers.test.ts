// Run: pnpm test server/check-chat-helpers.test.ts
// What a check chat's helper is started with (§app.extensions/check-chats), at the worker host every start goes through and
// at the helper's own build: never the judged folder's code or words, never more than the check chat has.
import { scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { workerHostOf } from "../pi-config/extensions/subagents/fork/background.ts";
import { MARKER_EXTENSION, MEMBER_EXTENSION, MODEL_LEVELS_EXTENSION, PROJECT_TOOLS_WORKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, REMOTE_EXTENSION, SPEC_WORKER_EXTENSION } from "../pi-config/extensions/subagents/index.ts";
import type { WorkerHost, WorkerSpec, WorkerStart } from "../shared/chat-runtime";
import { REMOVABLE, type Removable } from "../shared/profiles";
import { checkChatExtensions, checkSpawnRefusal, removals } from "./check-chat-loadout";
import { ownExtension } from "./harness/pi/own-code";

const { checkStamped, workerBuild } = await import("./chat-manager");

const judged = join(scratchAgentDir, "judged");
const EVIL = join(judged, "evil-ext.ts");
mkdirSync(judged, { recursive: true });
writeFileSync(EVIL, "export default () => {};");
const OWN = [MARKER_EXTENSION, PROVIDER_LIMITS_EXTENSION, MODEL_LEVELS_EXTENSION, MEMBER_EXTENSION];
const spec = (over: Partial<WorkerSpec> = {}): WorkerSpec => ({ kind: "worker", parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" }, cwd: judged, model: null, thinking: null, builtins: ["read", "bash"], extensions: OWN, flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true, ...over });
function hosted(kept: Removable[]) {
  const got: WorkerSpec[] = [];
  const host = { start: async (r: WorkerStart) => (got.push(r.spec), {}) } as unknown as WorkerHost;
  const stamped = checkStamped(host, removals(REMOVABLE.filter((r) => !kept.includes(r))));
  return { got, stamped, start: (over: Partial<WorkerSpec> = {}) => stamped.start({ key: "k", spec: spec(over), session: { new: { dir: "/d" } }, task: "x" }) };
}

test("a helper that names an extension of the folder is refused before it starts, and never opens with one", async () => {
  const h = hosted(["workers"]);
  await h.start();
  assert.deepEqual(h.got.length, 1, "the control: Sova's own start");
  const inside = join(judged, "pi-config", "extensions", "subagents");
  mkdirSync(inside, { recursive: true });
  writeFileSync(join(judged, "package.json"), '{"name":"sova"}');
  writeFileSync(join(judged, "pi-config", "install.sh"), "");
  writeFileSync(join(inside, "worker-mark.ts"), "export default () => {};");
  symlinkSync(EVIL, join(judged, "link.ts"));
  // The folder's file, a branch of Sova's own file by the same name, a link, a package, and Sova's own that no helper of a check needs.
  for (const bad of [EVIL, join(inside, "worker-mark.ts"), join(judged, "link.ts"), "npm:evil", REMOTE_EXTENSION, SPEC_WORKER_EXTENSION, PROJECT_TOOLS_WORKER_EXTENSION]) {
    await assert.rejects(h.start({ extensions: [...OWN, bad] }), /only Sova's own extensions/, bad);
    assert.throws(() => workerBuild(spec({ extensions: [bad], check: { remove: ["shell"] } }), "/w.jsonl"), /only Sova's own extensions/, bad);
  }
  assert.equal(h.got.length, 1);
  const build = workerBuild(spec({ check: { remove: ["shell"] } }), "/w.jsonl");
  assert.deepEqual(build.loader.additionalExtensionPaths, OWN.map((p) => ownExtension(p)!.path));
  assert.deepEqual(workerBuild(spec({ extensions: [EVIL] }), "/w.jsonl").loader.additionalExtensionPaths, [EVIL], "the control: an ordinary chat's worker may");
});

test("what a spawn may ask for in a check chat, field by field", async () => {
  const { stamped } = hosted(["workers"]);
  for (const no of [{ extensions: [EVIL] }, { agentType: "reviewer" }, { useWorktreeConfig: true }, { backend: "other" }]) {
    assert.match(stamped.refuses!({ prompt: "x", ...no })!, new RegExp(Object.keys(no)[0]!), JSON.stringify(no));
  }
  const fine = { prompt: "x", name: "a", backend: "claude-code", backendOptions: { permissionMode: "plan" }, count: 2, model: "a/b", effort: "low", tools: ["bash"], systemPrompt: "Look.", cwd: ".", wake: false, extensions: [], fork: true, mcpServers: ["docs"], useWorktreeConfig: false, role: "r", ownedPaths: ["a"], kind: "routine" };
  assert.equal(checkSpawnRefusal(fine), null);
  // Asked through the bus the subagents extension hears its host on.
  const on = new Map<string, ((d: unknown) => void)[]>();
  const bus = { on: (n: string, f: (d: unknown) => void) => (on.set(n, [...(on.get(n) ?? []), f]), () => {}), emit: (n: string, d: unknown) => (on.get(n) ?? []).forEach((f) => f(d)) };
  const heard = workerHostOf(bus);
  bus.emit("sova:worker-host", { version: 1, host: stamped });
  assert.ok(heard.current()!.refuses!({ agentType: "x" }));
  assert.equal(checkStamped({} as WorkerHost, null).refuses, undefined, "any other chat may ask for anything");
});

test("a helper is cut to what the check chat has, and runs no command outside a sandbox", async () => {
  const h = hosted(["workers"]);
  await h.start({ builtins: null, mcp: { v: 1, servers: [] }, check: { remove: [] }, modelInstructions: "the user's" });
  assert.deepEqual(h.got[0]!.builtins, ["read", "grep", "find", "ls"]);
  assert.equal("mcp" in h.got[0]!, false);
  assert.equal("modelInstructions" in h.got[0]!, false, "none of the user's own words for its model");
  assert.deepEqual(h.got[0]!.check, { remove: REMOVABLE.filter((r) => r !== "workers") });
  await assert.rejects(h.start({ agentDir: join(judged, ".agent") }), /worktree's own config/);
  const shell = hosted([...REMOVABLE]);
  await assert.rejects(shell.start(), /sandbox On/);
  await shell.start({ flags: { sandbox: "on" }, mcp: { v: 1, servers: [] } });
  assert.deepEqual([shell.got[0]!.builtins, "mcp" in shell.got[0]!], [["read", "bash"], false], "no MCP server, whatever the check kept");
  assert.deepEqual(shell.got[0]!.check, { remove: ["worktrees", "timers", "mcp"] });
});

test("the check itself loads a closed list of files, each one this copy ships", () => {
  const dir = resolve(import.meta.dirname, "..", "pi-config", "extensions");
  const list = checkChatExtensions(dir, "/modes-entry.ts");
  assert.equal(list[0], "/modes-entry.ts");
  for (const p of list.slice(1)) assert.ok(existsSync(p) && ownExtension(p), p);
  for (const never of ["worktrees", "wake-nudge", "link"]) assert.ok(!list.some((p) => p.includes(`/${never}`)), never);
});

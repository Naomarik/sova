// Run: pnpm test -- server/automation-modes.test.ts. Real chats in this process on a throwaway agent dir; its one
// model answers nobody, so a sent first message fails after its send.
//
// A new user's starting modes (mode-first.json) and who gets them: every chat a person starts, by the server and the
// mode engine alike, and never a session an automation or a schedule starts, which nobody sits at (align would wait for an
// answer). Modes someone saved themselves reach those sessions as they always did.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-automation-modes-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
// A model no server answers for: a first message is sent and its reply fails.
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { mock: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "mock", models: [{ id: "m1", contextWindow: 100000, maxTokens: 4000 }] } } }));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "m1", retry: { enabled: false } }));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch; // no request leaves this process
const cwd = join(root, "cwd");
mkdirSync(cwd);
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ ...half, id: "plain", label: "Plain" }, { ...half, id: "aligned", label: "Aligned", minorModes: ["align"] }] }));

await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { acquireChat, disposeAllChats, disposeHeldChat } = await import("./chat-manager");
const { createAutomationSession, createScheduledSession } = await import("./automation-session");
const { modeFile, readMode, writeMode } = await import("./mode-state");
const { DEFAULT_LIMITS } = await import("../shared/profiles");
type Automation = import("../shared/automations").Automation;

after(() => disposeAllChats());
const FIRST = join(agentDir, "mode-first.json");
beforeEach(() => {
  rmSync(modeFile(), { force: true });
  rmSync(FIRST, { force: true });
});
const newUser = () => writeFileSync(FIRST, JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
const request = (path: string, init?: RequestInit) => app.request(path, init);

/** The chat's modes as the server holds them, checked against the mode engine's own. */
async function modesOf(path: string): Promise<string[]> {
  const chat = await acquireChat(path);
  const server = [chat.modeState.mode, ...chat.modeState.minorModes];
  const engine = (chat.modesSource()!.engine as unknown as { active: { mode: string; minorModes: string[] } }).active;
  assert.deepEqual([engine.mode, ...engine.minorModes], server, "the engine and the server agree");
  return server;
}
/** The same once its process closed and opened again. */
async function reopened(path: string): Promise<string[]> {
  await disposeHeldChat(path, "test: reopen");
  return modesOf(path);
}
const automation = (settings: Automation["settings"]): Automation => ({
  id: "nightly", label: "Nightly", when: "every 6h", triggers: [], playbook: "nightly", session: "long-running", settings,
  permissions: { remove: [], grant: [], oneAtATime: false, limits: { ...DEFAULT_LIMITS }, overseerMayStart: false },
});
async function ran(settings: Automation["settings"] = {}): Promise<string> {
  const r = await createAutomationSession(request, cwd, automation(settings), "Go.", "Nightly (automation)");
  assert.ok(r.ok, JSON.stringify(r));
  return r.path;
}
async function scheduled(id: string): Promise<string> {
  const r = await createScheduledSession(request, cwd, { source: "user", id }, "Go.", "Nightly (scheduled)");
  assert.ok(r.ok, JSON.stringify(r));
  for (let i = 0; i < 200 && !readFileSync(r.path, "utf8").includes('"Go."'); i++) await new Promise((ok) => setTimeout(ok, 25));
  assert.match(readFileSync(r.path, "utf8"), /"Go\."/, "its first message was sent");
  return r.path;
}

test("a person's new chat starts in a new user's modes, in the server and the engine, and keeps the ones never changed", async () => {
  newUser();
  const start = async () => {
    const res = await request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd }) });
    assert.equal(res.status, 201, await res.clone().text());
    return modesOf(((await res.json()) as { path: string }).path);
  };
  const shown = async () => { const m = (await (await request("/api/mode")).json()) as { mode: string; minorModes: string[] }; return [m.mode, ...m.minorModes]; };
  assert.deepEqual(await start(), ["delegate", "align", "vis"]);
  assert.deepEqual(await shown(), ["delegate", "align", "vis"]);
  const saved = await request("/api/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "normal" }) });
  assert.equal(saved.status, 200);
  assert.deepEqual(await start(), ["normal", "align", "vis"], "only the main mode was changed");
  assert.deepEqual(await shown(), ["normal", "align", "vis"]);
  assert.deepEqual(JSON.parse(readFileSync(modeFile(), "utf8")), { version: 1, mode: "normal" }, "no unchosen add-on is saved");
});

test("an automation that names no modes starts in normal for a new user, and stays there when reopened", async () => {
  newUser();
  const path = await ran();
  assert.deepEqual(await modesOf(path), ["normal"]);
  assert.deepEqual(await reopened(path), ["normal"]);
  assert.deepEqual([readMode().mode, ...readMode().minorModes], ["delegate", "align", "vis"], "the starting modes themselves are untouched");
});

test("what an automation names holds, and the new user's modes fill none of the rest", async () => {
  newUser();
  assert.deepEqual(await reopened(await ran({ mode: "delegate" })), ["delegate"]);
  assert.deepEqual(await reopened(await ran({ minorModes: ["spec"] })), ["normal", "spec"]);
  assert.deepEqual(await reopened(await ran({ mode: "delegate", minorModes: ["align", "vis"] })), ["delegate", "align", "vis"]);
});

test("modes a new user saved themselves reach an automation, field by field", async () => {
  newUser();
  writeMode({ mode: "delegate" });
  assert.deepEqual(await reopened(await ran()), ["delegate"], "the add-ons were never saved");
  writeMode({ minorModes: ["spec"] });
  assert.deepEqual(await reopened(await ran()), ["delegate", "spec"]);
});

test("an existing user's automation runs in the saved modes as before, and follows a later change of them", async () => {
  writeFileSync(modeFile(), JSON.stringify({ version: 1, mode: "delegate", strict: false, minorModes: ["spec"] }));
  const path = await ran();
  assert.deepEqual(await modesOf(path), ["delegate", "spec"]);
  assert.doesNotMatch(readFileSync(path, "utf8"), /"customType":"mode"/, "nothing pins it, as before");
  writeMode({ mode: "normal" });
  assert.deepEqual(await reopened(path), ["normal", "spec"]);
});

/** Run `go` with some of a chat's calls replaced by failing ones. */
async function withBroken<T>(broken: Record<string, unknown>, go: () => Promise<T>): Promise<T> {
  const { LocalChatHandle } = await import("./testing/in-process-chats");
  const proto = LocalChatHandle.prototype as unknown as Record<string, unknown>;
  const real = Object.fromEntries(Object.keys(broken).map((k) => [k, proto[k]]));
  Object.assign(proto, broken);
  try {
    return await go();
  } finally {
    Object.assign(proto, real);
  }
}
const noSwitch = { switchMode: async () => { throw new Error("no switch"); } };
const sent = (path: string) => /"Go\."/.test(readFileSync(path, "utf8"));
const sessionPaths = async () => ((await (await request("/api/sessions")).json()) as { path: string }[]).map((s) => s.path);

test("a run that would go on in a new user's modes is refused before its first message, an automation's and a schedule's alike", async () => {
  newUser();
  const before = new Set(await sessionPaths());
  const runs = await withBroken(noSwitch, async () => [
    await createAutomationSession(request, cwd, automation({}), "Go.", "Nightly (automation)"),
    await createScheduledSession(request, cwd, { source: "user", id: "plain" }, "Go.", "Nightly (scheduled)"),
  ]);
  for (const r of runs) assert.deepEqual(r, { ok: false, error: "Created the session, but sent it nothing: it would have run in a new user's modes, where align can wait for an answer nobody gives (no switch)." });
  const made = (await sessionPaths()).filter((p) => !before.has(p));
  assert.equal(made.length, 2);
  for (const p of made) assert.equal(sent(p), false, "nothing was sent");
});

test("a new user's run whose modes are safe goes on, whatever else failed", async () => {
  newUser();
  const noPin = { pinMode: async () => false };
  // The switch is recorded in the session, so a reopen keeps it: only the pin after it failed.
  const pinned = await withBroken(noPin, () => ran());
  assert.deepEqual(await reopened(pinned), ["normal"]);
  const entries = readFileSync(pinned, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { customType?: string; data?: { active?: { mode: string; minorModes: string[] } } }).filter((e) => e.customType === "mode");
  assert.deepEqual(entries.at(-1)?.data?.active, { version: 1, mode: "normal", strict: false, minorModes: [] }, "the switch alone wrote it to the session's file");
  assert.deepEqual([readMode().mode, ...readMode().minorModes], ["delegate", "align", "vis"], "while a new chat would still start in a new user's modes");
  // Modes the user saved, with nothing left for the new user's to fill.
  writeMode({ mode: "normal", minorModes: ["spec"] });
  const saved = await withBroken({ ...noPin, ...noSwitch }, () => ran());
  assert.deepEqual(await reopened(saved), ["normal", "spec"]);
  // Another of its settings.
  rmSync(modeFile());
  const { LocalChatHandle } = await import("./testing/in-process-chats");
  const real = LocalChatHandle.prototype.switchMode;
  let refused = 0;
  const noMemory = { switchMode(this: InstanceType<typeof LocalChatHandle>, patch: Parameters<typeof real>[0]) { return patch.memory ? (refused++, Promise.reject(new Error("no memory"))) : real.call(this, patch); } };
  assert.deepEqual(await reopened(await withBroken(noMemory, () => ran({ memory: { type: "zoomable", size: 128 } }))), ["normal"]);
  assert.equal(refused, 1, "its memory was the setting that failed");
});

test("an existing user's automation whose modes can't be set still runs, as before", async () => {
  writeFileSync(modeFile(), JSON.stringify({ version: 1, mode: "delegate", strict: false, minorModes: ["align"] }));
  const path = await withBroken({ ...noSwitch, pinMode: async () => false }, () => ran());
  assert.deepEqual(await modesOf(path), ["delegate", "align"]);
  for (let i = 0; i < 200 && !sent(path); i++) await new Promise((ok) => setTimeout(ok, 25));
  assert.ok(sent(path));
});

test("a schedule's session: its profile's modes, never a new user's", async () => {
  newUser();
  const plain = await scheduled("plain");
  assert.deepEqual(await modesOf(plain), ["normal"]);
  assert.deepEqual(await reopened(plain), ["normal"]);
  assert.deepEqual(await reopened(await scheduled("aligned")), ["normal", "align"], "align, because the profile names it");
  rmSync(FIRST);
  writeFileSync(modeFile(), JSON.stringify({ version: 1, mode: "delegate", strict: false, minorModes: ["spec"] }));
  assert.deepEqual(await modesOf(await scheduled("plain")), ["delegate", "spec"], "saved modes still reach it");
});

test("a refused run is written to the schedules' run log with its reason, an automation's and a schedule's; no run is counted", async () => {
  newUser();
  const { ScheduleKeeper } = await import("./schedules");
  const { listProjectPlaybooks, readProjectPlaybook } = await import("./playbooks");
  const { findProfile } = await import("./profile-sources");
  const { readAutomations } = await import("./automation-files");
  const project = join(root, "project");
  const put = (file: string, text: string) => { mkdirSync(dirname(join(project, file)), { recursive: true }); writeFileSync(join(project, file), text); };
  mkdirSync(join(project, ".git"), { recursive: true });
  put(".sova/playbooks/headed/PLAYBOOK.md", "---\ntitle: Headed\nprofile: plain\nwhen: every 30m\ntz: UTC\n---\n\nGo.\n");
  put(".sova/playbooks/nightly/PLAYBOOK.md", "---\ntitle: Nightly\n---\n\nGo.\n");
  put(".sova/automations/nightly.json", JSON.stringify({ id: "nightly", label: "Nightly", when: "every 30m", tz: "UTC", playbook: "nightly", session: "long-running" }));
  const logFile = join(root, "runs.jsonl");
  const clock = { t: Date.parse("2026-12-16T08:50:00Z") };
  const keeper = new ScheduleKeeper({
    file: join(root, "schedules.json"), logFile, now: () => clock.t, realNow: () => clock.t, lateAfterMs: 60_000,
    readPlaybook: readProjectPlaybook, findProfile, automations: readAutomations,
    sessions: async () => [], busy: () => false, freeSlots: () => 5, started: () => {}, seenAt: () => 0, logins: () => [], lastTurn: async () => null,
    wake: async () => ({ ok: false, error: "nothing to wake" }),
    create: (r, profile, text, title) => createScheduledSession(request, r, profile, text, title),
    createForAutomation: (r, a, text, title) => createAutomationSession(request, r, a, text, title),
  });
  await keeper.discover([project], listProjectPlaybooks);
  for (const what of [{ automation: "nightly" }, { playbook: "headed" }]) {
    const view = (await keeper.list()).find((s) => ("automation" in what ? s.automation === what.automation : s.playbook === what.playbook));
    const ok = await keeper.approve(project, what, view!.pin!);
    assert.ok(ok.ok, JSON.stringify(ok));
  }
  clock.t = Date.parse("2026-12-16T09:00:00Z");
  await withBroken(noSwitch, () => keeper.tick());
  const log = () => readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { outcome: string; why?: string; automation?: string });
  const refusals = log().filter((l) => l.outcome === "refused");
  assert.deepEqual(refusals.map((l) => l.automation).sort(), ["nightly", undefined]);
  for (const l of refusals) assert.match(l.why ?? "", /^Created the session, but sent it nothing: it would have run in a new user's modes/);
  assert.deepEqual((await keeper.list()).map((s) => s.fires.length), [0, 0], "neither counts as a run");
  // The next fire tries again, and runs.
  clock.t = Date.parse("2026-12-16T09:30:00Z");
  await keeper.tick();
  assert.equal(log().filter((l) => l.outcome === "fired").length, 2);
});

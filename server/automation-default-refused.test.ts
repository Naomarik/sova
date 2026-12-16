// Run: pnpm test server/automation-default-refused.test.ts. Real chats in this process on a throwaway agent dir holding
// this tree's claude-code extension and a throwaway Claude Code directory, signed in; no request leaves this process.
//
// A session an automation or a schedule starts is never in the default profile's modes, whether the default's model can
// be used here or not: nobody sits at it, so align would wait for an answer. The
// table was taken by running these cases on the code before a refused default kept its modes.
// Nor when the default gives a new chat only its modes, model and helpers (One at a time and running elsewhere, or a
// project's and not approved); a playbook run with permissions of its own is the same.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

const REPO = resolve(import.meta.dirname, "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-automation-refused-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
for (const d of [join(agentDir, "extensions"), join(agentDir, "sessions", "live"), join(agentDir, "sova"), claudeDir]) mkdirSync(d, { recursive: true });
symlinkSync(join(REPO, "pi-config", "extensions", "claude-code"), join(agentDir, "extensions", "claude-code"));
writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
// A model no server answers for: a first message is sent and its reply fails.
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { mock: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "mock", models: [{ id: "m1", contextWindow: 100000, maxTokens: 4000 }, { id: "m2", reasoning: true, contextWindow: 100000, maxTokens: 4000 }] } } }));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "m1", retry: { enabled: false } }));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
const cwd = join(root, "cwd");
mkdirSync(cwd);

await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { acquireChat, disposeAllChats, disposeHeldChat, getModelRuntime, warmClaudeCodeProvider } = await import("./chat-manager");
const { createAutomationSession, createScheduledSession } = await import("./automation-session");
const { modeFile } = await import("./mode-state");
const { defaultProfileFile } = await import("./default-profile");
const { DEFAULT_LIMITS } = await import("../shared/profiles");
const { acquireChatHandle } = await import("./chat-handle");
const { loadPlaybook, refOf } = await import("./playbook-runs/env");
const { startRun } = await import("./playbook-runs/start");
const { createRun } = await import("./playbook-runs/store");
const { firstValues } = await import("./playbook-runs/answers");
type Automation = import("../shared/automations").Automation;
await warmClaudeCodeProvider(await getModelRuntime(), agentDir);
after(() => disposeAllChats());

const OPUS = "claude-code-cli/claude-opus-5-5";
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [
  { ...half, id: "claude", label: "Claude", model: OPUS, mode: "delegate", minorModes: ["align", "spec"] },
  { ...half, id: "plain", label: "Plain", model: "mock/m1" },
  { ...half, id: "vis", label: "Vis", model: "mock/m1", minorModes: ["vis"] },
] }));
const request = (path: string, init?: RequestInit) => app.request(path, init);
const computer = (c: { refused: boolean; chosen: boolean; saved: boolean }) => {
  for (const f of [modeFile(), defaultProfileFile()]) rmSync(f, { force: true });
  if (c.chosen) writeFileSync(defaultProfileFile(), JSON.stringify({ version: 1, profile: "claude" }));
  if (c.saved) writeFileSync(modeFile(), JSON.stringify({ version: 1, mode: "normal", strict: false, minorModes: ["vis"] }));
  writeFileSync(join(agentDir, "model-policy.json"), JSON.stringify({ version: 1, disabledProviders: [], disabledModels: c.refused ? [OPUS] : [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
};
const modesOf = async (path: string) => { const m = (await acquireChat(path)).modeState; return [m.mode, ...m.minorModes].join(" "); };
/** What it starts in, and after mode.json came to say delegate with spec and the session was opened again. */
async function seen(path: string): Promise<string[]> {
  const first = await modesOf(path);
  writeFileSync(modeFile(), JSON.stringify({ version: 1, mode: "delegate", strict: false, minorModes: ["spec"] }));
  await disposeHeldChat(path, "test: reopen");
  return [first, await modesOf(path)];
}
const NAMES: Record<string, Automation["settings"]> = { nothing: {}, "a mode": { mode: "normal" }, "add-ons": { minorModes: ["vis"] } };
async function ran(settings: Automation["settings"], folder = cwd): Promise<string> {
  const a: Automation = { id: "nightly", label: "Nightly", when: "every 6h", triggers: [], playbook: "nightly", session: "long-running", settings: { model: "mock/m1", ...settings }, permissions: { remove: [], grant: [], oneAtATime: false, limits: { ...DEFAULT_LIMITS }, overseerMayStart: false } };
  const r = await createAutomationSession(request, folder, a, "Go.", "Nightly (automation)");
  assert.ok(r.ok, JSON.stringify(r));
  return r.path;
}
async function scheduled(id: string): Promise<string> {
  const r = await createScheduledSession(request, cwd, { source: "user", id }, "Go.", "Nightly (scheduled)");
  assert.ok(r.ok, JSON.stringify(r));
  return r.path;
}
/** What each starts in, and after the saved modes moved to delegate with spec and it was opened again. */
const TABLE: Record<string, string[]> = {
  "usable, nothing saved: automation names nothing": ["normal", "normal"],
  "usable, nothing saved: automation names a mode": ["normal", "normal"],
  "usable, nothing saved: automation names add-ons": ["normal vis", "normal vis"],
  "usable, nothing saved: schedule on plain": ["normal", "delegate spec"],
  "usable, nothing saved: schedule on vis": ["normal vis", "normal vis"],
  "usable, vis saved: automation names nothing": ["normal vis", "normal vis"],
  "usable, vis saved: automation names a mode": ["normal vis", "normal vis"],
  "usable, vis saved: automation names add-ons": ["normal vis", "normal vis"],
  "usable, vis saved: schedule on plain": ["normal vis", "delegate spec"],
  "usable, vis saved: schedule on vis": ["normal vis", "delegate spec"],
  "refused, nothing saved: automation names nothing": ["normal", "delegate spec"],
  "refused, nothing saved: automation names a mode": ["normal", "delegate spec"],
  "refused, nothing saved: automation names add-ons": ["normal vis", "normal vis"],
  "refused, nothing saved: schedule on plain": ["normal", "delegate spec"],
  "refused, nothing saved: schedule on vis": ["normal vis", "normal vis"],
  "refused, vis saved: automation names nothing": ["normal vis", "delegate spec"],
  "refused, vis saved: automation names a mode": ["normal vis", "delegate spec"],
  "refused, vis saved: automation names add-ons": ["normal vis", "delegate spec"],
  "refused, vis saved: schedule on plain": ["normal vis", "delegate spec"],
  "refused, vis saved: schedule on vis": ["normal vis", "delegate spec"],
};

test("automations and schedules start, and stay, in the modes they always did, the default's model usable or not", async () => {
  for (const chosen of [false, true])
    for (const [row, want] of Object.entries(TABLE)) {
      const [on, what] = row.split(": ") as [string, string];
      computer({ refused: on.startsWith("refused"), chosen, saved: on.endsWith("vis saved") });
      const path = what.startsWith("schedule") ? await scheduled(what.slice("schedule on ".length)) : await ran(NAMES[what.slice("automation names ".length)]!);
      assert.deepEqual(await seen(path), want, `${row}, the default ${chosen ? "chosen" : "from the accounts"}`);
    }
});

test("a person's and an Overseer's start on the same refused default keep its modes", async () => {
  computer({ refused: true, chosen: false, saved: true });
  for (const body of [{ cwd }, { cwd, byOverseer: true }]) {
    const res = await request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const made = (await res.json()) as { path: string; defaultNotApplied?: string };
    assert.ok(made.defaultNotApplied, "and it is still said");
    assert.equal(await modesOf(made.path), "delegate align spec", JSON.stringify(body));
  }
});

// A default that gives a new chat only its modes, model and effort, and helpers.
const PARTLY = { ...half, label: "House", model: "mock/m2", thinking: "high", mode: "delegate", minorModes: ["align"], subagents: "claude" };
const project = join(root, "project");
mkdirSync(join(project, ".git"), { recursive: true });
mkdirSync(join(project, ".sova", "profiles"), { recursive: true });
writeFileSync(join(project, ".sova", "profiles", "ours.json"), JSON.stringify({ ...PARTLY, id: "ours" }));
for (const [id, run] of Object.entries({ powered: { permissions: { remove: [], grant: [], oneAtATime: false, limits: {}, overseerMayStart: false } }, plainrun: { where: "new-chat" } })) {
  const dir = join(agentDir, "sova", "playbooks", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "PLAYBOOK.md"), `---\ntitle: ${id}\n---\nGo.\n`);
  writeFileSync(join(dir, "playbook.json"), JSON.stringify({ version: 1, steps: [{ id: "go", label: "Go" }], run }));
}
async function played(id: string, folder: string): Promise<string> {
  const loaded = (await loadPlaybook({ source: "user", id }, folder))!;
  assert.ok(loaded.spec, loaded.error);
  const r = createRun({ playbook: refOf(loaded.info), cwd: folder, initial: firstValues(loaded.spec, {}) });
  return (await startRun(r.id, r.revision, { request, contents: () => [] })).started!.chat.path;
}
async function person(folder: string): Promise<string> {
  const res = await request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: folder }) });
  const made = (await res.json()) as { path: string };
  assert.equal(res.status, 201, JSON.stringify(made));
  return made.path;
}
const FIRST = join(agentDir, "mode-first.json");
const STARTS: Record<string, (folder: string) => Promise<string>> = {
  "an automation naming nothing": (f) => ran({}, f),
  "an automation naming a main mode": (f) => ran({ mode: "normal" }, f),
  "an automation naming add-ons": (f) => ran({ minorModes: ["vis"] }, f),
  "a playbook run with permissions": (f) => played("powered", f),
  "a person's new chat": person,
  "a playbook run without permissions": (f) => played("plainrun", f),
};
const KEPT = ["delegate align", "delegate align"];
/** As TABLE: what each starts in, and after the saved modes moved to delegate with spec and it was opened again. */
const PARTLY_TABLE: Record<string, Record<string, string[]>> = {
  "nothing saved": {
    "an automation naming nothing": ["normal", "delegate spec"],
    "an automation naming a main mode": ["normal", "delegate spec"],
    "an automation naming add-ons": ["normal vis", "normal vis"],
    "a playbook run with permissions": ["normal", "delegate spec"],
    "a person's new chat": KEPT,
    "a playbook run without permissions": KEPT,
  },
  "vis saved": {
    "an automation naming nothing": ["normal vis", "delegate spec"],
    "an automation naming a main mode": ["normal vis", "delegate spec"],
    "an automation naming add-ons": ["normal vis", "delegate spec"],
    "a playbook run with permissions": ["normal vis", "delegate spec"],
    "a person's new chat": KEPT,
    "a playbook run without permissions": KEPT,
  },
  // A new user's starting modes: a run a person starts has them, as any chat of theirs; an automation never does.
  "a new user": {
    "an automation naming nothing": ["normal", "normal"],
    "an automation naming a main mode": ["normal", "normal"],
    "an automation naming add-ons": ["normal vis", "normal vis"],
    "a playbook run with permissions": ["delegate align vis", "delegate spec"],
    "a person's new chat": KEPT,
    "a playbook run without permissions": KEPT,
  },
};
/** Run `go` in a folder where the default, `on`, can't be picked whole. */
async function partly(on: "running elsewhere" | "not approved", go: (folder: string) => Promise<void>): Promise<void> {
  const file = join(agentDir, "sova", "session-profiles.json");
  const was = readFileSync(file, "utf8");
  const yours = JSON.parse(was) as { version: 1; profiles: unknown[] };
  const choose = (profile: string) => writeFileSync(defaultProfileFile(), JSON.stringify({ version: 1, profile }));
  computer({ refused: false, chosen: false, saved: false });
  try {
    if (on === "not approved") {
      choose("ours");
      return await go(project);
    }
    writeFileSync(file, JSON.stringify({ ...yours, profiles: [...yours.profiles, { ...PARTLY, id: "house", singleton: true }] }));
    choose("house");
    const holder = await person(cwd);
    assert.equal((await acquireChat(holder)).modeState.mode, "delegate", "the first chat has the whole default");
    await go(cwd);
  } finally {
    writeFileSync(file, was);
    rmSync(FIRST, { force: true });
  }
}

for (const on of ["running elsewhere", "not approved"] as const) {
  for (const [who, rows] of Object.entries(PARTLY_TABLE))
    test(`a default ${on}, ${who}: a session with a profile of its own starts, and stays, out of the default's modes`, async () => {
      await partly(on, async (folder) => {
        const got: Record<string, string[]> = {};
        for (const what of Object.keys(rows)) {
          for (const f of [modeFile(), FIRST]) rmSync(f, { force: true });
          if (who === "vis saved") writeFileSync(modeFile(), JSON.stringify({ version: 1, mode: "normal", strict: false, minorModes: ["vis"] }));
          if (who === "a new user") writeFileSync(FIRST, JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
          got[what] = await seen(await STARTS[what]!(folder));
        }
        assert.deepEqual(got, rows);
      });
    });

  test(`a default ${on}: its model, effort and helpers still reach a session with a profile of its own`, async () => {
    await partly(on, async (folder) => {
      for (const path of [await ran({ model: undefined }, folder), await played("powered", folder), await person(folder)]) {
        const m = (await acquireChatHandle(path)).mirror;
        assert.deepEqual([m.model?.ref, m.thinking, m.subagentPick], ["mock/m2", "high", "claude"]);
      }
    });
  });
}

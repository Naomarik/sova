// Run: pnpm test server/automation-default-refused.test.ts. Real chats in this process on a throwaway agent dir holding
// this tree's claude-code extension and a throwaway Claude Code directory, signed in; no request leaves this process.
//
// A session an automation or a schedule starts is never in the default profile's modes, whether the default's model can
// be used here or not: nobody sits at it, so align would wait for an answer (§chat.schedules/automation-file). The
// table was taken by running these cases on the code before a refused default kept its modes.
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
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { mock: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "mock", models: [{ id: "m1", contextWindow: 100000, maxTokens: 4000 }] } } }));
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
async function ran(settings: Automation["settings"]): Promise<string> {
  const a: Automation = { id: "nightly", label: "Nightly", when: "every 6h", triggers: [], playbook: "nightly", session: "long-running", settings: { model: "mock/m1", ...settings }, permissions: { remove: [], grant: [], oneAtATime: false, limits: { ...DEFAULT_LIMITS }, overseerMayStart: false } };
  const r = await createAutomationSession(request, cwd, a, "Go.", "Nightly (automation)");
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

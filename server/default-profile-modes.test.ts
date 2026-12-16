// Run: pnpm test server/default-profile-modes.test.ts. A throwaway agent dir and Claude Code directory, signed in.
//
// Making another profile the default (§chat.profiles/default): the modes the old default saved stop applying, by the rule
// a reset has. Each of mode.json's two fields that the new default doesn't set and that still holds what the old one
// wrote is given up; one changed since stays. The saved model, effort and helpers move only where the new one sets them.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-default-modes-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
mkdirSync(join(agentDir, "sova"), { recursive: true });
mkdirSync(claudeDir, { recursive: true });
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));

// A model no server answers for, for the chats the last test opens.
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { mock: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "mock", models: [{ id: "m1", contextWindow: 100000, maxTokens: 4000 }] } } }));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "m1" }));
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(root, "cwd");
mkdirSync(cwd);

await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { disposeAllChats } = await import("./chat-manager");
after(() => disposeAllChats());
const { saveMine, updateFromChat } = await import("./profile-editor");
const { joinedProfiles, pickJoined } = await import("./joined-profiles");
const { chooseDefaultProfile, defaultProfileFile, newChatStarts, resolveDefaultProfile } = await import("./default-profile");
const { hostDefaultMode } = await import("./project-coding-mode");
const { modeFile, writeMode } = await import("./mode-state");
const { loadDefaults } = await import("./web-defaults");
const { readProfilesDefault } = await import("../pi-config/extensions/subagents/subagent-profiles.ts");

const policy = { version: 1 as const, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const deps = { sources: { piModels: async () => { throw new Error("offline"); }, policy: () => policy } } as never;
const ok = (r: { ok: boolean; error?: string }) => assert.ok(r.ok, r.error);
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
type Modes = { mode?: "normal" | "delegate"; minorModes?: ("align" | "spec" | "vis")[] };
const OLD: Modes = { mode: "delegate", minorModes: ["align", "spec"] };

const choose = async (key: string) => { const rows = await joinedProfiles(); chooseDefaultProfile(pickJoined(rows, key)!, rows); };
/** What the next ordinary chat and the next project session start in: always the same. */
async function starts(): Promise<string> {
  const [chat, coding] = [newChatStarts(await resolveDefaultProfile()), hostDefaultMode()].map((m) => [m.mode, ...m.minorModes].join(" "));
  assert.equal(coding, chat, "a project's session and an ordinary one agree");
  return chat!;
}
const fileText = () => (existsSync(modeFile()) ? readFileSync(modeFile(), "utf8") : null);
/** A computer with no default yet, `newUser` or not, and two profiles of yours: Old (saves OLD) and New (`sets`). */
async function computer(newUser: boolean, sets: Modes = {}) {
  for (const f of ["mode.json", "mode-first.json", "subagent-profiles.json", "subagent-profiles-default.json", join("sova", "session-profiles.json"), join("sova", "defaults.json"), join("sova", "default-profile.json")]) rmSync(join(agentDir, f), { force: true });
  if (newUser) writeFileSync(join(agentDir, "mode-first.json"), JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
  ok(await saveMine({ name: "Old", model: "claude-code-cli/claude-sonnet-5", thinking: "high", starts: { ...half, ...OLD } }, deps));
  ok(await saveMine({ name: "New", starts: { ...half, ...sets } }, deps));
}
/** Makes an old default that saves OLD: the built-in Claude overridden, or a profile of yours. */
const OLDS: Record<string, () => Promise<void>> = {
  "an overridden built-in": async () => { await choose("sova:claude"); ok(await updateFromChat("sova:claude", OLD, deps)); },
  "a profile of yours": () => choose("user:old"),
};
const SETS: Modes[] = [{}, { mode: "normal" }, { minorModes: ["vis"] }, { mode: "normal", minorModes: ["vis"] }];
const SINCE: Modes[] = [{}, { mode: "normal" }, { minorModes: ["spec"] }];

test("the old default's modes stop applying when another profile is made the default", async () => {
  for (const newUser of [false, true])
    for (const [old, make] of Object.entries(OLDS))
      for (const sets of SETS)
        for (const since of SINCE) {
          await computer(newUser, sets);
          await make();
          assert.equal(await starts(), "delegate align spec");
          if (since.mode || since.minorModes) writeMode(since);
          await choose("user:new");
          // What the new one sets, else what you changed since, else the computer's starting modes.
          const base = newUser ? { mode: "delegate", minorModes: ["align", "vis"] } : { mode: "normal", minorModes: [] };
          const want = [sets.mode ?? since.mode ?? base.mode, ...(sets.minorModes ?? since.minorModes ?? base.minorModes)].join(" ");
          assert.equal(await starts(), want, `${old}, new default sets ${JSON.stringify(sets)}, changed since ${JSON.stringify(since)}, ${newUser ? "new" : "existing"} user`);
          const saved = JSON.parse(fileText() ?? "{}") as Modes;
          assert.deepEqual([saved.mode, saved.minorModes], [sets.mode ?? since.mode, sets.minorModes ?? since.minorModes], "mode.json holds only what was chosen");
        }
});

test("an old default that wrote nothing leaves mode.json byte for byte: one nobody chose, and the shipped Claude", async () => {
  for (const chosen of [false, true])
    for (const own of [null, JSON.stringify({ version: 1, mode: "delegate", strict: true, minorModes: ["align", "spec"], shortcut: "alt+h" })]) {
      await computer(false);
      if (own) writeFileSync(modeFile(), own);
      // Nobody chose it: the override holds the same modes as your own file, which it never wrote.
      if (chosen) await choose("sova:claude");
      else ok(await updateFromChat("sova:claude", OLD, deps));
      await choose("user:new");
      assert.equal(fileText(), own, `chosen: ${chosen}`);
      assert.equal(await starts(), own ? "delegate align spec" : "normal");
    }
});

test("making the same profile the default again changes nothing", async () => {
  for (const [old, make] of Object.entries(OLDS)) {
    await computer(false);
    await make();
    const files = () => [modeFile(), defaultProfileFile(), join(agentDir, "sova", "defaults.json"), join(agentDir, "subagent-profiles-default.json")].map((f) => readFileSync(f, "utf8"));
    const was = files();
    await choose(old === "a profile of yours" ? "user:old" : "user:claude");
    assert.deepEqual(files(), was, old);
  }
});

test("the saved model, effort and helpers move as before: what the new default sets is written, the rest stays", async () => {
  await computer(false);
  await choose("user:old");
  const saved = { model: "claude-code-cli/claude-sonnet-5", thinking: "high" };
  const helpers = () => { const d = readProfilesDefault(agentDir); return d.state === "ok" ? d.value.default : null; };
  assert.deepEqual([loadDefaults(), helpers()], [saved, "old"]);
  await choose("user:new");
  assert.deepEqual([loadDefaults(), helpers()], [saved, "new"], "New sets no model or effort, so Old's stay saved");
  await choose("sova:claude");
  assert.deepEqual([loadDefaults(), helpers()], [{ model: "claude-code-cli/claude-opus-5-5", thinking: "medium" }, "claude"]);
});

test("every way of making a default gives them up: Settings, a chat's own profile from an older client, and its Save as Default", async () => {
  const call = async (method: string, path: string, body: unknown) => {
    const r = await app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${await r.clone().text()}`);
    return (await r.json()) as { path?: string };
  };
  const ways: Record<string, (path: string) => Promise<unknown>> = {
    "PUT default {key}": () => call("PUT", "/api/profiles/default", { key: "user:new" }),
    "PUT default {path}": (path) => call("PUT", "/api/profiles/default", { path }),
    "POST mode {saveDefault}": (path) => call("POST", `/api/mode?path=${encodeURIComponent(path)}`, { saveDefault: true }),
  };
  for (const [way, choose] of Object.entries(ways)) {
    await computer(false, { mode: "normal" });
    await OLDS["an overridden built-in"]!();
    const made = await call("POST", "/api/sessions", { cwd, profile: { source: "user", id: "new" } });
    assert.equal(await starts(), "delegate align spec");
    await choose(made.path!);
    assert.equal((await resolveDefaultProfile()).row.key, "user:new", way);
    assert.equal(await starts(), "normal", way);
  }
});

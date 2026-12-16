// Run: pnpm test server/default-profile-modes.test.ts. A throwaway agent dir and Claude Code directory, signed in.
//
// Making another profile the default (§chat.profiles/default): what the old default saved stops applying, by the rule
// a reset has. Each of mode.json's two fields that the new default doesn't set and that still holds what the old one
// wrote is given up; one changed since stays. The saved model and effort go the same way; the default helpers move only
// where the new one has some.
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
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { mock: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "mock", models: ["m1", "old", "new", "since", "flat"].map((id) => ({ id, reasoning: id !== "flat", contextWindow: 100000, maxTokens: 4000 })) } } }));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "m1" }));
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(root, "cwd");
mkdirSync(cwd);

await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { acquireChat, disposeAllChats } = await import("./chat-manager");
after(() => disposeAllChats());
const { saveMine, updateFromChat } = await import("./profile-editor");
const { joinedProfiles, pickJoined } = await import("./joined-profiles");
const { chooseDefaultProfile, defaultProfileFile, newChatStarts, resolveDefaultProfile } = await import("./default-profile");
const { hostDefaultMode } = await import("./project-coding-mode");
const { modeFile, writeMode } = await import("./mode-state");
const { loadDefaults, saveDefaults } = await import("./web-defaults");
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

test("an old default that wrote no modes leaves mode.json as it is: one nobody chose, whose model and effort stay too, and the shipped Claude", async () => {
  for (const chosen of [false, true])
    for (const own of [null, JSON.stringify({ version: 1, mode: "delegate", strict: true, minorModes: ["align", "spec"], shortcut: "alt+h" })]) {
      await computer(false);
      if (own) writeFileSync(modeFile(), own);
      const mine = { model: "claude-code-cli/claude-opus-5-5", thinking: "low" };
      if (!chosen) saveDefaults(mine);
      // Nobody chose it: the override holds the same modes as your own file, which it never wrote.
      if (chosen) await choose("sova:claude");
      else ok(await updateFromChat("sova:claude", OLD, deps));
      await choose("user:new");
      assert.equal(fileText(), own, `chosen: ${chosen}`);
      assert.equal(await starts(), own ? "delegate align spec" : "normal");
      if (!chosen) assert.deepEqual(loadDefaults(), mine, "nor the saved model and effort, the same as that default's or not");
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

const helpers = () => { const d = readProfilesDefault(agentDir); return d.state === "ok" ? d.value.default : null; };
const post = async (method: string, path: string, body: unknown) => {
  const r = await app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${await r.clone().text()}`);
  return (await r.json()) as { path?: string };
};
/** The model and effort a new chat really opens on, made as New Session makes one. */
async function opensOn(): Promise<string[]> {
  const { path } = await post("POST", "/api/sessions", { cwd });
  const chat = await acquireChat(path!);
  return [chat.harness.model()!.ref, chat.harness.thinking()];
}

test("the old default's model and effort stop applying too, each on its own; what a new chat opens on", async () => {
  type Has = { model?: string; thinking?: "off" | "low" | "medium" | "high" };
  const OLD_HAS: Has = { model: "mock/old", thinking: "high" };
  const olds: Record<string, () => Promise<void>> = {
    "an overridden built-in": async () => { await choose("sova:claude"); ok(await updateFromChat("sova:claude", OLD_HAS, deps)); },
    "a profile of yours": async () => { ok(await saveMine({ key: "user:old", name: "Old", ...OLD_HAS }, deps)); await choose("user:old"); },
  };
  // What a chat opens on with nothing saved: Sova's normal model and effort.
  await computer(false);
  await choose("user:new");
  const normal = await opensOn();
  assert.equal(normal[0], "mock/m1");
  for (const [old, make] of Object.entries(olds))
    for (const sets of [{}, { model: "mock/new" }, { thinking: "low" }, { model: "mock/new", thinking: "low" }] as Has[])
      for (const since of [{}, { model: "mock/since" }, { thinking: "medium" }] as Has[]) {
        await computer(false);
        ok(await saveMine({ key: "user:new", name: "New", ...sets }, deps));
        await make();
        assert.deepEqual(loadDefaults(), OLD_HAS);
        if (since.model || since.thinking) saveDefaults(since);
        await choose("user:new");
        const when = `${old}; new default sets ${JSON.stringify(sets)}; changed since ${JSON.stringify(since)}`;
        assert.deepEqual(loadDefaults(), { ...since, ...sets }, when);
        assert.deepEqual(await opensOn(), [sets.model ?? since.model ?? normal[0], sets.thinking ?? since.thinking ?? normal[1]], when);
        assert.equal(helpers(), "new", "the helpers move as before");
      }
});

test("an effort left beside a model that doesn't offer it opens on one the model has", async () => {
  // Old: a model with efforts, at high. New sets a model with none; the effort was changed since, so it stays saved.
  await computer(false);
  ok(await saveMine({ key: "user:old", name: "Old", model: "mock/old", thinking: "high" }, deps));
  ok(await saveMine({ key: "user:new", name: "New", model: "mock/flat" }, deps));
  await choose("user:old");
  saveDefaults({ thinking: "medium" });
  await choose("user:new");
  assert.deepEqual(loadDefaults(), { model: "mock/flat", thinking: "medium" });
  assert.deepEqual(await opensOn(), ["mock/flat", "off"]);
});

test("every way of making a default gives them up: Settings, a chat's own profile from an older client, and its Save as Default", async () => {
  const ways: Record<string, (path: string) => Promise<unknown>> = {
    "PUT default {key}": () => post("PUT", "/api/profiles/default", { key: "user:new" }),
    "PUT default {path}": (path) => post("PUT", "/api/profiles/default", { path }),
    "POST mode {saveDefault}": (path) => post("POST", `/api/mode?path=${encodeURIComponent(path)}`, { saveDefault: true }),
  };
  for (const [way, choose] of Object.entries(ways)) {
    await computer(false, { mode: "normal" });
    await OLDS["an overridden built-in"]!();
    const left = loadDefaults();
    assert.ok(left.model && left.thinking);
    const made = await post("POST", "/api/sessions", { cwd, profile: { source: "user", id: "new" } });
    assert.equal(await starts(), "delegate align spec");
    await choose(made.path!);
    assert.equal((await resolveDefaultProfile()).row.key, "user:new", way);
    assert.equal(await starts(), "normal", way);
    assert.deepEqual(loadDefaults(), {}, way);
  }
});

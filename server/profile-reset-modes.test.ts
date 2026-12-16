// Run: pnpm test server/profile-reset-modes.test.ts. A throwaway agent dir and Claude Code directory, signed in.
//
// Reset to Defaults returns new sessions, in and out of a project, to what Sova ships
// (§chat.subagent-profiles/edited-builtin): the modes and model the override saved never outlive it, and the user's
// own starting modes do. An override itself stays as saved, whatever Sova ships later.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-profile-reset-modes-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
mkdirSync(join(agentDir, "sova"), { recursive: true });
mkdirSync(claudeDir, { recursive: true });
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));

const { resetToBuiltin, saveMine, updateFromChat } = await import("./profile-editor");
const { joinedProfiles, pickJoined } = await import("./joined-profiles");
const { chooseDefaultProfile, defaultProfileFile, newChatStarts, resolveDefaultProfile } = await import("./default-profile");
const { hostDefaultMode } = await import("./project-coding-mode");
const { modeFile, writeMode } = await import("./mode-state");
const { loadDefaults, saveDefaults } = await import("./web-defaults");

const policy = { version: 1 as const, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const deps = { sources: { piModels: async () => { throw new Error("offline"); }, policy: () => policy } } as never;
const ok = (r: { ok: boolean; error?: string }) => assert.ok(r.ok, r.error);
const choose = async (key: string) => { const rows = await joinedProfiles(); chooseDefaultProfile(pickJoined(rows, key)!, rows); };
const starts = async () => [newChatStarts(await resolveDefaultProfile()), hostDefaultMode()].map((m) => [m.mode, ...m.minorModes]);
const SAVED = { mode: "delegate" as const, minorModes: ["align", "spec"] };

const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
const FIRST = join(agentDir, "mode-first.json");
/** A computer nobody chose anything on; `newUser`: one whose new-user starting modes fill what nobody saved. */
const fresh = (newUser = false) => {
  for (const f of [modeFile(), defaultProfileFile(), FIRST, join(agentDir, "sova", "defaults.json")]) rmSync(f, { force: true });
  if (newUser) writeFileSync(FIRST, JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
};
const both = (...modes: string[]) => [modes, modes];

for (const newUser of [false, true])
  for (const chosen of ["never", "before the save", "after the save"] as const)
    test(`the override's modes are gone after a reset, the default chosen ${chosen}${newUser ? ", for a new user" : ""}`, async () => {
      fresh(newUser);
      const shipped = await starts();
      assert.deepEqual(shipped, newUser ? both("delegate", "align", "vis") : both("normal"));
      if (chosen === "before the save") await choose("sova:claude");
      ok(await updateFromChat("sova:claude", SAVED, deps));
      if (chosen === "after the save") await choose("user:claude");
      assert.deepEqual(await starts(), both("delegate", "align", "spec"), "the override holds until the reset");
      ok(await resetToBuiltin("user:claude", deps));
      assert.deepEqual(await starts(), shipped);
      const file = existsSync(modeFile()) ? (JSON.parse(readFileSync(modeFile(), "utf8")) as object) : {};
      assert.deepEqual(["mode", "minorModes"].filter((k) => k in file), [], "nothing is saved as if you had chosen it");
    });

test("a new user's own save that equals their starting modes is saved as a choice, until the reset", async () => {
  fresh(true);
  await choose("sova:claude");
  assert.equal(existsSync(modeFile()), false, "making the built-in one the default chooses no mode");
  ok(await updateFromChat("sova:claude", { mode: "delegate", minorModes: ["align", "vis"] }, deps));
  const saved = () => JSON.parse(readFileSync(modeFile(), "utf8")) as { mode?: string; minorModes?: string[] };
  assert.deepEqual([saved().mode, saved().minorModes], ["delegate", ["align", "vis"]]);
  ok(await resetToBuiltin("user:claude", deps));
  assert.deepEqual([saved().mode, saved().minorModes], [undefined, undefined]);
});

test("modes the override saved from Settings after an Update are gone after a reset too", async () => {
  for (const last of [{ mode: "normal" as const, minorModes: ["align" as const] }, {}]) {
    fresh();
    await choose("sova:claude");
    ok(await updateFromChat("sova:claude", SAVED, deps));
    ok(await saveMine({ key: "user:claude", name: "Claude", starts: { ...half, ...last } }, deps));
    assert.deepEqual(await starts(), both(last.mode ?? "normal", ...(last.minorModes ?? [])), "a mode taken off in Settings is no longer what new sessions start in");
    ok(await resetToBuiltin("user:claude", deps));
    assert.deepEqual(await starts(), both("normal"));
  }
});

test("starting modes changed since the override was saved are the user's own, and stay, field by field", async () => {
  for (const [since, want] of [[{ minorModes: ["vis"] }, ["normal", "vis"]], [{ mode: "normal" }, ["normal"]]] as const) {
    fresh();
    await choose("sova:claude");
    ok(await updateFromChat("sova:claude", SAVED, deps));
    writeMode(since as Parameters<typeof writeMode>[0]);
    ok(await resetToBuiltin("user:claude", deps));
    assert.deepEqual(await starts(), both(...want));
  }
});

test("a mode.json the override never wrote is left byte for byte, though it says the same modes", async () => {
  fresh();
  const own = JSON.stringify({ version: 1, mode: "delegate", strict: true, minorModes: ["align", "spec"], shortcut: "alt+h" });
  writeFileSync(modeFile(), own);
  ok(await updateFromChat("sova:claude", SAVED, deps));
  ok(await resetToBuiltin("user:claude", deps));
  assert.equal(readFileSync(modeFile(), "utf8"), own);
  assert.deepEqual(await starts(), both("delegate", "align", "spec"));
});

test("the new-session model and effort the override wrote go back to the shipped ones; each changed since stays, on its own", async () => {
  for (const since of [{}, { model: "openai-codex/gpt-5.5" }, { thinking: "low" }, { model: "openai-codex/gpt-5.5", thinking: "low" }] as { model?: string; thinking?: string }[]) {
    fresh();
    await choose("sova:claude");
    const shipped = loadDefaults();
    assert.ok(shipped.model && shipped.thinking);
    ok(await updateFromChat("sova:claude", { ...SAVED, model: "claude-code-cli/claude-sonnet-5", thinking: "high" }, deps));
    assert.deepEqual(loadDefaults(), { model: "claude-code-cli/claude-sonnet-5", thinking: "high" });
    if (Object.keys(since).length) saveDefaults(since);
    ok(await resetToBuiltin("user:claude", deps));
    assert.deepEqual(loadDefaults(), { ...shipped, ...since }, `changed since: ${Object.keys(since).join(" and ") || "nothing"}`);
  }
});

test("an override stays as saved when Sova ships other values; a reset gives the ones shipped then", async () => {
  fresh();
  const { BUILTIN_CHAT_MODELS } = await import("../pi-config/extensions/subagents/builtin-profiles.ts");
  const rowNow = async () => pickJoined(await joinedProfiles(), "sova:claude")!;
  const files = () => [join(agentDir, "sova", "session-profiles.json"), join(agentDir, "subagent-profiles.json")].map((f) => readFileSync(f, "utf8"));
  const shippedHelpers = (await rowNow()).library;
  const was = { ...BUILTIN_CHAT_MODELS.claude };
  ok(await updateFromChat("sova:claude", SAVED, deps));
  const saved = { files: files(), row: await rowNow() };
  assert.equal(saved.row.session?.model, was.model, "a whole copy: the model shipped when it was saved is part of it");
  BUILTIN_CHAT_MODELS.claude = { model: "claude-code-cli/claude-opus-9", thinking: "low" };
  try {
    assert.deepEqual(await rowNow(), saved.row, "nothing of the new shipped profile is merged in");
    assert.deepEqual((await starts())[0], ["delegate", "align", "spec"]);
    assert.deepEqual(files(), saved.files);
    ok(await resetToBuiltin("user:claude", deps));
    const back = await rowNow();
    assert.deepEqual([back.key, back.session?.model, back.session?.thinking, back.session?.mode], ["sova:claude", "claude-code-cli/claude-opus-9", "low", undefined]);
    assert.deepEqual(back.library, shippedHelpers);
    assert.deepEqual(await starts(), both("normal"));
  } finally {
    BUILTIN_CHAT_MODELS.claude = was;
  }
});

// ── The model, the effort and the default helpers ────────────────────────────

const sp = await import("../pi-config/extensions/subagents/subagent-profiles.ts");
const OWN = { model: "claude-code-cli/claude-sonnet-5", thinking: "high" as const };
const CHANGED = { model: "openai-codex/gpt-5.5", thinking: "low" };
const SAVED_STARTS = { mode: "delegate" as const, minorModes: ["align" as const, "spec" as const] };
/** Neither changed since, each alone, both. */
const SINCE: { model?: string; thinking?: string }[] = [{}, { model: CHANGED.model }, { thinking: CHANGED.thinking }, CHANGED];
const said = (o: object) => Object.keys(o).join(" and ") || "nothing";
/** No profile of yours, no helper library, no default. */
const noProfiles = (newUser = false) => {
  fresh(newUser);
  for (const f of [join(agentDir, "sova", "session-profiles.json"), join(agentDir, "subagent-profiles.json"), join(agentDir, "subagent-profiles-default.json")]) rmSync(f, { force: true });
};
const helpersDefault = () => { const d = sp.readProfilesDefault(agentDir); return d.state === "ok" ? d.value.default : null; };
const defaultNamed = () => (JSON.parse(readFileSync(defaultProfileFile(), "utf8")) as { profile: string }).profile;

test("a reset of a copy under another id keeps a model or effort changed since, and gives up the rest", async () => {
  for (const since of SINCE) {
    noProfiles();
    // A profile of yours renamed Claude takes the built-in one's place under its own id.
    ok(await saveMine({ name: "Night", ...OWN, starts: { ...half, ...SAVED_STARTS } }, deps));
    ok(await saveMine({ key: "user:night", name: "Claude", starts: { ...half, ...SAVED_STARTS }, ...OWN }, deps));
    await choose("user:night");
    assert.deepEqual([loadDefaults(), helpersDefault(), defaultNamed(), await starts()], [OWN, "night", "night", both("delegate", "align", "spec")]);
    if (Object.keys(since).length) saveDefaults(since);
    ok(await resetToBuiltin("user:night", deps));
    assert.deepEqual(loadDefaults(), { model: "claude-code-cli/claude-opus-5-5", thinking: "medium", ...since }, `changed since: ${said(since)}`);
    assert.deepEqual([helpersDefault(), defaultNamed(), await starts()], ["claude", "claude", both("normal")]);
    assert.equal((await resolveDefaultProfile()).row.key, "sova:claude");
  }
});

test("a reset of the seeded starter, which sets no model and no modes, leaves the saved ones as they are", async () => {
  noProfiles();
  sp.writeSubagentProfiles(agentDir, { version: 1, profiles: [sp.legacyProfile(agentDir, "my-setup", "My setup")] });
  writeMode({ mode: "normal", minorModes: ["vis"] });
  saveDefaults(CHANGED);
  await choose("my-setup");
  assert.deepEqual([helpersDefault(), defaultNamed()], ["my-setup", "my-setup"]);
  ok(await resetToBuiltin("library:my-setup", deps));
  assert.deepEqual([loadDefaults(), helpersDefault(), defaultNamed(), await starts()], [CHANGED, "claude", "claude", both("normal", "vis")]);
});

test("default helpers changed since stay after a reset", async () => {
  noProfiles();
  ok(await saveMine({ name: "Other", starts: half }, deps));
  await choose("sova:claude");
  ok(await updateFromChat("sova:claude", SAVED, deps));
  sp.writeProfilesDefault(agentDir, { version: 1, default: "other" });
  ok(await resetToBuiltin("user:claude", deps));
  assert.equal(helpersDefault(), "other");
});

test("a model or effort taken off the chosen default in Settings is no longer saved for new sessions, unless changed since", async () => {
  for (const off of [{ model: null }, { thinking: null }, { model: null, thinking: null }])
    for (const since of SINCE) {
      noProfiles();
      await choose("sova:claude");
      ok(await updateFromChat("sova:claude", { ...SAVED, ...OWN }, deps));
      assert.deepEqual(loadDefaults(), OWN);
      if (Object.keys(since).length) saveDefaults(since);
      ok(await saveMine({ key: "user:claude", name: "Claude", ...off }, deps));
      // What it still sets is written again; what it no longer sets is given up, or stays as you changed it.
      const want: { model?: string; thinking?: string } = { ...OWN };
      for (const k of Object.keys(off) as ("model" | "thinking")[]) if (since[k]) want[k] = since[k]; else delete want[k];
      const when = `taken off: ${said(off)}; changed since: ${said(since)}`;
      assert.deepEqual({ ...loadDefaults() }, want, when);
      // A later reset finds nothing of the copy's left behind.
      ok(await resetToBuiltin("user:claude", deps));
      const shipped = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };
      for (const k of ["model", "thinking"] as const) assert.equal(loadDefaults()[k], k in off ? since[k] : shipped[k], `${when}; ${k} after the reset`);
    }
});

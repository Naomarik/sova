// Run: pnpm test server/coding-mode-default.test.ts. A throwaway agent dir and Claude Code directory, signed in.
//
// A project's coding session starts in the modes a new chat starts in (§app.project-overseer/coding-mode,
// §chat.profiles/default), whoever chose the default and whichever screen saved its modes.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-coding-mode-default-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
mkdirSync(join(agentDir, "sova"), { recursive: true });
mkdirSync(claudeDir, { recursive: true });
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));

const { saveBuiltinAsYours, saveMine, updateFromChat, resetToBuiltin } = await import("./profile-editor");
const { joinedProfiles, pickJoined } = await import("./joined-profiles");
const { chooseDefaultProfile, newChatStarts, resolveDefaultProfile } = await import("./default-profile");
const { hostDefaultMode } = await import("./project-coding-mode");
const { codingModeNow } = await import("./project-overseer");

const policy = { version: 1 as const, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const deps = { sources: { piModels: async () => { throw new Error("offline"); }, policy: () => policy } } as never;
const ok = (r: { ok: boolean; error?: string }) => assert.ok(r.ok, r.error);
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
const modes = (m: { mode: string; minorModes: readonly string[] }) => [m.mode, ...m.minorModes];
async function same(want: string[], when: string) {
  const chat = newChatStarts(await resolveDefaultProfile());
  assert.deepEqual(modes(chat), want, `a new chat ${when}`);
  assert.deepEqual(modes(hostDefaultMode()), want, `a project's coding session ${when}`);
  assert.deepEqual(modes(codingModeNow()), want, `the project page's line ${when}`);
}

test("a coding session starts in the modes a new chat starts in, at every way the default's modes are saved", async () => {
  await same(["normal"], "on a fresh computer");
  ok(await updateFromChat("sova:claude", { mode: "delegate", minorModes: ["align", "spec"] }, deps));
  await same(["delegate", "align", "spec"], "after Update Claude, the default chosen by nobody");
  ok(await updateFromChat("user:claude", { mode: "normal", minorModes: ["vis"] }, deps));
  await same(["normal", "vis"], "after a second Update Claude");
  ok(await resetToBuiltin("user:claude", deps));
  await same(["normal"], "after Reset to Defaults");
  const rows = await joinedProfiles();
  ok(await saveBuiltinAsYours(pickJoined(rows, "sova:claude")!, { starts: { ...half, mode: "delegate", minorModes: [] } }, deps));
  await same(["delegate"], "after a save in Settings, the default chosen by nobody");
  const now = await joinedProfiles();
  chooseDefaultProfile(pickJoined(now, "user:claude")!, now);
  ok(await saveMine({ key: "user:claude", name: "Claude", starts: { ...half, mode: "normal", minorModes: ["align"] } }, deps));
  await same(["normal", "align"], "after a save in Settings into the chosen default");
});

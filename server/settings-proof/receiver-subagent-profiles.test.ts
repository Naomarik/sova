// R5 layer 2 receiver contract: the helper library and the device's default profile as the code that
// runs in a chat's process resolves them. Receiver under test:
// `pi-config/extensions/subagents/subagent-profiles.ts` (`resolveSubagents`, `profilesReader`,
// `readSubagentProfiles`, `readProfilesDefault`).
// Settings covered:
// - `profiles.helpers` (file subagent-profiles.json): the library's Delegate routes, team roles and
//   alignment overrides that a worker/team start reads, and the legacy-file fallback when the library
//   is malformed (its inherited value);
// - `profiles.default` (file default-profile.json): which profile a chat with no pick follows.
import { utimesSync, writeFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-profiles-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { resolveSubagents, readSubagentProfiles, readProfilesDefault, profilesReader, NO_HELPERS_NAME } = await import("../../pi-config/extensions/subagents/subagent-profiles.ts");
const { defaultTeamDefaults } = await import("../../pi-config/extensions/subagents/team-defaults.ts");

let n = 0;
function freshDir(): string {
  const dir = join(root, `agent-${++n}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}
let stamp = 1_700_000_000;
const writeStamped = (file: string, text: string) => {
  writeFileSync(file, text);
  utimesSync(file, stamp, stamp);
  stamp += 10;
};

const w = (model: string, backend = "pi", effort = "off") => ({ backend, model, effort });
const routes = (model: string) => ({
  planning: { primary: w(model), fallback: null },
  investigation: { primary: w(model), fallback: null },
  routine: { primary: w(model), fallback: null },
  complex: { primary: w(model), fallback: null },
});
/** A valid library profile; `teams` is null (no standing coordinator/monitor) unless given. */
function profile(id: string, name: string, model: string, extra: Record<string, unknown> = {}) {
  return { id, name, delegate: routes(model), teams: null, members: null, specWriter: null, ...extra };
}
const library = (...profiles: ReturnType<typeof profile>[]) => JSON.stringify({ version: 1, profiles });

test("profiles.helpers: resolveSubagents and a held profilesReader follow the library file at each use", () => {
  const dir = freshDir();
  const libFile = join(dir, "subagent-profiles.json");
  writeStamped(libFile, library(profile("mine", "Mine", "prov/m1")));

  const first = resolveSubagents(dir, "mine");
  assert.equal(first.source, "pick");
  assert.equal(first.id, "mine");
  assert.equal(first.delegate!.profiles.planning.primary.model, "prov/m1", "the library's planning route is what a worker start gets");
  assert.equal(first.delegate!.profiles.planning.primary.backend, "pi");

  // A held reader (the turn-boundary object a chat keeps): save again, the same held reader answers the new routes.
  const reader = profilesReader(dir);
  assert.equal((reader().profiles as any).value.profiles[0].delegate.routine.primary.model, "prov/m1");
  const teams = defaultTeamDefaults();
  (teams.coordinator as any).primary = { backend: "pi", model: "prov/coord", effort: "high" };
  (teams.monitor as any).contextPct = 70;
  teams.handover.retireTimeoutMinutes = 25;
  writeStamped(libFile, library(profile("mine", "Mine", "prov/m2", { teams })));

  assert.equal((reader().profiles as any).value.profiles[0].delegate.routine.primary.model, "prov/m2", "the held reader re-reads the saved library");
  const second = resolveSubagents(dir, "mine");
  assert.equal(second.delegate!.profiles.planning.primary.model, "prov/m2", "a new resolution acts on the new route");
  assert.equal(second.teams.state, "ok", "the saved team settings are read");
  assert.equal(second.teams.state === "ok" && second.teams.value.coordinator.primary.model, "prov/coord", "the coordinator's model comes from the library");
  assert.equal(second.teams.state === "ok" && second.teams.value.monitor.contextPct, 70, "the monitor's check threshold comes from the library");
  assert.equal(second.teams.state === "ok" && second.teams.value.handover.retireTimeoutMinutes, 25, "the handover timeout comes from the library");

  // Hand edit of the library file (not the owner writer): the next resolution reads it.
  writeStamped(libFile, library(profile("mine", "Mine", "prov/m3")));
  assert.equal(resolveSubagents(dir, "mine").delegate!.profiles.planning.primary.model, "prov/m3");
  assert.equal((reader().profiles as any).value.profiles[0].delegate.routine.primary.model, "prov/m3");
});

test("profiles.helpers inherited: a malformed library falls to the legacy helper file, whose own edits show at the next use", () => {
  const dir = freshDir();
  const libFile = join(dir, "subagent-profiles.json");
  const legacyFile = join(dir, "mode-delegate.json");
  writeFileSync(legacyFile, JSON.stringify({ version: 1, profiles: routes("prov/legacy1") }));
  writeFileSync(libFile, "{not json");
  assert.equal(readSubagentProfiles(dir).state, "malformed");
  const legacy = resolveSubagents(dir, "mine");
  assert.equal(legacy.source, "legacy", "a library that can't be read resolves from the older files");
  assert.equal(legacy.delegate!.profiles.planning.primary.model, "prov/legacy1", "the legacy file's route is acted on");
  // The legacy file is read again at the next use, not cached with the malformed library's error.
  writeFileSync(legacyFile, JSON.stringify({ version: 1, profiles: routes("prov/legacy2") }));
  assert.equal(resolveSubagents(dir, "mine").delegate!.profiles.planning.primary.model, "prov/legacy2");
});

test("profiles.default: a chat with no pick follows the chosen default profile, re-read on every resolution", () => {
  const dir = freshDir();
  const libFile = join(dir, "subagent-profiles.json");
  const defaultFile = join(dir, "subagent-profiles-default.json");
  writeFileSync(libFile, library(profile("mine", "Mine", "prov/mine"), profile("other", "Other", "prov/other")));
  writeFileSync(defaultFile, JSON.stringify({ version: 1, default: "mine" }));

  const a = resolveSubagents(dir, undefined);
  assert.equal(a.source, "default");
  assert.equal(a.id, "mine");
  assert.equal(a.delegate!.profiles.planning.primary.model, "prov/mine", "no pick: the default profile's routes apply");

  // Save B: another default profile; the same helper dir and library now resolve to it.
  writeFileSync(defaultFile, JSON.stringify({ version: 1, default: "other" }));
  const b = resolveSubagents(dir, undefined);
  assert.equal(b.source, "default");
  assert.equal(b.id, "other");
  assert.equal(b.delegate!.profiles.planning.primary.model, "prov/other", "the saved default takes effect at the next resolution");
  assert.equal((readProfilesDefault(dir) as any).value.default, "other");

  // A pick still wins over the default.
  const pick = resolveSubagents(dir, "mine");
  assert.equal(pick.source, "pick");
  assert.equal(pick.delegate!.profiles.planning.primary.model, "prov/mine");

  // A hand-edited default file naming a profile that isn't there: falls back (nothing connected here, so no helper profile).
  writeFileSync(defaultFile, JSON.stringify({ version: 1, default: "gone" }));
  const dangling = resolveSubagents(dir, undefined);
  assert.equal(dangling.id, "off", "a dangling default falls back");
  assert.equal(dangling.name, NO_HELPERS_NAME, "with no connected accounts there is no built-in fallback");
  assert.equal(dangling.delegate, null);
  assert.match(dangling.note ?? "", /the default "gone" names no profile in the library/);
});

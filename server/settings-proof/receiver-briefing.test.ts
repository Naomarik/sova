// R5 layer 2 receiver contract: the team-briefing file as the subagents extension and the mode prompt read
// it (`pi-config/extensions/subagents/briefing.ts`). Hand-off: `team-briefing.json` at the agent dir root,
// written by Settings → Experimental's Team briefing and How the coordinator briefs.
// Settings covered: `experimental.team-briefing` (the on/off switch) and `experimental.briefing-mode`
// (the "all" | "one" choice). The outcome asserted is what a team's tools see at use: off, or the mode.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-briefing-"));
const heldEnv = process.env.PI_CODING_AGENT_DIR;
after(() => {
  if (heldEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = heldEnv;
  rmSync(root, { recursive: true, force: true });
});

const { writeTeamBriefing, readTeamBriefing, teamBriefingOf, teamBriefingOn, briefingMode, briefingText } = await import("../../pi-config/extensions/subagents/briefing.ts");

const file = join(root, "team-briefing.json");

test("the switch and its mode are read at each use: both switch states and both choices follow the saved file", () => {
  assert.equal(writeTeamBriefing(root, { on: true, mode: "all" }), null);
  assert.deepEqual(readTeamBriefing(root).value, { version: 1, on: true, mode: "all" });
  assert.equal(teamBriefingOf(root), "all", "on/all is the mode a team reads");
  assert.equal(teamBriefingOn(root), true);
  assert.equal(briefingMode(root), "all");

  // A second save of the same file: the mode changes to one at a time, read back at once.
  assert.equal(writeTeamBriefing(root, { on: true, mode: "one" }), null);
  assert.equal(teamBriefingOf(root), "one");
  assert.equal(briefingMode(root), "one");

  // Off with a stored mode: a team reads off, while the screen's stored mode stays "one".
  assert.equal(writeTeamBriefing(root, { on: false, mode: "one" }), null);
  assert.equal(teamBriefingOf(root), "off", "off wins over the stored mode");
  assert.equal(teamBriefingOn(root), false);
  assert.equal(briefingMode(root), "one", "the stored mode is kept for when it is turned back on");
  assert.equal(readFileSync(file, "utf8"), briefingText({ on: false, mode: "one" }), "stored in the owner's own text");
});

test("a file edited by hand is what the team tools see next, with no cached value", () => {
  writeTeamBriefing(root, { on: false, mode: "all" });
  writeFileSync(file, JSON.stringify({ version: 1, on: true, mode: "one" }));
  assert.equal(teamBriefingOf(root), "one", "an edited file replaces the previous value");
  assert.equal(teamBriefingOn(root), true);
  writeFileSync(file, JSON.stringify({ version: 1, on: true }));
  assert.equal(teamBriefingOf(root), "all", "a file with no mode reads all at once");
});

test("the default agent dir is the one a chat process reads when it passes none", () => {
  process.env.PI_CODING_AGENT_DIR = root;
  writeTeamBriefing(root, { on: true, mode: "one" });
  assert.equal(teamBriefingOf(), "one", "a chat with no explicit dir reads its agent dir's file");
  assert.equal(teamBriefingOn(), true);
  writeTeamBriefing(root, { on: false, mode: "all" });
  assert.equal(teamBriefingOf(), "off");
});

test("a malformed file is off for the tools and is never overwritten", () => {
  writeFileSync(file, "{not json");
  const read = readTeamBriefing(root);
  assert.equal(read.state, "malformed");
  assert.equal(teamBriefingOf(root), "off");
  assert.equal(briefingMode(root), "all", "the default mode on an unusable file");
  const refused = writeTeamBriefing(root, { on: true, mode: "one" });
  assert.ok(refused && /can't be read/.test(refused.error), `says why: ${JSON.stringify(refused)}`);
  assert.equal(readFileSync(file, "utf8"), "{not json", "left exactly as the user wrote it");

  writeFileSync(file, JSON.stringify({ version: 1, on: "yes", mode: "one" }));
  assert.equal(readTeamBriefing(root).state, "malformed", "a wrong-typed switch is malformed");
  assert.equal(teamBriefingOf(root), "off");
});

test("no file: off, all at once, and a read creates nothing", () => {
  rmSync(file, { force: true });
  const read = readTeamBriefing(root);
  assert.equal(read.state, "absent");
  assert.deepEqual(read.value, { version: 1, on: false, mode: "all" });
  assert.equal(teamBriefingOf(root), "off");
});

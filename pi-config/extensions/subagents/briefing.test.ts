// Run: cd extensions/subagents && node tests/run.mjs (the extension's own runner). Writes only under a
// mkdtemp dir: the switch's file is never the user's.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
	BRIEFING_FILE_NAME,
	BRIEFING_MODES,
	briefingMode,
	briefingPath,
	briefingText,
	defaultTeamBriefing,
	parseTeamBriefing,
	readTeamBriefing,
	teamBriefingOf,
	teamBriefingOn,
	writeTeamBriefing,
} from "./briefing.ts";

const dir = (): string => mkdtempSync(path.join(os.tmpdir(), "sova-team-briefing-"));

test("briefing: a missing file is off, and every reader agrees", () => {
	const root = dir();
	const read = readTeamBriefing(root);
	assert.equal(read.state, "absent");
	assert.equal(read.file, path.join(root, BRIEFING_FILE_NAME));
	assert.deepEqual(read.value, { version: 1, on: false, mode: "all" }, "off and all-at-once, the defaults");
	assert.equal(teamBriefingOf(root), "off");
	assert.equal(teamBriefingOn(root), false);
	assert.equal(briefingMode(root), "all", "off is not a mode: a text that asks for one gets all-at-once");
	assert.equal(existsSync(briefingPath(root)), false, "a reader never writes");
});

test("briefing: on with each mode is what a team reads, and the file says the same words", () => {
	for (const mode of BRIEFING_MODES) {
		const root = dir();
		assert.equal(writeTeamBriefing(root, { on: true, mode }), null);
		assert.deepEqual(JSON.parse(readFileSync(briefingPath(root), "utf8")), { version: 1, on: true, mode }, "the file keeps the mode's own word");
		assert.equal(teamBriefingOf(root), mode);
		assert.equal(teamBriefingOn(root), true);
		assert.equal(briefingMode(root), mode);
	}
});

test("briefing: off keeps its mode for when it is turned back on", () => {
	const root = dir();
	assert.equal(writeTeamBriefing(root, { on: false, mode: "one" }), null);
	assert.equal(teamBriefingOf(root), "off");
	assert.equal(briefingMode(root), "one", "the stored mode, whatever on says: a later turn-on uses it");
	const read = readTeamBriefing(root);
	assert.equal(read.state, "ok");
	assert.deepEqual(read.value, { version: 1, on: false, mode: "one" }, "the screen still shows the mode a turn back on will use");
});

test("briefing: a missing mode reads as all-at-once, and only a known key is accepted", () => {
	assert.deepEqual(parseTeamBriefing({ version: 1, on: true }), { version: 1, on: true, mode: "all" });
	assert.deepEqual(parseTeamBriefing({ version: 1 }), defaultTeamBriefing());
	for (const bad of [{ version: 2 }, { version: 1, mode: "both" }, { version: 1, on: "yes" }, { version: 1, extra: 1 }, {}, null, []]) {
		assert.ok("error" in parseTeamBriefing(bad), `${JSON.stringify(bad)} is refused`);
	}
});

test("briefing: a malformed file reads as off and is never overwritten by a save", () => {
	const root = dir();
	writeFileSync(briefingPath(root), "{ nope");
	const read = readTeamBriefing(root);
	assert.equal(read.state, "malformed");
	assert.equal(teamBriefingOf(root), "off");
	const refused = writeTeamBriefing(root, { on: true, mode: "one" });
	assert.ok(refused && "error" in refused, "a save refuses");
	assert.match(refused.error, /can't be read/);
	assert.equal(readFileSync(briefingPath(root), "utf8"), "{ nope", "the file is left as the user wrote it");
});

test("briefing: a stored unknown key is malformed, not a silent off with a typo kept", () => {
	const root = dir();
	writeFileSync(briefingPath(root), JSON.stringify({ version: 1, on: true, mode: "all", mode2: "one" }));
	const read = readTeamBriefing(root);
	assert.equal(read.state, "malformed");
	assert.match(read.errors?.[0] ?? "", /unknown field "mode2"/);
	assert.equal(writeTeamBriefing(root, { on: true, mode: "all" })?.error !== undefined, true);
});

test("briefing: the canonical text is the shape the reader parses, line for line", () => {
	const root = dir();
	assert.equal(writeTeamBriefing(root, { on: true, mode: "one" }), null);
	assert.equal(readFileSync(briefingPath(root), "utf8"), briefingText({ on: true, mode: "one" }));
	assert.equal(briefingText({ on: true, mode: "one" }), '{\n  "version": 1,\n  "on": true,\n  "mode": "one"\n}\n');
});

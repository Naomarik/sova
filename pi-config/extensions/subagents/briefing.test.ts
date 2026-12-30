// Run: cd extensions/subagents && node tests/run.mjs (the extension's own runner). Writes only under a
// mkdtemp dir: neither file is ever the user's.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
	BRIEFING_FILE_NAME,
	BRIEFING_MODE_FILE_NAME,
	BRIEFING_MODES,
	briefingModeInForce,
	briefingModePath,
	briefingModeText,
	briefingPath,
	defaultTeamBriefingMode,
	parseTeamBriefingMode,
	teamBriefingMode,
	writeTeamBriefingMode,
} from "./briefing.ts";

const dir = (): string => mkdtempSync(path.join(os.tmpdir(), "sova-team-briefing-"));

test("briefing mode: a missing file is all at once, and every reader agrees", () => {
	const root = dir();
	const now = briefingModeInForce(root);
	assert.deepEqual(now, { "general.briefing-mode": { value: "all", why: "default", stored: undefined } });
	assert.equal(teamBriefingMode(root), "all");
	assert.equal(existsSync(briefingModePath(root)), false, "a reader never writes");
});

test("briefing mode: each mode is what a team reads, and the file says the same word", () => {
	for (const mode of BRIEFING_MODES) {
		const root = dir();
		assert.equal(writeTeamBriefingMode(root, mode), null);
		assert.deepEqual(JSON.parse(readFileSync(briefingModePath(root), "utf8")), { version: 1, mode }, "the file keeps the mode's own word");
		assert.equal(teamBriefingMode(root), mode);
		assert.deepEqual(briefingModeInForce(root), { "general.briefing-mode": { value: mode, why: "stored", stored: mode } });
	}
});

test("briefing mode: a missing or unknown stored mode reads as all at once, and a save naming another value is refused", () => {
	assert.deepEqual(parseTeamBriefingMode({ version: 1 }), { version: 1, mode: "all" });
	assert.deepEqual(parseTeamBriefingMode({ version: 1, mode: "one" }), { version: 1, mode: "one" });
	for (const bad of [{ version: 2 }, { version: 1, mode: "both" }, { version: 1, extra: 1 }, {}, null, []]) assert.ok("error" in parseTeamBriefingMode(bad), `${JSON.stringify(bad)} is refused`);
	const root = dir();
	writeFileSync(briefingModePath(root), JSON.stringify({ version: 1, mode: "both" }));
	assert.equal(teamBriefingMode(root), "all", "an unknown stored mode reads as all at once");
	const refused = writeTeamBriefingMode(root, "both");
	assert.ok(refused && "error" in refused, "a save naming another value is refused");
});

test("briefing mode: the old Experimental file carries over only on:true with mode:one, and is never written", () => {
	const cases: [unknown, "all" | "one"][] = [
		[{ version: 1, on: true, mode: "one" }, "one"],
		[{ version: 1, on: false, mode: "one" }, "all"],
		[{ version: 1, on: true, mode: "all" }, "all"],
		[{ version: 1, on: true }, "all"],
		[{ version: 2, on: true, mode: "one" }, "all"],
		["{ broken", "all"],
	];
	for (const [old, want] of cases) {
		const root = dir();
		const text = typeof old === "string" ? old : JSON.stringify(old);
		writeFileSync(path.join(root, BRIEFING_FILE_NAME), text);
		assert.equal(teamBriefingMode(root), want, text);
		const got = briefingModeInForce(root)["general.briefing-mode"];
		assert.equal(got.value, want);
		if (want === "one") assert.deepEqual([got.why, got.stored, got.from], ["inherited", undefined, BRIEFING_FILE_NAME]);
		else assert.deepEqual([got.why, got.stored], ["default", undefined]);
		assert.equal(readFileSync(path.join(root, BRIEFING_FILE_NAME), "utf8"), text, "the old file is left byte for byte");
	}
	// Once the normal setting has its own value, that value wins; the old file is still untouched.
	const root = dir();
	writeFileSync(briefingPath(root), JSON.stringify({ version: 1, on: true, mode: "one" }));
	assert.equal(writeTeamBriefingMode(root, "all"), null);
	assert.equal(teamBriefingMode(root), "all");
	assert.equal(readFileSync(briefingPath(root), "utf8"), JSON.stringify({ version: 1, on: true, mode: "one" }));
});

test("briefing mode: the canonical text is the shape the reader parses, line for line", () => {
	const root = dir();
	assert.equal(writeTeamBriefingMode(root, "one"), null);
	assert.equal(readFileSync(briefingModePath(root), "utf8"), briefingModeText("one"));
	assert.equal(briefingModeText("one"), '{\n  "version": 1,\n  "mode": "one"\n}\n');
	assert.equal(BRIEFING_MODE_FILE_NAME, "team-briefing-mode.json");
	assert.deepEqual(defaultTeamBriefingMode(), { version: 1, mode: "all" });
});

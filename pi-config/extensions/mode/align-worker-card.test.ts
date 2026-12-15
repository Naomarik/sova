// The Experimental switch's own file (§chat.alignment/worker-handoff): `<agent dir>/align-worker-card.json`, read by
// Sova's mode engine at every worker start and written by Settings → Experimental through server/web-settings.ts.
// A missing, unreadable or foreign-shaped file reads as off — today's text, byte for byte — and a file a person wrote
// is never overwritten.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
	ALIGN_WORKER_CARD_FILE_NAME,
	alignWorkerCardOn,
	alignWorkerCardPath,
	alignWorkerCardText,
	parseAlignWorkerCard,
	readAlignWorkerCard,
	writeAlignWorkerCard,
} from "./align-worker-card.ts";

const root = mkdtempSync(join(tmpdir(), "pi-align-worker-card-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const agentDir = () => {
	const dir = join(root, `agent-${++n}`);
	mkdirSync(dir, { recursive: true });
	return dir;
};

test("a missing file is off, and the engine says so without touching the disk", () => {
	const dir = agentDir();
	assert.equal(alignWorkerCardOn(dir), false, "no file: off");
	const read = readAlignWorkerCard(dir);
	assert.equal(read.state, "absent");
	assert.equal(read.file, join(dir, ALIGN_WORKER_CARD_FILE_NAME));
	assert.deepEqual(read.value, { version: 1, on: false });
});

test("parse: version 1 and a boolean, and nothing else; a file with no `on` is off", () => {
	assert.deepEqual(parseAlignWorkerCard({ version: 1, on: true }), { version: 1, on: true });
	assert.deepEqual(parseAlignWorkerCard({ version: 1, on: false }), { version: 1, on: false });
	assert.deepEqual(parseAlignWorkerCard({ version: 1 }), { version: 1, on: false }, "a file that says nothing about on");
	for (const [value, why] of [
		[{ version: 2, on: true }, /version 1/],
		[{ version: 1, on: "yes" }, /on to be a boolean/],
		[{ version: 1, on: true, mode: "all" }, /unknown field "mode"/],
		[{ on: true }, /version 1/],
		["on", /object/],
		[null, /object/],
		[[], /object/],
	] as const) {
		const parsed = parseAlignWorkerCard(value);
		assert.ok("error" in parsed, `${JSON.stringify(value)} is refused`);
		assert.match(parsed.error, why);
	}
});

test("reading: a written file reads on; garbage and a foreign shape read as off, and say why", () => {
	const dir = agentDir();
	assert.equal(writeAlignWorkerCard(dir, true), null);
	assert.equal(readFileSync(alignWorkerCardPath(dir), "utf8"), '{\n  "version": 1,\n  "on": true\n}\n', "the one shape the reader parses");
	assert.equal(alignWorkerCardOn(dir), true);
	assert.equal(writeAlignWorkerCard(dir, false), null, "off is written just as plainly");
	assert.equal(alignWorkerCardOn(dir), false);
	const broken = agentDir();
	writeFileSync(alignWorkerCardPath(broken), "{not json");
	assert.equal(alignWorkerCardOn(broken), false, "unreadable: off, never a crash");
	assert.equal(readAlignWorkerCard(broken).state, "malformed");
	const foreign = agentDir();
	writeFileSync(alignWorkerCardPath(foreign), JSON.stringify({ version: 1, on: true, mode: "all" }));
	assert.equal(alignWorkerCardOn(foreign), false, "a foreign shape: off, whole");
	assert.match(readAlignWorkerCard(foreign).errors?.[0] ?? "", /unknown field "mode"/);
});

test("writing: a file that is not this setting is the user's, and is refused rather than overwritten", () => {
	const dir = agentDir();
	writeFileSync(alignWorkerCardPath(dir), "{not json");
	const refusal = writeAlignWorkerCard(dir, true);
	assert.ok(refusal !== null);
	assert.match(refusal.error, /can't be read/);
	assert.equal(readFileSync(alignWorkerCardPath(dir), "utf8"), "{not json", "left exactly as it was");
	assert.equal(alignWorkerCardText(true), '{\n  "version": 1,\n  "on": true\n}\n');
});

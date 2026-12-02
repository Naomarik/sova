// Run: pnpm test server/slim-tools-flag.test.ts
// Settings → Experimental's Slim tools (pi-config/extensions/mode/slim-tools.ts): stored as
// `experimental.slimTools` (off | fold: the Experimental toggle, default off; the earlier experiment's bare and rules
// read off), read at every start of a hosted chat and handed to
// it as the extension flag `slim-tools`. `off` sets no flag at all, so an `off` chat starts with exactly the flags it had
// before; never handed to a loadout without extensions; never recorded per chat (the next start reads it again).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-slim-tools-flag-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const FILE = join(agentDir, "sova", "settings.json");

const { readWebSettings, slimToolsSaved, writeWebSettings } = await import("./web-settings");
const { extensionFlagsFor } = await import("./chat-manager");
const { extensionFlagValues } = await import("./harness/pi/open");
const { parseSlimTools, registerSlimToolsFlag, SLIM_TOOLS_FLAG, SLIM_TOOLS_VALUES, slimToolsOf } = await import("../pi-config/extensions/mode/slim-tools.ts");

const flagsNow = () => extensionFlagsFor(agentDir, false, false);

test("off (no file, or saved off) sends no flag: the flags are exactly as before", () => {
  rmSync(FILE, { force: true });
  assert.equal(slimToolsSaved(), "off");
  const none = flagsNow();
  assert.equal(none.has(SLIM_TOOLS_FLAG), false, "no settings file: no flag");
  writeWebSettings({ experimental: { slimTools: "fold" } });
  writeWebSettings({ experimental: { slimTools: "off" } });
  assert.equal(slimToolsSaved(), "off");
  assert.deepEqual([...flagsNow()], [...none], "saved off: the same flags, in the same order, as with no setting");
  assert.deepEqual([...extensionFlagValues({ outline: true, slimTools: "off" })], [...extensionFlagValues({ outline: true })], "OpenFlags off adds nothing");
});

test("on (fold) reaches a chat start as the slim-tools flag, read again at every start", () => {
  for (const value of ["fold"] as const) {
    const res = writeWebSettings({ experimental: { slimTools: value } });
    assert.ok(!("error" in res) && res.experimental.slimTools === value, `the write answers ${value}`);
    assert.equal(readWebSettings().experimental.slimTools, value);
    assert.equal(flagsNow().get(SLIM_TOOLS_FLAG), value, `${value}: the next start gets it`);
    assert.equal(extensionFlagsFor(agentDir, false, false, "legacy", { v: 1, review: false, visuals: false }).get(SLIM_TOOLS_FLAG), value, "a chat with a launch record gets the saved value too: it is never recorded");
    assert.deepEqual([...extensionFlagsFor(agentDir, false, true)], [], "a loadout with no extension gets no flag at all");
  }
  writeWebSettings({ experimental: { slimTools: "off" } });
  assert.equal(flagsNow().has(SLIM_TOOLS_FLAG), false, "back to off in one save: the next start has no flag");
});

test("the store: a bad value is refused unchanged; an unknown stored value reads off; other keys survive", () => {
  writeWebSettings({ experimental: { slimTools: "fold" } });
  for (const bad of ["Fold", "", "on", "bare", "rules", true, 1, null]) {
    const res = writeWebSettings({ experimental: { slimTools: bad } });
    assert.ok("error" in res, `refused: ${JSON.stringify(bad)}`);
  }
  assert.equal(slimToolsSaved(), "fold", "a refused write changes nothing");
  for (const old of ["bare", "rules"]) {
    writeFileSync(FILE, JSON.stringify({ version: 1, experimental: { slimTools: old } }));
    assert.equal(slimToolsSaved(), "off", `the earlier experiment's stored ${old} reads off`);
    assert.equal(flagsNow().has(SLIM_TOOLS_FLAG), false, `stored ${old}: the next start has no flag`);
  }
  writeFileSync(FILE, JSON.stringify({ version: 1, experimental: { slimTools: "turbo", other: 7 }, alignment: { review: true } }));
  assert.equal(slimToolsSaved(), "off", "a value this build doesn't know reads off");
  writeWebSettings({ alignment: { review: false } });
  const stored = JSON.parse(readFileSync(FILE, "utf8"));
  assert.equal(stored.experimental.slimTools, "turbo", "a write that doesn't name it leaves it as it was");
  assert.equal(stored.experimental.other, 7);
  writeWebSettings({ experimental: { slimTools: "fold" } });
  assert.equal(JSON.parse(readFileSync(FILE, "utf8")).experimental.other, 7, "an unknown experimental key survives a Slim tools write");
});

test("the shared helper: values, parse, and reading the flag the way an extension does", () => {
  assert.deepEqual([...SLIM_TOOLS_VALUES], ["off", "fold"]);
  for (const v of SLIM_TOOLS_VALUES) assert.equal(parseSlimTools(v), v);
  for (const v of [undefined, null, true, "", "FOLD", "turbo", "bare", "rules", 3]) assert.equal(parseSlimTools(v), "off");
  const declared = new Map<string, { type: string }>();
  const values = new Map<string, boolean | string>();
  const pi = {
    registerFlag: (name: string, options: { type: "string" }) => void declared.set(name, options),
    getFlag: (name: string) => (declared.has(name) ? values.get(name) : undefined),
  };
  assert.equal(slimToolsOf(pi), "off", "not declared: off");
  registerSlimToolsFlag(pi);
  assert.equal(declared.get(SLIM_TOOLS_FLAG)?.type, "string");
  assert.equal(slimToolsOf(pi), "off", "declared, no value (a factory, or the TUI): off");
  for (const [name, value] of extensionFlagValues({ slimTools: "fold" })) values.set(name, value);
  assert.equal(slimToolsOf(pi), "fold", "the value Sova passes reads back");
  values.set(SLIM_TOOLS_FLAG, "bare");
  assert.equal(slimToolsOf(pi), "off", "an earlier experiment's value reads off");
});

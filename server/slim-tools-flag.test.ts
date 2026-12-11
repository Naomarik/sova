// Run: pnpm test server/slim-tools-flag.test.ts
// Slim tools (pi-config/extensions/mode/slim-tools.ts) have no setting: every main chat Sova hosts gets the extension flag
// `slim-tools` = `fold` at every start (chat-manager.ts sessionFlags), whatever Settings once saved under
// `experimental.slimTools`; a worker's launch never carries it (it keeps the long forms), nor does a loadout without
// extensions. An older page that still saves `experimental.slimTools` gets a normal answer.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-slim-tools-flag-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const FILE = join(agentDir, "sova", "settings.json");
mkdirSync(join(agentDir, "sova"), { recursive: true });

const { writeWebSettings } = await import("./web-settings");
const { extensionFlagsFor } = await import("./chat-manager");
const { extensionFlagValues } = await import("./harness/pi/open");
const { parseSlimTools, registerSlimToolsFlag, SLIM_TOOLS_FLAG, SLIM_TOOLS_VALUES, slimToolsOf } = await import("../pi-config/extensions/mode/slim-tools.ts");

const flagsNow = () => extensionFlagsFor(agentDir, false, false);

test("a hosted main chat always starts with the slim-tools flag, whatever was saved", () => {
  rmSync(FILE, { force: true });
  assert.equal(flagsNow().get(SLIM_TOOLS_FLAG), "fold", "no settings file: fold");
  for (const saved of ["off", "fold", "bare", "turbo"]) {
    writeFileSync(FILE, JSON.stringify({ version: 1, experimental: { slimTools: saved } }));
    assert.equal(flagsNow().get(SLIM_TOOLS_FLAG), "fold", `a stored ${saved} is ignored`);
  }
  assert.equal(extensionFlagsFor(agentDir, false, false, "legacy", { v: 1, review: false, visuals: false }).get(SLIM_TOOLS_FLAG), "fold", "a chat with a launch record too");
  assert.deepEqual([...extensionFlagsFor(agentDir, false, true)], [], "a loadout with no extension gets no flag at all");
});

test("an older page saving experimental.slimTools gets a normal answer, and the next start is still slim", () => {
  for (const value of ["off", "fold", "bare", true]) {
    const res = writeWebSettings({ experimental: { slimTools: value } });
    assert.ok(!("error" in res), `accepted: ${JSON.stringify(value)}`);
    assert.equal(flagsNow().get(SLIM_TOOLS_FLAG), "fold");
  }
});

test("a worker's launch carries no slim-tools flag: only its own flags", async () => {
  // A worker's build hands pi only its spec's own flags (chat-manager workerBuild: `{ extra: w.flags }`), never sessionFlags.
  const { workerBuild } = await import("./chat-manager");
  const build = workerBuild({ kind: "worker", extensions: [], builtins: null, flags: { minor: "spec" } } as never, "/w.jsonl") as unknown as { flags: () => Parameters<typeof extensionFlagValues>[0] };
  assert.deepEqual([...extensionFlagValues(build.flags())], [["minor", "spec"]]);
  assert.equal(extensionFlagValues({}).has(SLIM_TOOLS_FLAG), false, "OpenFlags without slimTools adds nothing");
  assert.equal(extensionFlagValues({ slimTools: true }).get(SLIM_TOOLS_FLAG), "fold");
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
  assert.equal(slimToolsOf(pi), "off", "declared, no value (a worker, a factory, or the pi terminal): off");
  for (const [name, value] of extensionFlagValues({ slimTools: true })) values.set(name, value);
  assert.equal(slimToolsOf(pi), "fold", "the value Sova passes reads back");
});

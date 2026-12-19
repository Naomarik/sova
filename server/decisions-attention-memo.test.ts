// Run: pnpm test server/decisions-attention-memo.test.ts
// A Decisions save reaches the attention digest at once. The digest is memoised for about 3 s
// (server/overseer.ts attentionDigest), and saveDecisions (server/decide-routes.ts) drops that memo, so the read right
// after a save of the attention switch follows the switch: a stalled team, which shows only while the switch is on
// (§app.decisions/team-stall), is in the Overseer's digest at once after the switch goes on and gone at once after it
// goes off. Both reads are of the digest with no list of their own, the read sova_attention and the Needs you list make,
// and so through the memo. A memo that outlived the save would answer the first read's digest.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { DecisionSettings } from "../shared/protocol";

const { saveDecisions } = await import("./decide-routes");
const { readDecisionSettings, writeDecisionSettings } = await import("./decide-settings");
const { updateSignals } = await import("./signals-store");
const { attentionDigest } = await import("./overseer");

after(() => dropScratchAgentDir());

/** No fallback changes, so the save asks no source. */
const sources = {
  piModels: async () => [],
  policy: () => ({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }),
} as unknown as import("./delegate").DelegateSources;

/** An idle chat whose last reply waits on its team, its team quiet for 20 minutes (the stall scan's record). */
function aStalledTeam(): string {
  const dir = join(scratchAgentDir, "sessions", "--memo--");
  mkdirSync(dir, { recursive: true });
  const id = "memo-stall";
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  const ms = Date.now() - 60_000;
  const at = new Date(ms).toISOString();
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd: join(scratchAgentDir, "memo-cwd") },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: ms, content: [{ type: "text", text: "run the team" }] } },
    { type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", timestamp: ms, stopReason: "stop", content: [{ type: "text", text: "The team is still running; I'll report when it arrives." }] } },
  ];
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const now = Date.now();
  updateSignals((d) => void (d.stalls[id] = { since: now - 20 * 60_000, at: now, names: ["ag_01"] }));
  return path;
}

const save = async (attention: boolean) => {
  const s: DecisionSettings = structuredClone(readDecisionSettings());
  s.features.attention = attention;
  const r = await saveDecisions(s, sources);
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const stalled = async (path: string) => (await attentionDigest()).items.some((i) => i.kind === "team-stalled" && i.path === path);

test("a Decisions save drops the attention digest's memo: the next read follows the switch at once, both ways", async () => {
  writeDecisionSettings({ ...readDecisionSettings(), features: { ...readDecisionSettings().features, attention: true } });
  const path = aStalledTeam();
  assert.equal(await stalled(path), true, "with the switch on, the stalled team is in the digest");
  await save(false);
  assert.equal(await stalled(path), false, "read at once after the switch is saved off: no stalled team");
  await save(true);
  assert.equal(await stalled(path), true, "read at once after the switch is saved on again: the stalled team");
});

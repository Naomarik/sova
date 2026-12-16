import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchRoot } from "./test-scratch";
import { implementationDigest, isReviewCurrent, specReviewTool } from "./spec-review";
import { SPEC_HISTORY } from "./harness/state-kinds";
import type { SpecHistoryEvent } from "./spec-history";
import { stateView } from "./harness/state-view";
import { comparePromise } from "./spec-comparison";

const id = "§app/shell";
test("only the owning chat can finish the whole checkout explicitly; no result or selected promise may be supplied", async () => {
  const root = scratchRoot("review-explicit-");
  const calls: string[] = [];
  const ctx = { cwd: root, sessionId: "owner", state: () => stateView([]), branch: () => [], leafId: () => null };
  const tool = (enabled: boolean, owner: boolean) => specReviewTool({ append() { throw new Error("finish must not append a review"); } }, () => enabled,
    owner ? async folder => { calls.push(folder); return "Requested"; } : undefined);
  const run = (enabled: boolean, owner: boolean, params: { root?: string; id?: string }) => tool(enabled, owner).execute("finish", { outcome: "finish", ...params }, undefined, undefined, ctx);
  await assert.rejects(run(false, true, {}), /Spec mode/);
  await assert.rejects(run(true, false, {}), /owning chat/);
  await assert.rejects(run(true, true, { id }), /whole checkout/);
  await assert.rejects(run(true, true, { root: ".." }), /outside/);
  assert.equal(calls.length, 0);
  await run(true, true, {});
  assert.deepEqual(calls, [root]);
  rmSync(root, { recursive: true, force: true });
});
test("a finishing outcome pins the actor, promise and implementation actually compared, not the files at submission", async () => {
  const root = scratchRoot("review-");
  const claim = join(root, ".sova/spec/claims/app/shell.md");
  mkdirSync(join(root, ".sova/spec/claims/app"), { recursive: true });
  writeFileSync(join(root, ".sova/spec/manifest.json"), JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, claims: { [id]: { kind: "surface", code: ["app"] } } }));
  const wording = `# ${id} — Shell\n\nOriginal.\n`;
  writeFileSync(claim, wording);
  const app = join(root, "app");
  writeFileSync(app, "abc");
  const events: SpecHistoryEvent[] = [];
  let enabled = true;
  const tool = specReviewTool({ append(kind, data) {
    assert.equal(kind, SPEC_HISTORY);
    const parsed = SPEC_HISTORY.parse(data);
    assert.ok(parsed);
    events.push(parsed);
    return "";
  } }, () => enabled);
  const call = async (outcome: Parameters<typeof tool.execute>[1]["outcome"], version?: string, sessionId = "one") => {
    const result = await tool.execute("call", { id, outcome, version, files: ["extra"], reason: "Finding" }, undefined, undefined,
      { cwd: root, sessionId, state: () => stateView([]), branch: () => [], leafId: () => null });
    return (result.content[0] as { text: string }).text.match(/version ([\w-]+)/)?.[1];
  };
  const version = await call("begin");
  assert.ok(version);
  assert.equal(events.length, 0);
  await assert.rejects(call("unchanged", version, "other"), /version/);
  for (const [file, body] of [[claim, wording + "Edited."], [app, "xyz"], [join(root, "extra"), "created"]] as const) {
    const prior = await call("begin");
    writeFileSync(file, body);
    await assert.rejects(call("unchanged", prior), /version/);
  }
  assert.equal(events.length, 0);
  for (const outcome of ["stale", "disagreement", "unchanged", "updated"] as const) {
    const token = await call("begin");
    await call(outcome, token);
    await assert.rejects(call(outcome, token), /version/);
    const saved = events.at(-1);
    assert.ok(saved?.kind === "review");
    assert.equal(saved.outcome, outcome);
    assert.equal(await isReviewCurrent(saved, saved.revision), true);
  }
  const review = events.at(-1);
  assert.ok(review?.kind === "review");
  writeFileSync(join(root, "unrelated"), "x");
  assert.equal(await isReviewCurrent(review, review.revision), true);
  writeFileSync(claim, wording);
  assert.equal(await isReviewCurrent(review, (await comparePromise(root, undefined, id))!.revision), false);
  writeFileSync(app, "abc");
  assert.equal(await isReviewCurrent(review, review.revision), false);
  enabled = false;
  await assert.rejects(call("begin"), /Spec mode/);
  rmSync(root, { recursive: true, force: true });
});

test("no review of paths outside the tree, including symlinked parents and absent descendants", async () => {
  const root = scratchRoot("review-links-");
  symlinkSync("..", join(root, "link"));
  for (const path of ["/x", "../x", "x/../x", "link", "link/missing", "x\\..\\x"]) {
    await assert.rejects(implementationDigest(root, [path]), /project-relative/);
  }
  rmSync(root, { recursive: true, force: true });
});

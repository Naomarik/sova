import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchRoot } from "./test-scratch";
import { implementationDigest, implementationStanding, specReviewTool } from "./spec-review";
import { SPEC_HISTORY } from "./harness/state-kinds";
import type { SpecHistoryEvent } from "./spec-history";
import { stateView } from "./harness/state-view";
import { comparePromise, wordsOnly } from "./spec-comparison";

const id = "§app/shell";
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
    assert.equal(saved.words, wordsOnly(id, (await comparePromise(root, undefined, id))!.after), "which words it was of");
    assert.equal(await implementationStanding(saved), "current");
  }
  const review = events.at(-1);
  assert.ok(review?.kind === "review");
  writeFileSync(join(root, "unrelated"), "x");
  assert.equal(await implementationStanding(review), "current");
  writeFileSync(claim, wording);
  assert.notEqual((await comparePromise(root, undefined, id))!.revision, review.revision);
  writeFileSync(app, "abc");
  assert.equal(await implementationStanding(review), "code");
  rmSync(app);
  assert.equal(await implementationStanding(review), "code", "a deleted file is a change");
  symlinkSync("elsewhere", app);
  assert.equal(await implementationStanding(review), "unreadable", "a file nobody may read is not a change");
  enabled = false;
  await assert.rejects(call("begin"), /Spec mode/);
  rmSync(root, { recursive: true, force: true });
});

test("a review in a draft keeps the fingerprint of the words there, not of those it began from", async () => {
  const root = scratchRoot("review-draft-"), dir = join(root, ".sova/spec/drafts/cart");
  const manifest = JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, claims: { [id]: { kind: "surface", code: ["app"] } } });
  const files = { base: `# ${id} — Shell\n\nOriginal.\n`, spec: `# ${id} — Shell\n\nRewritten.\n` };
  for (const [at, words] of Object.entries(files)) {
    mkdirSync(join(dir, at, "claims/app"), { recursive: true });
    writeFileSync(join(dir, at, "manifest.json"), manifest);
    writeFileSync(join(dir, at, "claims/app/shell.md"), words);
  }
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  writeFileSync(join(dir, "draft.json"), JSON.stringify({ base: { files: { "manifest.json": sha(manifest), "claims/app/shell.md": sha(files.base) } } }));
  writeFileSync(join(root, "app"), "abc");
  const events: SpecHistoryEvent[] = [];
  const tool = specReviewTool({ append(_kind, data) { events.push(data as SpecHistoryEvent); return ""; } }, () => true);
  const call = async (outcome: "begin" | "updated", version?: string) => ((await tool.execute("call", { id, draft: "cart", outcome, version, reason: "Finding" }, undefined, undefined,
    { cwd: root, sessionId: "one", state: () => stateView([]), branch: () => [], leafId: () => null })).content[0] as { text: string }).text.match(/version ([\w-]+)/)?.[1];
  await call("updated", await call("begin"));
  const [saved] = events, promise = (await comparePromise(root, "cart", id))!;
  assert.ok(saved?.kind === "review");
  assert.notEqual(promise.before, promise.after);
  assert.equal(saved.words, wordsOnly(id, promise.after));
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

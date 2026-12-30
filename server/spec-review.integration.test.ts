import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { readBranch } from "./harness/pi/reader";
import { stateView } from "./harness/state-view";
import { readSpecHistory } from "./spec-history";

const { beginCase, cm, workspace } = await import("./modes/tests/harness.fixture");
const { workerCase } = await import("./modes/tests/cases.fixture");
after(() => cm.disposeAllChats());

test("a real Spec writer's intent and explicit outcome survive draft cleanup on the worker branch", async () => {
  beginCase();
  const id = "§app/shell";
  const draft = "writer";
  const path = `.sova/spec/drafts/${draft}`;
  const file = "claims/app/shell.md";
  const manifest = JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { [id]: { kind: "surface", code: ["src/app"] } } });
  const text = `# ${id} — Shell\n\nOriginal.\n`;
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const w = workspace("writer", { git: true, files: {
    "src/app": "works", ".sova/spec/manifest.json": manifest, [`.sova/spec/${file}`]: text,
    [`${path}/draft.json`]: JSON.stringify({ base: { files: { "manifest.json": hash(manifest), [file]: hash(text) } } }),
    [`${path}/base/manifest.json`]: manifest, [`${path}/base/${file}`]: text,
    [`${path}/spec/manifest.json`]: manifest, [`${path}/spec/${file}`]: text,
  } });
  let saved = "";
  await workerCase(w, { minorModes: ["spec"] }, {}, async r => {
    saved = r.path;
    const read = async () => readSpecHistory(stateView(await readBranch(saved)));
    const args = { id, draft };
    const call = (params: Record<string, string>) => ({ toolCall: { name: "spec_review", arguments: { ...args, ...params } } });
    await r.prompt("write", { toolCall: { name: "write", arguments: { path: `${path}/spec/${file}`, content: text + "Approved.\n" } } },
      call({ outcome: "intent", reason: "Agreed change" }), call({ outcome: "begin" }), { text: "comparing" });
    const version = JSON.stringify(r.model.calls.at(-1)?.context).match(/then report with version ([\w-]+)/)?.[1];
    assert.ok(version, JSON.stringify((r.model.calls.at(-1)?.context as {messages: unknown[]}).messages.at(-1)).slice(0, 500));
    assert.deepEqual((await read()).map(e => e.kind), ["change", "intent"]);
    await r.prompt("record", call({ outcome: "updated", reason: "Matched", version }), { text: "done" });
  });
  assert.ok(saved);
  const { readSessionSpec } = await import("./session-spec");
  const status = async () => {
    const view = await readSessionSpec(saved);
    assert.ok(view.read === "ok");
    const found = view.groups.flatMap(g => g.rows).find(row => row.id === id)?.drafts[0];
    assert.ok(found, JSON.stringify(view.gaps));
    return found;
  };
  assert.equal((await status()).check, 'current');
  const baseline = join(w.cwd, path, 'base/manifest.json');
  for (const damage of ['missing', 'corrupt']) {
    if (damage === 'missing') rmSync(baseline);
    else writeFileSync(baseline, '{');
    const reopened = await status();
    assert.equal(reopened.status, 'unavailable');
    assert.equal(reopened.check, 'unknown', `${damage} draft baseline`);
    assert.equal(reopened.outcome, undefined);
    const summary = await readSessionSpec(saved);
    assert.ok(summary.read === 'ok');
    const detail = await readSessionSpec(saved, undefined, summary.groups[0]!.rows[0]!.key);
    assert.ok(detail.read === 'ok');
    assert.equal(detail.events.find(e => e.kind === 'review')?.outcome, 'updated');
  }
  writeFileSync(baseline, manifest);
  assert.equal((await status()).check, 'current');
  writeFileSync(join(w.cwd, "src/app"), "changed");
  assert.equal((await status()).check, 'code');
  rmSync(join(w.cwd, path), { recursive: true });
  assert.equal((await status()).status, 'unavailable');
  const history = readSpecHistory(stateView(await readBranch(saved)));
  assert.deepEqual(history.map(e => e.kind), ["change", "intent", "review"]);
  assert.ok(history[2]?.kind === "review" && history[2].outcome === "updated");
  assert.equal(new Set(history.map(e => e.revision)).size, 1);
});

test("what the chat is told next: a stale promise needs a decision before it is rewritten, a disagreement too unless the user was shown it", async () => {
  const { specReviewTool } = await import("./spec-review");
  const id = "§app/shell";
  const w = workspace("review-answers", { git: true, files: {
    "src/app": "works", ".sova/spec/claims/app/shell.md": `# ${id} — Shell\n\nOriginal.\n`,
    ".sova/spec/manifest.json": JSON.stringify({ formatVersion: 1, grammar: { claimsRoot: "claims/", directoryKinds: ["section"] }, boundary: { include: ["src"], exclude: [] }, claims: { [id]: { kind: "surface", code: ["src/app"] } } }),
  } });
  const tool = specReviewTool({ append: () => undefined } as never, () => true);
  const say = async (params: object) => ((await tool.execute("c", { id, ...params } as never, undefined, undefined, { cwd: w.cwd, sessionId: "s" } as never)).content[0] as { text: string }).text;
  const answers: Record<string, string> = {};
  for (const outcome of ["unchanged", "stale", "disagreement"]) {
    const version = (await say({ outcome: "begin" })).match(/version ([\w-]+)\.$/)![1];
    answers[outcome] = await say({ outcome, reason: "Compared", version });
  }
  assert.deepEqual(answers, {
    unchanged: "Saved.",
    stale: "Saved. Ask for a decision before rewriting.",
    disagreement: "Saved. Ask for a decision before rewriting, unless you have shown the user this difference.",
  });
});

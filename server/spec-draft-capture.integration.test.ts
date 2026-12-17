import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { readBranch } from "./harness/pi/reader";
import { stateView } from "./harness/state-view";
import { readSpecHistory } from "./spec-history";
import { writerKey, type Accounting } from "../pi-config/extensions/spec/core/accounting.mjs";
import { lookupWriters, recordWriter } from "./spec-writer-provenance";

const { beginCase, cm, workspace } = await import("./modes/tests/harness.fixture");
const { workerCase } = await import("./modes/tests/cases.fixture");
after(() => cm.disposeAllChats());

test("a real worker's edit and attested shell change survive cleanup, scoped to the changed declaration", async () => {
  beginCase();
  const id = "§a.b/item", draft = "test";
  const dir = `.sova/spec/drafts/${draft}`;
  const md = "claims/a/b.md", path = `${dir}/spec/${md}`;
  const body = `# §a/b — Other\n\nUnrelated.\n\n## ${id} — Item\n\nOld words.\n`;
  const manifest = JSON.stringify({ formatVersion: 1, claims: { "§a/b": { kind: "surface" }, [id]: { kind: "behavior", code: ["app.ts"] } } });
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const w = workspace("capture", { git: true, files: {
    "app.ts": "works", ".sova/spec/manifest.json": manifest, [`.sova/spec/${md}`]: body,
    [`${dir}/draft.json`]: JSON.stringify({ base: { files: { "manifest.json": hash(manifest), [md]: hash(body) } } }),
    [`${dir}/base/manifest.json`]: manifest, [`${dir}/base/${md}`]: body,
    [`${dir}/spec/manifest.json`]: manifest, [path]: body,
  } });
  await workerCase(w, { minorModes: ["spec"] }, {}, async r => {
    const events = async () => readSpecHistory(stateView(await readBranch(r.path)));
    await r.prompt("edit", { toolCall: { name: "edit", arguments: { path, edits: [{ oldText: "Old words.", newText: "New words." }] } } }, { text: "edited" });
    assert.equal(readFileSync(join(w.cwd, path), "utf8"), body.replace("Old", "New"));
    assert.deepEqual((await events()).map(e => e.id), [id]);
    const event = (await events())[0]!;
    assert.ok(event.kind === "change" && event.after);
    const record = { kind: "behavior", code: ["app.ts"] };
    const before = { text: event.before!, record };
    const after = { text: event.after, record };
    const scope: Accounting = {
      ids: [{ id, key: event.revision, comparisonKey: event.revision, changed: true, before, target: before, after,
        reasons: ["promise changed"], files: ["app.ts"] }],
      blockers: [], drafts: [{ name: draft, pin: event.pin!, ids: [id], reason: "pending", selected: true,
        keys: { [id]: writerKey(id, after) }, blockers: {} }],
    };
    const history = await readBranch(r.path);
    recordWriter(w.cwd, "worker", history, "not a call");
    assert.equal((await lookupWriters(w.cwd, scope)).size, 0);
    recordWriter(w.cwd, "worker", history, event.callId);
    assert.equal((await lookupWriters(w.cwd, scope)).get(id)?.actor, "worker");
    scope.ids[0]!.after!.text += "later";
    assert.equal((await lookupWriters(w.cwd, scope)).size, 0);
    await r.prompt("shell", { toolCall: { name: "bash", arguments: { command: `printf '\\nApproved.\\n' >> ${path}` } } }, { text: "changed" });
    assert.match(readFileSync(join(w.cwd, path), "utf8"), /Approved/);
    assert.equal((await events()).length, 1, "a successful shell result alone isn't authorship");
    await r.prompt("state why", { toolCall: { name: "spec_review", arguments: { draft, id, outcome: "intent", authored: true, reason: "Approved wording" } } }, { text: "done" });
    rmSync(join(w.cwd, dir), { recursive: true });
    const saved = await events();
    assert.deepEqual(saved.map(e => [e.id, e.kind]), [[id, "change"], [id, "change"], [id, "intent"]]);
    const [first, second, intent] = saved;
    assert.ok(first?.kind === "change" && second?.kind === "change");
    assert.equal(first.change, "rewritten");
    assert.match(first.before!, /Old words/);
    assert.match(first.after!, /New words/);
    assert.doesNotMatch(first.after!, /Unrelated|Approved/);
    assert.match(second.after!, /Approved/);
    assert.notEqual(second.revision, first.revision);
    assert.equal(intent?.revision, second.revision);
  });
});

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { previewDocs } from "./docs-preview";
import { draftsHash } from "./spec-drafts-state";
import { Fixture, git, until } from "./merge-queue/testing/repo";
import type { DocsPreview } from "./ready-to-land";

/**
 * Sova's try of a head's drafts (§chat.worktrees/ready-to-land) tries only the branch's own drafts (al_1 q1): an old
 * draft the target carries, inherited by the branch or even edited by it, is never the branch's to land, so it never
 * holds the branch nor reads in what would land. Real git, the real spec tool.
 */

const fixtures: Fixture[] = [];
after(() => {
  for (const fx of fixtures) fx.dispose();
});

/** A project whose main branch carries an old committed draft `legacy` that doesn't fit (edited after its note). */
async function withOldDraft(): Promise<Fixture> {
  const fx = new Fixture({ remote: false });
  fixtures.push(fx);
  await fx.withSpec();
  fx.draft(fx.project, "legacy");
  fx.editDraft(fx.project, "legacy", "Changed after its note: this draft doesn't fit.");
  git(fx.project, ["add", "-f", "--", ".sova/spec/drafts/legacy"]);
  git(fx.project, ["commit", "-q", "-m", "an old draft on the main branch"]);
  return fx;
}

async function preview(dir: string, head: string): Promise<DocsPreview> {
  const hash = draftsHash(dir)?.hash ?? "";
  return until("the preview", () => {
    const p = previewDocs(dir, head, hash, () => {});
    return p === "pending" ? null : p;
  });
}

test("a try made while the branch's own spec was half written answers for drafts that fit; asked again, they are tried anew and that answer stands", async () => {
  const fx = new Fixture({ remote: false });
  fixtures.push(fx);
  await fx.withSpec();
  const b = fx.branch("half", { "src/app.txt": "changed\n" }), manifest = join(b.checkout, ".sova/spec/manifest.json"), whole = readFileSync(manifest);
  fx.draft(b.checkout, "mine");
  writeFileSync(manifest, "{");
  const during = await preview(b.checkout, b.commit);
  assert.equal(during.problems.length, 1, JSON.stringify(during.problems));
  writeFileSync(manifest, whole);
  assert.deepEqual(await preview(b.checkout, b.commit), during, "the same drafts: the answer it has");
  const hash = draftsHash(b.checkout)?.hash ?? "";
  await new Promise<void>((done) => {
    assert.equal(previewDocs(b.checkout, b.commit, hash, done, true), "pending");
    assert.deepEqual(previewDocs(b.checkout, b.commit, hash, () => {}), during, "until it answers");
  });
  assert.deepEqual((await preview(b.checkout, b.commit)).problems, []);
});

describe("Sova's try of the drafts: the branch's own only", () => {
  test("a branch that inherited a draft that doesn't fit, and adds its own that does: only its own is tried, and nothing holds it", async () => {
    const fx = await withOldDraft();
    const b = fx.branch("doc", { "src/app.txt": "changed\n" });
    fx.draft(b.checkout, "doc");
    const p = await preview(b.checkout, b.commit);
    assert.deepEqual(p.problems, []);
    assert.deepEqual(p.drafts, ["doc"]);
    assert.deepEqual(p.added, ["§b/doc"]);
  });

  test("a branch that edits the inherited draft: still never its own, so never tried", async () => {
    const fx = await withOldDraft();
    const b = fx.branch("edit", { "src/app.txt": "changed\n" });
    writeFileSync(join(b.checkout, ".sova/spec/drafts/legacy/spec/claims/b/legacy.md"), "# §b/legacy\n\nThe branch's word.\n");
    git(b.checkout, ["add", "-f", "--", ".sova/spec/drafts/legacy"]);
    git(b.checkout, ["commit", "-q", "-m", "edit the old draft"]);
    const p = await preview(b.checkout, git(b.checkout, ["rev-parse", "HEAD"]));
    assert.deepEqual(p, { drafts: [], added: [], changed: [], problems: [] });
  });

  test("the same old draft in a branch of its own making is tried, and its problem is said", async () => {
    const fx = new Fixture({ remote: false });
    fixtures.push(fx);
    await fx.withSpec();
    const b = fx.branch("misfit", { "src/app.txt": "changed\n" });
    fx.draft(b.checkout, "mine");
    fx.editDraft(b.checkout, "mine", "Changed after its note.");
    const p = await preview(b.checkout, b.commit);
    assert.ok(p.problems.some((x) => x.includes("§b/mine")), JSON.stringify(p.problems));
  });
});

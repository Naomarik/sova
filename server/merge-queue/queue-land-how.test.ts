import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { parseDefinition } from "../../shared/project-contract";
import type { QueueDeps } from "./queue";
import { projectKey } from "./store";
import { readOverride } from "./strategy";
import { makeKit, sh, tryGit } from "./testing/queue-kit";

// §app.merge-queue/strategies: How it lands can't be saved as a request strategy the project's origin can't serve.
// Once in effect, every settings save would go as that request and be refused, the save back included.

/** The definition as the target has it. */
const realDefinition = {
  definitionAt: async (root: string, ref: string) => {
    const r = tryGit(root, "show", `${ref}:.sova/project.json`);
    if (r.code !== 0) return { def: null, error: "no .sova/project.json" };
    return { def: parseDefinition(r.out), error: null };
  },
};
const FILE = `${JSON.stringify({ version: 1, merge: { checks: "none" } }, null, 2)}\n`;

function kit(deps: Partial<QueueDeps> = {}) {
  const k = makeKit({ deps: { ...realDefinition, ...deps } });
  k.repo.commitOn(k.repo.root, { ".sova/project.json": FILE }, "definition");
  sh(k.repo.root, "push", "-q", "origin", "master");
  return k;
}
const overrideOf = (k: ReturnType<typeof kit>) => readOverride(join(k.repo.state, "merge-queue", projectKey(k.repo.root)))?.how ?? null;
const ON_GITHUB = { hostRepo: async () => ({ kind: "github", host: "github.com", path: "o/r", web: "https://github.com/o/r" }) } as unknown as Partial<QueueDeps>;

describe("How it lands, saved", () => {
  test("a request strategy on an origin that isn't on that host is refused in either place, and nothing changes", async () => {
    // The kit's origin is a folder on this computer: on no host.
    const k = kit();
    try {
      const q = await k.q();
      const head = k.repo.head();
      await assert.rejects(q.setLandHow("github-pr", "project"), { message: "How it lands wasn't saved: origin isn't on GitHub, so Sova can't open a pull request there. Keep Merge locally or Push branch only, or point origin at GitHub first." });
      await assert.rejects(q.saveSettings({ land: "gitlab-mr" }), { message: /^How it lands wasn't saved: origin isn't on GitLab, so Sova can't open a merge request there\./ });
      await assert.rejects(q.setLandHow("gitlab-mr", "computer"), { message: /^How it lands wasn't saved: origin isn't on GitLab/ });
      assert.equal(k.repo.head(), head, "no commit on the target");
      assert.equal(overrideOf(k), null, "nothing kept on this computer");
      // The ways that need no host still save.
      assert.equal((await q.setLandHow("push-branch", "computer")).state, "saved");
      assert.equal(overrideOf(k), "push-branch");
    } finally {
      await k.done();
    }
  });

  test("on GitHub: a merge request is refused with the way that fits, and a pull request is kept", async () => {
    const k = kit(ON_GITHUB);
    try {
      const q = await k.q();
      await assert.rejects(q.setLandHow("gitlab-mr", "computer"), { message: "How it lands wasn't saved: origin is on GitHub, not GitLab, so Sova can't open a merge request there. Pick Pull request on GitHub instead." });
      assert.equal(overrideOf(k), null);
      assert.equal((await q.setLandHow("github-pr", "computer")).state, "saved");
      assert.equal(overrideOf(k), "github-pr");
    } finally {
      await k.done();
    }
  });
});

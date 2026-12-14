// Run: pnpm exec tsx --test server/archive-org-guard.test.ts. Archiving an empty husk deletes the
// file, except in an attached organization's workspace sessions/: a fresh baton waiting on its
// first link is a husk by shape, and baton.json names its file, so it is archived, never deleted.
// A throwaway PI_CODING_AGENT_DIR and workspace in the OS temp dir, deleted after; no model is called.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-archive-org-guard-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
const ordinaryDir = join(root, "agent", "sessions", "--tmp-archive-org-guard--");
mkdirSync(ordinaryDir, { recursive: true });

const orgs = await import("./orgs");
const baton = await import("./baton");
const { archiveSession, idOf } = await import("./sessions-index");
// Archive compresses at the click (archive-compress/at-archive.test.ts); this file is about an archived chat that stays a plain file, so compressing is off (a test-only seam).
(await import("./archive-compress/auto")).compressAtArchiveForTests(false);
const { isArchived } = await import("./archived-sessions");
const { addWebSession } = await import("./web-sessions");
const { settled } = await import("./workspace-git");

after(async () => {
  for (const o of orgs.orgsInfo().orgs) await settled(o.dir);
  rmSync(root, { recursive: true, force: true });
});

const org = await orgs.createOrg({ name: "Guarded", dir: join(root, "ws") });
mkdirSync(join(root, "proj"));
const project = await orgs.addProject(org.id, { name: "Portal", root: join(root, "proj") });
const tony = await orgs.addPerson(org.id, { name: "Tony Reyes", role: "IT" });

test("archiving an org's empty baton keeps its file; an ordinary empty husk is still deleted", async () => {
  const fresh = await baton.createBaton({ orgId: org.id, projectId: project.id, to: tony.id, publicTitle: "Fresh", goal: "g" }, { mintLink: false });
  const r = await archiveSession(fresh.path, true);
  assert.ok(r.ok, r.ok ? "" : r.error);
  assert.equal(r.ok && "deleted" in r.summary, false, "an org husk is archived, not reported deleted");
  assert.ok(existsSync(fresh.path), "the baton's file survived archiving");
  assert.equal(isArchived(fresh.sessionId), true, "archived normally, by mark");
  assert.ok(baton.batonById(fresh.sessionId), "baton.json still lists it");

  const id = "01234567-89ab-7cde-8f01-00000000000d";
  const husk = join(ordinaryDir, `2026-09-01T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(husk, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-09-01T00:00:00.000Z", cwd: "/tmp" })}\n`);
  addWebSession(id);
  const h = await archiveSession(husk, true);
  assert.ok(h.ok, h.ok ? "" : h.error);
  assert.equal(h.ok && h.summary.deleted, true, "the answer says the husk was deleted, so the toast can say so");
  assert.equal(existsSync(husk), false, "an ordinary husk is deleted on archive, as before");
  assert.equal(isArchived(idOf(husk)), false);

  const sid = "01234567-89ab-7cde-8f01-00000000000e";
  const said = join(ordinaryDir, `2026-09-01T00-00-01-000Z_${sid}.jsonl`);
  const user = { type: "message", id: "u1", parentId: null, timestamp: "2026-09-01T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "hello" }], timestamp: 1 } };
  writeFileSync(said, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-09-01T00:00:01.000Z", cwd: "/tmp" })}\n${JSON.stringify(user)}\n`);
  addWebSession(sid);
  const s = await archiveSession(said, true);
  assert.ok(s.ok, s.ok ? "" : s.error);
  assert.equal(s.ok && "deleted" in s.summary, false, "a session with a message is archived, not deleted");
  assert.ok(existsSync(said));
  assert.equal(isArchived(sid), true);
});

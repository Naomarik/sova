import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Hono } from "hono";
import { servedRoot } from "../../pi-config/extensions/worktrees/served.ts";
import { definitionAt } from "../project-services/deploy-recipe";
import type { Caller } from "../project-services/engine";
import { checksOf } from "./checks";
import { merger, recordedRoots } from "./routes";
import { QUEUE_OFF, type QueueStanding, ServedRule, servedKey, startServedWriter } from "./served";
import { settingsQueueOf, noQueueOf } from "./settings-routes";
import { projectKey, QueueStore } from "./store";
import { QueueSwitch, SWITCH_FILE } from "./switch";
import { type InLine, registerMergeSwitchRoutes, type SwitchRouteDeps } from "./switch-routes";
import { makeKit, makeRepo, type Repo, sh, until } from "./testing/queue-kit";

const op: Caller = { kind: "operator" };

function declare(repo: Repo, text: string): void {
  mkdirSync(join(repo.root, ".sova"), { recursive: true });
  writeFileSync(join(repo.root, ".sova", "project.json"), text);
  sh(repo.root, "add", ".sova/project.json");
  sh(repo.root, "commit", "-q", "-m", "declare");
}

describe("the switch, kept on this computer", () => {
  test("on with no file; off writes <base>/<project key>/switch.json, read back by a new reader; on removes it; no queue record is made", () => {
    const base = mkdtempSync(join(tmpdir(), "mq-switch-"));
    const root = mkdtempSync(join(tmpdir(), "mq-switch-root-"));
    const s = new QueueSwitch(base, () => Date.UTC(2026, 10, 29));
    assert.equal(s.isOn(root), true);
    assert.equal(s.set(root, true), false, "already on");
    assert.equal(s.set(root, false), true);
    const file = join(base, projectKey(servedKey(root)), SWITCH_FILE);
    assert.ok(existsSync(file));
    assert.equal(new QueueSwitch(base).isOn(`${root}/`), false, "a restart reads it back; a trailing slash is the same root");
    assert.equal(new QueueSwitch(base).offSince(root), "2026-11-29T00:00:00.000Z");
    assert.deepEqual(recordedRoots(base), [], "a switch file is no queue record");
    assert.equal(s.set(root, true), true);
    assert.equal(existsSync(file), false);
    assert.equal(new QueueSwitch(base).isOn(root), true);
    writeFileSync(file, "{ not json");
    assert.equal(new QueueSwitch(base).isOn(root), true, "a file that doesn't parse reads on");
  });

  test("an edit outside the QueueSwitch (a hand edit, another server on the same state root) is seen at the next read, not after a restart", () => {
    const base = mkdtempSync(join(tmpdir(), "mq-switch-"));
    const root = mkdtempSync(join(tmpdir(), "mq-switch-root-"));
    const s = new QueueSwitch(base);
    assert.equal(s.set(root, false), true);
    const file = join(base, projectKey(servedKey(root)), SWITCH_FILE);
    assert.equal(s.isOn(root), false);
    writeFileSync(file, JSON.stringify({ v: 1, on: true, at: "2026-11-29T00:00:00.000Z" }));
    assert.equal(s.isOn(root), true, "a hand edit of the file is read at the next call of the same QueueSwitch");
    writeFileSync(file, JSON.stringify({ v: 1, on: false, at: "2026-11-29T00:00:00.000Z" }));
    assert.equal(s.isOn(root), false);
    const other = new QueueSwitch(base);
    other.set(root, true);
    assert.equal(s.isOn(root), true, "another QueueSwitch on the same state root is seen at the next call");
  });
});

describe("the served rule's four standings: listed × set up × switched on", () => {
  test("served only when listed, set up AND on; off whatever the setup, never 'not set up'; off leaves merge-served.json", async () => {
    const set = makeRepo({ prefix: "mq-sw-" });
    const bare = makeRepo({ prefix: "mq-sw-" });
    try {
      declare(set, JSON.stringify({ version: 1, merge: { checks: "none" } }));
      const off = new Set<string>();
      let listed = [set.root, bare.root];
      const rule = new ServedRule({ listed: () => listed.map((root) => ({ root })), definitionAt: (r, ref) => definitionAt(r, ref), checksOf, ttlMs: 0, switchedOn: (r) => !off.has(r) });
      const cases: { root: string; isListed: boolean; isOn: boolean; standing: QueueStanding; served: boolean }[] = [];
      for (const isListed of [true, false])
        for (const isOn of [true, false])
          for (const r of [set, bare]) {
            listed = isListed ? [set.root, bare.root] : [];
            if (isOn) off.delete(servedKey(r.root));
            else off.add(servedKey(r.root));
            const standing: QueueStanding = !isListed ? "unlisted" : !isOn ? "off" : r === set ? "on" : "unset";
            cases.push({ root: r.root, isListed, isOn, standing, served: standing === "on" });
            assert.equal(await rule.standing(r.root), standing, `${r === set ? "set up" : "not set up"} listed=${isListed} on=${isOn}`);
            assert.equal(await rule.served(r.root), standing === "on");
            assert.equal(rule.isOff(r.root), standing === "off");
          }
      assert.equal(cases.filter((c) => c.served).length, 1, "one case of eight is served");
      const archived = new ServedRule({ listed: () => [{ root: set.root, archived: { at: "2026-11-01T00:00:00Z" } }], definitionAt: (r, ref) => definitionAt(r, ref), checksOf, switchedOn: () => false });
      assert.equal(await archived.standing(set.root), "unlisted", "archived and off: off the list");

      listed = [set.root, bare.root];
      off.clear();
      const file = join(set.state, "merge-served.json");
      const writer = startServedWriter(rule, file, { everyMs: 60_000 });
      await writer.first;
      assert.deepEqual(servedRoot(set.root, file), { root: servedKey(set.root), target: "master" });
      off.add(servedKey(set.root));
      await writer.refresh();
      assert.equal(servedRoot(set.root, file), null, "the worktree tool merges plainly at once");
      writer.stop();
    } finally {
      set.done();
      bare.done();
    }
  });
});

describe("the verbs of a project whose queue is off", () => {
  test("merge.status answers the off view (served false, off, Landed history from the records, no queue loaded); setup, dry runs and every act are refused with the one sentence", async () => {
    const k = makeKit();
    try {
      // A queue that landed a branch, then its records stay while the queue is switched off.
      const b = k.repo.branch("feat/a", { "b.txt": "b\n" });
      const q0 = await k.q();
      const { entry } = await q0.add({ branch: "feat/a", by: "land-button" });
      await until(async () => (await k.entry(entry.id)).state === "landed", "landed");
      // And one still in line when the records were left (the queue paused): the off view shows none of it.
      k.repo.branch("feat/b", { "c.txt": "c\n" });
      await q0.pause("held");
      const queued = (await q0.add({ branch: "feat/b", by: "land-button" })).entry;
      assert.equal((await k.entry(queued.id)).state, "queued");
      await k.queues.stop();
      const base = join(k.repo.state, "merge-queue");
      const fresh = makeKit({ repo: k.repo });
      let off = true;
      const rule = new ServedRule({
        listed: () => [{ root: k.repo.root, id: "prj_off" }],
        definitionAt: async () => ({ def: { version: 1, merge: { checks: "none" } } as never, error: null }),
        checksOf: () => "none",
        ttlMs: 0,
        switchedOn: () => !off,
        recordsOf: (root, defaults) => new QueueStore(base, root).read(defaults),
        plainTarget: async () => "master",
      });
      const call = merger({ queues: fresh.queues, served: { isListed: (r) => rule.isListed(r), isOff: (r) => rule.isOff(r), served: (r) => rule.served(r), bareView: (r) => rule.bareView(r) }, rootOf: async () => k.repo.root });
      const st = await call("merge.status", { project: k.repo.root }, op);
      assert.equal(st.ok, true, JSON.stringify(st.error));
      const v = st.merge!.view!;
      assert.equal(v.served, false);
      assert.equal(v.off, true);
      assert.equal(v.target, "master");
      assert.deepEqual(v.recent.map((r) => r.entry.id), [entry.id], "Landed history stays");
      assert.equal(v.waiting.length + v.checking.length + v.needsYou.length + v.needsFix.length, 0, "nothing waits in an off queue");
      for (const verb of ["merge.setup", "merge.try", "merge.stop-try", "merge.add", "merge.pause", "merge.logs"]) {
        const r = await call(verb, { project: k.repo.root, branch: "feat/a", checkout: b.path, none: true, dryRun: true }, op);
        assert.equal(r.error?.message, QUEUE_OFF, verb);
      }
      const chat: Caller = { kind: "session", id: "s1", root: k.repo.root, own: [] };
      assert.equal((await call("merge.try", { branch: "feat/a" }, chat)).error?.message, QUEUE_OFF, "a chat's dry run too");
      assert.equal((await fresh.queues.loaded()).length, 0, "no queue is loaded for an off project");
      assert.equal(fresh.queues.peek(k.repo.root), null);
      off = false;
      assert.equal((await call("merge.status", { project: k.repo.root }, op)).merge?.view?.off, undefined);
      await fresh.done();
    } finally {
      await k.done();
    }
  });

  test("a loaded queue's view says off and never served while switched off", async () => {
    let on = true;
    const k = makeKit({ deps: { listed: () => true, switchedOn: () => on } });
    try {
      const q = await k.q();
      assert.equal((await q.view()).served, true);
      on = false;
      const v = await q.view();
      assert.equal(v.served, false);
      assert.equal(v.off, true);
      const cut = await q.landingCut();
      assert.equal(cut.served, false);
      assert.equal(cut.off, true);
    } finally {
      await k.done();
    }
  });

  test("settings: an off project is answered unserved and off; it is no missing queue", async () => {
    const queues = { get: async () => ({}) as never };
    assert.deepEqual(await settingsQueueOf("/p", { served: async () => true, isOff: () => true, queues }), { unserved: "/p", off: true });
    assert.equal(await noQueueOf({ unserved: "/p", off: true }, async () => false), false);
    assert.equal(await noQueueOf({ unserved: "/p" }, async () => false), true);
  });
});

describe("POST /api/merge-queue/projects/:project/switch", () => {
  const routes = (over: Partial<SwitchRouteDeps> & { inLine?: () => Promise<InLine> } = {}) => {
    const calls: string[] = [];
    const on = new Map<string, boolean>();
    const deps: SwitchRouteDeps = {
      rootOf: async (id) => (id === "prj" ? "/r" : null),
      isOn: (r) => on.get(r) ?? true,
      set: (r, v) => (calls.push(`set:${v}`), on.set(r, v), true),
      blocked: async () => null,
      inLine: async () => ({ waiting: 0, checking: 0, branches: [] }),
      turnOff: async () => (calls.push("turnOff"), { removed: 0 }),
      switched: async () => void calls.push("switched"),
      ...over,
    };
    const app = new Hono();
    registerMergeSwitchRoutes(app, deps);
    const post = async (body: unknown, id = "prj") => {
      const r = await app.request(`/api/merge-queue/projects/${id}/switch`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
      return { status: r.status, body: (await r.json()) as Record<string, any> };
    };
    return { post, calls, on };
  };

  test("off with nothing in line: written, turned off, every cache told; again: no change; on: written, nothing re-queued", async () => {
    const { post, calls } = routes();
    assert.deepEqual(await post({ on: false }), { status: 200, body: { on: false, changed: true, removed: 0 } });
    assert.deepEqual(calls, ["set:false", "turnOff", "switched"]);
    assert.deepEqual((await post({ on: false })).body, { on: false, changed: false });
    calls.length = 0;
    assert.deepEqual((await post({ on: true })).body, { on: true, changed: true });
    assert.deepEqual(calls, ["turnOff", "set:true", "switched"], "what a cut-short turn-off left is removed while still off");
  });

  test("branches in line, or only one checking, need the confirm, which names them; confirmed, they are removed", async () => {
    for (const inLine of [{ waiting: 2, checking: 1, branches: ["a", "b", "c"] }, { waiting: 0, checking: 1, branches: ["c"] }]) {
      const { post, calls } = routes({ inLine: async () => inLine, turnOff: async () => (calls.push("turnOff"), { removed: inLine.branches.length }) });
      const r = await post({ on: false });
      assert.equal(r.status, 409);
      assert.equal(r.body.error.code, "needs-confirm");
      assert.deepEqual(r.body.error.inLine, inLine);
      assert.match(r.body.error.message, inLine.waiting ? /^2 in line, 1 checking: / : /^1 checking: /);
      assert.deepEqual(calls, [], "nothing changed");
      const ok = await post({ on: false, confirm: true });
      assert.deepEqual(ok.body, { on: false, changed: true, removed: inLine.branches.length });
    }
  });

  test("refused: an open release or a waiting save (busy), not the page (forbidden), no such project, a bad body; a failed turn-off leaves it on", async () => {
    const busy = routes({ blocked: async () => "A release is open for this project." });
    const b = await busy.post({ on: false });
    assert.deepEqual([b.status, b.body.error.code, b.body.error.message], [409, "busy", "A release is open for this project."]);
    assert.deepEqual(busy.calls, []);
    const page = routes({ notPage: () => "A chat can't turn the merge queue on or off." });
    const p = await page.post({ on: false });
    assert.deepEqual([p.status, p.body.error.code, page.calls.length], [403, "forbidden", 0]);
    const r = routes();
    assert.equal((await r.post({ on: false }, "nope")).status, 404);
    assert.equal((await r.post({ on: "off" })).status, 400);
    const failing = routes({ turnOff: async () => { throw new Error("disk full"); } });
    const f = await failing.post({ on: false, confirm: true });
    assert.equal(f.status, 409);
    assert.match(f.body.error.message, /it is still on/);
    assert.equal(failing.on.get("/r"), true);
    assert.deepEqual(failing.calls, ["set:false", "set:true", "switched"]);
  });
});

describe("a chat's merge cards of an off project", () => {
  test("say off as they are read, and only theirs", async () => {
    const { offMarked } = await import("./wire");
    const card = (root: string) => ({ id: "mq_1", entry: "mq_1", session: "s", project: "p", root, branch: "b", target: "master", commit: "c", approvedBy: "land-button", state: "landed", notes: [] }) as never;
    const out = offMarked([card("/off"), card("/on")], (r) => r === "/off");
    assert.deepEqual(out.map((c) => c.off), [true, undefined]);
  });
});

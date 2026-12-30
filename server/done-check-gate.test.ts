// al_2 q4 / al_4 (§tools.spec-agreed/check): the done mark requires a non-empty reports/check.md only when spec mode is on
// and a listed draft also holds its first wording. Kept-beside files never count as uncommitted (§tools.spec-agreed/never-lands).
// Git is faked; the drafts are real files under a throwaway folder.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-done-gate-"));
process.env.PI_CODING_AGENT_DIR = agentDir;

import type { SessionSummary } from "../shared/protocol";
import type { GitResult } from "./worktrees";
const r = await import("./merge-readiness");
const { fileLandingStore } = await import("./ready-to-land");

const SID = "01a0f111-e385-72b1-a202-737eb23ceb53";
const HEAD = "a".repeat(40);
let n = 0;
const id = () => `g${String(++n).padStart(7, "0")}`;

interface Rig {
  tree: string;
  porcelain: string;
  sent: string[];
}
function rig(opts: { spec?: boolean | "default"; porcelain?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "sova-gate-wt-"));
  const tree = join(root, "wt");
  mkdirSync(tree, { recursive: true });
  const st: Rig = { tree, porcelain: opts.porcelain ?? "", sent: [] };
  const file = join(agentDir, `gate-${++n}.json`);
  const store = fileLandingStore(() => file);
  const git = async (args: readonly string[], o?: { cwd?: string }): Promise<GitResult> => {
    const k = args.join(" ");
    if (k === "rev-parse HEAD") return { code: 0, stdout: `${HEAD}\n`, stderr: "" };
    if (k.startsWith("symbolic-ref")) return { code: 0, stdout: "feat/gate\n", stderr: "" };
    if (k === "status --porcelain") return { code: 0, stdout: st.porcelain, stderr: "" };
    if (k.startsWith("cat-file")) return { code: 0, stdout: "", stderr: "" };
    if (k.startsWith("merge-base --is-ancestor")) return { code: 0, stdout: "", stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
  r.configureReadiness({
    insights: { treeStatus: async () => ({ path: tree, source: "session", exists: true, branch: "feat/gate", base: "master", merged: "no", ahead: 2, behind: 0, dirty: false, head: HEAD }) },
    git,
    asksUser: () => undefined,
    now: () => 9_000_000,
    processStart: 0,
    landing: store,
    drafts: () => undefined,
    nudge: async (_p, text) => void st.sent.push(text),
    served: async () => true,
    queueTests: async () => true,
    realWorkSince: async () => 0,
    treeStamp: () => null,
    commitAt: async () => null,
    passedAfter: async () => false,
  });
  const lines: Record<string, unknown>[] = [
    { type: "custom", customType: "worktrees", data: { version: 1, trees: [{ path: tree, branch: "feat/gate", base: "b0", baseBranch: "master", status: "active", session: SID, how: "created", at: 1 }] } },
  ];
  if (opts.spec !== "default") lines.push({ type: "custom", customType: "mode", data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: opts.spec ? ["spec", "align"] : ["align"] } } });
  let parent: string | null = null;
  const chained = lines.map((l) => {
    const e = { ...l, id: id(), parentId: parent, timestamp: "2026-11-01T10:00:00.000Z" };
    parent = e.id;
    return e;
  });
  const path = join(root, `2026-11-01T10-00-00-000Z_${SID}.jsonl`);
  writeFileSync(path, `${[{ type: "session", version: 3, id: SID, timestamp: "2026-11-01T10:00:00.000Z", cwd: tree }, ...chained].map((l) => JSON.stringify(l)).join("\n")}\n`);
  const row: SessionSummary = { id: SID, path, cwd: tree, title: "t", createdAt: "", lastActiveAt: "2026-11-01T10:30:00.000Z", model: null, live: null, busy: false, origin: "web", archived: false };
  const mark = (over: Partial<SessionSummary> = {}) => r.markBranch({ ...row, ...over }, { action: "done", path: tree, branch: "feat/gate", commit: HEAD });
  return { st, store, path, mark };
}

const manifest = (kind = "behavior") => JSON.stringify({ formatVersion: 1, claims: { "§a/top": { kind, authority: "accepted", requires: [], code: ["src/a.ts"] } } }, null, 2) + "\n";
const claims = (text = "The top does X.") => `# §a/top\n\n${text}\n`;
/** A project at `tree` with a current spec; a draft folder `name`, optionally with list, first wording and a check report. */
function draftAt(tree: string, name: string, o: { list?: boolean; first?: boolean; check?: string | null; kind?: string; prose?: string; current?: string } = {}) {
  const base = join(tree, ".sova/spec");
  mkdirSync(join(base, "claims/a"), { recursive: true });
  writeFileSync(join(base, "manifest.json"), manifest(o.kind));
  writeFileSync(join(base, "claims/a/top.md"), claims(o.current ?? "The top does X."));
  const dir = join(tree, ".sova/spec/drafts", name);
  mkdirSync(join(dir, "spec/claims/a"), { recursive: true });
  mkdirSync(join(dir, "base/claims/a"), { recursive: true });
  writeFileSync(join(dir, "spec/manifest.json"), manifest(o.kind));
  writeFileSync(join(dir, "spec/claims/a/top.md"), claims(o.kind === "note" ? "A note about the top." : (o.prose ?? "The top does Y.")));
  writeFileSync(join(dir, "base/manifest.json"), manifest(o.kind));
  writeFileSync(join(dir, "base/claims/a/top.md"), claims(o.current ?? "The top does X."));
  writeFileSync(join(dir, "draft.json"), JSON.stringify({ format: "sova-spec-draft/1", name, base: { files: {} }, evidence: [], promotions: [] }) + "\n");
  if (o.list !== false) writeFileSync(join(dir, "agreed.md"), "- A1. You said (ab0114b6): x\n");
  if (o.first) {
    mkdirSync(join(dir, "first-wording/claims/a"), { recursive: true });
    writeFileSync(join(dir, "first-wording/claims/a/top.md"), claims(o.prose ?? "The top does Y."));
  }
  if (o.check !== null && o.check !== undefined) {
    mkdirSync(join(dir, "reports"), { recursive: true });
    writeFileSync(join(dir, "reports/check.md"), o.check);
  }
  return dir;
}

const done = () => r.resetReadiness();

test("q4: spec on + a draft with agreed.md and first-wording requires a non-empty reports/check.md (content never read)", async () => {
  const k = rig({ spec: true });
  try {
    draftAt(k.st.tree, "d", { first: true });
    const missing = await k.mark();
    assert.equal(missing.status, 409);
    assert.match(missing.body.ok ? "" : missing.body.error, /end check.*reports\/check\.md.*Nothing was marked\.$/);
    assert.equal(k.store.mark(SID, k.st.tree), undefined, "nothing kept");

    draftAt(k.st.tree, "d", { first: true, check: "" });
    const empty = await k.mark();
    assert.equal(empty.status, 409, "an empty check report doesn't count");
    assert.equal(k.store.mark(SID, k.st.tree), undefined);

    draftAt(k.st.tree, "d", { first: true, check: "not even a report: rubbish\n" });
    const ok = await k.mark();
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(k.store.mark(SID, k.st.tree)?.commit, HEAD, "marked; the content is never read");
  } finally {
    done();
  }
});

test("q4: negative cases mark done as today: spec off, no agreed list, no first wording, documentation-only draft, work exempt (no draft)", async () => {
  const cases: { name: string; spec: boolean | "default"; setup: (tree: string) => void }[] = [
    { name: "spec off", spec: false, setup: (t) => draftAt(t, "d", { first: true }) },
    { name: "no agreed list", spec: true, setup: (t) => draftAt(t, "d", { first: true, list: false }) },
    { name: "no first wording", spec: true, setup: (t) => draftAt(t, "d", { first: false }) },
    { name: "documentation-only draft", spec: true, setup: (t) => draftAt(t, "d", { first: true, kind: "note" }) },
    { name: "work exempt, no draft", spec: true, setup: (t) => { mkdirSync(join(t, ".sova/spec/claims/a"), { recursive: true }); writeFileSync(join(t, ".sova/spec/manifest.json"), manifest()); writeFileSync(join(t, ".sova/spec/claims/a/top.md"), claims()); } },
  ];
  for (const c of cases) {
    const k = rig({ spec: c.spec });
    try {
      c.setup(k.st.tree);
      const answer = await k.mark();
      assert.equal(answer.status, 200, `${c.name}: ${JSON.stringify(answer.body)}`);
      assert.equal(k.store.mark(SID, k.st.tree)?.commit, HEAD, c.name);
    } finally {
      done();
    }
  }
});

test("q4: every listed draft needs its report; a directory or link named check.md is not a non-empty report; open questions never hold the mark", async () => {
  const k = rig({ spec: true });
  try {
    draftAt(k.st.tree, "one", { first: true, check: "checked\n" });
    draftAt(k.st.tree, "two", { first: true });
    const no = await k.mark();
    assert.equal(no.status, 409);
    assert.match(no.body.ok ? "" : no.body.error, /draft two has no non-empty reports\/check\.md/);
    draftAt(k.st.tree, "two", { first: true, check: "ok\n" });
    // A link is not a regular file (even a link to a non-empty file).
    const target = join(k.st.tree, "elsewhere.md");
    writeFileSync(target, "non-empty\n");
    draftAt(k.st.tree, "two", { first: true });
    const report = join(k.st.tree, ".sova/spec/drafts/two/reports/check.md");
    // replace the report with a link
    const { unlinkSync } = await import("node:fs");
    unlinkSync(report);
    symlinkSync(target, report);
    const linked = await k.mark();
    assert.equal(linked.status, 409, "a link never counts as the report");
    unlinkSync(report);
    draftAt(k.st.tree, "two", { first: true, check: "ok\n" });
    const ok = await k.mark({ align: { openQuestions: 3 } } as Partial<SessionSummary>);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(k.store.mark(SID, k.st.tree)?.commit, HEAD, "unanswered card questions never hold the mark");
  } finally {
    done();
  }
});

test("q5: kept-beside files never count as uncommitted at the done mark, whatever their git state", async () => {
  const kept = [
    "?? .sova/spec/drafts/d/agreed.md",
    " M .sova/spec/drafts/d/first-wording/claims/a/top.md",
    "A  .sova/spec/drafts/d/reports/check.md",
    "?? .sova/spec/drafts/d/reports/",
    '?? ".sova/spec/drafts/d/first-wording/a b.md"',
    "R  .sova/spec/drafts/d/agreed.md -> .sova/spec/drafts/d/first-wording/old.md",
  ].join("\n") + "\n";
  const k = rig({ spec: true, porcelain: kept });
  try {
    draftAt(k.st.tree, "d", { first: true, check: "checked\n" });
    const ok = await k.mark();
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(k.store.mark(SID, k.st.tree)?.commit, HEAD);
    // An ordinary file beside them still refuses the mark.
    k.st.porcelain = `${kept}?? src/new.ts\n`;
    k.store.clearMark(SID, k.st.tree);
    const no = await k.mark();
    assert.equal(no.status, 409);
    assert.match(no.body.ok ? "" : no.body.error, /1 uncommitted file/);
  } finally {
    done();
  }
});

test("al_4: End review off skips the gate; a missing, old, unreadable or unknown-version file reads as on", async () => {
  const file = join(agentDir, "end-review.json");
  try {
    for (const [label, body, want] of [
      ["no file", null, 409],
      ["not json", "not json", 409],
      ["version 2", JSON.stringify({ version: 2, on: false }), 409],
      ["unknown field", JSON.stringify({ version: 1, on: false, later: true }), 409],
      ["stored on", JSON.stringify({ version: 1, on: true }), 409],
      ["stored off", JSON.stringify({ version: 1, on: false }), 200],
    ] as const) {
      if (body === null) rmSync(file, { force: true });
      else writeFileSync(file, body);
      const k = rig({ spec: true });
      try {
        draftAt(k.st.tree, "d", { first: true });
        const answer = await k.mark();
        assert.equal(answer.status, want, `${label}: ${JSON.stringify(answer.body)}`);
        if (want === 200) assert.equal(k.store.mark(SID, k.st.tree)?.commit, HEAD, label);
        else assert.equal(k.store.mark(SID, k.st.tree), undefined, label);
        assert.ok(existsSync(join(k.st.tree, ".sova/spec/drafts/d/first-wording/claims/a/top.md")), `${label}: first wording still there`);
      } finally {
        done();
      }
    }
  } finally {
    rmSync(file, { force: true });
    assert.equal(existsSync(file), false);
  }
});

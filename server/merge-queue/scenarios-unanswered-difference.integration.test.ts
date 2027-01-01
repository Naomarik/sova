// Run: pnpm test:int server/merge-queue/scenarios-unanswered-difference.integration.test.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { APP, settled, setup, STATE } from "./testing/scenario-kit";
import { type Fixture, git, REPO_ROOT, until } from "./testing/repo";
import type { QueueHarness } from "./testing/harness";
import { clean, commitDrafts, DRAFTS, firstWording, specKeptInGit } from "./testing/committed-drafts.test.helper";
import type { SessionSummary } from "../../shared/protocol";
import type { LedgerCaller, Standing } from "../../shared/spec-ledger";
import { landedWorksOf, tellLanded } from "./landed-works";
import { projectKey } from "./store";

/**
 * A difference the review found, from the branch's done mark to the follow-up that settles it (§tools.spec-agreed/check,
 * /open-findings, /never-lands, §chat.worktrees/ready-to-land): it stays open on the promise's record, holds neither the
 * mark, readiness, the queue nor Land, lands with the promise, and only the landing of what settled it takes it off.
 *
 * Real: git, the draft tool, the record of the review with its tool's own calls, the server's mark, its readiness with its
 * try of the drafts, the queue and its run. Stood in: the chat and the reviewer (no model), the listing that finds a
 * branch's chat, the page's Land click, the merge thread and the project's checks (small scripts).
 */

const readiness = await import("../merge-readiness");
const { fileLandingStore } = await import("../ready-to-land");
const { recordLanded, standing } = await import("../spec-work/index");
const { review } = await import("../spec-work/tool");
const { differs, Hands } = await import("../spec-work/work.test.helper");
after(() => readiness.resetReadiness());

const AT = "2026-12-23T00:00:00.000Z", DOC = "§b/doc";
const BUILT = "The doc feature exports to PDF only.", AGREED = "The doc feature exports to PDF and to Word.";
let chats = 0;

function draftTool(cwd: string, ...args: string[]) {
  const { SPEC_AGREE_SOURCE: _source, SPEC_AGREE_GIVEN: _given, ...env } = process.env;
  const r = spawnSync(process.execPath, [join(REPO_ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), ...args, "--root", cwd, "--json"], { cwd, env, encoding: "utf8" });
  assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
}
const records = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, { openFindings?: string[] }>;

/** One chat with one branch and one draft of the promise, and a reviewer who built none of it. */
async function work(fx: Fixture, h: QueueHarness, name: string, app: string) {
  const id = `01a0eeee-e385-72b1-a204-${String(++chats).padStart(12, "0")}`, base = fx.head(), nudges: string[] = [];
  const b = fx.branch(name, { "src/app.txt": APP(app) }), dir = join(b.checkout, DRAFTS, name);
  const chatFile = join(STATE, "sessions", `--${name}--`, `2026-12-23T00-00-00-000Z_${id}.jsonl`);
  mkdirSync(dirname(chatFile), { recursive: true });
  writeFileSync(chatFile, `${[
    { type: "session", version: 3, id, timestamp: AT, cwd: fx.project },
    { type: "custom", customType: "mode", id: "m1", parentId: null, timestamp: AT, data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: ["align", "spec"] } } },
    { type: "message", id: "u1", parentId: "m1", timestamp: AT, message: { role: "user", content: "export to PDF and Word" } },
    { type: "custom", customType: "worktrees", id: "w1", parentId: "u1", timestamp: AT, data: { version: 1, trees: [{ path: b.checkout, branch: b.branch, base, baseBranch: fx.target, status: "active", session: id, how: "created", at: 1 }] } },
  ].map((l) => JSON.stringify(l)).join("\n")}\n`);
  readiness.configureReadiness({ asksUser: () => ({ turnId: "u1", asks: true }), nudge: async (_p, text) => void nudges.push(text), served: async () => true, processStart: 0, landing: fileLandingStore(() => join(dirname(chatFile), "landing.json")) });
  const chat: LedgerCaller = { kind: "chat", session: id, chat: id, name: "Chat", roots: [b.checkout] };
  const row = { id, path: chatFile, cwd: b.checkout, title: "t", createdAt: "", lastActiveAt: AT, model: null, live: null, busy: false, origin: "web", archived: false, align: { openQuestions: 1 } } as unknown as SessionSummary;
  const workId = () => JSON.parse(readFileSync(join(dir, "draft.json"), "utf8")).work;
  const w = {
    b, dir, lead: new Hands(chat, review), nudges,
    /** The draft, its agreed list and its first wording, as a chat writes them before any code. */
    drafts(prose: string) {
      if (!draftedOn(fx)) fx.draft(b.checkout, name, prose);
      else { draftTool(b.checkout, "new", name, "--write"); w.says(prose); }
      writeFileSync(join(dir, "agreed.md"), `Replies are message ids in chat ${id}.\n\n- A1. You said (u1): "export to PDF and Word"\n`);
      firstWording(b.checkout, name);
    },
    reviewer: () => new Hands({ kind: "worker", session: `${id}-r`, chat: id, name: "Reviewer", worker: "ag_1", roots: [b.checkout], seat: { id: `seat-${id}`, work: workId(), root: b.checkout, draft: name, duty: "alone" } }, review),
    says: (prose: string) => writeFileSync(join(dir, "spec/claims/b/doc.md"), `# ${DOC}\n\n${prose}\n`),
    open: () => records(join(dir, "spec/claims/b/doc.json"))[DOC]!.openFindings,
    async lists() { return this.lead.call({ op: "write_open" }); },
    noted(message: string) { draftTool(b.checkout, "evidence", name, "--id", DOC, "--by", "chat", "--verification", "checked by hand", "--note", "--write"); commitDrafts(b.checkout, message); assert.equal(clean(b.checkout), ""); },
    mark: async () => {
      const a = await readiness.markBranch(row, { action: "done", path: b.checkout, branch: b.branch, commit: git(b.checkout, ["rev-parse", "HEAD"]) });
      return a.body.ok ? a.body.text : a.body.error;
    },
    async reads() { readiness.readinessOverlay({ ...row }); await readiness.readinessIdle(); const r = readiness.readinessReading(chatFile); return r.known ? r.value?.trees[0] : undefined; },
    standing: async () => (await standing({ root: b.checkout, draft: name }, { needed: true })) as Standing,
    async lands() {
      const e = await h.waitEntry((await h.add({ branch: b.branch, session: id })).id, settled, 20_000);
      assert.equal(e.state, "landed", `${e.state}: ${e.reason}`);
      assert.deepEqual([e.requests ?? [], e.decision, e.sentBackFor, nudges, h.threadErrors], [[], undefined, undefined, [], []], "nothing asked, nothing sent back");
      const queue = join(STATE, "merge-queue", projectKey(fx.project));
      await tellLanded(queue, [e], recordLanded, assert.fail);
      return landedWorksOf(queue, e)[0]!.landed;
    },
  };
  return w;
}
const draftedOn = (fx: Fixture) => fx.fileAt(fx.head(), ".sova/spec/claims/b/doc.md") !== null;
const official = (fx: Fixture) => ({ words: fx.fileAt(fx.head(), ".sova/spec/claims/b/doc.md"), open: JSON.parse(fx.fileAt(fx.head(), ".sova/spec/claims/b/doc.json")!)[DOC].openFindings });

test("a difference nobody answered is marked, lands with its promise and stays there; the follow-up's own landing takes it off", async () => {
  const { fx, h } = await setup();
  await specKeptInGit(fx);
  const first = await work(fx, h, "doc", "line 3 changed");
  first.drafts(AGREED);
  first.says(BUILT);
  await first.lead.call({ op: "plan" });
  const reviewer = first.reviewer();
  await reviewer.call({ op: "take" });
  const [id] = await reviewer.reviews(DOC, { result: "differs", found: [differs({ line: "A1" })] });
  await reviewer.all();
  await first.lists();
  assert.deepEqual(first.open(), [id]);
  first.noted("doc: its spec draft");
  assert.match(await first.mark(), /Reviewed\. 1 difference from what you agreed is open\./);
  const ready = await until("Ready to land", async () => { const t = await first.reads(); assert.doesNotMatch(`${t?.reason} ${t?.notReady ?? ""}`, /question|answer|difference/i); return t?.landing?.state === "ready" ? t : null; }, 15_000);
  assert.deepEqual(ready.mark!.reviewed, { matches: 0, differs: 1, unchecked: 0, open: 1 });
  const landed = await first.lands();
  assert.deepEqual(landed.open, { [DOC]: [id] });
  assert.deepEqual(official(fx), { words: `# ${DOC}\n\n${BUILT}\n`, open: [id] }, "its words say what was built, its record that it differs");
  assert.deepEqual((await first.standing()).landed.map((l) => l.run), [landed.run]);

  // Later work that changes the same promise: another reviewer finds it settled.
  const next = await work(fx, h, "doc-word", "line 3 changed, Word too");
  next.drafts(AGREED);
  assert.deepEqual(next.open(), [id], "a new draft begins with it");
  await next.lead.call({ op: "plan" });
  const second = next.reviewer();
  await second.call({ op: "take" });
  await second.reviews(DOC, { settled: [id!] });
  await second.all();
  assert.match(await next.mark(), /uncommitted/);
  await next.lists();
  assert.equal(next.open(), undefined);
  next.noted("doc: Word too");
  assert.match(await next.mark(), /Reviewed: everything matches what you agreed\./);
  assert.deepEqual(official(fx).open, [id], "nothing but a landing takes it off");
  assert.deepEqual((await next.lands()).open, { [DOC]: [] });
  assert.deepEqual(official(fx), { words: `# ${DOC}\n\n${AGREED}\n`, open: undefined });
  assert.equal((await first.standing()).findings.find((f) => f.id === id)!.state, "settled-before", "the first work keeps how it ended");
});

test("a fix takes the mark back until it was reviewed again, by someone who didn't make it; then nothing is open and it lands so", async () => {
  const { fx, h } = await setup();
  await specKeptInGit(fx);
  const w = await work(fx, h, "doc", "line 3 changed");
  w.drafts(AGREED);
  await w.lead.call({ op: "plan" });
  const reviewer = w.reviewer();
  await reviewer.call({ op: "take" });
  const [id] = await reviewer.reviews(DOC, { result: "differs", found: [differs({ line: "A1" })] });
  await reviewer.all();
  await w.lists();
  w.noted("doc: its spec draft");
  assert.match(await w.mark(), /1 difference from what you agreed is open/);
  await w.reads();
  fx.commitIn(w.b.checkout, { "src/app.txt": APP("line 3 changed, Word too") }, "fix: add Word export");
  assert.equal((await w.reads())?.mark, undefined);
  assert.match(await w.mark(), /§b\/doc: .*Nothing was marked\.$/);
  await w.lead.call({ op: "sent", differences: [id!], to: "me" });
  await w.lead.call({ op: "result", results: [{ id: DOC, result: "met", fixes: id! }] } as never);
  await w.lead.call({ op: "again" });
  await reviewer.call({ op: "take" });
  await reviewer.reviews(DOC, { settled: [id!] });
  await reviewer.all();
  assert.match(await w.mark(), /its list of open differences isn't up to date/);
  await w.lists();
  w.noted("doc: Word is there");
  assert.match(await w.mark(), /Reviewed\. Nothing is left open\./);
  assert.deepEqual((await w.lands()).open, { [DOC]: [] });
  assert.deepEqual(official(fx), { words: `# ${DOC}\n\n${AGREED}\n`, open: undefined });
});

// Run: pnpm test:int server/merge-queue/scenarios-unanswered-difference.integration.test.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { APP, settled, setup, STATE } from "./testing/scenario-kit";
import { git, REPO_ROOT, until } from "./testing/repo";
import { clean, DRAFTS, firstWording, specKeptInGit } from "./testing/committed-drafts.test.helper";
import type { SessionSummary } from "../../shared/protocol";
import { foldAlignments, openQuestionsOf } from "../../pi-config/extensions/mode/align.ts";
import { registerAlignTool } from "../../pi-config/extensions/mode/align-tool.ts";
import { readAlignScan } from "../align-state";

/**
 * The user ignores the card of differences and lands (§tools.spec-agreed/differences-card, /never-lands): the branch's
 * promises say what was built and, in one sentence, what was agreed and that the user hasn't answered; the questions are
 * still open on their alignment; the chat marked the branch done all the same. It lands, both sentences become official,
 * each `agreed` stamp stays as it was, nothing records an answer, and nothing along the way is held or asked for the
 * open questions.
 *
 * Real: git, the draft tool, the align tool's own execute and fold, the server's mark, its readiness with its try of the
 * drafts, the queue and its run. Stood in: the chat (its conversation file is written here, no model), its reply's
 * classifier (it says the reply asks the user, the harder case), the listing that finds a branch's chat, the
 * worktree tool around the mark's call, the page's Land click, the merge thread and the project's checks (small scripts).
 */

/** Two promises: §b/doc is new in the draft and agreed there; §a/top is official already, its agreed stamp from before. */
const AGREED = "The doc feature exports to PDF and to Word.";
const BUILT = "The doc feature exports to PDF only.";
const UNANSWERED = "The user agreed on PDF and Word, and hasn't answered whether PDF alone is enough.";
const TOP_AGREED = "The top keeps 30 days of history.";
const TOP_BUILT = "The top keeps 10 days of history.";
const TOP_UNANSWERED = "The user agreed on 30 days, and hasn't answered whether 10 are enough.";
const TOP_STAMP = { by: "the user", at: "2026-11-01", source: "pi-session:01a0dddd-e385-72b1-a204-000000000009#u7" };
const UNCHECKED = "checked; 2 differences not answered";
const REPORT = "report-token-7f3a: Word export was not built";

function draftTool(cwd: string, ...args: string[]) {
  const { SPEC_AGREE_SOURCE: _source, SPEC_AGREE_GIVEN: _given, ...env } = process.env;
  const r = spawnSync(process.execPath, [join(REPO_ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), ...args, "--root", cwd, "--json"], { cwd, env, encoding: "utf8" });
  assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** One call of the real align tool on an empty branch, as a chat makes it; → its result, as the conversation keeps it. */
async function alignResult(ops: unknown[]): Promise<{ content: unknown; details: unknown }> {
  type Tool = { prepareArguments?: (a: unknown) => unknown; execute: (id: string, params: unknown, signal: undefined, update: undefined, ctx: { cwd: string }) => Promise<{ content: unknown; details: unknown }> };
  const tools: Tool[] = [];
  registerAlignTool({ registerTool: (t: Tool) => tools.push(t), on: () => {} } as never, { docs: () => [], changed: () => {}, remoteTarget: () => undefined, specOn: () => true });
  const args = { ops };
  return tools[0]!.execute("call-1", tools[0]!.prepareArguments?.(args) ?? args, undefined, undefined, { cwd: "/" });
}

for (const [n, inGit] of [false, true].entries()) {
  test(`a card of differences the user never answers: marked done, landed, both sentences official, no answer recorded (${inGit ? "drafts kept in Git" : "drafts ignored"})`, async () => {
    const id = `01a0eeee-e385-72b1-a204-${String(n + 1).padStart(12, "0")}`;
    // Where the draft tool looks a chat up, so the stamp's source is really resolved.
    const chatFile = join(STATE, "sessions", `--unanswered-${n}--`, `2026-12-23T00-00-00-000Z_${id}.jsonl`);
    const readiness = await import("../merge-readiness");
    const { fileLandingStore, newestReadingOf } = await import("../ready-to-land");
    let checkout = "";
    const nudges: string[] = [];
    const reading = () => {
      const r = readiness.readinessReading(chatFile);
      return r.known ? r.value?.trees.find((t) => t.path === checkout) : undefined;
    };
    // The queue asks the branch's chat as the server's wiring does (wire.ts), its listing stood in by this one chat.
    const owner = async (wt: string) => (wt === checkout ? { session: id } : null);
    const { fx, h } = await setup({}, {
      deps: {
        ownerOf: (_root, _branch, wt) => owner(wt ?? ""),
        newestReading: (wt, tip) => newestReadingOf(wt, tip, { owner, pathOf: async () => chatFile, reading: readiness.readinessReading, canonical: (p) => p }),
        treeReading: async (wt) => {
          const t = wt === checkout ? reading() : undefined;
          return t ? { ...(t.mark ? { mark: t.mark } : {}), ...(t.notReady ? { notReady: t.notReady } : {}), ...(t.landing ? { landingCommit: t.landing.commit } : {}) } : undefined;
        },
      },
    });
    if (inGit) await specKeptInGit(fx);
    else await fx.withSpec();
    writeFileSync(join(fx.project, ".sova/spec/claims/a/top.md"), `# §a/top\n\n${TOP_AGREED}\n`);
    const top = JSON.parse(readFileSync(join(fx.project, ".sova/spec/claims/a/top.json"), "utf8"));
    writeFileSync(join(fx.project, ".sova/spec/claims/a/top.json"), `${JSON.stringify({ "§a/top": { ...top["§a/top"], agreed: TOP_STAMP } }, null, 2)}\n`);
    git(fx.project, ["commit", "-q", "-am", "§a/top, as the user agreed it before"]);
    git(fx.project, ["push", "-q", "origin", fx.target]);
    const base = fx.head();
    const at = "2026-12-23T00:00:00.000Z";
    const asked = [
      { type: "session", version: 3, id, timestamp: at, cwd: fx.project },
      { type: "custom", customType: "mode", id: "m1", parentId: null, timestamp: at, data: { version: 1, active: { mode: "normal", strict: false, minorModes: ["align", "spec"] } } },
      { type: "message", id: "u1", parentId: "m1", timestamp: at, message: { role: "user", content: "export to PDF and Word" } },
    ];
    mkdirSync(dirname(chatFile), { recursive: true });
    writeFileSync(chatFile, `${asked.map((l) => JSON.stringify(l)).join("\n")}\n`);

    // 1. The promise as agreed, the agreed list, the first wording; then the code, which does less.
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    checkout = b.checkout;
    fx.draft(checkout, "doc", AGREED);
    writeFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), `Replies are message ids in chat ${id}.\n\n- A1. You said (u1): "export to PDF and Word"\n`);
    draftTool(checkout, "agree", "doc", "--id", "§b/doc", "--by", "the user", "--verification", "typed in this chat", "--source", `pi-session:${id}#u1`, "--write");
    const claims = join(checkout, DRAFTS, "doc", "spec/claims");
    const docStamp = JSON.parse(readFileSync(join(claims, "b/doc.json"), "utf8"))["§b/doc"].agreed;
    assert.deepEqual([docStamp.by, docStamp.source], ["the user", `pi-session:${id}#u1`]);
    firstWording(checkout, "doc");
    const report = join(checkout, DRAFTS, "doc", "reports", "check.md");
    mkdirSync(dirname(report), { recursive: true });
    writeFileSync(report, `${REPORT}\n`);

    // 2. The difference, an open question on a real alignment.
    const card = await alignResult([
      {
        op: "create",
        title: "2 places where this work differs from what you agreed",
        summary: "Matches 0 of 2 agreed promises; Word export and 30 days of history were not built.",
        questions: [
          {
            topic: "Word export",
            spec: "§b/doc",
            ask: "You agreed on PDF and Word. Only PDF was built. Is PDF enough?",
            options: [
              { label: "Accept PDF only", tradeoff: "You export to PDF; Word stays out." },
              { label: "Add Word", tradeoff: "You get both, after more work." },
            ],
            recommendation: { choice: "Add Word", why: "It is what you agreed." },
          },
          {
            topic: "History",
            spec: "§a/top",
            ask: "You agreed on 30 days of history. 10 days are kept. Are 10 enough?",
            options: [
              { label: "Accept 10 days", tradeoff: "Older history goes." },
              { label: "Keep 30 days", tradeoff: "You get what you agreed, after more work." },
            ],
            recommendation: { choice: "Keep 30 days", why: "It is what you agreed." },
          },
        ],
      },
    ]);
    const lines = [
      ...asked,
      { type: "custom", customType: "worktrees", id: "w1", parentId: "u1", timestamp: at, data: { version: 1, trees: [{ path: checkout, branch: b.branch, base, baseBranch: fx.target, status: "active", session: id, how: "created", at: 1 }] } },
      { type: "message", id: "a1", parentId: "w1", timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: "call-1", name: "align", arguments: {} }], stopReason: "toolUse" } },
      { type: "message", id: "r1", parentId: "a1", timestamp: at, message: { role: "toolResult", toolCallId: "call-1", toolName: "align", isError: false, ...card } },
      { type: "message", id: "a2", parentId: "r1", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "Two places differ from what you agreed: see the card." }], stopReason: "stop" } },
    ];
    writeFileSync(chatFile, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    const conversation = readFileSync(chatFile, "utf8");
    const openOnCard = async () => {
      const scan = await readAlignScan(chatFile, statSync(chatFile).size, null);
      const doc = foldAlignments(readFileSync(chatFile, "utf8").trim().split("\n").map((l) => JSON.parse(l))).docs[0]!;
      return { asked: scan.summary?.openQuestions, open: openQuestionsOf(doc).map((q) => [q.topic, q.spec, q.decision]) };
    };
    const stillOpen = { asked: 2, open: [["Word export", "§b/doc", undefined], ["History", "§a/top", undefined]] };
    assert.deepEqual(await openOnCard(), stillOpen);

    // 3. Each promise says both, with its note.
    fx.editDraft(checkout, "doc", `${BUILT} ${UNANSWERED}`);
    writeFileSync(join(claims, "a/top.md"), `# §a/top\n\n${TOP_BUILT} ${TOP_UNANSWERED}\n`);
    fx.noteDraft(checkout, "doc");
    draftTool(checkout, "evidence", "doc", "--id", "§a/top", "--by", "chat", "--verification", "checked by hand", "--note", "--write");
    const said = draftTool(checkout, "reworded", "doc");
    assert.equal(said.promises.find((p: { id: string }) => p.id === "§b/doc")?.state, "reworded", JSON.stringify(said.promises));
    if (inGit) {
      git(checkout, ["add", "--", DRAFTS]);
      git(checkout, ["commit", "-q", "-m", "doc: its spec draft"]);
    }
    assert.equal(clean(checkout), "");
    const head = git(checkout, ["rev-parse", "HEAD"]).trim();

    // 4. Marked done, saying what is unanswered.
    readiness.configureReadiness({
      asksUser: () => ({ turnId: "a2", asks: true }),
      nudge: async (_path, text) => void nudges.push(text),
      served: async () => true,
      processStart: 0,
      landing: fileLandingStore(() => join(dirname(chatFile), "landing.json")),
    });
    const align = (await readAlignScan(chatFile, statSync(chatFile).size, null)).summary;
    const row: SessionSummary = { id, path: chatFile, cwd: checkout, title: "t", createdAt: "", lastActiveAt: at, model: null, live: null, busy: false, origin: "web", archived: false, ...(align ? { align } : {}) };
    try {
      const marked = await readiness.markBranch(row, { action: "done", path: checkout, branch: b.branch, commit: head, unchecked: UNCHECKED });
      assert.equal(marked.status, 200, JSON.stringify(marked.body));
      assert.ok(marked.body.ok && marked.body.text.includes('Its row says: "Checked; 2 differences not answered".'), JSON.stringify(marked.body));
      const ready = await until("Ready to land", async () => {
        readiness.readinessOverlay(row);
        await readiness.readinessIdle();
        const t = reading();
        assert.doesNotMatch(`${t?.reason} ${t?.notReady ?? ""}`, /question|answer|align/i, "the open question holds nothing");
        return t?.landing?.state === "ready" ? t : null;
      });
      assert.equal(ready.landing?.commit, head);
      assert.equal(ready.mark?.unchecked, UNCHECKED);
      assert.deepEqual(ready.landing?.docs?.problems ?? [], []);

      // 5. Land.
      const e = await h.add({ branch: b.branch, session: id });
      const landed = await h.waitEntry(e.id, settled);
      assert.equal(landed.state, "landed", `${landed.state}: ${landed.reason}`);
      assert.equal(landed.runs.length, 1, "in one run");
      assert.deepEqual([landed.requests ?? [], landed.decision, landed.sentBackFor], [[], undefined, undefined], "nothing asked, nothing sent back");
      assert.deepEqual([nudges, h.threadErrors], [[], []]);
      assert.deepEqual(h.notices.map((x) => x.kind), ["approved", "landed"], "the chat gets the two notes every landing sends");
      assert.doesNotMatch(h.notices.map((x) => x.text).join("\n"), /difference|question|unanswered/i);

      // The official spec: both sentences, no answer.
      const tip = fx.head();
      assert.equal(fx.fileAt(tip, ".sova/spec/claims/b/doc.md"), `# §b/doc\n\n${BUILT} ${UNANSWERED}\n`);
      assert.equal(fx.fileAt(tip, ".sova/spec/claims/a/top.md"), `# §a/top\n\n${TOP_BUILT} ${TOP_UNANSWERED}\n`);
      const record = (file: string, promise: string) => JSON.parse(fx.fileAt(tip, `.sova/spec/claims/${file}`) ?? "{}")[promise];
      assert.deepEqual(record("b/doc.json", "§b/doc")?.agreed, docStamp, "the stamp new in the draft: as the user's yes was recorded");
      assert.deepEqual(record("a/top.json", "§a/top")?.agreed, TOP_STAMP, "the stamp official before: unchanged");
      for (const r of [record("b/doc.json", "§b/doc"), record("a/top.json", "§a/top")]) assert.deepEqual([r.authority, r.decisions], ["accepted", undefined], "current text, and no decision on it at all");
      // The card, as the chat left it.
      assert.equal(readFileSync(chatFile, "utf8"), conversation);
      assert.deepEqual(await openOnCard(), stillOpen);
      // What is kept beside the draft: in no commit of any branch, and still where it was.
      const everything = git(fx.project, ["log", "--all", "--format=", "--name-only"]).split("\n");
      assert.deepEqual(everything.filter((p) => /agreed\.md|first-wording|(^|\/)reports\//.test(p)), []);
      assert.equal(git(fx.project, ["log", "--all", "--format=%H", `-S${REPORT}`]).trim(), "");
      assert.match(readFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), "utf8"), /export to PDF and Word/);
      assert.match(readFileSync(join(checkout, DRAFTS, "doc", "first-wording/claims/b/doc.md"), "utf8"), new RegExp(AGREED));
      assert.equal(readFileSync(join(checkout, DRAFTS, "doc", "reports/check.md"), "utf8"), `${REPORT}\n`);
    } finally {
      readiness.resetReadiness();
    }
  });
}

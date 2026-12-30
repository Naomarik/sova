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
import { checkedLine, checkedMarkLine } from "../../shared/mark-line";

/**
 * The differences card while it is open and when the user lands, tested for al_2 q7's three cases
 * (§tools.spec-agreed/differences-card, /never-lands): bare land (half-answered card applies no answer: each open promise
 * says what was built then the fixed open-difference sentence), go ahead with what was answered (answers applied, the
 * rest left open saying what was built then the fixed sentence) and every answer given (all reconciled, a change fixed
 * and rechecked).
 * Sova's gate, readiness, mark, merge queue and Land never read the card's answers: open questions never hold them.
 *
 * Real: git, the draft tool, the align tool's own execute and fold, the server's mark, its readiness with its try of the
 * drafts, the queue and its run. Stood in: the chat (its conversation file is written here, no model), its reply's
 * classifier (it says the reply asks the user, the harder case), the listing that finds a branch's chat, the
 * worktree tool around the mark's call, the page's Land click, the merge thread and the project's checks (small scripts).
 */

const AGREED = "The doc feature exports to PDF and to Word.";
const BUILT = "The doc feature exports to PDF only.";
const TOP_AGREED = "The top keeps 30 days of history.";
const TOP_BUILT = "The top keeps 10 days of history.";
const DOC_SENTENCE = "It was agreed that the doc feature exports to PDF and to Word; this is not settled yet.";
const TOP_SENTENCE = "It was agreed that the top keeps 30 days of history; this is not settled yet.";
const TOP_STAMP = { by: "the user", at: "2026-11-01", source: "pi-session:01a0dddd-e385-72b1-a204-000000000009#u7" };
const REPORT = "report-token-7f3a: Word export was not built";
const FIXED_APP = APP("line 3 changed to 30 days");
const WORD_FIXED_APP = APP("line 3 changed, Word too");

type Mode = "bare-land" | "go-ahead-open" | "every-answer";

function draftTool(cwd: string, ...args: string[]) {
  const { SPEC_AGREE_SOURCE: _source, SPEC_AGREE_GIVEN: _given, ...env } = process.env;
  const r = spawnSync(process.execPath, [join(REPO_ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), ...args, "--root", cwd, "--json"], { cwd, env, encoding: "utf8" });
  assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** One call of the real align tool on an empty branch, as a chat makes it; → its result, as the conversation keeps it. */
async function alignResult(ops: unknown[], doc?: unknown): Promise<{ content: unknown; details: unknown }> {
  type Tool = { prepareArguments?: (a: unknown) => unknown; execute: (id: string, params: unknown, signal: undefined, update: undefined, ctx: { cwd: string }) => Promise<{ content: unknown; details: unknown }> };
  const tools: Tool[] = [];
  registerAlignTool({ registerTool: (t: Tool) => tools.push(t), on: () => {} } as never, { docs: () => (doc ? [doc as never] : []), changed: () => {}, remoteTarget: () => undefined, specOn: () => true });
  const args = doc ? { doc: (doc as { id: string }).id, ops } : { ops };
  return tools[0]!.execute("call-1", tools[0]!.prepareArguments?.(args) ?? args, undefined, undefined, { cwd: "/" });
}

for (const [n, mode] of (["bare-land", "go-ahead-open", "every-answer"] as const).entries()) {
  test(`q7 ${mode}: open differences never hold mark, readiness or Land; the promises and decisions are as the rule says`, async () => {
    const id = `01a0eeee-e385-72b1-a204-${String(n + 1).padStart(12, "0")}`;
    const chatFile = join(STATE, "sessions", `--unanswered-${n}--`, `2026-12-23T00-00-00-000Z_${id}.jsonl`);
    const readiness = await import("../merge-readiness");
    const { fileLandingStore, newestReadingOf } = await import("../ready-to-land");
    let checkout = "";
    const nudges: string[] = [];
    const reading = () => {
      const r = readiness.readinessReading(chatFile);
      return r.known ? r.value?.trees.find((t) => t.path === checkout) : undefined;
    };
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
    await specKeptInGit(fx);
    writeFileSync(join(fx.project, ".sova/spec/claims/a/top.md"), `# §a/top\n\n${TOP_AGREED}\n`);
    const top = JSON.parse(readFileSync(join(fx.project, ".sova/spec/claims/a/top.json"), "utf8"));
    writeFileSync(join(fx.project, ".sova/spec/claims/a/top.json"), `${JSON.stringify({ "§a/top": { ...top["§a/top"], agreed: TOP_STAMP } }, null, 2)}\n`);
    git(fx.project, ["commit", "-q", "-am", "§a/top, as the user agreed it before"]);
    git(fx.project, ["push", "-q", "origin", fx.target]);
    const base = fx.head();
    const at = "2026-12-23T00:00:00.000Z";
    const asked = [
      { type: "session", version: 3, id, timestamp: at, cwd: fx.project },
      { type: "custom", customType: "mode", id: "m1", parentId: null, timestamp: at, data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: ["align", "spec"] } } },
      { type: "message", id: "u1", parentId: "m1", timestamp: at, message: { role: "user", content: "export to PDF and Word" } },
    ];
    mkdirSync(dirname(chatFile), { recursive: true });
    writeFileSync(chatFile, `${asked.map((l) => JSON.stringify(l)).join("\n")}\n`);

    // 1. The promise as agreed, the agreed list, the first wording, the check report; then the code, which does less.
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    checkout = b.checkout;
    fx.draft(checkout, "doc", AGREED);
    writeFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), `Replies are message ids in chat ${id}.\n\n- A1. You said (u1): "export to PDF and Word"\n`);
    draftTool(checkout, "agree", "doc", "--id", "§b/doc", "--by", "the user", "--verification", "typed in this chat", "--source", `pi-session:${id}#u1`, "--write");
    const claims = join(checkout, DRAFTS, "doc", "spec/claims");
    const docStamp = JSON.parse(readFileSync(join(claims, "b/doc.json"), "utf8"))["§b/doc"].agreed;
    firstWording(checkout, "doc");
    const report = join(checkout, DRAFTS, "doc", "reports", "check.md");
    mkdirSync(dirname(report), { recursive: true });
    writeFileSync(report, `${REPORT}\n`);

    // 2. The difference, an open question on a real alignment.
    const card = await alignResult([
      {
        op: "create",
        title: "2 places where this work differs from what you agreed",
        differences: "doc",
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
    const docFrom = (result: { details?: unknown }) => (result.details as { doc?: unknown } | undefined)?.doc;
    let doc = docFrom(card);
    assert.ok(doc, "the card was created");
    let lines: Record<string, unknown>[] = [
      ...asked,
      { type: "custom", customType: "worktrees", id: "w1", parentId: "u1", timestamp: at, data: { version: 1, trees: [{ path: checkout, branch: b.branch, base, baseBranch: fx.target, status: "active", session: id, how: "created", at: 1 }] } },
      { type: "message", id: "a1", parentId: "w1", timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: "call-1", name: "align", arguments: {} }], stopReason: "toolUse" } },
      { type: "message", id: "r1", parentId: "a1", timestamp: at, message: { role: "toolResult", toolCallId: "call-1", toolName: "align", isError: false, ...card } },
      { type: "message", id: "a2", parentId: "r1", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "Two places differ from what you agreed: see the card." }], stopReason: "stop" } },
    ];
    // The user answers q1 on the card; q2 stays open unless every-answer. Bare land ignores the accept; go-ahead applies the change to Word; every answer applies both answers.
    const q1 = mode === "go-ahead-open"
      ? { decision: "Add Word", reason: "It is what you agreed." }
      : { decision: "Accept PDF only", reason: "PDF is enough." };
    const answerQ1 = await alignResult([{ op: "decide", q: "q1", decision: q1.decision, basis: "stated", by: "user", reason: q1.reason }], doc);
    doc = docFrom(answerQ1) ?? doc;
    lines.push(
      { type: "message", id: "a3", parentId: "a2", timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: "call-2", name: "align", arguments: {} }], stopReason: "toolUse" } },
      { type: "message", id: "r2", parentId: "a3", timestamp: at, message: { role: "toolResult", toolCallId: "call-2", toolName: "align", isError: false, ...answerQ1 } },
    );
    let last = "r2";
    if (mode === "every-answer") {
      const answerQ2 = await alignResult([{ op: "decide", q: "q2", decision: "Keep 30 days", basis: "stated", by: "user", reason: "30 days was agreed." }], doc);
      doc = docFrom(answerQ2) ?? doc;
      lines.push(
        { type: "message", id: "a4", parentId: last, timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: "call-3", name: "align", arguments: {} }], stopReason: "toolUse" } },
        { type: "message", id: "r3", parentId: "a4", timestamp: at, message: { role: "toolResult", toolCallId: "call-3", toolName: "align", isError: false, ...answerQ2 } },
      );
      last = "r3";
    } else if (mode === "go-ahead-open") {
      lines.push({ type: "message", id: "u2", parentId: last, timestamp: at, message: { role: "user", content: "finish with what we decided, leave the rest open" } });
      last = "u2";
    }
    if (mode === "bare-land") {
      lines.push(
        { type: "message", id: "u2", parentId: last, timestamp: at, message: { role: "user", content: "land it" } },
        { type: "message", id: "a5", parentId: "u2", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "The answers so far were not applied; the card stays open." }], stopReason: "stop" } },
      );
      last = "a5";
    }
    writeFileSync(chatFile, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    const conversation = readFileSync(chatFile, "utf8");
    if (mode === "bare-land") assert.match(conversation, /answers so far were not applied/, "the chat says plainly the answers were not applied");
    const openOnCard = async () => {
      const scan = await readAlignScan(chatFile, statSync(chatFile).size, null);
      const d = foldAlignments(readFileSync(chatFile, "utf8").trim().split("\n").map((l) => JSON.parse(l))).docs[0]!;
      return { asked: scan.summary?.openQuestions ?? openQuestionsOf(d).length, open: openQuestionsOf(d).map((q) => [q.topic, q.spec, q.decision?.text]) };
    };

    // 3. The promises and decisions after the user's instruction (or none, for bare land).
    const accepted = { statement: "Accept PDF only", basis: "stated", by: "user", reason: "PDF is enough.", recordedBy: "chat" };
    if (mode === "bare-land") {
      // Bare land applies no answer: no fix, no decision, no other promise change; each open promise says what was built then the fixed sentence.
      fx.editDraft(checkout, "doc", `${BUILT} ${DOC_SENTENCE}`);
      writeFileSync(join(claims, "a/top.md"), `# §a/top\n\n${TOP_BUILT} ${TOP_SENTENCE}\n`);
      fx.noteDraft(checkout, "doc");
      draftTool(checkout, "evidence", "doc", "--id", "§b/doc", "--by", "chat", "--verification", "checked by hand", "--note", "--write");
      draftTool(checkout, "evidence", "doc", "--id", "§a/top", "--by", "chat", "--verification", "checked by hand", "--note", "--write");
    } else if (mode === "go-ahead-open") {
      // The answered change is applied: the promise says what was agreed again, back to a worker, fixed, and rechecked by someone other than the fixer; the left-open difference's promise says what was built then carries the fixed sentence, no decision.
      fx.editDraft(checkout, "doc", AGREED);
      draftTool(checkout, "decision", "doc", "--id", "§b/doc", "--decision", JSON.stringify({ statement: "Add Word", basis: "stated", by: "user", reason: "It is what you agreed.", recordedBy: "chat" }), "--write");
      writeFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), `Replies are message ids in chat ${id}.\n\n- A1. You said (u1): "export to PDF and Word"\n- A2. You said (u2): "Add Word".\n`);
      writeFileSync(join(claims, "a/top.md"), `# §a/top\n\n${TOP_BUILT} ${TOP_SENTENCE}\n`);
      writeFileSync(join(checkout, "src/app.txt"), WORD_FIXED_APP);
      git(checkout, ["add", "src/app.txt"]);
      git(checkout, ["commit", "-q", "-m", "fix: add Word export"]);
      writeFileSync(report, `${REPORT}\nRechecked by checker after the fix: §b/doc met.\n`);
      fx.noteDraft(checkout, "doc");
      draftTool(checkout, "evidence", "doc", "--id", "§b/doc", "--by", "chat", "--verification", "fixed to what was agreed", "--note", "--write");
      draftTool(checkout, "evidence", "doc", "--id", "§a/top", "--by", "chat", "--verification", "checked by hand", "--note", "--write");
    } else {
      // Every answer applied: §b/doc accepted (only what was built + decision); §a/top changed to what was agreed + decision, fixed by a worker and rechecked by someone other than the fixer.
      fx.editDraft(checkout, "doc", BUILT);
      draftTool(checkout, "decision", "doc", "--id", "§b/doc", "--decision", JSON.stringify(accepted), "--write");
      writeFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), `Replies are message ids in chat ${id}.\n\n- A1. You said (u1): "export to PDF and Word"\n- A2. You accepted (u2, "Accept PDF only"): PDF only.\n- A3. You said (u3): "Keep 30 days".\n`);
      writeFileSync(join(claims, "a/top.md"), `# §a/top\n\n${TOP_AGREED}\n`);
      draftTool(checkout, "decision", "doc", "--id", "§a/top", "--decision", JSON.stringify({ statement: "Keep 30 days", basis: "stated", by: "user", reason: "30 days was agreed.", recordedBy: "chat" }), "--write");
      writeFileSync(join(checkout, "src/app.txt"), FIXED_APP);
      git(checkout, ["add", "src/app.txt"]);
      git(checkout, ["commit", "-q", "-m", "fix: keep 30 days of history"]);
      writeFileSync(report, `${REPORT}\nRechecked by checker after the fix: §a/top met.\n`);
      fx.noteDraft(checkout, "doc");
      draftTool(checkout, "evidence", "doc", "--id", "§b/doc", "--by", "chat", "--verification", "checked by hand", "--note", "--write");
      draftTool(checkout, "evidence", "doc", "--id", "§a/top", "--by", "chat", "--verification", "fixed to what was agreed", "--note", "--write");
    }
    git(checkout, ["add", "--", DRAFTS]);
    git(checkout, ["commit", "-q", "-m", "doc: its spec draft"]);
    assert.equal(clean(checkout), "");
    const head = git(checkout, ["rev-parse", "HEAD"]).trim();

    // 4. Marked done, saying what was left open (or nothing when all answered); open questions never hold readiness or Land.
    readiness.configureReadiness({
      asksUser: () => ({ turnId: "a2", asks: true }),
      nudge: async (_path, text) => void nudges.push(text),
      served: async () => true,
      processStart: 0,
      landing: fileLandingStore(() => join(dirname(chatFile), "landing.json")),
    });
    const align = (await readAlignScan(chatFile, statSync(chatFile).size, null)).summary;
    const row: SessionSummary = { id, path: chatFile, cwd: checkout, title: "t", createdAt: "", lastActiveAt: at, model: null, live: null, busy: false, origin: "web", archived: false, ...(align ? { align } : {}) };
    const openCount = mode === "every-answer" ? 0 : mode === "go-ahead-open" ? 1 : 2;
    const unchecked = mode === "every-answer" ? undefined : checkedMarkLine(openCount);
    try {
      const marked = await readiness.markBranch(row, { action: "done", path: checkout, branch: b.branch, commit: head, ...(unchecked ? { unchecked } : {}) });
      assert.equal(marked.status, 200, JSON.stringify(marked.body));
      if (unchecked) assert.ok(marked.body.ok && marked.body.text.includes(`Its row says: "${checkedLine(unchecked)}".`), JSON.stringify(marked.body));
      const ready = await until("Ready to land", async () => {
        readiness.readinessOverlay(row);
        await readiness.readinessIdle();
        const t = reading();
        assert.doesNotMatch(`${t?.reason} ${t?.notReady ?? ""}`, /question|answer|align/i, "the open question holds nothing");
        return t?.landing?.state === "ready" ? t : null;
      }, 15_000);
      assert.equal(ready.landing?.commit, head);
      assert.equal(ready.mark?.unchecked, unchecked);
      assert.deepEqual(ready.landing?.docs?.problems ?? [], []);

      // 5. Land.
      const e = await h.add({ branch: b.branch, session: id });
      const landed = await h.waitEntry(e.id, settled, 20_000);
      assert.equal(landed.state, "landed", `${landed.state}: ${landed.reason}`);
      assert.deepEqual([landed.requests ?? [], landed.decision, landed.sentBackFor], [[], undefined, undefined], "nothing asked, nothing sent back");
      assert.deepEqual([nudges, h.threadErrors], [[], []]);
      assert.doesNotMatch(h.notices.map((x) => x.text).join("\n"), /difference|question|unanswered/i);

      const tip = fx.head();
      const record = (file: string, promise: string) => JSON.parse(fx.fileAt(tip, `.sova/spec/claims/${file}`) ?? "{}")[promise];
      const topRec = record("a/top.json", "§a/top");
      const docRec = record("b/doc.json", "§b/doc");
      assert.deepEqual(topRec?.agreed, TOP_STAMP, "the official stamp stays");
      assert.deepEqual(docRec?.agreed, docStamp, "the draft stamp stays");
      const subjects = git(fx.project, ["log", "--format=%s", `${base}..${tip}`]).split("\n");
      assert.equal(subjects.includes("fix: add Word export"), mode === "go-ahead-open", "an answered change under go-ahead is fixed");
      assert.equal(subjects.includes("fix: keep 30 days of history"), mode === "every-answer", "an answered change under every-answer is fixed");
      const expectedApp = mode === "go-ahead-open" ? WORD_FIXED_APP : mode === "every-answer" ? FIXED_APP : APP("line 3 changed");
      assert.equal(fx.fileAt(tip, "src/app.txt"), expectedApp, "bare land makes no fix; each answered change is fixed");
      if (mode === "bare-land") {
        assert.equal(fx.fileAt(tip, ".sova/spec/claims/b/doc.md"), `# §b/doc\n\n${BUILT} ${DOC_SENTENCE}\n`, "the open promise says what was built then the fixed sentence");
        assert.equal(fx.fileAt(tip, ".sova/spec/claims/a/top.md"), `# §a/top\n\n${TOP_BUILT} ${TOP_SENTENCE}\n`, "the open promise says what was built then the fixed sentence; nothing else changes");
        assert.deepEqual([docRec?.decisions, topRec?.decisions], [undefined, undefined], "no answer was applied or decision recorded");
        assert.deepEqual(await openOnCard(), { asked: 1, open: [["History", "§a/top", undefined]] }, "the card stays open; q1's answer was not applied");
      } else if (mode === "go-ahead-open") {
        assert.equal(fx.fileAt(tip, ".sova/spec/claims/b/doc.md"), `# §b/doc\n\n${AGREED}\n`, "the answered change says what was agreed again");
        assert.equal(fx.fileAt(tip, ".sova/spec/claims/a/top.md"), `# §a/top\n\n${TOP_BUILT} ${TOP_SENTENCE}\n`, "the left-open difference's promise says what was built then the fixed sentence");
        assert.equal(docRec?.decisions?.length, 1, "the change is recorded on its promise");
        assert.equal(docRec?.decisions?.[0]?.statement, "Add Word");
        assert.equal(topRec?.decisions, undefined, "the left-open question is never recorded as a decision");
        assert.deepEqual(await openOnCard(), { asked: 1, open: [["History", "§a/top", undefined]] });
        assert.match(readFileSync(report, "utf8"), /Rechecked by checker after the fix: §b\/doc met\./);
      } else {
        assert.equal(fx.fileAt(tip, ".sova/spec/claims/b/doc.md"), `# §b/doc\n\n${BUILT}\n`);
        assert.equal(fx.fileAt(tip, ".sova/spec/claims/a/top.md"), `# §a/top\n\n${TOP_AGREED}\n`, "the change says what was agreed again, with no fixed sentence");
        assert.equal(docRec?.decisions?.length, 1);
        assert.equal(topRec?.decisions?.length, 1, "both answers are recorded on their promises");
        assert.deepEqual(await openOnCard(), { asked: 0, open: [] }, "every question answered");
      }
      assert.equal(readFileSync(chatFile, "utf8"), conversation, "the card, as the chat left it");
      const everything = git(fx.project, ["log", "--all", "--format=", "--name-only"]).split("\n");
      assert.deepEqual(everything.filter((p) => /agreed\.md|first-wording|(^|\/)reports\//.test(p)), []);
      assert.match(readFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), "utf8"), /export to PDF and Word/);
      const expectedReport = mode === "go-ahead-open" ? `${REPORT}\nRechecked by checker after the fix: §b/doc met.\n` : mode === "every-answer" ? `${REPORT}\nRechecked by checker after the fix: §a/top met.\n` : `${REPORT}\n`;
      assert.equal(readFileSync(join(checkout, DRAFTS, "doc", "reports/check.md"), "utf8"), expectedReport);
    } finally {
      readiness.resetReadiness();
    }
  });
}

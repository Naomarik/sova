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
 * The card of differences beside a branch marked done in the reply that shows it, and what lands when the user lands
 * (§tools.spec-agreed/differences-card, /never-lands): nothing answered; half answered, which applies nothing; go ahead
 * with what was answered (the change fixed and checked again, the rest left open); and every answer given. A promise with
 * an open difference says what was built, then the fixed sentence, and lands so; no answer counts as accepted by a landing.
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

for (const [n, mode] of (["nothing-answered", "half-answered", "go-ahead-open", "every-answer"] as const).entries()) {
  test(`${mode}: marked done with the card open, landed; the promises and decisions are as the rule says`, async () => {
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
    const card = [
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
    ];
    let doc: unknown, last = "u1";
    const lines: Record<string, unknown>[] = [...asked];
    const add = (line: Record<string, unknown>) => { const id = `l${lines.length}`; lines.push({ id, parentId: last, timestamp: at, ...line }); last = id; };
    const says = (role: "user" | "assistant", text: string) => add({ type: "message", message: role === "user" ? { role, content: text } : { role, content: [{ type: "text", text }], stopReason: "stop" } });
    const aligns = async (...ops: unknown[]) => {
      const result = await alignResult(ops, doc), call = `call-${lines.length}`;
      doc = (result.details as { doc?: unknown }).doc;
      assert.ok(doc, JSON.stringify(result.content));
      add({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: call, name: "align", arguments: {} }], stopReason: "toolUse" } });
      add({ type: "message", message: { role: "toolResult", toolCallId: call, toolName: "align", isError: false, ...result } });
    };
    const written = () => writeFileSync(chatFile, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    add({ type: "custom", customType: "worktrees", data: { version: 1, trees: [{ path: checkout, branch: b.branch, base, baseBranch: fx.target, status: "active", session: id, how: "created", at: 1 }] } });
    await aligns(...card);
    /** What the card has open, and how many of them the chat's row counts, as waiting or as its number. */
    const openOnCard = async () => {
      const scan = await readAlignScan(chatFile, statSync(chatFile).size, null);
      const d = foldAlignments(readFileSync(chatFile, "utf8").trim().split("\n").map((l) => JSON.parse(l))).docs[0]!;
      return { waits: (scan.summary?.openQuestions ?? 0) + (scan.open?.questions ?? 0), open: openQuestionsOf(d).map((q) => q.topic), fixes: d.questions.map((q) => q.fix?.step) };
    };
    /** The drafts, committed with a note on each promise. */
    const noted = () => {
      fx.noteDraft(checkout, "doc");
      for (const promise of ["§b/doc", "§a/top"]) draftTool(checkout, "evidence", "doc", "--id", promise, "--by", "chat", "--verification", "checked by hand", "--note", "--write");
      git(checkout, ["add", "--", DRAFTS]);
      git(checkout, ["commit", "-q", "-m", "doc: its spec draft"]);
      assert.equal(clean(checkout), "");
    };
    const promise = (file: string) => readFileSync(join(claims, file), "utf8");

    // 3. In the reply that shows the card: each promise says what was built and that it isn't settled, and the mark.
    readiness.configureReadiness({
      asksUser: () => ({ turnId: last, asks: true }),
      nudge: async (_path, text) => void nudges.push(text),
      served: async () => true,
      processStart: 0,
      landing: fileLandingStore(() => join(dirname(chatFile), "landing.json")),
    });
    const DOC_OPEN = `# §b/doc\n\n${BUILT} ${DOC_SENTENCE}\n`, TOP_OPEN = `# §a/top\n\n${TOP_BUILT} ${TOP_SENTENCE}\n`;
    const read = async () => {
      const align = (await readAlignScan(chatFile, statSync(chatFile).size, null)).summary;
      const row: SessionSummary = { id, path: chatFile, cwd: checkout, title: "t", createdAt: "", lastActiveAt: at, model: null, live: null, busy: false, origin: "web", archived: false, ...(align ? { align } : {}) };
      readiness.readinessOverlay(row);
      await readiness.readinessIdle();
      return { row, tree: reading() };
    };
    /** Marked done with `left` differences not settled, and Ready to land with the card as it is. */
    const mark = async (left: number) => {
      const head = git(checkout, ["rev-parse", "HEAD"]).trim(), unchecked = left ? checkedMarkLine(left) : undefined;
      const marked = await readiness.markBranch((await read()).row, { action: "done", path: checkout, branch: b.branch, commit: head, ...(unchecked ? { unchecked } : {}) });
      assert.equal(marked.status, 200, JSON.stringify(marked.body));
      if (unchecked) assert.ok(marked.body.ok && marked.body.text.includes(`Its row says: "${checkedLine(unchecked)}".`), JSON.stringify(marked.body));
      const ready = await until("Ready to land", async () => {
        const t = (await read()).tree;
        assert.doesNotMatch(`${t?.reason} ${t?.notReady ?? ""}`, /question|answer|align/i, "the open question holds nothing");
        return t?.landing?.state === "ready" ? t : null;
      }, 15_000);
      assert.equal(ready.landing?.commit, head);
      assert.equal(ready.mark?.unchecked, unchecked);
      assert.deepEqual(ready.landing?.docs?.problems ?? [], []);
    };
    try {
      fx.editDraft(checkout, "doc", `${BUILT} ${DOC_SENTENCE}`);
      writeFileSync(join(claims, "a/top.md"), TOP_OPEN);
      noted();
      says("assistant", "Two places differ from what you agreed. They are on the card, and you may leave them.");
      written();
      await mark(2);
      assert.deepEqual(await openOnCard(), { waits: 0, open: ["Word export", "History"], fixes: [undefined, undefined] }, "the card is open, and the chat doesn't wait for it");

      // 4. The user's answers, and what the chat does about them.
      const decides = (q: string, decision: string, reason: string) => aligns({ op: "decide", q, decision, basis: "stated", by: "user", reason });
      const decision = (id: string, statement: string, reason: string) => draftTool(checkout, "decision", "doc", "--id", id, "--decision", JSON.stringify({ statement, basis: "stated", by: "user", reason, recordedBy: "chat" }), "--write");
      /** A worker's change, checked again by another: until it is found to match, the promise says it isn't settled. */
      const changed = async (q: string, app: string, subject: string, file: string, open: string, id: string) => {
        await aligns({ op: "fix", q, step: "sent", worker: "Builder" });
        writeFileSync(join(checkout, "src/app.txt"), app);
        git(checkout, ["commit", "-q", "-m", subject, "src/app.txt"]);
        await aligns({ op: "fix", q, step: "fixed", worker: "Builder" });
        written();
        await until("the fix's commit takes the mark back", async () => !(await read()).tree?.mark, 15_000);
        assert.equal(promise(file), open, "the promise says it isn't settled until the change is checked again");
        writeFileSync(report, `${REPORT}\nRechecked by checker after the fix: ${id} met.\n`);
        await aligns({ op: "fix", q, step: "matches", worker: "Checker" });
      };
      const list = `Replies are message ids in chat ${id}.\n\n- A1. You said (u1): "export to PDF and Word"\n`, listed = (more: string) => writeFileSync(join(checkout, DRAFTS, "doc", "agreed.md"), list + more);
      if (mode === "half-answered") {
        says("user", "al_1: my answers: 1a.");
        await decides("q1", "Accept PDF only", "PDF is enough.");
        says("assistant", "Noted. One is open, so nothing is changed yet.");
      } else if (mode === "go-ahead-open") {
        says("user", "al_1: my answers: 1b. Finish with what we decided, leave the rest open.");
        await decides("q1", "Add Word", "It is what you agreed.");
        await aligns({ op: "status", to: "implementing" });
        await changed("q1", WORD_FIXED_APP, "fix: add Word export", "b/doc.md", DOC_OPEN, "§b/doc");
        fx.editDraft(checkout, "doc", AGREED);
        decision("§b/doc", "Add Word", "It is what you agreed.");
        listed(`- A2. You said (u2): "Add Word".\n`);
      } else if (mode === "every-answer") {
        says("user", "al_1: my answers: 1a, 2b.");
        await decides("q1", "Accept PDF only", "PDF is enough.");
        await decides("q2", "Keep 30 days", "30 days was agreed.");
        fx.editDraft(checkout, "doc", BUILT);
        decision("§b/doc", "Accept PDF only", "PDF is enough.");
        await changed("q2", FIXED_APP, "fix: keep 30 days of history", "a/top.md", TOP_OPEN, "§a/top");
        writeFileSync(join(claims, "a/top.md"), `# §a/top\n\n${TOP_AGREED}\n`);
        decision("§a/top", "Keep 30 days", "30 days was agreed.");
        listed(`- A2. You accepted (u2, "Accept PDF only"): PDF only.\n- A3. You said (u2): "Keep 30 days".\n`);
      }
      const acted = mode === "go-ahead-open" || mode === "every-answer";
      if (acted) {
        noted();
        says("assistant", "Done, and marked done again.");
      }
      written();
      const conversation = readFileSync(chatFile, "utf8");
      // Marked again with the new count; without it, the first mark stands.
      if (acted) await mark(mode === "every-answer" ? 0 : 1);
      else assert.equal((await read()).tree?.mark?.unchecked, checkedMarkLine(2), "an answer nobody acted on leaves the mark and its count");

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
      assert.equal(fx.fileAt(tip, "src/app.txt"), expectedApp, "a landing makes no fix by itself");
      const official = [fx.fileAt(tip, ".sova/spec/claims/b/doc.md"), fx.fileAt(tip, ".sova/spec/claims/a/top.md")];
      const decided = [docRec, topRec].map((r) => (r?.decisions ?? []).map((d: { statement: string }) => d.statement));
      if (mode === "go-ahead-open") {
        assert.deepEqual(official, [`# §b/doc\n\n${AGREED}\n`, TOP_OPEN], "the change says what was agreed again; the one left open isn't settled");
        assert.deepEqual(decided, [["Add Word"], []], "the one left open is never recorded as a decision");
        assert.deepEqual(await openOnCard(), { waits: 0, open: ["History"], fixes: ["matches", undefined] });
      } else if (mode === "every-answer") {
        assert.deepEqual(official, [`# §b/doc\n\n${BUILT}\n`, `# §a/top\n\n${TOP_AGREED}\n`], "no fixed sentence is left");
        assert.deepEqual(decided, [["Accept PDF only"], ["Keep 30 days"]], "both answers are on their promises");
        assert.deepEqual(await openOnCard(), { waits: 0, open: [], fixes: [undefined, "matches"] });
      } else {
        assert.deepEqual(official, [DOC_OPEN, TOP_OPEN], "each promise lands saying what was built and that it isn't settled");
        assert.deepEqual(decided, [[], []], "no answer counts as accepted by a landing");
        assert.deepEqual(await openOnCard(), { waits: 0, open: mode === "half-answered" ? ["History"] : ["Word export", "History"], fixes: [undefined, undefined] }, "the card stays as it was");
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

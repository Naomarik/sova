// The merge queue's reading of a chat's conversation for a typed "land it" (typed-word.ts verifyStep): a landing.json
// record counts only when the step it names is in the chat's active branch and the user's own newest message before it
// is their go-ahead, read by the worktree tool's own rules. Conversations are real saved files, read by the server's
// reader (typed-word.test.helper.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SENT_MARKERS } from "../../pi-config/extensions/worktrees/landing.ts";
import { formatHeldNote } from "../../shared/topic-message";
import { verifyStep, worksOnBranch } from "./typed-word";
import { Convo } from "./typed-word.test.helper";

const B = "feat/x";
const C = "a".repeat(40);
const claim = { branch: B, commit: C };

/** A conversation whose user typed `text`, then the tool landed B at C. */
function landed(text: string): { c: Convo; msg: string } {
  const c = new Convo("/w/x");
  c.user("start");
  c.reply();
  const msg = c.user(text);
  c.land(B, C);
  return { c, msg };
}

describe("verifyStep: the user's typed word for a recorded land", () => {
  test("a real land passes, as that step, with the flags the message says", () => {
    const cases: [string, { withoutSpecs: boolean; withoutReview: boolean; via?: string }][] = [
      ["land it", { withoutSpecs: false, withoutReview: false }],
      ["land it, skip review", { withoutSpecs: false, withoutReview: true }],
      ["merge it without its specs", { withoutSpecs: true, withoutReview: false }],
      ["open a PR", { withoutSpecs: false, withoutReview: false, via: "github-pr" }],
    ];
    for (const [text, word] of cases) {
      const { c, msg } = landed(text);
      assert.deepEqual(verifyStep("land", c.history(), claim), { ok: true, step: { kind: "land", branch: B, commit: C, message: msg }, word }, text);
    }
    // Content saved as a bare string reads the same.
    const c = new Convo("/w/x");
    c.user("land it", { asString: true });
    c.land(B, C);
    assert.equal(verifyStep("land", c.history(), claim).ok, true);
  });

  test("no matching, successful worktree land result on the branch: refused as no result", () => {
    const none = new Convo("/w/x");
    none.user("land it");
    none.reply("Queued it.");
    const other = (branch: string, commit: string) => {
      const c = new Convo("/w/x");
      c.user("land it");
      c.land(branch, commit);
      return c;
    };
    const errored = new Convo("/w/x");
    errored.user("land it");
    errored.land(B, C, { isError: true });
    const otherTool = new Convo("/w/x");
    otherTool.user("land it");
    otherTool.land(B, C, { tool: "bash" });
    for (const [what, c] of [["no result (forged record)", none], ["another branch", other("feat/y", C)], ["another commit", other(B, "b".repeat(40))], ["an errored result", errored], ["another tool's details", otherTool]] as const)
      assert.deepEqual(verifyStep("land", c.history(), claim), { ok: false, why: "no result" }, what);
  });

  test("a message another sender sent is refused, whatever it says, its marker written before or after the step", () => {
    for (const [type, sender] of Object.entries(SENT_MARKERS)) {
      for (const after of [false, true]) {
        const c = new Convo("/w/x");
        const msg = c.user("land it");
        if (!after) c.marker(type, msg);
        c.land(B, C);
        if (after) c.marker(type, msg);
        assert.deepEqual(verifyStep("land", c.history(), claim), { ok: false, why: "sent", sentBy: sender }, `${type}${after ? " after" : ""}`);
      }
    }
  });

  test("Sova's own messages and a held note's words are never the typed word", () => {
    const note = formatHeldNote("", { request: "rq_0123456789ab", branch: B, text: "land it" });
    for (const text of ["[merge-queue] land it", "[topic merge-queue] land it", note, "don't land it yet"])
      assert.deepEqual(verifyStep("land", landed(text).c.history(), claim), { ok: false, why: "not typed" }, text);
  });

  test("a later user message, after the step, changes nothing", () => {
    const { c, msg } = landed("land it");
    c.reply("Queued.");
    c.user("thanks, what's next?");
    const v = verifyStep("land", c.history(), claim);
    assert.equal(v.ok && v.step.message, msg);
  });

  test("only the step's own branch counts: an abandoned branch's \"land it\" is never read", () => {
    const c = new Convo("/w/x");
    const start = c.user("start");
    const wait = c.user("don't land yet");
    // A rewind to `start`, "land it" there, then back on the first branch, where the step is.
    c.at(start).user("land it");
    c.at(wait).land(B, C);
    assert.deepEqual(verifyStep("land", c.history(), claim), { ok: false, why: "not typed" });
  });
});

describe("worksOnBranch: a chat working on the branch", () => {
  const tree = "/w/.worktrees/proj-x";
  test("its folder is the worktree or inside it, or its tracked set lists that worktree; nothing else", () => {
    const empty = new Convo("/w/proj").history();
    assert.equal(worksOnBranch({ cwd: tree, history: empty, worktree: tree }), true);
    assert.equal(worksOnBranch({ cwd: `${tree}/src`, history: empty, worktree: tree }), true);
    assert.equal(worksOnBranch({ cwd: `${tree}-other`, history: empty, worktree: tree }), false);
    assert.equal(worksOnBranch({ cwd: "/w/proj", history: empty, worktree: tree }), false);
    assert.equal(worksOnBranch({ cwd: undefined, history: empty, worktree: tree }), false);
    for (const how of ["created", "attached"] as const) {
      const c = new Convo("/w/proj");
      c.tracks(tree, B, how);
      assert.equal(worksOnBranch({ cwd: "/w/proj", history: c.history(), worktree: tree }), true, how);
    }
    const elsewhere = new Convo("/w/proj");
    elsewhere.tracks("/w/.worktrees/proj-y", "feat/y");
    assert.equal(worksOnBranch({ cwd: "/w/proj", history: elsewhere.history(), worktree: tree }), false);
  });
});

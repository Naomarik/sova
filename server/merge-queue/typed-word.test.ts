// The merge queue's reading of a chat's conversation for a typed "land it" (typed-word.ts verifyStep): a landing.json
// record counts only when the step it names is in the chat's active branch and the user's own newest message before it
// is their go-ahead, read by the worktree tool's own rules. Conversations are real saved files, read by the server's
// reader (typed-word.test.helper.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SENT_MARKERS } from "../../pi-config/extensions/worktrees/landing.ts";
import { formatHeldNote } from "../../shared/topic-message";
import { verifyReorder, verifyStep, worksOnBranch } from "./typed-word";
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

describe("verifyStep: a go-ahead for several branches, its order from the chat's action and the user's words", () => {
  const A = { branch: "feat/a", commit: "a".repeat(40) };
  const Bb = { branch: "feat/b", commit: "b".repeat(40) };
  const Cc = { branch: "feat/c", commit: "c".repeat(40) };
  const setOf = (text: string, set: { branch: string; commit: string }[], order?: "strict" | "any") => {
    const c = new Convo("/w/proj");
    const msg = c.user(text);
    c.landSet(set, order);
    return { c, msg };
  };
  const steps = (msg: string, set: { branch: string; commit: string }[]) => set.map((b) => ({ kind: "land", branch: b.branch, commit: b.commit, message: msg }));
  const flags = { withoutSpecs: false, withoutReview: false };

  test("the set and its order are the result's: one step per branch, the chat's order kept", () => {
    const { c, msg } = setOf("land them", [Bb, A], "strict");
    // The record names the set (any order of it); the result's order is what counts.
    const v = verifyStep("land", c.history(), { ...A, set: [A, Bb] });
    assert.deepEqual(v, { ok: true, step: steps(msg, [A])[0], word: flags, steps: steps(msg, [Bb, A]), landing: { set: [Bb, A], order: "strict" } });
    const any = setOf("land both", [A, Bb], "any");
    assert.deepEqual(verifyStep("land", any.c.history(), { ...A, set: [A, Bb] }).ok && (verifyStep("land", any.c.history(), { ...A, set: [A, Bb] }) as { landing?: unknown }).landing, { set: [A, Bb], order: "any" });
  });

  test("the user's words override the chat's: \"any order\", \"in order\", \"c then a\"", () => {
    const get = (text: string, order: "strict" | "any" | undefined) => {
      const { c } = setOf(text, [A, Bb, Cc], order);
      const v = verifyStep("land", c.history(), { ...A, set: [A, Bb, Cc] });
      assert.ok(v.ok, text);
      return v.landing!;
    };
    assert.equal(get("land them all in any order", "strict").order, "any");
    assert.equal(get("land them in order", "any").order, "strict");
    const seq = get("land c then a", "any");
    assert.deepEqual(seq.set, [Cc, Bb, A], "the named ones swap the places they held");
    assert.equal(seq.order, "strict");
  });

  test("a record naming another set (one more, one less, another commit) finds no step; a refused result is none", () => {
    const { c } = setOf("land them", [A, Bb], "strict");
    for (const set of [[A], [A, Bb, Cc], [A, { ...Bb, commit: "d".repeat(40) }]]) assert.deepEqual(verifyStep("land", c.history(), { ...set[0]!, set }), { ok: false, why: "no result" }, JSON.stringify(set));
    // The old single-branch claim of the 1st alone is no claim on the set.
    assert.deepEqual(verifyStep("land", c.history(), A), { ok: false, why: "no result" });
    const err = new Convo("/w/proj");
    err.user("land them");
    err.landSet([A, Bb], "strict", { isError: true });
    assert.deepEqual(verifyStep("land", err.history(), { ...A, set: [A, Bb] }), { ok: false, why: "no result" });
  });

  test("a set needs the user's own typed word, as one branch does", () => {
    const { c } = setOf("what's left?", [A, Bb], "strict");
    assert.deepEqual(verifyStep("land", c.history(), { ...A, set: [A, Bb] }), { ok: false, why: "not typed" });
    const sent = new Convo("/w/proj");
    sent.marker("sova-overseer-sent", sent.user("land them"));
    sent.landSet([A, Bb], "strict");
    assert.deepEqual(verifyStep("land", sent.history(), { ...A, set: [A, Bb] }), { ok: false, why: "sent", sentBy: "the Overseer" });
  });

  test("one branch: the older result shape still counts; strict only on the user's words, never the chat's alone", () => {
    const old = new Convo("/w/x");
    const msg = old.user("land it in strict order");
    old.land(B, C);
    assert.deepEqual(verifyStep("land", old.history(), claim), { ok: true, step: { kind: "land", branch: B, commit: C, message: msg }, word: flags, landing: { set: [claim], order: "strict" } });
    const chatOnly = new Convo("/w/x");
    chatOnly.user("land it");
    chatOnly.land(B, C, { word: { order: "strict" } });
    const v = verifyStep("land", chatOnly.history(), claim);
    assert.ok(v.ok && !v.landing, "a plain land it lets others pass, whatever the result says");
  });
});

describe("verifyReorder: the chat's own reorder, by its result", () => {
  const A = { branch: "feat/a", commit: "a".repeat(40) };
  const Bb = { branch: "feat/b", commit: "b".repeat(40) };
  test("found by its id and the same branches; the order is the result's; one branch is refused", () => {
    const c = new Convo("/w/proj");
    c.user("thanks");
    const at = c.reorder("ro_1", [Bb, A], "any");
    assert.deepEqual(verifyReorder(c.history(), { ...Bb, set: [A, Bb], id: "ro_1" }), { ok: true, step: { kind: "reorder", branch: "feat/b", commit: Bb.commit, message: at }, reorder: { set: [Bb, A], order: "any" } });
    assert.deepEqual(verifyReorder(c.history(), { ...Bb, set: [A, Bb], id: "ro_2" }), { ok: false, why: "no result" }, "another id");
    assert.deepEqual(verifyReorder(c.history(), { ...Bb, set: [Bb], id: "ro_1" }), { ok: false, why: "no result" }, "other branches");
    assert.deepEqual(verifyReorder(c.history(), { ...Bb, set: [A, Bb] }), { ok: false, why: "no result" }, "no id");
    const one = new Convo("/w/proj");
    one.reorder("ro_3", [A], "strict");
    assert.deepEqual(verifyReorder(one.history(), { ...A, set: [A], id: "ro_3" }), { ok: false, why: "one branch" });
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

// Run: npx tsx --test server/signals-store.test.ts
// A throwaway PI_CODING_AGENT_DIR in the OS temp dir.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-signals-store-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
after(() => rmSync(agentDir, { recursive: true, force: true }));

const store = await import("./signals-store");
import type { Answer } from "./decide";

const NOW = 1_800_000_000_000;
const asks = (p: number): Answer => ({ type: "boolean", p });
const outcome = (choice: string, confidence: number): Answer => ({ type: "choice", choice, probabilities: {}, confidence });
const stuck = (score: number, confidence: number): Answer => ({ type: "score", score, probabilities: [], confidence });

describe("asks-you cutoff and the restart go (§app.decisions/asks-user)", () => {
  test("the cutoff is 0.85: a courtesy offer at 0.8 is no mark, a real ask at 0.95 is", () => {
    assert.equal(store.ASKS_USER_MIN, 0.85);
    assert.deepEqual(store.signalKinds({ asks_user: asks(0.8) }), []);
    assert.deepEqual(store.signalKinds({ asks_user: asks(0.95) }), ["asks-you"]);
  });

  test("an ask that only wants a restart or merge go is dropped while readiness says a restart is owed", () => {
    const file = join(agentDir, "sova", "signals.json");
    const data = {
      version: 1 as const,
      sessions: {
        r: { turnId: "t", replyAt: 1, at: 2, provider: "jev" as const, model: "m", answers: { asks_user: asks(0.95) }, detail: "Say \"restart now\" when you want the restart.", schema: 2 as const },
        q: { turnId: "t", replyAt: 1, at: 2, provider: "jev" as const, model: "m", answers: { asks_user: asks(0.95) }, detail: "Should the cards fold by default?", schema: 2 as const },
      },
      workers: {},
      stalls: {},
    };
    void file;
    const sig = { at: 2, turnId: "t", provider: "jev" as const, kinds: ["asks-you" as const] };
    const restart = { restartPending: true as const } as never;
    assert.equal(store.withoutRestartAsk({ id: "r", signals: sig, readiness: restart }, data).signals, undefined);
    assert.deepEqual(store.withoutRestartAsk({ id: "r", signals: sig, readiness: undefined }, data).signals, sig, "no restart owed: the ask stays");
    assert.deepEqual(store.withoutRestartAsk({ id: "q", signals: sig, readiness: restart }, data).signals, sig, "a real question stays");
  });
});

describe("a go-ahead ask whose version is queued or landed (§app.decisions/asks-user)", () => {
  const choice = (c: string): Answer => ({ type: "choice", choice: c, probabilities: { [c]: 1 }, confidence: 1 });
  const REPLY = NOW - 60_000;
  const go = { asks_user: asks(0.95), ask_kind: choice("restart-or-merge-go") };
  const turn = (over: Partial<import("./signals-store").StoredTurn> = {}): import("./signals-store").StoredTurn => ({ turnId: "t1", replyAt: REPLY, at: REPLY + 1, provider: "jev", model: "m", answers: go, detail: "Press Land when you're ready.", schema: 3, ...over });
  const sig = (turnId = "t1") => ({ at: REPLY + 1, turnId, provider: "jev" as const, kinds: ["asks-you" as const] });
  /** A store of one session on disk, its ask noted when `trees` covers it, and the row as a listing would then read. */
  function listed(trees: import("./signals-store").AskTree[] | undefined, t = turn(), readiness?: never) {
    const file = join(agentDir, `go-${Math.random().toString(36).slice(2)}.json`);
    const data = store.updateSignals((d) => void (d.sessions.a = t), file);
    const after = store.noteAskSettled({ id: "a", signals: sig(t.turnId) }, trees, data, file, NOW);
    return { file, after, signals: store.withoutRestartAsk({ id: "a", signals: sig(t.turnId), readiness }, after, trees).signals };
  }
  const HEAD = "b".repeat(40);
  const OLD = "a".repeat(40);

  test("a queue entry for an older commit than the reply's head doesn't hide it: a newer commit needs a new Land", () => {
    const trees = [{ merged: false, headAtReply: HEAD, entry: { state: "landed", commit: OLD, began: REPLY - 3_600_000 } }];
    const { signals, after } = listed(trees);
    assert.ok(signals, "the ask stays");
    assert.equal(after.sessions.a!.settled, undefined, "and nothing is noted");
  });

  test("merged, or an entry on its way that covers the reply's head or began after the reply, hides it", () => {
    assert.equal(listed([{ merged: true, headAtReply: HEAD }]).signals, undefined, "merged");
    for (const state of ["queued", "checking", "landed", "pushed"]) assert.equal(listed([{ merged: false, headAtReply: HEAD, entry: { state, commit: HEAD, began: REPLY - 1 } }]).signals, undefined, `${state}, same commit`);
    assert.equal(listed([{ merged: false, entry: { state: "queued", commit: "c".repeat(40), began: REPLY + 1 } }]).signals, undefined, "began after the reply");
  });

  test("an entry that waits on someone or ended covers nothing until noted: cancelled, sent back, a conflict", () => {
    for (const state of ["cancelled", "needs-fix", "conflict", "closed"]) assert.ok(listed([{ merged: false, headAtReply: HEAD, entry: { state, commit: HEAD, began: REPLY + 1 } }]).signals, state);
  });

  test("every worktree must be covered: one still open keeps it listed; a session tracking none notes nothing", () => {
    assert.ok(listed([{ merged: true }, { merged: false, headAtReply: HEAD }]).signals);
    assert.ok(listed([]).signals);
    assert.ok(listed(undefined).signals);
  });

  test("queued or checking hides it from the queue's current view and writes no note: cancelled, or stopped short of landing, the ask is back", () => {
    for (const state of ["queued", "checking"]) {
      const entry = { state, commit: HEAD, began: REPLY - 1 };
      const { file, after, signals } = listed([{ merged: false, headAtReply: HEAD, entry }]);
      assert.equal(signals, undefined, `${state}: hidden`);
      assert.equal(after.sessions.a!.settled, undefined, `${state}: no note`);
      assert.equal(JSON.parse(readFileSync(file, "utf8")).sessions.a.settled, undefined, `${state}: none on disk`);
      for (const next of ["cancelled", "needs-fix", "conflict", "review-flagged"]) {
        const trees = [{ merged: false, headAtReply: HEAD, entry: { ...entry, state: next } }];
        const again = store.noteAskSettled({ id: "a", signals: sig() }, trees, after, file, NOW);
        assert.ok(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: undefined }, again, trees).signals, `${state} then ${next}: back`);
      }
      assert.ok(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: undefined }, after, []).signals, `${state}, then no entry at all: back`);
      assert.ok(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: undefined }, after).signals, `${state}, then no trees known: back`);
    }
  });

  test("one tree landed and one queued hides it, but only every tree landed notes it", () => {
    const landed = { merged: true };
    const queued = { merged: false, headAtReply: HEAD, entry: { state: "queued", commit: HEAD } };
    const mixed = listed([landed, queued]);
    assert.equal(mixed.signals, undefined);
    assert.equal(mixed.after.sessions.a!.settled, undefined);
    assert.equal(store.noteAskSettled({ id: "a", signals: sig() }, [landed, landed], mixed.after, mixed.file, NOW).sessions.a!.settled, NOW);
  });

  test("merged, or a landed or pushed entry that covers it, notes it; an entry for an older commit notes nothing", () => {
    assert.equal(listed([{ merged: true }]).after.sessions.a!.settled, NOW);
    for (const state of ["landed", "pushed"]) {
      assert.equal(listed([{ merged: false, headAtReply: HEAD, entry: { state, commit: HEAD } }]).after.sessions.a!.settled, NOW, `${state}, the reply's head`);
      assert.equal(listed([{ merged: false, headAtReply: HEAD, entry: { state, commit: "c".repeat(40), began: REPLY + 1 } }]).after.sessions.a!.settled, NOW, `${state}, begun after the reply`);
      assert.equal(listed([{ merged: false, headAtReply: HEAD, entry: { state, commit: OLD, began: REPLY - 1 } }]).after.sessions.a!.settled, undefined, `${state}, an older commit`);
    }
  });

  test("once landed and noted, it stays gone: the tree dropped (no readiness), Sova restarted, restartPending cleared, a later entry cancelled", () => {
    const { file } = listed([{ merged: false, headAtReply: HEAD, entry: { state: "landed", commit: HEAD, began: REPLY + 5 } }]);
    // A fresh read from disk, as after a restart, with no readiness and no trees left to read.
    const data = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(typeof data.sessions.a.settled, "number");
    assert.equal(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: undefined }, data).signals, undefined);
    const cancelled = [{ merged: false, entry: { state: "cancelled", commit: HEAD } }];
    assert.equal(store.noteAskSettled({ id: "a", signals: sig() }, cancelled, data, file, NOW + 1).sessions.a!.settled, data.sessions.a.settled, "the note stands");
    assert.equal(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: undefined }, data, cancelled).signals, undefined);
  });

  test("a live cover speaks for the reply it was read for: another turn's record isn't hidden by it", () => {
    const data = { version: 1 as const, sessions: { a: turn({ turnId: "t2" }) }, workers: {}, stalls: {} };
    assert.ok(store.withoutRestartAsk({ id: "a", signals: sig("t1"), readiness: undefined }, data, [{ merged: true }]).signals);
  });

  test("a restart owed hides it; with the restart done and nothing noted, it is back only while unnoted", () => {
    const data = { version: 1 as const, sessions: { a: turn() }, workers: {}, stalls: {} };
    assert.equal(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: { restartPending: true } as never }, data).signals, undefined);
    assert.ok(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: {} as never }, data).signals);
    const noted = { ...data, sessions: { a: turn({ settled: NOW }) } };
    assert.equal(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: {} as never }, noted).signals, undefined, "the restart clearing restartPending doesn't bring it back");
  });

  test("a needs-info ask whose sentence looks like a go stays, on the card's kind; only a record from before the card goes by its sentence", () => {
    const answers = { asks_user: asks(0.95), ask_kind: choice("needs-info") };
    const t = turn({ answers, detail: "Landing still needs your answers." });
    assert.equal(store.isRestartGo(t.detail), true, "the sentence alone would match");
    const { signals, after } = listed([{ merged: true }], t);
    assert.ok(signals, "the card's kind decides");
    assert.equal(after.sessions.a!.settled, undefined);
    assert.equal(store.withoutRestartAsk({ id: "a", signals: sig(), readiness: { restartPending: true } as never }, { version: 1 as const, sessions: { a: t }, workers: {}, stalls: {} }).signals?.kinds[0], "asks-you");
    assert.equal(listed([{ merged: true }], turn({ answers: { asks_user: asks(0.95) }, schema: 2 })).signals, undefined, "a pre-card record");
  });

  test("a newer turn with a new ask replaces the record, and with it the note", () => {
    const { file } = listed([{ merged: true }]);
    const next = store.updateSignals((d) => void (d.sessions.a = turn({ turnId: "t2", replyAt: NOW, at: NOW + 1 })), file);
    assert.ok(store.withoutRestartAsk({ id: "a", signals: sig("t2"), readiness: undefined }, next).signals);
    assert.equal(store.noteAskSettled({ id: "a", signals: sig("t2") }, [{ merged: false, headAtReply: HEAD, entry: { state: "landed", commit: OLD, began: REPLY } }], next, file, NOW).sessions.a!.settled, undefined, "the last landing was of an older version");
  });
});

describe("the turn card's kinds (§app.decisions/attention-signals)", () => {
  const choice = (c: string): Answer => ({ type: "choice", choice: c, probabilities: { [c]: 1 }, confidence: 1 });
  test("asks-you needs a waiting ask kind; an offer or none is no mark, whatever asks_user says", () => {
    assert.deepEqual(store.signalKinds({ asks_user: asks(0.95), ask_kind: choice("approve-risky-action") }), ["asks-you"]);
    assert.deepEqual(store.signalKinds({ asks_user: asks(0.95), ask_kind: choice("optional-offer") }), []);
    assert.deepEqual(store.signalKinds({ asks_user: asks(0.95), ask_kind: choice("none") }), []);
  });
  test("unverified: did what was asked, and names something not run or checked at 0.8 or more", () => {
    const done = { asks_user: asks(0.1), outcome: choice("did-what-was-asked"), ask_kind: choice("none") };
    assert.deepEqual(store.signalKinds({ ...done, claims_unverified: asks(store.UNVERIFIED_MIN) }), ["unverified"]);
    assert.deepEqual(store.signalKinds({ ...done, claims_unverified: asks(store.UNVERIFIED_MIN - 0.01) }), []);
    assert.deepEqual(store.signalKinds({ ...done, outcome: choice("partial-stopped"), claims_unverified: asks(0.99) }), [], "not claimed done");
  });
  test("unverified waits on the user: a look keeps it, a newer turn or 7 idle days clear it; the card rides the wire", () => {
    const t = { turnId: "t", replyAt: NOW - 10, at: NOW, provider: "jev" as const, model: "m", schema: 3 as const, answers: { asks_user: asks(0.1), outcome: choice("did-what-was-asked"), ask_kind: choice("none"), claims_unverified: asks(0.9), left_open: asks(0.3) } };
    const d = { version: 1 as const, workers: {}, stalls: {}, sessions: { u: t } };
    const ctx = { enabled: true, viewing: false, running: false };
    assert.deepEqual(store.signalsOverlay("u", ctx, d)!.card, { outcome: "did-what-was-asked", askKind: "none", claimsUnverified: 0.9, leftOpen: 0.3 });
    assert.deepEqual(store.signalsOverlay("u", { ...ctx, seenAt: NOW + 1 }, d)!.kinds, ["unverified"], "seen keeps it");
    assert.equal(store.signalsOverlay("u", ctx, d, NOW - 10 + store.GUESS_IDLE_MS), undefined, "7 idle days clear it");
  });
});

describe("an open card of differences holds back two guesses (§app.decisions/asks-user)", () => {
  const choice = (c: string): Answer => ({ type: "choice", choice: c, probabilities: { [c]: 1 }, confidence: 1 });
  const ctx = { enabled: true, viewing: false, running: false };
  const kinds = (answers: Record<string, Answer>, optionalCard: boolean) =>
    store.signalsOverlay("u", { ...ctx, optionalCard }, { version: 1 as const, workers: {}, stalls: {}, sessions: { u: { turnId: "t", replyAt: NOW - 10, at: NOW, provider: "jev" as const, model: "m", schema: 3 as const, answers } } }, NOW)?.kinds;
  test("an ask to choose between options and done-not-checked; every other ask, and one of no known kind, still shows", () => {
    const unverified = { asks_user: asks(0.1), outcome: choice("did-what-was-asked"), claims_unverified: asks(0.95) };
    assert.deepEqual(kinds(unverified, false), ["unverified"]);
    assert.equal(kinds(unverified, true), undefined);
    for (const kind of ["choose-between-options", "approve-risky-action", "needs-info", "restart-or-merge-go", undefined]) {
      const answers = { asks_user: asks(0.95), ...(kind ? { ask_kind: choice(kind) } : {}) };
      assert.deepEqual(kinds(answers, false), ["asks-you"], `${kind}, no card`);
      assert.deepEqual(kinds(answers, true), kind === "choose-between-options" ? undefined : ["asks-you"], `${kind}, a card open`);
    }
    // One reply both: with its ask held back, it isn't "done, not checked" instead.
    assert.equal(kinds({ ...unverified, asks_user: asks(0.95), ask_kind: choice("choose-between-options") }, true), undefined);
  });
});

describe("thresholds, applied at read time", () => {
  test("each kind at and just below its threshold", () => {
    assert.deepEqual(store.signalKinds({ stuck: stuck(2, 1) }), [], "a stored stuck answer (the retired question) fires nothing");
    assert.deepEqual(store.signalKinds({ asks_user: asks(store.ASKS_USER_MIN) }), ["asks-you"]);
    assert.deepEqual(store.signalKinds({ asks_user: asks(store.ASKS_USER_MIN - 0.01) }), []);
    assert.deepEqual(store.signalKinds({ asks_user: asks(1), stuck: stuck(2, 1) }), ["asks-you"]);
  });

  test("an old record's failure answers are read by nothing: no kind, no wire field", () => {
    const old = { outcome: outcome("failed", 1), work_failed: asks(1) };
    assert.deepEqual(store.signalKinds(old), []);
    const wire = store.toWire({ turnId: "t", replyAt: 1, at: 2, provider: "jev", model: "m", answers: old });
    assert.deepEqual(Object.keys(wire).sort(), ["at", "kinds", "model", "provider", "turnId"]);
  });

  test("asks_user reaches the wire as a probability; asksUserOf reads it whatever was seen", () => {
    const t = { turnId: "t", replyAt: 1, at: 2, provider: "jev" as const, model: "m", answers: { asks_user: asks(0.8) }, schema: 2 as const };
    assert.equal(store.toWire(t).asksUser, 0.8);
    const data = { version: 1 as const, sessions: { s: t, quiet: { ...t, answers: { stuck: stuck(0, 1) } } }, workers: {}, stalls: {} };
    assert.deepEqual(store.asksUserOf("s", data), { turnId: "t", replyAt: 1, p: 0.8, asks: false });
    assert.equal(store.asksUserOf("quiet", data), undefined, "a turn not asked has no answer");
    assert.equal(store.asksUserOf("nope", data), undefined);
  });

  test("a record from before asks_user came back (every turn was asked, 26-28 Sep) loses that answer on load", () => {
    const f = join(agentDir, "sova", "old-asks.json");
    writeFileSync(f, JSON.stringify({ version: 1, workers: {}, sessions: {
      old: { turnId: "t", replyAt: 1, at: 2, provider: "jev", model: "m", answers: { asks_user: asks(0.99), stuck: stuck(0, 1) }, detail: "Should I?" },
      now: { turnId: "t", replyAt: 1, at: 2, provider: "jev", model: "m", answers: { asks_user: asks(0.99) }, schema: 2 },
    } }));
    const d = store.readSignals(f);
    assert.deepEqual(Object.keys(d.sessions.old!.answers), ["stuck"]);
    assert.deepEqual(store.toWire(d.sessions.old!).kinds, []);
    assert.deepEqual(store.toWire(d.sessions.now!).kinds, ["asks-you"]);
  });
});

test("the digest's words carry the ask's kind, when the card named one (§app.overseer/attention-digest)", () => {
  const choice = (c: string): Answer => ({ type: "choice", choice: c, probabilities: { [c]: 1 }, confidence: 1 });
  const t = (answers: Record<string, Answer>) => ({ turnId: "t", replyAt: 1, at: 2, provider: "jev" as const, model: "m", answers, detail: "Which?", schema: 3 as const });
  const data = { version: 1, workers: {}, stalls: {}, sessions: { k: t({ asks_user: asks(0.95), ask_kind: choice("needs-info") }), n: t({ asks_user: asks(0.95) }) } } as unknown as ReturnType<typeof store.readSignals>;
  assert.deepEqual(store.signalTextOf("k", 3, data), { sentence: "Which?", askKind: "needs-info", stuckWorkers: [] });
  assert.deepEqual(store.signalTextOf("n", 3, data), { sentence: "Which?", stuckWorkers: [] }, "no kind: none is invented");
});

describe("the overlay shows a mark only while it should", () => {
  const file = join(agentDir, "sova", "signals.json");
  store.updateSignals((d) => {
    d.sessions.a = { turnId: "t1", replyAt: NOW - 10, at: NOW, provider: "jev", model: "jev-1", answers: { stuck: stuck(2, 0.9), asks_user: asks(0.95) }, schema: 2 };
    d.sessions.quiet = { turnId: "t1", replyAt: NOW - 10, at: NOW, provider: "jev", model: "jev-1", answers: { stuck: stuck(0.2, 0.9), asks_user: asks(0.1) }, schema: 2 };
  }, file);
  const data = store.readSignals(file);
  const ctx = { enabled: true, viewing: false, running: false };

  test("shown: unseen or seen before the classification; carries raw values and kinds", () => {
    const s = store.signalsOverlay("a", ctx, data)!;
    assert.deepEqual(s.kinds, ["asks-you"]);
    assert.deepEqual(s.stuck, { score: 2, confidence: 0.9 });
    assert.equal(s.provider, "jev");
    assert.ok(store.signalsOverlay("a", { ...ctx, seenAt: NOW - 1 }, data));
  });

  test("hidden: feature off, running, no kind fires, never classified", () => {
    assert.equal(store.signalsOverlay("a", { ...ctx, enabled: false }, data), undefined);
    assert.equal(store.signalsOverlay("a", { ...ctx, running: true }, data), undefined);
    assert.equal(store.signalsOverlay("quiet", ctx, data), undefined);
    assert.equal(store.signalsOverlay("nope", ctx, data), undefined);
  });

  test("stored worker checks still load (old outcome and bare ag_NN records are dropped) and show nowhere", () => {
    const w1 = store.workerKey("p", "ag_1");
    store.updateSignals((d) => {
      d.workers[w1] = { sessionId: "p", workerId: "ag_1", kind: "stuck", at: NOW, provider: "jev", model: "m", answers: { stuck: stuck(2, 1) }, strikes: 2 };
    }, file);
    const raw = JSON.parse(readFileSync(file, "utf8"));
    raw.workers.w2 = { sessionId: "p", kind: "outcome", at: NOW, endedAt: NOW - 5, provider: "jev", model: "m", answers: { outcome: outcome("failed", 0.9), work_failed: asks(1) } };
    raw.workers.ag_05 = { sessionId: "p", kind: "stuck", at: NOW, provider: "jev", model: "m", answers: { stuck: stuck(2, 1) } };
    const legacy = join(agentDir, "sova", "legacy.json");
    writeFileSync(legacy, JSON.stringify(raw));
    const d = store.readSignals(legacy);
    assert.deepEqual(Object.keys(d.workers).sort(), [w1]);
    assert.equal("workerSignalsOverlay" in store, false, "no overlay reads them");
  });

  test("asks-you stays after a look or a view, until the user answers", () => {
    const d = { version: 1 as const, workers: {}, stalls: {}, sessions: {
      both: { turnId: "t", replyAt: NOW - 10, at: NOW, provider: "jev" as const, model: "m", answers: { asks_user: asks(0.9), stuck: stuck(2, 0.9) }, schema: 2 as const },
    } };
    assert.deepEqual(store.signalsOverlay("both", ctx, d)!.kinds, ["asks-you"]);
    assert.deepEqual(store.signalsOverlay("both", { ...ctx, seenAt: NOW + 5 }, d)!.kinds, ["asks-you"], "seen after the reply (01a0edc0)");
    assert.deepEqual(store.signalsOverlay("both", { ...ctx, viewing: true }, d)!.kinds, ["asks-you"], "on screen");
    assert.equal(store.signalsOverlay("both", { ...ctx, running: true }, d), undefined, "the user answered: a turn runs");
    assert.equal(store.signalsOverlay("both", { ...ctx, enabled: false }, d), undefined);
  });

  test("a malformed file or record reads as empty, never throws", () => {
    const bad = join(agentDir, "sova", "bad.json");
    writeFileSync(bad, "{not json");
    assert.deepEqual(store.readSignals(bad), { version: 1, sessions: {}, workers: {}, stalls: {} });
    writeFileSync(bad, JSON.stringify({ version: 1, sessions: { x: { turnId: 3 } }, workers: { y: { kind: "odd" } } }));
    assert.deepEqual(store.readSignals(join(agentDir, "sova", "bad.json")).sessions, {});
  });
});

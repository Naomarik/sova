// The session Spec tab's words: one session's own calls, draft attempts, first lookup and landed
// wording. Pure, so it runs in the unit tier; every state and unknown has one sentence.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionSpecActor, SessionSpecCommandCalls, SessionSpecEvent, SessionSpecToolCalls } from "../../shared/session-spec";
import {
  commandAttemptsLine,
  deliveredWords,
  draftAttemptsLine,
  eventWords,
  firstAnswerIndex,
  gapWords,
  landedWords,
  lookedFirstLine,
  notReadLine,
  shownLine,
  SPEC_EMPTY_EVENTS,
  SPEC_FOOT,
  toolCallsLine,
} from "./session-spec";

const tool = (over: Partial<SessionSpecToolCalls> = {}): SessionSpecToolCalls => ({ attempted: 0, answered: 0, failed: 0, unknown: 0, ...over });
const command = (over: Partial<SessionSpecCommandCalls> = {}): SessionSpecCommandCalls => ({ attempted: 0, failed: 0, unknown: 0, unconfirmed: 0, ...over });
const actor = (over: Partial<SessionSpecActor> = {}): SessionSpecActor => ({
  actor: "parent",
  record: "ok",
  calls: { tool: tool(), command: command() },
  lookedFirst: "no-edit",
  draftEdits: 0,
  events: [],
  landed: { read: "unknown", why: "No landed change names this session." },
  ...over,
});
const at = "2026-12-15T10:04:00.000Z";
const later = "2026-12-15T10:15:00.000Z";

describe("the session Spec tab's call lines", () => {
  test("tool calls: attempted, then answered, failed and unknown, never a combined 'looks'", () => {
    assert.equal(toolCallsLine(tool()), "No spec tool calls.");
    assert.equal(toolCallsLine(tool({ attempted: 3, answered: 2, failed: 1 })), "Spec tool: 3 calls · 2 answered · 1 failed · 0 unknown.");
    assert.equal(toolCallsLine(tool({ attempted: 1, unknown: 1 })), "Spec tool: 1 call · 0 answered · 0 failed · 1 unknown.");
  });

  test("command attempts: failed, unknown and unconfirmed, never answered or confirmed", () => {
    assert.equal(commandAttemptsLine(command()), "No command attempts.");
    const line = commandAttemptsLine(command({ attempted: 3, failed: 1, unknown: 1, unconfirmed: 1 }));
    assert.equal(line, "Spec commands: 3 attempts · 1 failed · 1 unknown · 1 unconfirmed.");
    assert.doesNotMatch(line, /\banswered\b|\bconfirmed\b/i);
  });

  test("draft edits are attempts, never successful writes", () => {
    assert.equal(draftAttemptsLine(0), "No draft attempts.");
    assert.equal(draftAttemptsLine(2), "Draft attempts: 2.");
  });
});

describe("the session Spec tab's first lookup", () => {
  test("an answered tool call before the first edit is a look, with its time and gap", () => {
    const line = lookedFirstLine(actor({ lookedFirst: "before", firstAnswerAt: at, firstEditAt: later, calls: { tool: tool({ attempted: 1, answered: 1 }), command: command() } }), Date.parse(at));
    assert.match(line, /^Looked first: yes\. First answered spec tool call at /);
    assert.match(line, /, 11 minutes before the first recorded edit\.$/);
  });

  test("an edit first is no, and says the answer came after it", () => {
    const line = lookedFirstLine(actor({ lookedFirst: "after", firstAnswerAt: later, firstEditAt: at }), Date.parse(at));
    assert.match(line, /^Looked first: no\. The first recorded edit came first/);
    assert.match(line, /11 minutes after it/);
  });

  test("no look is said only when there was no call, or no call was answered", () => {
    assert.equal(lookedFirstLine(actor({ lookedFirst: "no" })), "Looked first: no. No spec tool call was made.");
    assert.equal(
      lookedFirstLine(actor({ lookedFirst: "no", calls: { tool: tool({ attempted: 2, failed: 2 }), command: command() } })),
      "Looked first: no. No spec tool call was answered.",
    );
    assert.equal(
      lookedFirstLine(actor({ lookedFirst: "no", calls: { tool: tool(), command: command({ attempted: 1, unconfirmed: 1 }) } })),
      "Looked first: no. No spec tool call was made; its command attempts are not answers.",
    );
  });

  test("no confirmed edit is unknown, never 'didn't look'", () => {
    const line = lookedFirstLine(actor({ lookedFirst: "no-edit" }));
    assert.match(line, /^Looked first: unknown\./);
    assert.match(line, /No confirmed edit is recorded/);
    assert.doesNotMatch(line, /didn't look/);
  });

  test("an unknown carries its fixed reason, and a command-only edit is unknown", () => {
    assert.equal(
      lookedFirstLine(actor({ lookedFirst: "unknown", why: "command-unconfirmed" })),
      "Looked first: unknown. Its command attempts' answers are never confirmed.",
    );
    assert.equal(
      lookedFirstLine(actor({ lookedFirst: "unknown", why: "answer-missing" })),
      "Looked first: unknown. A spec tool call's result isn't on the saved record.",
    );
    assert.match(lookedFirstLine(actor({ lookedFirst: "unknown" })), /doesn't settle it/);
  });

  test("a missing time still says the order, never invents a clock", () => {
    const line = lookedFirstLine(actor({ lookedFirst: "before" }), Date.parse(at));
    assert.match(line, /time wasn't recorded/);
  });

  test("gaps read as minutes, then hours; a missing side is null", () => {
    assert.equal(gapWords(at, later), "11 minutes");
    assert.equal(gapWords(at, "2026-12-15T12:04:00.000Z"), "2 hours");
    assert.equal(gapWords(at, undefined), null);
    assert.equal(gapWords("not a time", later), null);
  });
});

describe("the session Spec tab's timeline", () => {
  test("a delivered answer names its counts, never a promise id", () => {
    assert.equal(deliveredWords({ whole: 1, clipped: 1, titleOnly: 1 }), "1 whole · 1 part · 1 title only");
    assert.equal(deliveredWords({ whole: 0, clipped: 0, titleOnly: 0 }), "no promise wording delivered");
  });

  test("each read state has its own words; a command is never an answer", () => {
    const whole: SessionSpecEvent = { kind: "read", source: "tool", at, outcome: "answer", delivered: { whole: 2, clipped: 0, titleOnly: 0 } };
    assert.deepEqual(eventWords(whole), { title: "Read 2 promises", meta: "Spec tool · 2 whole" });
    assert.deepEqual(eventWords({ ...whole, outcome: "failure", delivered: { whole: 0, clipped: 0, titleOnly: 0 } }), {
      title: "Spec tool call failed",
      meta: "Spec tool · refusal or error",
    });
    assert.deepEqual(eventWords({ kind: "read", source: "tool", outcome: "unknown", delivered: { whole: 0, clipped: 0, titleOnly: 0 } }), {
      title: "Spec tool call",
      meta: "Spec tool · answer unknown, no result recorded",
    });
    assert.deepEqual(eventWords({ kind: "read", source: "command", outcome: "failure" }), { title: "Spec command failed", meta: "Command attempt · failed" });
    assert.deepEqual(eventWords({ kind: "read", source: "command", outcome: "unknown" }), { title: "Spec command", meta: "Command attempt · no result recorded" });
    assert.deepEqual(eventWords({ kind: "read", source: "command", outcome: "unconfirmed" }), { title: "Ran a spec command", meta: "Command attempt · answer not confirmed" });
  });

  test("a title-only answer is still an answer, and a search with no ids says so", () => {
    const titled = eventWords({ kind: "read", source: "tool", outcome: "answer", delivered: { whole: 0, clipped: 0, titleOnly: 1 } });
    assert.equal(titled.title, "Read 1 promise");
    assert.equal(titled.meta, "Spec tool · 1 title only");
    const searched = eventWords({ kind: "read", source: "tool", outcome: "answer", delivered: { whole: 0, clipped: 0, titleOnly: 0 } });
    assert.equal(searched.title, "Searched the spec");
    assert.equal(searched.meta, "Spec tool · no promise wording delivered");
  });

  test("the first confirmed edit is marked and maps counts, never a path", () => {
    assert.deepEqual(eventWords({ kind: "edit", at, first: true, mapped: 1, promises: 248 }), {
      title: "First recorded edit",
      meta: "maps 1 of 248 promises",
      first: "edit",
    });
    assert.equal(eventWords({ kind: "edit", at, first: true, why: "mapping-not-read" }).meta, "mapping not read");
    assert.equal(eventWords({ kind: "edit", at, first: true, why: "no-path" }).meta, "no file named");
    assert.equal(eventWords({ kind: "edit", at, first: true, why: "outside-project" }).meta, "outside this project");
    // No path or id in any variant.
    assert.doesNotMatch(eventWords({ kind: "edit", at, first: true, mapped: 3, promises: 248 }).meta, /[/.]/);
  });

  test("draft edits are attempts; an unconfirmed draft edit is named, never counted", () => {
    assert.deepEqual(eventWords({ kind: "draft", at }), { title: "Edited a spec draft", meta: "Draft edit · an attempt, not an update" });
    assert.equal(eventWords({ kind: "draft", at, first: true }).first, "edit");
    assert.deepEqual(eventWords({ kind: "edit-unconfirmed", at, draft: true, why: "no-result" }), {
      title: "Draft edit not confirmed",
      meta: "Draft edit · The saved record holds no result.",
    });
  });

  test("a landing says its time and wording state, never a revision", () => {
    assert.deepEqual(eventWords({ kind: "landing", at, wording: "updated", updated: 2 }), {
      title: "Landed by this chat",
      meta: "Landing · 2 promises' wording updated",
    });
    assert.equal(eventWords({ kind: "landing", at, wording: "neutral", updated: 0 }).meta, "Landing · No wording changed");
    assert.equal(eventWords({ kind: "landing", at, wording: "unknown", updated: 0 }).meta, "Landing · Wording wasn't read");
    assert.equal(eventWords({ kind: "landing", at, wording: "updated", updated: 1 }, { actor: "worker" }).title, "Landed by this worker");
  });

  test("the first answer is found in recorded order, whatever its source", () => {
    const events: SessionSpecEvent[] = [
      { kind: "read", source: "command", at, outcome: "unconfirmed" },
      { kind: "edit", at, first: true },
      { kind: "read", source: "tool", at: later, outcome: "answer", delivered: { whole: 1, clipped: 0, titleOnly: 0 } },
    ];
    assert.equal(firstAnswerIndex(events), 2);
    assert.equal(eventWords(events[2]!, { firstAnswer: true }).first, "answer");
    assert.equal(firstAnswerIndex([events[0]!, events[1]!]), -1);
  });
});

describe("the session Spec tab's landed wording", () => {
  test("a linked landing reads updated, neutral and unknown counts, with the landing denominator", () => {
    assert.deepEqual(landedWords({ read: "ok", landings: 3, counts: { updated: 2, neutral: 1, unknown: 0 } }), {
      state: "updated",
      line: "Landed wording: 2 updated · 1 neutral · 0 unknown",
      sub: "3 landed changes touched a promise.",
    });
  });

  test("no update and no unknown is neutral; any unknown is unknown", () => {
    assert.equal(landedWords({ read: "ok", landings: 2, counts: { updated: 0, neutral: 2, unknown: 0 } }).state, "neutral");
    assert.equal(landedWords({ read: "ok", landings: 2, counts: { updated: 0, neutral: 1, unknown: 1 } }).state, "unknown");
    assert.equal(landedWords({ read: "ok", landings: 2, counts: { updated: 1, neutral: 0, unknown: 1 } }).state, "updated");
  });

  test("a link with no mapped promise is a known zero, with its reason", () => {
    assert.deepEqual(landedWords({ read: "ok", landings: 0, counts: { updated: 0, neutral: 0, unknown: 0 }, why: "Its landed changes touched no promise's mapped code." }), {
      state: "none",
      line: "Landed wording: Its landed changes touched no promise's mapped code.",
    });
  });

  test("no link is not known; an unreadable history is not read", () => {
    assert.deepEqual(landedWords({ read: "unknown", why: "No landed change names this session." }), {
      state: "not-known",
      line: "Landed wording: not known. No landed change names this session.",
    });
    assert.deepEqual(landedWords({ read: "not-read", why: "The history couldn't be read." }), {
      state: "not-read",
      line: "Landed wording: not read. The history couldn't be read.",
    });
  });
});

test("the empty, not-read, pager and foot lines are shared, stable sentences", () => {
  assert.equal(SPEC_EMPTY_EVENTS, "No spec activity in this session's saved record.");
  assert.match(SPEC_FOOT, /This session only\./);
  assert.match(notReadLine("This session's files are on another device."), /^Not read\. /);
  assert.equal(shownLine(25, 100), "25 of 100 shown");
});

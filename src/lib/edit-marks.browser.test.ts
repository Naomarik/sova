// Run: pnpm test src/lib/edit-marks.browser.test.ts
// The marks a chat's rows read (§app.extensions/edit-refused): one read for all its views, read again when the feed names
// the chat, and a line for each helper's refusal where the chat stood, the same row object for its life.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, createSignal } from "solid-js";
import type { EditMark, SessionEdits } from "../../shared/edit-asks";
import type { TranscriptItem } from "../../shared/protocol";

const PATH = "/s/2026_chat-1.jsonl";
const mark = (over: Partial<EditMark>): EditMark => ({ id: "chat-1.1", callId: "call_1", tool: "edit", ext: "guard", title: "Guard", file: "a.md", at: "2026-12-01T10:00:00Z", state: "refused", reason: "No.", ...over });
let answer: SessionEdits = { edits: [mark({}), mark({ id: "chat-1.2", callId: "call_2", state: "unchecked", why: "it's off" })], helpers: [], canAllow: true, on: ["guard"] };
let reads = 0;
globalThis.fetch = (async () => (reads++, Response.json(answer))) as typeof fetch;
const { canAllowEdit, createHelperRefusalRows, editMarksOf, editWasRefused, helperRefusalOf, holdEditMarks, noteEditMarks } = await import("./edit-marks");
const settle = () => new Promise((r) => setTimeout(r, 5));
const row = (id: string): TranscriptItem => ({ id, kind: "assistant-text", text: id }) as TranscriptItem;

test("a call reads as refused only from Sova's record of that call in that chat", async () => {
  assert.equal(editWasRefused(PATH, "call_1"), false, "no view holds it: nothing is known");
  const end = createRoot((dispose) => (holdEditMarks(PATH), holdEditMarks(PATH), dispose));
  await settle();
  assert.equal(reads, 1, "two views, one read");
  assert.deepEqual(["call_1", "call_2", "call_3", undefined].map((c) => editWasRefused(PATH, c)), [true, false, false, false]);
  assert.equal(editWasRefused("/s/other.jsonl", "call_1"), false);
  assert.equal(editMarksOf(PATH, "call_2")[0]!.why, "it's off");
  assert.deepEqual([canAllowEdit(PATH, "guard"), canAllowEdit(PATH, "gone")], [true, false], "only of an extension that is on");
  answer = { ...answer, edits: [mark({ state: "allowed" })] };
  noteEditMarks({ type: "edit_marks_changed", sessions: ["other"] });
  await settle();
  assert.equal(reads, 1);
  noteEditMarks({ type: "edit_marks_changed", sessions: ["other", "chat-1"] });
  await settle();
  assert.equal(editMarksOf(PATH, "call_1")[0]!.state, "allowed");
  // An extension turned off: any chat's may have gone, and a mark that is as it was stays the same object, so what its row says stays.
  const before = editMarksOf(PATH, "call_1")[0];
  answer = { ...answer, edits: [mark({ state: "allowed" })], on: [] };
  noteEditMarks({ type: "edit_marks_changed", sessions: "all" });
  await settle();
  assert.equal(canAllowEdit(PATH, "guard"), false);
  assert.equal(editMarksOf(PATH, "call_1")[0], before);
  end();
  assert.deepEqual(editMarksOf(PATH, "call_1"), [], "nothing kept once no view is open");
});

test("a call id used again: each saved row has its own reply's marks, a streaming one the newest", async () => {
  answer = { edits: [mark({ id: "chat-1.1", callId: "call_0", entry: "e1" }), mark({ id: "chat-1.2", callId: "call_0", entry: "e2", state: "unchecked" })], helpers: [], canAllow: true, on: ["guard"] };
  await createRoot(async (dispose) => {
    holdEditMarks(PATH);
    await settle();
    const of = (row?: string) => editMarksOf(PATH, "call_0", row).map((m) => m.id);
    assert.deepEqual([of("e1:1"), of("e2:0"), of("e3:0"), of()], [["chat-1.1"], ["chat-1.2"], [], ["chat-1.2"]]);
    assert.deepEqual(["e1:1", "e2:0"].map((r) => editWasRefused(PATH, "call_0", r)), [true, false]);
    dispose();
  });
});

test("a helper's refusal is one line where its chat stood, kept as rows arrive", async () => {
  answer = { edits: [], canAllow: true, on: ["guard"], helpers: [{ ...mark({ id: "h.1" }), session: { id: "h", path: "/s/h.jsonl", name: "w1", open: "ag_01" }, after: "e1" }] };
  await createRoot(async (dispose) => {
    holdEditMarks(PATH);
    const [items, setItems] = createSignal<TranscriptItem[]>([row("e1:0"), row("e2:0")]);
    const rows = createHelperRefusalRows(items, () => PATH);
    await settle();
    const ids = () => rows()!.map((r) => r.id);
    assert.deepEqual(ids(), ["e1:0", "edit-refusal:h.1", "e2:0"]);
    const line = rows()![1]!;
    assert.equal(line.text, "Guard refused w1's edit of a.md");
    assert.equal(helperRefusalOf(PATH, line.id)!.session.open, "ag_01");
    setItems((l) => [...l, row("e3:0")]);
    assert.deepEqual(ids(), ["e1:0", "edit-refusal:h.1", "e2:0", "e3:0"]);
    assert.equal(rows()![1], line);
    dispose();
  });
});

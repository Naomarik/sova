// Archive with Undo (lib/session-actions archiveWithUndo), the one path the sidebar's drop on Archive, the archive key
// and the palette's Archive share: the server's answer reaches the toast whole.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { archiveWithUndo } from "./session-actions";
import { dismissToast, toasts } from "./ui-state";

const realFetch = globalThis.fetch;
let answer: { status: number; body: unknown };
beforeEach(() => {
  globalThis.fetch = (async () => new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } })) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const t of toasts()) dismissToast(t.id);
});

/** Archives /s/a.jsonl, the server answering `body`: whether it landed, how the row settled, and the last toast. */
async function archive(body: unknown, status = 200) {
  answer = { status, body };
  const settled: string[] = [];
  const landed = await archiveWithUndo({ path: "/s/a.jsonl", archivedProject: null, orgProject: null }, () => ({
    commit: (deleted) => void settled.push(deleted ? "deleted" : "archived"),
    rollback: () => void settled.push("rolled back"),
  }));
  const toast = toasts().at(-1);
  return { landed, settled, text: toast?.text, undo: toast?.action?.label };
}

describe("archiveWithUndo says what the server did", () => {
  const cases: [string, unknown, number, Awaited<ReturnType<typeof archive>>][] = [
    ["archived", {}, 200, { landed: true, settled: ["archived"], text: "Archived. Find it under Archive.", undo: "Undo" }],
    [
      "archived, but not compressed yet",
      { notCompressed: true },
      200,
      { landed: true, settled: ["archived"], text: "Archived. Find it under Archive. It couldn't be compressed yet; Sova tries again in the background.", undo: "Undo" },
    ],
    ["never sent, so deleted", { deleted: true }, 200, { landed: true, settled: ["deleted"], text: "Deleted. It had no messages, so there was nothing to archive.", undo: undefined }],
    ["refused", { error: "It is open in a terminal." }, 409, { landed: false, settled: ["rolled back"], text: "Couldn't archive this session. It is open in a terminal.", undo: undefined }],
  ];
  for (const [name, body, status, want] of cases)
    test(name, async () => {
      assert.deepEqual(await archive(body, status), want);
    });
});

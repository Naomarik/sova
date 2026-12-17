// A message keeps its header while its turn runs and once it settles (§app.extensions/senders): the running turn
// (LiveEntries) and the settled transcript (HistoryItems) draw the same message, typed on this computer's own page while
// an extension asks for senders (its `sova-member-sent` marker says `operator`), and its `.message-author` must read the
// same in both. Outside App there is no list declaration (NO_LIST_PLACE), the condition the bug showed under: the
// settled row read "From another computer" (this file, run on the code before the fix, fails with exactly that). Drawn with Solid's SSR build (src/lib/align-card-ssr.mjs), as
// work-run-handover.test.ts draws its turn.
//
// Left out: a message a linked computer typed. The running view isn't told who typed it, so it reads "You" until the
// turn settles and "From {name}" after; that fix (a sender on the live entry) was set for later.
import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString, renderToStringAsync } = await import("solid-js/web");
const { LiveEntries, HistoryItems } = await importSsr(new URL("../components/Thread.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
type TranscriptItem = import("../../shared/protocol").TranscriptItem;
type LiveState = import("./live").LiveState;

const AT = "2026-02-01T10:00:00.000Z";
const TEXT = "Rename the helper";

const running = {
  entries: [
    // The reply's text is left out: Markdown draws only in a browser, and the header is the user row's own.
    { kind: "user", text: TEXT, state: "delivered", images: [], started: true },
  ],
  tools: {},
  running: true,
  activity: null,
  stopping: false,
} as unknown as LiveState;

const settled: TranscriptItem[] = [
  { id: "u1", kind: "user", at: AT, text: TEXT } as TranscriptItem,
  { id: "m-u1", kind: "info", at: AT, memberMark: { targetId: "u1", by: "operator" } } as TranscriptItem,
];

/** The header over the user's message: the text of its `.message-author`. */
function userHeader(html: string): string {
  const at = html.indexOf("message message-user");
  assert.ok(at >= 0, "the user's message is drawn");
  const m = /<span class="message-author[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(html.slice(at));
  assert.ok(m, "its header is drawn");
  return m[1]!.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, "").trim();
}

test("your message reads the same header while its reply runs and after it ends", async () => {
  const during = userHeader(await renderToStringAsync(() => solid.createComponent(LiveEntries as never, { live: running, author: "Agent" } as never)));
  const after = userHeader(renderToString(() => solid.createComponent(HistoryItems as never, { items: settled, author: "Agent", streaming: false, whole: true } as never)));
  assert.equal(after, during, "the settled header is the running one");
  assert.equal(during, "You");
});

// Run: pnpm test src/lib/session-ext-tab-open.test.ts
// Opening an extension's tab in the session pane from a finished branch's Details (§app.extensions/session-tab,
// §app.extensions/ready-ask): which extension has one in this chat, a late answer, and what a press that opened none says.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionInfo } from "../../shared/protocol";
import { setExtensionTabHost } from "./open-extension-tab";

// Where the tab's switch is kept: node has no localStorage of its own to count on.
const kept = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
const { noTabWords, openTabHere, sessionTabPolicy } = await import("./session-ext-tab");

test("opening its tab: only an extension with one in this chat, by its own answer now", async () => {
  const at = { session: "s 1", path: "/s/a.jsonl" };
  const asked: string[] = [];
  const answers = (body: unknown, status = 200) => async (url: string) => (asked.push(url), new Response(JSON.stringify(body), { status }));
  const ext: ExtensionInfo = { id: "notes", title: "Notes", status: "ok", offers: { screens: ["session-tab"] } };
  assert.equal(await openTabHere(ext, "", at, answers({ label: "Notes" })), true);
  assert.deepEqual(asked, ["/ext/notes/api/screens/session-tab?session=s%201"]);
  assert.equal(await openTabHere(ext, "", at, answers({})), false, "no tab in this chat");
  assert.equal(await openTabHere(ext, "", at, answers({ label: "Notes" }, 500)), false);
  assert.equal(await openTabHere(ext, "", at, () => new Promise(() => {}), 5), false, "no answer in time");
  asked.length = 0;
  for (const none of [undefined, { ...ext, offers: { screens: ["reply" as const] } }, { ...ext, changed: true as const }, { ...ext, page: false as const }]) assert.equal(await openTabHere(none, "", at, answers({ label: "Notes" })), false);
  assert.deepEqual(asked, [], "one without the place isn't asked");
});

test("a tab that answers late opens only in the chat still on screen, and says nothing about the one left", async () => {
  const opened: string[] = [];
  let screen: string | null = "/s/a.jsonl";
  const off = setExtensionTabHost({ current: () => screen, detailsAt: (path) => opened.push(path) });
  try {
    const ext: ExtensionInfo = { id: "notes", title: "Notes", status: "ok", offers: { screens: ["session-tab"] } };
    const go = async (now: string | null, body: object | null, from: string | null = "/s/a.jsonl") => {
      screen = from;
      let answer = (_: Response) => {};
      const done = openTabHere(ext, "", { session: "s1", path: "/s/a.jsonl" }, () => new Promise((r) => (answer = r)), 20);
      screen = now;
      if (body) answer(new Response(JSON.stringify(body)));
      return [await done, opened.splice(0)];
    };
    for (const away of ["/s/b.jsonl", null]) for (const body of [{ label: "Notes" }, {}, null]) assert.deepEqual(await go(away, body), [true, []], `${away} ${JSON.stringify(body)}`);
    assert.deepEqual(await go("/s/a.jsonl", { label: "Notes" }), [true, ["/s/a.jsonl"]]);
    // Pressed on a board, with no chat on screen: it opens there, unless the user went to a chat since.
    assert.deepEqual(await go(null, { label: "Notes" }, null), [true, ["/s/a.jsonl"]]);
    assert.deepEqual(await go(null, {}, null), [false, []]);
    assert.deepEqual(await go("/s/b.jsonl", { label: "Notes" }, null), [true, []]);
  } finally {
    off();
  }
});

test("a press that opened no tab says so: there is none here, or that you hid it and where to show it again", async () => {
  const none = "Notes has no tab in this chat.";
  const ext = (screens: ("reply" | "session-tab")[]): ExtensionInfo => ({ id: "notes", title: "Notes", status: "ok", offers: { screens } });
  assert.deepEqual([undefined, ext(["session-tab"])].map((e) => noTabWords("Notes", e)), [none, none]);
  sessionTabPolicy.setOff("notes", true);
  try {
    let asked = 0;
    assert.equal(await openTabHere(ext(["session-tab"]), "", { session: "s1", path: "/s/a.jsonl" }, async () => (asked++, new Response('{"label":"Notes"}'))), false);
    assert.equal(asked, 0, "hidden: not asked");
    assert.equal(noTabWords("Notes", ext(["session-tab"])), "You hid Notes's tab in the session pane. To show it again, press Show in Session Pane on Notes's page.");
    assert.equal(noTabWords("Notes", ext(["reply"])), none);
  } finally {
    sessionTabPolicy.setOff("notes", false);
  }
});

// Run: pnpm test -- src/lib/card-controls.browser.test.ts (Solid's reactive build).
// What the page does when a press on a card is refused because another computer couldn't confirm the click
// (§chat.transcript-cards/answering): it says so, the card stays open, and the next press goes through.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CardInfo } from "../../shared/transcript-cards";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const { createRoot } = await import("solid-js");
const { createCardControls } = await import("./card-controls");
const { toasts, dismissToast } = await import("./ui-state");
const { yourClickBody } = await import("../../server/page-only");

const open = (over: Partial<CardInfo> = {}): CardInfo => ({ id: "cd_1", type: "project.ask", title: "Ask", draws: "question", answerMode: "at-once", placement: "anchored", data: {}, at: "2026-12-01T10:00:00.000Z", by: { kind: "script" }, after: null, state: "open", ...over });
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const t of toasts()) dismissToast(t.id);
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

/** The controls over a server that refuses the first answer and takes the next. */
async function controls(card: CardInfo) {
  let answers = 0;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).includes("/answer")) return Response.json({ cards: [card], types: [] });
    const { sent } = JSON.parse(String(init?.body)) as { sent?: boolean };
    if (++answers === 1) return Response.json(yourClickBody(sent ? "cardAnswerSent" : "cardAnswer", "local"), { status: 409 });
    return Response.json({ card: { ...card, state: "answered", answer: { value: { option: 1 }, text: "b: Parquet", by: "you", at: "2026-12-01T10:01:00.000Z", via: "at-once" } } });
  }) as typeof fetch;
  const made = createRoot((dispose) => ({ c: createCardControls(() => "/x/s.jsonl", () => true), dispose }));
  await settle();
  return made;
}
const said = () => toasts().map((t) => t.text);

test("a press: the page says it couldn't confirm the click, and the next press answers", async () => {
  const { c, dispose } = await controls(open());
  c.answer(c.card("cd_1")!, { option: 1 });
  await settle();
  assert.deepEqual(said(), ["This computer couldn't confirm your click with the one the chat is on. Try again, or answer it on that computer's page. Nothing was answered."]);
  assert.deepEqual([c.card("cd_1")!.state, c.busy("cd_1")], ["open", false]);
  c.answer(c.card("cd_1")!, { option: 1 });
  await settle();
  assert.equal(c.card("cd_1")!.answer?.by, "you");
  dispose();
});

test("a view's own answer: Sova says it too, whatever the view does with the refusal", async () => {
  const { c, dispose } = await controls(open({ draws: "view" }));
  await assert.rejects(c.answerNow(c.card("cd_1")!, { view: { text: "x" } }), /couldn't confirm your click/);
  assert.equal(said().length, 1);
  assert.match(said()[0]!, /couldn't confirm your click/);
  assert.equal(c.card("cd_1")!.state, "open");
  dispose();
});

test("a gathered pick whose message went out: the page says so, and the card takes a pick again", async () => {
  const { c, dispose } = await controls(open({ answerMode: "gather" }));
  c.pick(c.card("cd_1")!, { value: { option: 1 }, text: "b: Parquet" });
  c.sent(c.picks());
  await settle();
  assert.deepEqual(said(), ["cd_1's answer wasn't recorded: This computer couldn't confirm your click with the one the chat is on. Your message was sent, but the card is still open: answer it again, or on that computer's page."]);
  assert.equal(c.card("cd_1")!.state, "open");
  assert.deepEqual(c.picks(), {});
  c.pick(c.card("cd_1")!, { value: { option: 1 }, text: "b: Parquet" });
  c.sent(c.picks());
  await settle();
  assert.equal(c.card("cd_1")!.answer?.by, "you");
  dispose();
});

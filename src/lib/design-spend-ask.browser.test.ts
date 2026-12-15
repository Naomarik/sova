// The brief card's question before a large launch stands only for the number of designs it names.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignSpendAsk } from "./design-api";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const { createRoot, createSignal } = await import("solid-js");
const { createSpendAsk } = await import("./design-spend-ask");

function card(count: number) {
  const [designs, setDesigns] = createSignal(count);
  const held = createRoot((dispose) => ({ dispose, spend: createSpendAsk(designs) }));
  /** What each press sent as confirmed. */
  const sent: (number | undefined)[] = [];
  const press = (answer: number | null, meanwhile?: () => void) =>
    held.spend.press(async (confirmed): Promise<DesignSpendAsk | null> => {
      sent.push(confirmed);
      meanwhile?.();
      return answer === null ? null : { needsConfirm: true, designs: answer };
    });
  return { ...held, setDesigns, sent, press };
}

test("a press sends the number its question named, and nothing when none stands", async () => {
  const c = card(13);
  assert.equal(await c.press(13), false);
  assert.equal(c.spend.ask()?.designs, 13);
  assert.equal(await c.press(null), true);
  assert.equal(c.spend.ask(), null);
  await c.press(13);
  c.spend.cancel();
  await c.press(13);
  assert.deepEqual(c.sent, [undefined, 13, undefined, undefined]);
  c.dispose();
});

test("the question goes when the setup makes another number of designs, and doesn't come back with the old one", async () => {
  const c = card(13);
  await c.press(13);
  c.setDesigns(60);
  assert.equal(c.spend.ask(), null);
  c.setDesigns(13);
  assert.equal(c.spend.ask(), null);
  await c.press(13);
  assert.deepEqual(c.sent, [undefined, undefined], "13 was confirmed for neither");
  c.dispose();
});

test("a setup changed while the server answers: a question about the old number is never shown", async () => {
  const c = card(13);
  await c.press(13, () => c.setDesigns(60));
  assert.equal(c.spend.ask(), null);
  c.dispose();
});

test("a setup changed elsewhere: the server's number is asked, and stands once the card catches up with it", async () => {
  const c = card(13);
  await c.press(60);
  assert.equal(c.spend.ask()?.designs, 60);
  c.setDesigns(60);
  assert.equal(c.spend.ask()?.designs, 60);
  c.dispose();
});

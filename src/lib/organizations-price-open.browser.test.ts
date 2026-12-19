// Run: pnpm test -- src/lib/organizations-price-open.browser.test.ts
// Settings → Hand-off defaults' price row on an open page (ORG-018): the price fact keeps the line it read, so the page
// reads it again when a save changes the saved default (src/lib/organizations-assistant.ts reloadPriceOnSave). Solid's
// reactive (browser) build, the screen's own form (baton-settings-draft.ts organizationsForm) and its price fact made as
// the screen makes it, a fake server behind fetch, no DOM. A page that keeps the old default's price after the save fails
// here. The last test holds src/components/BatonSettings.tsx to these very reads. Time (R6): well under a second.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const MB = 1024 * 1024;
const server = {
  file: { messagesMax: 60, photos: { enabled: true, perMessage: 4, maxBytes: 5 * MB, perConversation: 40 }, files: { maxBytes: 25 * MB } },
  assistant: { model: "zai/glm-5.3", price: { input: 1, output: 2 } } as { model: string; thinking?: string; price?: { input: number; output: number } } | null,
  priceReads: 0,
};
const PRICES: Record<string, { input: number; output: number }> = { "zai/glm-5.3": { input: 1, output: 2 }, "anthropic/claude-opus-5-5": { input: 5, output: 25 } };

globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
  const path = String(typeof input === "string" ? input : (input as { url: string }).url).split("?")[0]!;
  if (path === "/api/baton/settings") {
    if (init?.method === "PUT") server.file = JSON.parse(String(init.body));
    else server.priceReads++;
    return Response.json({ ...server.file, assistant: server.assistant });
  }
  if (path === "/api/settings/project-assistant" && init?.method === "PUT") {
    const b = JSON.parse(String(init.body)) as { assistant: { model: string; thinking?: string } | null };
    server.assistant = b.assistant ? { ...b.assistant, price: PRICES[b.assistant.model]! } : null;
    return Response.json({ assistant: server.assistant });
  }
  return new Response("no route", { status: 404 });
}) as typeof fetch;

const solid = await import("solid-js");
const { ORGANIZATIONS } = await import("../../shared/settings/organizations");
const { organizationsForm } = await import("./baton-settings-draft");
const { priceDraft, readAssistantPrice, reloadPriceOnSave, UNSAVED_PRICE } = await import("./organizations-assistant");
const { createFact } = await import("./settings-kit/facts");
const { pageTransport, solidCells } = await import("./settings-kit/solid");

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

test("an open page's price follows a save that changes the default; a limits-only save keeps it", async () => {
  const pick = () => organizationsForm.field("organizations.assistant-model");
  const price = createFact(ORGANIZATIONS["organizations.assistant-price"], readAssistantPrice, pageTransport, solidCells, { draft: priceDraft(pick()) });
  const seen: (string | null)[] = [];
  const dispose = solid.createRoot((dispose) => {
    reloadPriceOnSave(pick(), price);
    solid.createRenderEffect(() => seen.push(price.text()));
    return dispose;
  });
  try {
    await organizationsForm.load();
    await price.reload();
    await settle();
    assert.equal(seen.at(-1), "$1 in / $2 out per million tokens", "the saved default's price as the page opens");
    const reads = server.priceReads;
    pick().pick({ model: "anthropic/claude-opus-5-5" });
    assert.equal(seen.at(-1), UNSAVED_PRICE);
    assert.deepEqual(await organizationsForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.equal(seen.at(-1), "$5 in / $25 out per million tokens", "the open page shows the new default's price, not the old one's");
    assert.ok(server.priceReads > reads, "it read the price again");
    organizationsForm.field("organizations.messages-max").input("70");
    assert.deepEqual(await organizationsForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.equal(seen.at(-1), "$5 in / $25 out per million tokens", "a limits-only save keeps the default and its price");
  } finally {
    dispose();
  }
});

test("Settings → Hand-off defaults makes its price and follows the saves with these very reads", () => {
  const src = readFileSync(new URL("../components/BatonSettings.tsx", import.meta.url), "utf8");
  assert.match(src, /createFact\(ORGANIZATIONS\["organizations\.assistant-price"\], readAssistantPrice, pageTransport, solidCells, \{\s*draft: priceDraft\(pick\(\)\),\s*failed: PRICE_READ_FAILED,\s*\}\)/, "the price fact, its draft word from the pick on screen and its own words for a failed read");
  const section = src.slice(src.indexOf("export function BatonSettingsSection"));
  assert.match(section, /\n\s*reloadPriceOnSave\(pick\(\), price\);/, "the page reads the price again after a save that changes the default");
});

// Run: pnpm test -- src/lib/organizations-price-open.browser.test.ts
// Settings → Hand-off defaults' price row on an open page (ORG-018), and how often the screen reads the hand-off
// settings' route. Solid's reactive (browser) build, the screen's own form (baton-settings-draft.ts organizationsForm)
// and its price fact made as the screen makes it (at its module's load), opened as BatonSettingsSection opens (the form's
// load and the price's read, with the price following saves through src/lib/organizations-assistant.ts
// reloadPriceOnSave), a fake server behind fetch that counts the route's reads, no DOM. Each open reads the route once,
// as today's screen does; the price is read again only after a save that changes the default, and an open page shows
// the new default's price. After a failed open, Try Again reads the price again and its row shows it; closing Settings
// (the form's reset) reads nothing. The last test holds src/components/BatonSettings.tsx to these very reads.
// Time (R6): well under a second.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PricedPick } from "../../shared/project-assistant";
import { priceLine } from "./assistant-price";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const MB = 1024 * 1024;
const server = {
  file: { messagesMax: 60, photos: { enabled: true, perMessage: 4, maxBytes: 5 * MB, perConversation: 40 }, files: { maxBytes: 25 * MB } },
  assistant: { model: "zai/glm-5.3", price: { input: 1, output: 2 } } as { model: string; thinking?: string; price?: { input: number; output: number } } | null,
  /** GET /api/baton/settings, counted. */
  reads: 0,
  /** While set, GET /api/baton/settings answers 500 in these words (a failed open). */
  failReads: false,
};
const PRICES: Record<string, { input: number; output: number }> = { "zai/glm-5.3": { input: 1, output: 2 }, "anthropic/claude-opus-5-5": { input: 5, output: 25 } };

globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
  const path = String(typeof input === "string" ? input : (input as { url: string }).url).split("?")[0]!;
  if (path === "/api/baton/settings") {
    if (init?.method === "PUT") {
      server.file = JSON.parse(String(init.body));
      // An answer takes a moment, as a real one does: reads asked meanwhile overlap it.
      await new Promise((r) => setTimeout(r, 5));
      return Response.json({ ...server.file, assistant: server.assistant });
    }
    server.reads++;
    // An answer takes a moment, as a real one does: reads asked meanwhile overlap it.
    await new Promise((r) => setTimeout(r, 5));
    if (server.failReads) return Response.json({ error: "disk full" }, { status: 500 });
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
const { PRICE_READ_FAILED, priceDraft, readAssistantPrice, reloadPriceOnSave, UNSAVED_PRICE } = await import("./organizations-assistant");
const { createFact } = await import("./settings-kit/facts");
const { pageTransport, solidCells } = await import("./settings-kit/solid");

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 6));
};

/** The route's reads before the screen's module loaded: none. */
const beforeLoad = server.reads;
// As the screen's module makes them when its chunk loads (src/components/BatonSettings.tsx).
const pick = () => organizationsForm.field("organizations.assistant-model");
const price = createFact(ORGANIZATIONS["organizations.assistant-price"], readAssistantPrice, pageTransport, solidCells, {
  draft: priceDraft(pick()),
  failed: PRICE_READ_FAILED,
});

/** The screen opened, as BatonSettingsSection opens: the price follows saves; on mount the form loads and the price is read. */
function open(): { seen: (string | null)[]; close: () => void } {
  const seen: (string | null)[] = [];
  const close = solid.createRoot((dispose) => {
    reloadPriceOnSave(pick(), price);
    solid.onMount(() => {
      void organizationsForm.load();
      void price.reload();
    });
    solid.createRenderEffect(() => seen.push(price.text()));
    return dispose;
  });
  return { seen, close };
}

test("each open reads the hand-off settings' route once, the first open too", async () => {
  // The first open comes right after the module's load, whose price read is still on its way.
  for (const n of [1, 2, 3]) {
    // The first open counts its module's load too: the price read the fact starts as it is made.
    const before = n === 1 ? beforeLoad : server.reads;
    const page = open();
    await settle();
    assert.equal(server.reads - before, 1, `open ${n} reads the route once`);
    assert.equal(page.seen.at(-1), "$1 in / $2 out per million tokens", `open ${n} shows the saved default's price`);
    page.close();
  }
});

test("an open page's price follows a save that changes the default, read again once; a limits-only save reads it not again", async () => {
  const page = open();
  try {
    await settle();
    pick().pick({ model: "anthropic/claude-opus-5-5" });
    assert.equal(page.seen.at(-1), UNSAVED_PRICE);
    let before = server.reads;
    assert.deepEqual(await organizationsForm.save(), { status: "saved", notes: [] });
    await settle();
    const changed = server.reads - before;
    assert.equal(page.seen.at(-1), "$5 in / $25 out per million tokens", "the open page shows the new default's price, not the old one's");
    organizationsForm.field("organizations.messages-max").input("70");
    before = server.reads;
    assert.deepEqual(await organizationsForm.save(), { status: "saved", notes: [] });
    await settle();
    const limitsOnly = server.reads - before;
    assert.equal(page.seen.at(-1), "$5 in / $25 out per million tokens", "a limits-only save keeps the default and its price");
    // Whatever a save itself reads, the save that changed the default reads the price once more, and only it.
    assert.equal(changed, limitsOnly + 1, `the default's save read the route ${changed} times, a limits-only save ${limitsOnly}`);
  } finally {
    page.close();
  }
});

test("after a failed open, Try Again reads the price again and shows it in its row", async () => {
  // The saved default is the same before and after the failed open: only the failed price read calls for a re-read.
  if (!organizationsForm.loaded()) await organizationsForm.load();
  const expected = priceLine(server.assistant as PricedPick | null);
  server.failReads = true;
  const page = open();
  try {
    await settle();
    assert.equal(price.error(), PRICE_READ_FAILED, "a failed open says in the screen's words that the price couldn't be read");
    server.failReads = false;
    // What the read-failed banner's Try Again runs (PageView's tryAgain: the form's own load).
    await organizationsForm.load();
    await settle();
    assert.equal(price.error(), null, "after Try Again lands, the price row's failed word is gone");
    assert.equal(price.text(), expected, "the price row shows the saved default's price again");
    assert.equal(page.seen.at(-1), expected, "the page shows the price, never \"Couldn't read the price.\"");
  } finally {
    server.failReads = false;
    page.close();
  }
});

test("closing Settings (the form's reset) reads the price not again", async () => {
  const page = open();
  try {
    await settle();
    const before = server.reads;
    // SettingsDialog's Close runs resetAllDrafts, which resets every form (src/lib/settings-draft.ts).
    organizationsForm.reset();
    await settle();
    assert.equal(server.reads, before, "a reset asks the route for nothing");
  } finally {
    page.close();
  }
});

test("Settings → Hand-off defaults makes its price, opens and follows the saves with these very reads", async () => {
  const { createTestDom, installTestDom, createUniversalCompiler, makeNode, findAll, textOf } = await import("./test-dom-shim.test.helper");
  const { pathToFileURL } = await import("node:url");
  const { join } = await import("node:path");
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  try {
    const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
    const [mod, shim, solid] = await Promise.all([
      import(pathToFileURL(compiler.compile(join(import.meta.dirname, "..", "components", "BatonSettings.tsx"))).href),
      import(compiler.shimUrl),
      import(solidUrl) as Promise<typeof import("solid-js")>,
    ]);
    const root = makeNode(doc, "root");
    doc.setRoot(root);
    let dispose!: () => void;
    solid.createRoot((d) => {
      dispose = d;
      shim.insert(root, () => shim.createComponent(mod.BatonSettingsSection as never, {}));
    });
    const priceRow = () => findAll(root, (n: { kind?: string; props?: Record<string, unknown> }) => n.kind === "el" && n.props?.["data-item"] === "organizations.assistant-price")[0];
    const until = async (what: string, ok: () => boolean): Promise<void> => {
      const end = Date.now() + 3000;
      while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
      assert.ok(ok(), what);
    };
    const initialPrice = priceLine(server.assistant as PricedPick | null);
    await until("the mounted price row shows the saved default's price", () => !!priceRow() && textOf(priceRow() as never).includes(initialPrice));
    // The screen follows a save that changes the default: its price fact reads the route again and the row shows it.
    const nextModel = server.assistant?.model === "anthropic/claude-opus-5-5" ? "zai/glm-5.3" : "anthropic/claude-opus-5-5";
    const nextPrice = nextModel === "anthropic/claude-opus-5-5" ? "$5 in / $25 out per million tokens" : "$1 in / $2 out per million tokens";
    pick().pick({ model: nextModel });
    await settle();
    assert.deepEqual(await organizationsForm.save(), { status: "saved", notes: [] });
    await until("the mounted price row shows the new default's price", () => !!priceRow() && textOf(priceRow() as never).includes(nextPrice));
    dispose();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  } finally {
    restore();
    compiler.dispose();
  }
});

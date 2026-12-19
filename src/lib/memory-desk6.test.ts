// Desk 6 fixes for Settings → Memory, through the screen's one live factory (src/lib/memory-screen.ts) and the real
// PageView over Memory's real page (src/lib/settings-pages/memory.ts):
// - M1: one GET /api/settings/memory on open, one on Try Again (which also recovers the stored path, Copy Path and the
//   help's opening type), and one fresh read + one PUT on save (the kit's own staged save).
// - M2: the couldn't-check banner and Check Again follow the model-list read the picker rows use, one banner, gated on
//   the form being loaded.
// - S2: the help stays usable on a failed read and while the form is unread.
// Time (R6): about 0.4 s fresh alone after the shared SSR compile cache is warm (the compile is the kit's, cached);
// about 0.1 s of checks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { MemorySettings, MemorySettingsInfo, WorkerChoice } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { initialHelpTab } from "./memory-help";
import { MEMORY_FORM } from "./settings-forms/memory";
import { PAGE } from "./settings-pages/memory";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("../components/MemorySettings.r1.test.helper.tsx", import.meta.url);
const { PageView, words, rowDrawers, values } = await loadR1Screen("memory", {
  component: componentUrl,
  words: "MEMORY_WORDS",
  views: "MEMORY_VIEWS",
  rowDrawers: "MEMORY_ROW_DRAWERS",
  values: "MEMORY_VALUES",
  offer: "MEMORY_OFFER",
});
const { createMemoryLive } = await import("./memory-screen");
const { makeMemoryViews } = (await import(pathToFileURL(compileSsr(componentUrl.pathname)).href)) as {
  makeMemoryViews: (source: import("./memory-screen").MemoryViewSource) => Readonly<Record<string, () => unknown>>;
};

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
const SONNET: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" };

const defaults = (): MemorySettings => ({ version: 1, summarizer: { primary: { ...HAIKU }, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } });
const infoOf = (settings: MemorySettings): MemorySettingsInfo => ({ settings, defaults: defaults(), backends: [], types: [], file: "/home/proof/mode-memory.json" });

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

/** The model-list read stand-in: the one the picker rows use; tests flip `failed` and count retries. */
function modelList() {
  const m = {
    fails: false,
    retries: 0,
    failed: () => m.fails,
    retry() {
      m.retries++;
      m.fails = false;
    },
  };
  return m;
}

test("M1: open reads /api/settings/memory once; Try Again redoes that read so the path, Copy Path and the help's type recover; save reads once and PUTs once", async () => {
  const saved: MemorySettings = { ...defaults(), default: { type: "zoomable" } };
  let readFails = true;
  let gets = 0;
  let puts = 0;
  const copied: { text?: string; done?: string } = {};
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/memory") return new Response("no route", { status: 404 });
    if (!req?.method || req.method === "GET") {
      gets++;
      if (readFails) return Response.json({ error: "EACCES /secret/mode-memory.json" }, { status: 503 });
      return Response.json(infoOf(saved));
    }
    if (req.method === "PUT") {
      puts++;
      const body = JSON.parse(String(req.body)) as MemorySettings;
      return Response.json({ ...infoOf({ ...saved, summarizer: body.summarizer, sizes: { ...saved.sizes, ...body.sizes } }), warnings: [] });
    }
    return new Response("no route", { status: 404 });
  };
  const form = createForm(MEMORY_FORM, t, plainCells);
  const live = createMemoryLive({
    form,
    home: () => "/home/proof",
    copyText: async (text, done) => {
      copied.text = text;
      copied.done = done;
      return true;
    },
    modelList: modelList(),
  });
  const render = () => html(() => PageView({ page: PAGE, forms: [form], words, views: makeMemoryViews(live.source), rowDrawers, values, offer: live.offer } as never));

  await live.open();
  assert.equal(gets, 1, "open reads /api/settings/memory once");
  assert.equal(live.source.pathShown(), "…", "a failed read leaves the path blank");
  assert.equal(live.source.savedType(), "uniichat", "a failed read leaves the help on UniiChat");
  let out = render();
  assert.match(out, /data-item="frame:memory#load-error"/);
  assert.ok(out.includes("Stored in <code>…</code>."), "the failed read shows the blank path");
  assert.doesNotMatch(out, /Copy Path/, "no Copy Path before a read lands");

  readFails = false;
  await form.load(); // what Try Again runs (src/components/form/page.tsx tryAgainFailed/tryAgain)
  assert.equal(gets, 2, "Try Again reads /api/settings/memory once more");
  assert.equal(live.source.pathShown(), "~/mode-memory.json", "Try Again recovers the stored path");
  assert.equal(live.source.savedType(), "zoomable", "Try Again recovers the saved default type");
  assert.equal(initialHelpTab(live.source.savedType()), "zoomable", "the help opens on the saved default type");
  out = render();
  assert.ok(out.includes("Stored in <code>~/mode-memory.json</code>."), "the recovered path is drawn");
  assert.match(out, /Copy Path/, "Copy Path appears with the recovered path");
  assert.equal(await live.source.copyPath(live.source.pathShown()), true);
  assert.deepEqual(copied, { text: "~/mode-memory.json", done: "Copied the path." }, "Copy Path copies the recovered stored path");

  form.field("memory.size-uniichat").pick(64);
  const beforeSave = gets;
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(gets, beforeSave + 1, "a save does its one fresh read");
  assert.equal(puts, 1, "and writes once");
});

test("M2: the couldn't-check banner and Check Again follow the model list the picker reads; one banner, gated on the form being loaded", async () => {
  const saved = defaults();
  const t: Transport = async (path) => (path === "/api/settings/memory" ? Response.json(infoOf(saved)) : new Response("no route", { status: 404 }));
  const form = createForm(MEMORY_FORM, t, plainCells);
  const list = modelList();
  const live = createMemoryLive({
    form,
    home: () => "/home/proof",
    copyText: async () => true,
    modelList: list,
  });
  const render = () => html(() => PageView({ page: PAGE, forms: [form], words, views: makeMemoryViews(live.source), rowDrawers, values, offer: live.offer } as never));

  // The form loaded; the picker's model list fails: one kit banner with today's words and Check Again.
  await form.load();
  list.fails = true;
  let out = render();
  assert.equal([...out.matchAll(/data-item="memory\.summarizer#options-unchecked"/g)].length, 1, "one couldn't-check banner");
  assert.ok(out.includes("Couldn't check which models are offered."), "the banner's title");
  assert.ok(out.includes("Your saved choices stay, marked not verified."), "the banner's body");
  assert.match(out, />Check Again<\/button>/);
  assert.equal(list.retries, 0);

  // Check Again re-reads that same model list once and clears the banner.
  live.offer.retry?.();
  assert.equal(list.retries, 1, "Check Again re-reads the picker's model list once");
  assert.equal(list.failed(), false);
  out = render();
  assert.doesNotMatch(out, /memory\.summarizer#options-unchecked/, "a successful re-read clears the banner");

  // While the form is not loaded (a failed read), the model-list failure draws no options banner: only the load-error one.
  const failing: Transport = async (path) => (path === "/api/settings/memory" ? Response.json({ error: "boom" }, { status: 503 }) : new Response("no route", { status: 404 }));
  const badForm = createForm(MEMORY_FORM, failing, plainCells);
  const badList = modelList();
  badList.fails = true;
  const bad = createMemoryLive({
    form: badForm,
    home: () => "/home/proof",
    copyText: async () => true,
    modelList: badList,
  });
  await badForm.load();
  const badOut = html(() => PageView({ page: PAGE, forms: [badForm], words, views: makeMemoryViews(bad.source), rowDrawers, values, offer: bad.offer } as never));
  assert.equal([...badOut.matchAll(/data-item="frame:memory#load-error"/g)].length, 1, "one load-error banner");
  assert.doesNotMatch(badOut, /memory\.summarizer#options-unchecked/, "no options banner while the form is not loaded");
});

test("M2: modelListFromResource reports the resource's error and retry refetches that same resource once", async () => {
  const { modelListFromResource } = await import("./memory-screen");
  const accessor = Object.assign(() => undefined, { error: undefined as unknown });
  let refetches = 0;
  const list = modelListFromResource([
    accessor,
    {
      refetch: async () => {
        refetches++;
        accessor.error = undefined;
      },
    },
  ] as never);
  assert.equal(list.failed(), false);
  accessor.error = new Error("the model list is down");
  assert.equal(list.failed(), true, "an error on the shared resource is the banner's failed state");
  list.retry();
  assert.equal(refetches, 1, "Check Again refetches the shared resource once");
  assert.equal(list.failed(), false, "a successful refetch clears the failed state");
});

test("S2: the help stays usable on a failed read and while the form is unread", async () => {
  const helpButton = (out: string): string => /<button\b[^>]*aria-controls="memory-help"[^>]*>/.exec(out)?.[0] ?? "";
  const cardControls = (out: string): string[] => [...out.matchAll(/<(?:button|div)\b[^>]*\b(?:id="memory-help[^"]*"|class="[^"]*tab[^"]*")[^>]*>/g)].map((m) => m[0]);
  // A failed read: the help button and the card's tabs/Close carry no disabled.
  {
    const t: Transport = async () => Response.json({ error: "boom" }, { status: 503 });
    const form = createForm(MEMORY_FORM, t, plainCells);
    const live = createMemoryLive({ form, home: () => "/home/proof", copyText: async () => true, modelList: modelList() });
    await form.load();
    const out = html(() => PageView({ page: PAGE, forms: [form], words, views: makeMemoryViews(live.source), rowDrawers, values, offer: live.offer } as never));
    assert.match(out, /memory\.how-it-works#open/, "the help is drawn on a failed read");
    assert.ok(helpButton(out).length > 0, "the help button is drawn");
    assert.doesNotMatch(helpButton(out), /\sdisabled(?:=""|\s|>|\/)/, "the help button is usable on a failed read");
    for (const c of cardControls(out)) assert.doesNotMatch(c, /\sdisabled(?:=""|\s|>|\/)/, `no disabled on the help card's control: ${c.slice(0, 80)}`);
  }
  // Unread while the read never answers: the help is usable too.
  {
    const t: Transport = () => new Promise<Response>(() => {});
    const form = createForm(MEMORY_FORM, t, plainCells);
    const live = createMemoryLive({ form, home: () => "/home/proof", copyText: async () => true, modelList: modelList() });
    void form.load();
    const out = html(() => PageView({ page: PAGE, forms: [form], words, views: makeMemoryViews(live.source), rowDrawers, values, offer: live.offer } as never));
    assert.match(out, /memory\.how-it-works#open/, "the help is drawn while the form is unread");
    assert.ok(helpButton(out).length > 0, "the help button is drawn");
    assert.doesNotMatch(helpButton(out), /\sdisabled(?:=""|\s|>|\/)/, "the help button is usable while the form is unread");
    for (const c of cardControls(out)) assert.doesNotMatch(c, /\sdisabled(?:=""|\s|>|\/)/, `no disabled on the help card's control: ${c.slice(0, 80)}`);
  }
});

// Run: pnpm test -- src/lib/general-open-page.browser.test.ts
// Rule R4's client binding proof for Settings → General's already-open page (the four browser preferences' page ×
// opened places): Solid's reactive (browser) build, a stand-in localStorage, no DOM. Each preference is saved through
// the screen's own form (src/lib/settings-forms/general.ts BROWSER_FORM — the page's own save), while a reactive read
// of the page's consumer (sidebarRecent, workRuns/drawsWhenCompressed, showSummaries, rowHoverCard/rowCardOn) is held
// open from before the save: the same effect shows the saved value with no reload. A page that keeps its first read
// fails here.
// Time (R6): 0.1-0.2 s fresh; Solid's reactive build and the four preference modules are the whole import.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const items = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  get length() {
    return items.size;
  },
  clear: () => items.clear(),
  getItem: (k) => items.get(k) ?? null,
  key: (i) => [...items.keys()][i] ?? null,
  removeItem: (k) => void items.delete(k),
  setItem: (k, v) => void items.set(k, String(v)),
};

const solid = await import("solid-js");
const { createForm } = await import("./settings-kit/form");
const { plainCells } = await import("./settings-kit/cells");
const { BROWSER_FORM } = await import("./settings-forms/general");
const recent = await import("./recent");
const work = await import("./work-compression");
const summary = await import("./summary-line");
const hover = await import("./row-hover-card");
const { RowCardScope, useRowTip } = await import("./row-card-scope");

const form = createForm(BROWSER_FORM, async () => new Response("no route", { status: 404 }), plainCells);
await form.load();

/** Let Solid's effects run. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** What an already-open page shows: a reactive read held before the save and read again after it. */
function openPage<T>(read: () => T): { seen: T[]; dispose: () => void } {
  const seen: T[] = [];
  const dispose = solid.createRoot((dispose) => {
    solid.createRenderEffect(() => {
      seen.push(read());
    });
    return dispose;
  });
  return { seen, dispose };
}

const SESSIONS = Array.from({ length: 12 }, (_, i) => ({
  id: `s${i}`,
  path: `/proof/sessions/s${i}.jsonl`,
  cwd: "/proof",
  title: `S${i}`,
  createdAt: "2026-12-01T00:00:00.000Z",
  lastActiveAt: new Date(Date.parse("2026-12-01T00:00:00.000Z") + i * 60_000).toISOString(),
  model: null,
  live: null,
  origin: "web",
})) as never as Parameters<typeof recent.sidebarRecent>[0];

test("an already-open page's Recent region takes a count saved in Settings → General without a reload", async () => {
  form.field("general.recent-count").input("5");
  await form.save();
  const region = openPage(() => recent.sidebarRecent(SESSIONS).length);
  try {
    assert.equal(region.seen.at(-1), 5);
    form.field("general.recent-count").input("7");
    await form.save();
    await settle();
    assert.equal(region.seen.at(-1), 7, "the open sidebar's Recent rows follow the saved count");
    assert.ok(region.seen.includes(5), "the same read held the old count before the save");
  } finally {
    region.dispose();
  }
});

test("an already-open transcript takes a compression switch saved in Settings → General without a reload", async () => {
  form.field("general.compress-work").pick(true);
  await form.save();
  const page = openPage(() => work.workRuns([true, true, true, false], []).map((r) => (r ? r.steps : "card")).join(" ") + (work.drawsWhenCompressed({ type: "text", text: "" }) ? " draws" : " hides"));
  try {
    assert.equal(page.seen.at(-1), "3 3 3 card hides");
    form.field("general.compress-work").pick(false);
    await form.save();
    await settle();
    assert.equal(page.seen.at(-1), "card card card card draws", "the open transcript follows the saved switch");
  } finally {
    page.dispose();
  }
});

test("an already-open sidebar takes the summary-line switch saved in Settings → General without a reload", async () => {
  form.field("general.summary-line").pick(true);
  await form.save();
  const row = openPage(() => summary.showSummaries());
  try {
    assert.equal(row.seen.at(-1), true);
    form.field("general.summary-line").pick(false);
    await form.save();
    await settle();
    assert.equal(row.seen.at(-1), false, "the open sidebar's rows follow the saved switch");
  } finally {
    row.dispose();
  }
});

test("an already-open sidebar takes the hover-card switch saved in Settings → General without a reload", async () => {
  hover.noteHoverDevice(true);
  form.field("general.hover-details").pick(false);
  await form.save();
  const tip = openPage(() => solid.createComponent(RowCardScope.Provider, { value: true, get children() { return useRowTip()("the row's title") ?? "no tooltip"; } }));
  const card = openPage(() => hover.rowCardOn());
  try {
    assert.equal(card.seen.at(-1), false);
    form.field("general.hover-details").pick(true);
    await form.save();
    await settle();
    assert.equal(card.seen.at(-1), true, "the open sidebar's hover card follows the saved switch");
    assert.ok(tip.seen.length > 0);
  } finally {
    tip.dispose();
    card.dispose();
  }
});

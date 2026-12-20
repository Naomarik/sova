// Settings → Memory on the Settings kit: its one staged form (src/lib/settings-forms/memory.ts) driven through
// createForm over a fake server of its route, and its page (src/lib/settings-pages/memory.ts) string-rendered by the
// kit's PageView (src/components/form/page.tsx) for its sections and hints. Every parity item of the screen is checked
// by the generated R1 render test (src/lib/settings-kit-r1-memory.test.ts, src/lib/settings-kit/r1.test.helper.ts).
// First run in a fresh checkout compiles the kit's TSX for SSR (2-5 s); later runs reuse .cache/settings-kit-ssr
// (0.2-0.3 s). Time (R6): the fresh compile is Solid's SSR build of PageView and the screen's module tree, not the
// form's own checks (about 0.1 s).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MemorySettings, MemorySettingsInfo, WorkerChoice } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { MEMORY_HELP_SETTINGS, MEMORY_HELP_TABS, SIZE_LINES } from "./memory-help";
import { sizeLabel } from "./memory-ui";
import { MEMORY_FORM } from "./settings-forms/memory";
import { PAGE } from "./settings-pages/memory";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { pathToFileURL } from "node:url";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
// PageView and Memory's own words and views, from one compiled SSR graph (cached by file content).
const componentUrl = new URL("../components/MemorySettings.r1.test.helper.tsx", import.meta.url);
const { PageView, words, views, rowDrawers, values, offer } = await loadR1Screen("memory", {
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

function infoOf(settings: MemorySettings): MemorySettingsInfo {
  return { settings, defaults: defaults(), backends: [], types: [], file: "/home/proof/mode-memory.json" };
}

/** The one route: GET /api/settings/memory and its PUT; `fail` refuses the write, `warnings` are the server's notes. */
function server(init: { settings?: MemorySettings; warnings?: string[] } = {}) {
  const s = {
    settings: init.settings ?? defaults(),
    warnings: init.warnings ?? ([] as string[]),
    puts: [] as unknown[],
    fail: null as null | { status: number; error: string },
    readFails: false,
  };
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/memory") return new Response("no route", { status: 404 });
    if (s.readFails && !req?.method) return Response.json({ error: "boom" }, { status: 500 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as MemorySettings;
      s.puts.push(body);
      if (s.fail) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      s.settings = {
        version: 1,
        summarizer: body.summarizer,
        sizes: { ...s.settings.sizes, ...body.sizes },
        ...(body.default ? { default: body.default } : s.settings.default ? { default: s.settings.default } : {}),
      };
      return Response.json({ ...infoOf(s.settings), warnings: s.warnings });
    }
    return Response.json(infoOf(s.settings));
  };
  return { s, t };
}

async function loaded(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(MEMORY_FORM, t, plainCells);
  await form.load();
  return { s, form };
}

test("one form: reads the summarizer and both sizes; one PUT carries them whole and leaves the stored default alone", async () => {
  const { s, form } = await loaded({ settings: { ...defaults(), default: { type: "zoomable" } } });
  assert.deepEqual(form.field("memory.summarizer").value(), HAIKU);
  assert.equal(form.field("memory.fallback").value(), null);
  assert.equal(form.field("memory.size-uniichat").value(), 128);
  assert.equal(form.field("memory.size-zoomable").value(), 32);
  assert.equal(form.dirty(), false);
  form.field("memory.summarizer").pick(SONNET);
  form.field("memory.size-zoomable").pick(64);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [
    { version: 1, summarizer: { primary: SONNET, fallback: null }, sizes: { uniichat: 128, zoomable: 64 } },
  ]);
  assert.ok(!("default" in (s.puts[0] as object)), "the PUT carries no default: a chat's Save as default keeps it");
  assert.equal(s.settings.default?.type, "zoomable");
  assert.ok(!form.dirty());
});

test("the server's notes come back as the save's notes; a refusal keeps the edits in the server's words", async () => {
  const { s, form } = await loaded({ warnings: ["Claude Sonnet 5.5 isn't verified for this account."] });
  form.field("memory.summarizer").pick(SONNET);
  assert.deepEqual(await form.save(), { status: "saved", notes: s.warnings });
  assert.deepEqual(form.field("memory.summarizer").saved(), SONNET, "the read takes what the save stored");

  s.fail = { status: 400, error: "Memory summarizer primary: Claude Code couldn't list its models" };
  form.field("memory.summarizer").pick(HAIKU);
  const refused = await form.save();
  assert.deepEqual(refused, { status: "refused", message: s.fail.error, partial: false, http: 400 });
  assert.deepEqual(form.error(), { message: s.fail.error, partial: false });
  assert.equal(form.field("memory.summarizer").value(), HAIKU, "the edit waits");
  assert.ok(form.dirty());
});

test("a problem across the fields holds Save in today's sentences, one at a time", async () => {
  const { form } = await loaded();
  // The kit leaves off "Memory: " when the sentence already starts with the label (today's sentence verbatim).
  const problem = () => {
    const p = form.problem() ?? "";
    return p.startsWith("Memory: ") ? p.slice("Memory: ".length) : p;
  };
  // A fallback the same as the primary.
  form.field("memory.fallback").pick({ ...HAIKU });
  assert.equal(problem(), "Memory has a fallback that's the same model as its primary.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  // A fallback with no effort yet, then no model.
  form.field("memory.fallback").pick({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "" });
  assert.equal(problem(), "Memory needs an effort for its fallback model.");
  form.field("memory.fallback").pick({ backend: "claude-code", model: "", effort: "" });
  assert.equal(problem(), "Memory needs a fallback model.");
  // No fallback: the sizes still save.
  form.field("memory.fallback").pick(null);
  assert.equal(form.problem(), null);
  // The primary's own model and effort.
  form.field("memory.summarizer").pick({ backend: "claude-code", model: SONNET.model, effort: "" });
  assert.equal(problem(), "Memory needs an effort for its primary model.");
  form.field("memory.summarizer").pick({ backend: "claude-code", model: "", effort: "" });
  assert.equal(problem(), "Memory needs a primary model.");
});

/** A live source over the fake server, with the app's outside calls recorded. */
function liveOver(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(MEMORY_FORM, t, plainCells);
  const calls: { copy?: { text: string; done: string } } = {};
  const live = createMemoryLive({
    form,
    home: () => "/home/proof",
    copyText: async (text, done) => {
      calls.copy = { text, done };
      return true;
    },
    modelList: { failed: () => false, retry: () => undefined },
  });
  return { s, t, form, live, calls };
}

test("the live factory: open reads the form and the file path; the views show and copy the stored path", async () => {
  const { live, calls } = liveOver({ settings: { ...defaults(), default: { type: "zoomable" } } });
  const views2 = makeMemoryViews(live.source);
  assert.equal(live.source.pathShown(), "…", "before the read the path is blank");
  assert.equal(live.source.savedType(), "uniichat", "before the read the help opens on UniiChat");
  await live.open();
  assert.equal(live.source.form.loaded(), true, "open reads the form");
  assert.equal(live.source.pathShown(), "~/mode-memory.json", "open's read names the file, shown under home");
  assert.equal(live.source.savedType(), "zoomable", "the saved default type is what the help opens on");
  const out = html(() => PageView({ page: PAGE, forms: [live.source.form], words, views: views2, rowDrawers, values, offer } as never));
  assert.ok(out.includes("Stored in <code>~/mode-memory.json</code>."), "the stored-in view draws the read path");
  assert.match(out, /<button[^>]*>[\s\S]*?Copy Path/);
  assert.equal(await live.source.copyPath("~/mode-memory.json"), true);
  assert.deepEqual(calls.copy, { text: "~/mode-memory.json", done: "Copied the path." }, "Copy Path copies the path with the app's toast words");
});

test("the live factory: the help opens on the saved default type, else UniiChat", async () => {
  const withDefault = liveOver({ settings: { ...defaults(), default: { type: "zoomable" } } });
  await withDefault.live.open();
  assert.equal(withDefault.live.source.savedType(), "zoomable");
  const noDefault = liveOver();
  await noDefault.live.open();
  assert.equal(noDefault.live.source.savedType(), "uniichat");
});

test("V1: a failed read draws one banner at the top, and no raw server text outside it", async () => {
  const { s, t } = server();
  s.readFails = true;
  const form = createForm(MEMORY_FORM, t, plainCells);
  const live = createMemoryLive({
    form,
    home: () => "/home/proof",
    copyText: async () => true,
    modelList: { failed: () => false, retry: () => undefined },
  });
  await live.open();
  const views2 = makeMemoryViews(live.source);
  const out = html(() => PageView({ page: PAGE, forms: [form], words, views: views2, rowDrawers, values, offer } as never));
  assert.equal([...out.matchAll(/data-item="frame:memory#load-error"/g)].length, 1, "one read-failed banner for the one form");
  assert.ok(out.includes("Couldn't load the memory settings."), "the banner says the screen's words");
  assert.ok(out.includes("Nothing was changed."), "the banner's unchanged words");
  assert.ok(!out.includes("boom"), "the raw server text appears nowhere (Kit 118: never the read's error text)");
  assert.ok(out.includes('<code>…</code>'), "a failed read leaves the stored path blank");
  assert.doesNotMatch(out, /Copy Path/, "no Copy Path before a read landed");
});

test("V2: a refused or failed save keeps what the user picked", async () => {
  for (const fail of [{ status: 400, error: "Memory summarizer primary: refused" }, { status: 500, error: "the server had trouble" }]) {
    const { s, form } = await loaded();
    form.field("memory.summarizer").pick(SONNET);
    form.field("memory.size-uniichat").pick(64);
    s.fail = fail;
    const out = await form.save();
    assert.equal(out.status, fail.status === 400 ? "refused" : "failed");
    assert.deepEqual(form.field("memory.summarizer").value(), SONNET, "the picked summarizer stays in the form");
    assert.equal(form.field("memory.size-uniichat").value(), 64, "the picked size stays in the form");
    assert.equal(form.dirty(), true, "the edits still wait");
  }
});

test("the screen's one form joins the footer under its name", async () => {
  await import("./memory-draft");
  const { gatedForms } = await import("./settings-draft");
  assert.deepEqual(gatedForms().filter((f) => f.tab === "memory").map((f) => f.label), ["Memory"], "Memory's staged form is in the footer registry");
});

test("the screen component passes PageView its row drawers and live offer; its help tab is the named local button (Kit 138/147/107/88)", async () => {
  const screen = (await import(pathToFileURL(compileSsr(new URL("../components/MemorySettings.tsx", import.meta.url).pathname)).href)) as {
    MemorySettings: () => unknown;
    MEMORY_ROW_DRAWERS: { modelWorker?: unknown; select?: unknown };
    MEMORY_VALUES: Record<string, (v: unknown) => Record<string, string>>;
  };
  assert.ok(screen.MEMORY_ROW_DRAWERS.modelWorker, "the screen module exports the slim worker model drawer");
  assert.ok(screen.MEMORY_ROW_DRAWERS.select, "and the choice-select drawer for its two size selects");
  assert.equal(screen.MEMORY_VALUES["memory.size-uniichat"]!(96).range, "48–96 KB");
  // SSR of the component itself: onMount does not run, so it reads nothing and draws its page over its form.
  const out = html(() => screen.MemorySettings());
  assert.match(out, /<fieldset class="field picker row-model" data-item="memory\.summarizer"/, "the summarizer draws as the kit's model row through the screen's drawer");
  assert.match(out, /<fieldset class="field picker row-model" data-item="memory\.fallback"/, "the fallback draws as the kit's model row through the screen's drawer");
  assert.ok(out.includes('data-local="Memory help tab UniiChat"'), "the UniiChat help tab carries its local button name");
  assert.ok(out.includes('data-local="Memory help tab Zoomable compaction"'), "the Zoomable help tab carries its local button name");
  const { setMemoryOfferOverride } = await import("./memory-screen");
  const { memoryForm } = await import("./memory-draft");
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    return url === "/api/settings/memory" ? Response.json(infoOf(defaults())) : Response.json({});
  }) as typeof fetch;
  try {
    await memoryForm.load();
    setMemoryOfferOverride(true);
    const failed = html(() => screen.MemorySettings());
    assert.match(failed, /data-item="memory\.summarizer#options-unchecked"/, "the component hands PageView its live offer read: a failed offer draws the kit's banner");
    assert.ok(failed.includes("Couldn't check which models are offered."));
  } finally {
    setMemoryOfferOverride(null);
    memoryForm.reset();
    globalThis.fetch = realFetch;
  }
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** The page as the screen draws it (its own words and views), over a form of the test's. */
const render = (form: FormBinding<any>) => html(() => PageView({ page: PAGE, forms: [form], words, views, rowDrawers, values, offer } as never));

test("the sections are the brief's, in order, with today's intro and reset buttons under their marks", async () => {
  const { form } = await loaded();
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["new-chats", "summarizer", "summary-sizes", "stored-in"]);
  assert.deepEqual([...out.matchAll(/<h3 class="sec-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["New chats start on", "Summarizer", "Summary sizes"]);
  assert.ok(
    out.includes(
      "With memory on, a small model summarizes each message of the chat into lines the chat's model works from. Pick it, and a fallback for when it can't run. A change applies from each chat's next summary.",
    ),
  );
  assert.match(out, /<div class="cluster" data-item="memory\.summarizer#reset"><button type="button" class="button button-ghost"[^>]*>Reset to Defaults<\/button>/);
  assert.match(out, /<div class="cluster" data-item="memory\.size-uniichat#reset"><button type="button" class="button button-ghost"[^>]*>Reset to Defaults<\/button>/);
});

test("the sizes' names, defaults and costs are today's selects, and the line under them says when they apply", async () => {
  const { form } = await loaded();
  const out = render(form);
  assert.ok(!out.includes('type="radio"'), "both sizes are select rows, not choice cards");
  const selectHtml = (id: string) => new RegExp(`<select[^>]*id="setting-${id}"[^>]*>([\\s\\S]*?)</select>`).exec(out)?.[1] ?? "";
  const optionsOf = (id: string) =>
    [...selectHtml(id).matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].map((m) => ({
      mark: /data-item="([^"]+)"/.exec(m[1]!)?.[1] ?? "",
      label: m[2]!,
      selected: /\sselected(?:=""|\s|>)/.test(m[0]!),
    }));
  const hintOf = (id: string): string => {
    const m = new RegExp(`<span class="field-hint row-hint" id="setting-${id}-hint"[^>]*>([\\s\\S]*?)</span>\\s*(?:<span class="field-hint row-why"|<\/fieldset>)`).exec(out);
    return (m?.[1] ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  };
  assert.deepEqual(
    optionsOf("memory.size-uniichat").map((o) => [o.mark, o.label, o.selected]),
    [16, 32, 64, 128, 256].map((n) => [`memory.size-uniichat#${n}`, `${sizeLabel("uniichat", n)}${n === 128 ? " (default)" : ""}`, n === 128]),
  );
  assert.deepEqual(
    optionsOf("memory.size-zoomable").map((o) => [o.mark, o.label, o.selected]),
    [16, 32, 64, 128, 256].map((n) => [`memory.size-zoomable#${n}`, `${sizeLabel("zoomable", n)}${n === 32 ? " (default)" : ""}`, n === 32]),
  );
  assert.equal(hintOf("memory.size-uniichat"), SIZE_LINES.uniichat(128), "UniiChat's hint is today's sentence for the chosen size");
  assert.equal(hintOf("memory.size-zoomable"), SIZE_LINES.zoomable, "Zoomable compaction's hint is today's sentence");
  assert.match(out, /data-item="memory\.size-uniichat#applies">Applies from each chat's next message \(UniiChat\) or next compaction\. Nothing is deleted: making it bigger keeps finer detail from now on, and older lines stay merged\.<\/p>/);
});

test("the help is drawn in place: the ? button, 'How memory works', the credit link and 'What the settings change'", async () => {
  const { form } = await loaded();
  const out = render(form);
  for (const word of ["?", "How memory works", "Read the design ↗", "What the settings change", ...MEMORY_HELP_TABS.map((t) => t.label), ...MEMORY_HELP_SETTINGS.map((s) => s.term)]) {
    assert.ok(out.includes(word), word);
  }
  assert.match(out, /data-item="memory\.how-it-works#open"/);
  assert.match(out, /data-item="memory\.how-it-works#keyboard"/);
  const help = out.slice(out.indexOf('data-item="memory.how-it-works#open"'));
  for (const word of ["?", "How memory works", "Read the design ↗", "What the settings change"]) assert.ok(help.includes(word), `help mark holds ${word}`);
});

test("Kit 92: a save error clears when the tab reopens and reads again, and the unsaved edit stays", async () => {
  const { s, form } = await loaded();
  form.field("memory.summarizer").pick(SONNET);
  s.fail = { status: 400, error: "Memory summarizer primary: refused" };
  await form.save();
  assert.ok(form.error(), "the failed save is the form's error");
  assert.equal(form.field("memory.summarizer").value(), SONNET, "the edit stays after the refusal");
  s.fail = null;
  await form.load();
  assert.equal(form.error(), null, "a successful load clears the save error");
  assert.equal(form.field("memory.summarizer").value(), SONNET, "the unsaved edit is still in the draft");
  assert.equal(form.dirty(), true, "the form stays dirty with the edit");
});

test("V3 (MEM-009): a saved fallback set to none saves, reads back as none, and draws the switch off with today's off line", async () => {
  const saved: MemorySettings = { version: 1, summarizer: { primary: { ...HAIKU }, fallback: { ...SONNET } }, sizes: { uniichat: 128, zoomable: 32 } };
  const { s, form } = await loaded({ settings: saved });
  assert.deepEqual(form.field("memory.fallback").value(), SONNET, "a saved fallback is on");
  const on = render(form);
  assert.match(on, /data-item="memory\.fallback#none">/, "the Fallback switch is drawn");
  assert.match(on, /data-item="memory\.fallback#model"/, "on: the fallback picker shows");
  form.field("memory.fallback").pick(null);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(s.puts.length, 1);
  assert.equal((s.puts[0] as MemorySettings).summarizer.fallback, null, "turning the fallback off saves none");
  assert.equal(s.settings.summarizer.fallback, null, "the owner holds none");
  await form.load();
  assert.equal(form.field("memory.fallback").value(), null, "a reopen reads none back");
  const off = render(form);
  assert.doesNotMatch(off, /data-item="memory\.fallback#model"/, "off: no fallback picker");
  assert.ok(off.includes("No fallback: when the primary can't run, summaries wait until it can."), "off: today's off line");
});

test("item 24 drift (MEM-015): Memory's real page data draws a stored UniiChat size outside the list (96 and 90) with today's label and full sentence", async () => {
  const hintOf = (out: string, id: string): string => {
    const m = new RegExp(`<span class="field-hint row-hint" id="setting-${id}-hint"[^>]*>([\\s\\S]*?)</span>\\s*(?:<span class="field-hint row-why"|<\\/fieldset>)`).exec(out);
    return (m?.[1] ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  };
  const optionsOf = (out: string, id: string) => {
    const html = new RegExp(`<select[^>]*id="setting-${id}"[^>]*>([\\s\\S]*?)</select>`).exec(out)?.[1] ?? "";
    return [...html.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].map((m) => ({
      mark: /data-item="([^"]+)"/.exec(m[1]!)?.[1] ?? "",
      label: m[2]!,
      selected: /\sselected(?:=""|\s|>)/.test(m[0]!),
    }));
  };
  for (const n of [96, 90]) {
    const { form } = await loaded({ settings: { version: 1, summarizer: { primary: { ...HAIKU }, fallback: null }, sizes: { uniichat: n, zoomable: 32 } } });
    const out = render(form);
    const options = optionsOf(out, "memory.size-uniichat");
    const outside = options.find((o) => o.mark === "memory.size-uniichat#outside");
    assert.ok(outside, `${n}: an outside stored UniiChat size is listed as its own option`);
    assert.equal(outside!.label, sizeLabel("uniichat", n), `${n}: its label is today's range`);
    assert.equal(outside!.selected, true, `${n}: the outside stored size stays selected`);
    assert.equal(options.filter((o) => o.selected).length, 1, `${n}: only the outside option is selected`);
    assert.equal(hintOf(out, "memory.size-uniichat"), SIZE_LINES.uniichat(n), `${n}: its hint is today's full sentence with the range and token figures`);
    assert.deepEqual(
      options.map((o) => o.mark),
      ["memory.size-uniichat#16", "memory.size-uniichat#32", "memory.size-uniichat#64", "memory.size-uniichat#outside", "memory.size-uniichat#128", "memory.size-uniichat#256"],
      `${n}: the outside option is placed in numeric order among the declared sizes (Kit 144)`,
    );
    // The zoomable select keeps a stored size outside its list too, labelled as today's screen reads it.
    const zoom = optionsOf(out, "memory.size-zoomable").find((o) => o.mark === "memory.size-zoomable#outside");
    assert.equal(zoom, undefined, "32 KB is in its list");
  }
  // A stored zoomable size outside its choices stays listed with sizeLabel and its own static hint.
  const { form: zoomForm } = await loaded({ settings: { version: 1, summarizer: { primary: { ...HAIKU }, fallback: null }, sizes: { uniichat: 128, zoomable: 90 } } });
  const zoomOut = render(zoomForm);
  const zoomOptions = optionsOf(zoomOut, "memory.size-zoomable");
  const zoomOutside = zoomOptions.find((o) => o.mark === "memory.size-zoomable#outside");
  assert.equal(zoomOutside?.label, sizeLabel("zoomable", 90));
  assert.equal(zoomOutside?.selected, true);
  assert.equal(hintOf(zoomOut, "memory.size-zoomable"), SIZE_LINES.zoomable);
  assert.deepEqual(
    zoomOptions.map((o) => o.mark),
    ["memory.size-zoomable#16", "memory.size-zoomable#32", "memory.size-zoomable#64", "memory.size-zoomable#outside", "memory.size-zoomable#128", "memory.size-zoomable#256"],
    "90: the outside zoomable size is placed in numeric order among the declared sizes (Kit 144)",
  );
});

test("the live factory: the offer read follows the model list the picker reads; a failed read shows the kit's banner and Check Again retries it", async () => {
  const { t } = server();
  const form = createForm(MEMORY_FORM, t, plainCells);
  const list = {
    fails: false,
    retries: 0,
    failed: () => list.fails,
    retry() {
      list.retries++;
      list.fails = false;
    },
  };
  const live = createMemoryLive({
    form,
    home: () => "/home/proof",
    copyText: async () => true,
    modelList: list,
  });
  await live.open();
  list.fails = true;
  const views2 = makeMemoryViews(live.source);
  const withBanner = html(() => PageView({ page: PAGE, forms: [form], words, views: views2, rowDrawers, values, offer: live.offer } as never));
  assert.match(withBanner, /<div data-item="memory\.summarizer#options-unchecked">/);
  assert.ok(withBanner.includes("Couldn't check which models are offered."), "the kit's banner title");
  assert.ok(withBanner.includes("Your saved choices stay, marked not verified."), "the kit's banner body");
  assert.match(withBanner, />Check Again<\/button>/);
  live.offer.retry?.();
  assert.equal(list.retries, 1, "Check Again re-reads the model list once");
  const cleared = html(() => PageView({ page: PAGE, forms: [form], words, views: views2, rowDrawers, values, offer: live.offer } as never));
  assert.doesNotMatch(cleared, /memory\.summarizer#options-unchecked/, "the banner clears when the read works");
});

test("Reset to Defaults is off while every setting it names holds its default, on again once one doesn't", async () => {
  const button = (out: string, mark: string) => new RegExp(`<div class="cluster" data-item="${mark}"><button ([^>]*)>`).exec(out)?.[1] ?? "";
  const summarizer = (out: string) => button(out, "memory\\.summarizer#reset");
  const sizes = (out: string) => button(out, "memory\\.size-uniichat#reset");
  const { form } = await loaded();
  const off = render(form);
  assert.match(summarizer(off), /disabled/, "the summarizer and its fallback at their defaults: nothing to reset");
  assert.match(sizes(off), /disabled/, "both sizes at their defaults: nothing to reset");
  form.field("memory.summarizer").pick(SONNET);
  const moved = render(form);
  assert.doesNotMatch(summarizer(moved), /disabled/, "a staged edit away from the default: the summarizer's Reset has work");
  assert.match(sizes(moved), /disabled/, "the sizes' Reset names no summarizer setting");
  form.field("memory.summarizer").pick(HAIKU);
  form.field("memory.fallback").pick(SONNET);
  assert.doesNotMatch(summarizer(render(form)), /disabled/, "the fallback is one it names");
  form.field("memory.fallback").pick(null);
  assert.match(summarizer(render(form)), /disabled/, "back at the defaults, nothing to reset");
  form.field("memory.size-uniichat").pick(64);
  assert.match(summarizer(render(form)), /disabled/, "the summarizer's Reset names no size");
  assert.doesNotMatch(sizes(render(form)), /disabled/, "a staged size edit: the sizes' Reset has work");
  form.field("memory.size-uniichat").pick(128);
  assert.match(sizes(render(form)), /disabled/, "the sizes are back at their defaults");
  const { form: saved } = await loaded({ settings: { ...defaults(), sizes: { uniichat: 64, zoomable: 256 } } });
  assert.doesNotMatch(sizes(render(saved)), /disabled/, "a saved value away from the default");
  assert.match(summarizer(render(saved)), /disabled/, "the summarizer's Reset names no size");
});

test("Reset to Defaults (summarizer) stages the primary and fallback's defaults only; Reset to Defaults (sizes) the two sizes only", async () => {
  const { s, form } = await loaded({
    settings: { version: 1, summarizer: { primary: { backend: "pi", model: "proof-pi/other", effort: "low" }, fallback: { ...SONNET } }, sizes: { uniichat: 64, zoomable: 256 } },
  });
  const sections = PAGE.sections as readonly { reset?: { settings: readonly string[]; part?: string }; items: readonly object[] }[];
  const summarizerReset = sections.find((x) => x.reset?.part === "memory.summarizer#reset")!.reset!;
  const sizesReset = sections.find((x) => x.reset?.part === "memory.size-uniichat#reset")!.reset!;
  for (const id of summarizerReset.settings) form.field(id as "memory.summarizer").toDefault();
  assert.deepEqual(
    ["memory.summarizer", "memory.fallback", "memory.size-uniichat", "memory.size-zoomable"].map((id) => form.field(id as "memory.summarizer").value()),
    [HAIKU, null, 64, 256],
  );
  assert.deepEqual(s.puts, [], "staged: nothing written until Save");
  for (const id of sizesReset.settings) form.field(id as "memory.size-uniichat").toDefault();
  assert.deepEqual(
    ["memory.size-uniichat", "memory.size-zoomable"].map((id) => form.field(id as "memory.size-uniichat").value()),
    [128, 32],
  );
  assert.deepEqual(
    ["memory.summarizer", "memory.fallback"].map((id) => form.field(id as "memory.summarizer").value()),
    [HAIKU, null],
  );
  await form.save();
  assert.deepEqual(s.puts, [{ version: 1, summarizer: { primary: HAIKU, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } }]);
});

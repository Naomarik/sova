// Settings → Search on the Settings kit: its immediate form (src/lib/settings-forms/search.ts) over a fake server
// of its one route, its page (src/lib/settings-pages/search.ts) string-rendered by the kit's PageView over its own
// views in each named state (src/lib/search-states.test.helper.ts via src/lib/search-r1.test.helper.tsx), and every
// parity mark found across those states.
// Time (R6): the first run in a fresh checkout compiles the component's TSX graph for Solid's SSR build
// (0.6-0.7 s cold on trunk's 8-module closure; 3.8 s measured under load 91; esbuild/Babel compile, cached
// under .cache/settings-kit-ssr by file content); a fresh run with the cache warm measures 0.2-0.7 s.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { SearchSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import type { SearchSnapshot } from "./search-states.test.helper";
import type { SearchViewSource } from "./search-screen";
import { searchStartAction } from "./search-screen";
import { getSearchSettings } from "./api";
import { SEARCH_SNAPSHOTS } from "./search-states.test.helper";
import { parityItemsOf, compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { SEARCH_FORM } from "./settings-forms/search";
import { PAGE } from "./settings-pages/search";
import { setHome } from "./ui-state";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("./search-r1.test.helper.tsx", import.meta.url);
const { PageView, words, views: defaultViews } = await loadR1Screen("search", {
  component: componentUrl,
  words: "SEARCH_WORDS",
  views: "SEARCH_VIEWS",
});
type ScreenModule = {
  makeSearchViews(source: SearchViewSource): Readonly<Record<string, () => unknown>>;
  snapshotSource(snapshot: SearchSnapshot): SearchViewSource;
};
const screen = (await import(pathToFileURL(compileSsr(componentUrl.pathname)).href)) as ScreenModule;

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const textOf = (out: string) =>
  out
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** A fake server for GET/PUT /api/settings/search, holding the default (off) standing. */
function fakeServer() {
  const base = SEARCH_SNAPSHOTS.off!.info!;
  const s = {
    info: { ...base, settings: { version: 1 as const, localService: false } } as SearchSettingsInfo,
    puts: [] as unknown[],
    fail: null as { status: number; error: string } | null,
    getFails: false,
    hold: null as Promise<void> | null,
  };
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/search") return new Response("no route", { status: 404 });
    if (s.getFails) return Response.json({ error: "The server isn't reachable." }, { status: 500 });
    if (req?.method === "PUT") {
      await s.hold;
      const body = JSON.parse(String(req.body)) as { localService: boolean };
      s.puts.push(body);
      if (s.fail) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      s.info = { ...s.info, settings: { version: 1, localService: body.localService } };
      return Response.json(s.info);
    }
    return Response.json(s.info);
  };
  return { s, t };
}

async function loadedForm(): Promise<FormBinding<any>> {
  const { t } = fakeServer();
  const form = createForm(SEARCH_FORM, t, plainCells);
  await form.load();
  return form;
}

async function renderState(name: string, form: FormBinding<any>, file?: string): Promise<string> {
  const base = SEARCH_SNAPSHOTS[name]!;
  const snap = file === undefined || !base.info ? base : { ...base, info: { ...base.info, file } };
  const source = screen.snapshotSource(snap);
  if (snap.startError) await new Promise((r) => setTimeout(r, 0));
  const views = screen.makeSearchViews(source);
  return html(() => PageView({ page: PAGE, forms: [form], words, views }));
}

const marksIn = (out: string): Set<string> => new Set([...out.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]!));

test("the page is the brief's sections in order, with the one immediate switch row and today's intro", () => {
  assert.equal(PAGE.intro, "How chats search the web and read links on this computer. Search uses Exa by default and needs nothing installed.");
  assert.deepEqual(
    PAGE.sections.map((s) => s.id),
    ["overall", "sources", "helpers", "stored-in"],
  );
  const row = PAGE.sections[0]!.items.find((i) => "row" in i) as { row: string; copy?: { hint?: string } } | undefined;
  assert.equal(row?.row, "search.local-service");
  assert.match(row?.copy?.hint ?? "", /^Off by default\. On, Search falls back to it when Exa is busy, and Read reads pages through it\./);
});

test("the immediate form reads the standing, writes the switch at once, and refuses in the switch's own words", async () => {
  const { s, t } = fakeServer();
  const form = createForm(SEARCH_FORM, t, plainCells);
  await form.load();
  const field = form.field("search.local-service");
  assert.equal(field.saved(), false);
  assert.equal(form.loadError(), null);
  field.pick(true);
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(s.puts, [{ localService: true }]);
  assert.equal(field.saved(), true);
  assert.equal(form.error(), null);
  field.pick(false);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(s.puts, [{ localService: true }, { localService: false }]);

  // A refusal (409 store locked) keeps the store as it was and says the switch's own sentence.
  s.fail = { status: 409, error: "The settings file is locked." };
  field.pick(true);
  const refused = await form.save();
  assert.equal(refused.status, "refused");
  assert.deepEqual(s.puts.at(-1), { localService: true });
  assert.equal(form.error()?.message, "Couldn't turn the local search service on. The settings file is locked.");
  assert.equal(formatError(form), "Couldn't turn the local search service on. The settings file is locked.");

  // The same refusal while turning it off says "off": the word follows the change sent, not the last saved value.
  s.fail = null;
  field.pick(true);
  assert.equal((await form.save()).status, "saved");
  s.fail = { status: 409, error: "The settings file is locked." };
  field.pick(false);
  const refusedOff = await form.save();
  assert.equal(refusedOff.status, "refused");
  assert.deepEqual(s.puts.at(-1), { localService: false });
  assert.equal(formatError(form), "Couldn't turn the local search service off. The settings file is locked.");
});

test("a poll failure with no standing says so when the form itself loaded", async () => {
  const form = await loadedForm();
  const source = screen.snapshotSource({ readError: "The server isn't reachable." });
  const out = html(() => PageView({ page: PAGE, forms: [form], words, views: screen.makeSearchViews(source) }));
  assert.match(textOf(out), /Couldn't read the search settings\./);
  assert.match(textOf(out), /The server isn't reachable\./);
});

test("a network failure never shows the browser's words: the read banner says the screen's words, the switch failure, Try Again and the poll say Sova's sentence", async () => {
  const { UNREACHABLE } = await import("./settings-kit/http");
  assert.equal(UNREACHABLE, "The Sova server isn't reachable.");
  const down: Transport = async () => {
    throw new TypeError("Failed to fetch");
  };
  const emptyViews = screen.makeSearchViews(screen.snapshotSource({}));

  // Form read: the banner says the screen's own words only (item 118), never the server's or the browser's.
  const read = createForm(SEARCH_FORM, down, plainCells);
  await read.load();
  assert.equal(read.loadError(), UNREACHABLE);
  const readOut = html(() => PageView({ page: PAGE, forms: [read], words, views: emptyViews }));
  assert.ok(!readOut.includes("Failed to fetch"), "the read banner shows no browser words");
  assert.match(textOf(readOut), /Couldn't read the search settings\. Nothing was changed\./);
  assert.ok(!readOut.includes("The Sova server isn't reachable."), "the read banner shows none of the server's text");

  // The switch's failure line: the write's network failure is said in the switch's own sentence plus Sova's reason.
  const server = fakeServer();
  let putOffline = false;
  const flaky: Transport = async (path, init) => {
    if (putOffline && (init?.method ?? "GET") === "PUT") throw new TypeError("Failed to fetch");
    return server.t(path, init);
  };
  const form = createForm(SEARCH_FORM, flaky, plainCells);
  await form.load();
  putOffline = true;
  form.field("search.local-service").pick(true);
  const failed = await form.save();
  assert.equal(failed.status, "failed");
  assert.equal(form.error()?.message, "Couldn't turn the local search service on. The Sova server isn't reachable.");
  const failedOut = html(() => PageView({ page: PAGE, forms: [form], words, views: emptyViews }));
  assert.ok(!failedOut.includes("Failed to fetch"), "the switch failure line shows no browser words");
  assert.match(textOf(failedOut), /Couldn't turn the local search service on\. The Sova server isn't reachable\./);

  // With the network down for the fresh read too, the row still says Sova's sentence, never the browser's.
  let offline = false;
  const netDown: Transport = async (path, init) => {
    if (offline) throw new TypeError("Failed to fetch");
    return server.t(path, init);
  };
  const downForm = createForm(SEARCH_FORM, netDown, plainCells);
  await downForm.load();
  offline = true;
  downForm.field("search.local-service").pick(true);
  assert.equal((await downForm.save()).status, "failed");
  assert.ok(!(downForm.error()?.message ?? "").includes("Failed to fetch"));
  assert.match(downForm.error()?.message ?? "", /^The Sova server isn't reachable\.?$/);
  assert.match(textOf(html(() => PageView({ page: PAGE, forms: [downForm], words, views: emptyViews }))), /The Sova server isn't reachable\./);

  // Try Again's action: its failure line carries Sova's sentence too.
  const action = searchStartAction({ set: () => {} } as never, form, down, plainCells);
  assert.equal((await action.press(async () => true)).status, "failed");
  assert.equal(action.error()?.message, "Couldn't start the local search service. The Sova server isn't reachable.");

  // The poll: getSearchSettings (the screen's poll fetcher) maps a browser fetch TypeError to Sova's sentence.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  try {
    await assert.rejects(
      () => getSearchSettings(),
      (e: Error) => e.message === UNREACHABLE && !e.message.includes("Failed to fetch"),
    );
  } finally {
    globalThis.fetch = realFetch;
  }

  // A server that answered keeps its own reason (never replaced by the unreachable sentence).
  const answered: Transport = async () => Response.json({ error: "The search store is broken." }, { status: 500 });
  const bad = createForm(SEARCH_FORM, answered, plainCells);
  await bad.load();
  assert.equal(bad.loadError(), "The search store is broken.");
});

function formatError(form: FormBinding<any>): string | undefined {
  return form.error()?.message;
}

test("every local-service state draws its own chip, line and parity mark; the overall reading and counts follow the sources", async () => {
  const form = await loadedForm();
  const cases: [string, string, string, RegExp][] = [
    ["off", "search.local-service#off", "Off", /Nothing runs\. Search uses Exa only, and Read reads pages with its plain reader\./],
    ["on", "search.local-service#on", "On", /It starts at the first search or read that needs it, and keeps running\./],
    ["checking", "search.local-service#checking", "Checking", /Checking the container engine\./],
    ["building", "search.local-service#building", "Building", /Building its image from the reviewed source\. The first build takes a minute or two\./],
    ["starting", "search.local-service#starting", "Starting", /Starting its container\./],
    ["running", "search.local-service#running", "Running", /Running as sova-sharp-search, on this computer only\./],
    ["cant-start", "search.local-service#cant-start", "Can't start", /It can't start without a container engine Sova can use\. Search uses Exa only until it can\./],
  ];
  for (const [name, mark, word, line] of cases) {
    const out = await renderState(name, form);
    assert.ok(marksIn(out).has(mark), `${name}: ${mark} mark`);
    const chip = /<span[^>]*data-testid="search-local-chip"[^>]*>([\s\S]*?)<\/span>/.exec(out)?.[1] ?? "";
    assert.equal(textOf(chip).trim(), word, `${name}: chip word`);
    assert.match(textOf(out), line, `${name}: line`);
  }
  const running = await renderState("running", form);
  assert.match(running, /role="status"[^>]*>[\s\S]*?Working/, "all four sources available is Working");
  assert.match(textOf(running), /Agents can search the web, and every source is available\./);
  assert.match(textOf(running), /Sources 4 of 4 available · Helper programs 2 of 3 available/);
  const off = await renderState("off", form);
  assert.match(textOf(off), /Working, with gaps/);
  assert.match(textOf(off), /Agents can search the web, but some sources aren't available until the gaps below are fixed\./);
  assert.match(textOf(off), /Sources 2 of 4 available · Helper programs 2 of 3 available/);
});

test("the container engine row carries its label, value and state mark", async () => {
  const form = await loadedForm();
  const cases: [string, string, RegExp][] = [
    ["engine-not-checked", "search.engine#not-checked", /Not checked yet/],
    ["engine-none", "search.engine#none", /None found\. Install Docker or Podman\./],
    ["engine-found", "search.engine#found", /Docker can't be used \(no answer\) · Podman isn't installed/],
  ];
  for (const [name, mark, value] of cases) {
    const out = await renderState(name, form);
    assert.ok(marksIn(out).has("search.engine"), `${name}: base mark`);
    assert.ok(marksIn(out).has(mark), `${name}: ${mark}`);
    assert.match(textOf(out), /Container engine/);
    assert.match(textOf(out), value);
  }
});

test("the switch's failure comes from the kit's immediate row: it reverts, is off while saving, and says the switch's sentence", async () => {
  const { s, t } = fakeServer();
  const form = createForm(SEARCH_FORM, t, plainCells);
  await form.load();
  const field = form.field("search.local-service");

  // Refused: back to off (reverted), atOnce failed, the row draws the failure under #failed.
  s.fail = { status: 409, error: "The settings file is locked." };
  field.pick(true);
  const refused = await form.save();
  assert.equal(refused.status, "refused");
  assert.equal(field.value(), false, "the draft goes back to the saved value");
  assert.equal(field.saved(), false);
  assert.equal(field.atOnce()?.state, "failed");
  assert.equal(form.error()?.message, "Couldn't turn the local search service on. The settings file is locked.");
  const views = screen.makeSearchViews(screen.snapshotSource(SEARCH_SNAPSHOTS.failed!));
  const failed = html(() => PageView({ page: PAGE, forms: [form], words, views }));
  assert.ok(marksIn(failed).has("search.local-service#failed"));
  const failedLine = /<span[^>]*data-item="search\.local-service#failed"[^>]*>([\s\S]*?)<\/span>/.exec(failed)?.[1] ?? "";
  assert.match(textOf(failedLine), /Couldn't turn the local search service on\. The settings file is locked\./);
  assert.ok(!marksIn(failed).has("search.start"), "no Try Again while off");

  // Picked: off ("Saving…") while its own write runs, then saved.
  s.fail = null;
  let release!: () => void;
  s.hold = new Promise((r) => (release = r));
  field.pick(true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(field.atOnce()?.state, "saving");
  assert.equal(field.disabled(), "Saving…");
  release();
  assert.equal((await form.save()).status, "saved");
  assert.equal(field.atOnce()?.state, "saved");
  assert.equal(field.saved(), true);
  s.hold = null;
});

test("Try Again shows only when the service can't start; its failure carries the words and mark", async () => {
  const form = await loadedForm();
  const cantStart = await renderState("cant-start", form);
  assert.ok(marksIn(cantStart).has("search.start"));
  const button = /<div\b[^>]*data-item="search\.start"[^>]*>[\s\S]*?<button\b[^>]*>([^<]*)<\/button>/.exec(cantStart);
  assert.equal(textOf(button?.[1] ?? ""), "Try Again");
  assert.ok(visibleButton(cantStart), "Try Again is enabled in Can't start");

  const startFailed = await renderState("start-failed", form);
  assert.ok(marksIn(startFailed).has("search.start#failed"));
  assert.match(textOf(startFailed), /Couldn't start the local search service\. Cannot connect to the Docker daemon\./);

  for (const name of ["off", "on", "running"]) assert.ok(!marksIn(await renderState(name, form)).has("search.start"), `${name}: no Try Again`);
});

function visibleButton(out: string): boolean {
  const m = /<div\b[^>]*data-item="search\.start"[^>]*>[\s\S]*?(<button\b[^>]*>)/.exec(out)?.[1] ?? "";
  return !/\sdisabled(?:=""|\s|>|\/)/.test(m);
}

test("Sources and Helper programs are today's rows with their chips and reasons; Stored in shows the path and Copy Path", async () => {
  const form = await loadedForm();
  const off = await renderState("off", form);
  assert.match(textOf(off), /Sources · 4/);
  assert.match(textOf(off), /Helper programs · 3/);
  assert.ok(!/Read-only|This host/.test(textOf(off)), "no hand-typed where-words in the sections before Kit item 21");
  assert.ok(marksIn(off).has("search.sources"));
  assert.ok(marksIn(off).has("search.helpers"));
  for (const words of ["Exa", "search, by default", "Local search service", "search when Exa can't, and reading pages", "Claude", "researched answers", "OpenAI", "researched answers when Claude can't"]) {
    assert.ok(textOf(off).includes(words), `source row: ${words}`);
  }
  assert.ok(textOf(off).includes("Available"));
  assert.ok(textOf(off).includes("Not available"));
  assert.ok(textOf(off).includes("turned off"));
  assert.ok(textOf(off).includes("not signed in on this computer"));
  for (const words of ["pdftotext", "Reads PDFs", "yt-dlp", "Reads YouTube transcripts", "gh", "Reads GitHub issues and pull requests", "Found", "Not found"]) {
    assert.ok(textOf(off).includes(words), `helper row: ${words}`);
  }
  assert.ok(marksIn(off).has("search.engine#found"));
  assert.match(textOf(off), /Docker found\. Sova tries it when you turn this on\./);

  assert.ok(marksIn(off).has("frame:search#stored-in"));
  // Stored in draws the file path the server sends, home shortened, with Copy Path beside it.
  const stored = await renderState("off", form, "/srv/sample/search-settings.json");
  assert.match(textOf(stored), /Stored in/);
  assert.ok(textOf(stored).includes("/srv/sample/search-settings.json"));
  assert.match(stored, /<button[^>]*>[\s\S]*?Copy Path[\s\S]*?<\/button>/);
  setHome("/home/proof");
  try {
    assert.match(textOf(await renderState("off", form, "/home/proof/.pi/agent/sova/search-settings.json")), /Stored in ~\/\.pi\/agent\/sova\/search-settings\.json/);
  } finally {
    setHome(null);
  }
});

test("loading shows intro and the kit's waiting line; a failed read shows the load-error banner in the screen's words", async () => {
  const snap: SearchSnapshot = {};
  const source = screen.snapshotSource(snap);
  const views = screen.makeSearchViews(source);
  const { t } = fakeServer();
  const reading = createForm(SEARCH_FORM, t, plainCells);
  const readingOut = html(() => PageView({ page: PAGE, forms: [reading], words, views }));
  assert.ok(marksIn(readingOut).has("frame:search#loading"));
  assert.match(textOf(readingOut), /Not read yet\./);

  const failing: Transport = async () => Response.json({ error: "The server isn't reachable." }, { status: 500 });
  const failed = createForm(SEARCH_FORM, failing, plainCells);
  await failed.load();
  const failedOut = html(() => PageView({ page: PAGE, forms: [failed], words, views }));
  assert.ok(marksIn(failedOut).has("frame:search#load-error"));
  assert.match(textOf(failedOut), /Couldn't read the search settings\./);
});

test("every parity item except the frame's way-in is found by its mark across the named states and the form's read states", async () => {
  const form = await loadedForm();
  const found = new Set<string>();
  for (const name of Object.keys(SEARCH_SNAPSHOTS)) for (const m of marksIn(await renderState(name, form))) found.add(m);
  const snap: SearchSnapshot = {};
  const views = screen.makeSearchViews(screen.snapshotSource(snap));
  const reading = createForm(SEARCH_FORM, fakeServer().t, plainCells);
  for (const m of marksIn(html(() => PageView({ page: PAGE, forms: [reading], words, views })))) found.add(m);
  const failing: Transport = async () => Response.json({ error: "boom" }, { status: 500 });
  const failed = createForm(SEARCH_FORM, failing, plainCells);
  await failed.load();
  for (const m of marksIn(html(() => PageView({ page: PAGE, forms: [failed], words, views })))) found.add(m);
  // The switch's failure: its own form fails the write, and the kit row draws #failed.
  const refusedServer = fakeServer();
  refusedServer.s.fail = { status: 409, error: "The settings file is locked." };
  const refusedForm = createForm(SEARCH_FORM, refusedServer.t, plainCells);
  await refusedForm.load();
  refusedForm.field("search.local-service").pick(true);
  await refusedForm.save();
  const refusedViews = screen.makeSearchViews(screen.snapshotSource(SEARCH_SNAPSHOTS.failed!));
  for (const m of marksIn(html(() => PageView({ page: PAGE, forms: [refusedForm], words, views: refusedViews })))) found.add(m);
  // SRC-006 is pure behaviour (the app's live region speaks the switch change): the browser test
  // src/lib/search-live.browser.test.ts proves it, listed under provenBy in the R1 test; the page draws no mark for it.
  const missing = parityItemsOf("search")
    .filter(([id, it]) => it.to !== null && it.to !== "frame:search#way-in" && id !== "SRC-006")
    .filter(([, it]) => !found.has(it.to!))
    .map(([id, it]) => `${id} → ${it.to}`);
  assert.deepEqual(missing, [], "parity items missing their data-item mark");
  // The default views export has no standing yet (so the read state draws no Copy Path or Try Again while reading);
  // the named states cover every data mark.
  assert.ok(!marksIn(html(() => PageView({ page: PAGE, forms: [form], words, views: defaultViews }))).has("search.local-service#off"));
});

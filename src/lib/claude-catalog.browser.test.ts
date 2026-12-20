// Run: pnpm exec tsx --conditions=browser --test src/lib/claude-catalog.browser.test.ts. An open Settings
// tab's model rows follow the Claude list with no reopening (§app.claude-code-provider/model-table).
// Solid's reactive (browser) build and a fake server: what `fetch` answers is all that changes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, test } from "node:test";
import ts from "typescript";
import { createEffect, createRoot } from "solid-js";
import type { ClaudeCatalogInfo, DelegateOptions } from "../../shared/protocol";
import { mergeClaudeCatalog } from "../../pi-config/extensions/claude-code/catalog.ts";
import { claudeListIsLastKnown, liveDelegateOptions, loadClaudeCatalog } from "./claude-catalog";

if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");

const NEW = "claude-nova-1-2";
const optionsWith = (...ids: string[]): DelegateOptions => ({
  backends: [{ id: "claude-code", label: "Claude Code", models: ids.map((id) => ({ id, name: id, efforts: ["low"] })) }],
});

interface Server { options: DelegateOptions | null; catalog: ClaudeCatalogInfo; optionReads: number }
let dispose: (() => void) | undefined;

function server(): Server {
  const s: Server = { options: optionsWith("claude-opus-5-5"), catalog: { data: { models: [] }, lastKnown: false }, optionReads: 0 };
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("/api/claude/catalog")) return Response.json(s.catalog);
    if (u.includes("/api/settings/delegate/options")) {
      s.optionReads++;
      return s.options ? Response.json(s.options) : Response.json({ error: "down" }, { status: 500 });
    }
    throw new Error(`unexpected ${u}`);
  }) as typeof fetch;
  return s;
}

/** A tab's rows: every state they read, and a wait for the first read that lists `id`. */
function openTab() {
  const states: string[] = [];
  const waiting: { id: string; done: () => void }[] = [];
  const ids = { now: [] as string[] };
  createRoot((d) => {
    dispose = d;
    const [options] = liveDelegateOptions();
    createEffect(() => {
      states.push(options.state);
      if (options.state !== "ready") return;
      ids.now = options()!.backends[0]!.models!.map((m) => m.id);
      for (const w of waiting) if (ids.now.includes(w.id)) w.done();
    });
  });
  // A wait that fails fast: if the page never re-reads its rows, the test must not sit out the runner's timeout.
  const lists = (id: string) =>
    ids.now.includes(id)
      ? Promise.resolve()
      : new Promise<void>((done, fail) => {
          const timer = setTimeout(() => fail(new Error(`the tab's rows never listed ${id}: the change was not read again`)), 1000);
          waiting.push({ id, done: () => (clearTimeout(timer), done()) });
        });
  return { states, ids, lists };
}

afterEach(() => {
  dispose?.();
  dispose = undefined;
  mergeClaudeCatalog({ models: [] });
});

test("a new model reaches an open tab's rows in place, never through Checking…", async () => {
  const s = server();
  const tab = openTab();
  await tab.lists("claude-opus-5-5");
  const before = tab.states.length;

  s.options = optionsWith("claude-opus-5-5", NEW);
  s.catalog = { data: { models: [{ id: NEW }] }, lastKnown: false };
  await loadClaudeCatalog();
  await tab.lists(NEW);

  assert.deepEqual([...new Set(tab.states.slice(before))], ["ready"], "the rows stay readable while they're read again");
});

test("a catalog with no change reads nothing; only the last-known flag moves", async () => {
  const s = server();
  const tab = openTab();
  await tab.lists("claude-opus-5-5");
  const reads = s.optionReads;

  s.catalog = { data: { models: [] }, lastKnown: true };
  await loadClaudeCatalog();

  assert.equal(claudeListIsLastKnown(), true);
  assert.equal(s.optionReads, reads);
  s.catalog = { data: { models: [] }, lastKnown: false };
  await loadClaudeCatalog();
  assert.equal(claudeListIsLastKnown(), false);
});

test("the server's notice reads the rows again even when the page already holds the list", async () => {
  // The race: the page read the new list from the file before the server's own list had it, so the rows
  // it read then were the old ones; the server's later notice brings the page nothing new.
  const s = server();
  const tab = openTab();
  await tab.lists("claude-opus-5-5");
  s.catalog = { data: { models: [{ id: NEW }] }, lastKnown: false };
  await loadClaudeCatalog({ serverChanged: true });

  s.options = optionsWith("claude-opus-5-5", NEW);
  await loadClaudeCatalog({ serverChanged: true });
  await tab.lists(NEW);
});

test("a re-read that fails leaves the rows as they are", async () => {
  const s = server();
  const tab = openTab();
  await tab.lists("claude-opus-5-5");

  s.options = null;
  s.catalog = { data: { models: [{ id: NEW }] }, lastKnown: false };
  const failed = s.optionReads + 1;
  await loadClaudeCatalog();
  // Bounded: a read that never comes fails here at once instead of waiting out the runner's timeout.
  const deadline = Date.now() + 1000;
  while (s.optionReads < failed && Date.now() < deadline) await new Promise((r) => setTimeout(r, 1));
  assert.ok(s.optionReads >= failed, "the failed re-read was asked for");
  await new Promise((r) => setTimeout(r, 5));

  assert.deepEqual(tab.ids.now, ["claude-opus-5-5"]);
  assert.equal(tab.states.at(-1), "ready");
});

test("readers on one screen share one delegate-options request; the last reader disposing lets the next screen read afresh", async () => {
  const s = server();
  let first: ReturnType<typeof liveDelegateOptions> | undefined;
  let second: ReturnType<typeof liveDelegateOptions> | undefined;
  let disposeFirst: (() => void) | undefined;
  let disposeSecond: (() => void) | undefined;
  createRoot((d) => {
    disposeFirst = d;
    first = liveDelegateOptions();
  });
  createRoot((d) => {
    disposeSecond = d;
    second = liveDelegateOptions();
  });
  assert.equal(first, second, "both readers take the same resource");
  const deadline = Date.now() + 1000;
  while (s.optionReads < 1 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 1));
  assert.equal(s.optionReads, 1, "one GET for both readers");
  assert.equal(typeof first![1].refetch, "function", "Check Again refetches the same resource");
  disposeFirst!();
  disposeSecond!();
  await new Promise((r) => setTimeout(r, 0));
  let third: ReturnType<typeof liveDelegateOptions> | undefined;
  let disposeThird: (() => void) | undefined;
  createRoot((d) => {
    disposeThird = d;
    third = liveDelegateOptions();
  });
  assert.notEqual(third, first, "the next screen takes a fresh resource");
  const again = Date.now() + 1000;
  while (s.optionReads < 2 && Date.now() < again) await new Promise((r) => setTimeout(r, 1));
  assert.equal(s.optionReads, 2, "the next screen reads afresh");
  disposeThird!();
  await new Promise((r) => setTimeout(r, 0));
});

/** Whether a module calls `name` (read from its syntax tree, so formatting or a rename elsewhere doesn't break it). */
function callsFunction(file: string, name: string): boolean {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Whether a `.tsx` module draws the JSX component `name`. */
function usesJsx(file: string, name: string): boolean {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = false;
  const visit = (node: ts.Node): void => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ts.isIdentifier(node.tagName) && node.tagName.text === name) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test("every screen with model rows reads them through the live list", async () => {
  const src = join(import.meta.dirname, "..");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !n.includes(".test.") ? [p] : [];
  });
  const direct = files(src).filter((f) => /\bgetDelegateOptions\b/.test(readFileSync(f, "utf8"))).map((f) => f.slice(src.length + 1)).sort();
  assert.deepEqual(direct, ["lib/api.ts", "lib/claude-catalog.ts"], "a screen that calls getDelegateOptions itself needs its tab reopened to see a new model");
  // The screens' own offer reads follow the shared live read: Summaries exports the live module's own offer, Overseer's
  // offer factory follows the live options' error and retry, and both components take liveDelegateOptions(); Profiles'
  // rows are the kit's ModelWorkerRow over the shared read.
  const ROOT = fileURLToPath(new URL("../..", import.meta.url));
  const server = (p: string) => pathToFileURL(join(ROOT, "node_modules", p)).href;
  const resolveBare = (s: string) => (s === "solid-js" ? server("solid-js/dist/server.js") : s === "solid-js/web" ? server("solid-js/web/dist/server.js") : import.meta.resolve(s));
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const summariesMod = (await importSsr(new URL("../components/SummariesSettings.tsx", import.meta.url), resolveBare)) as { SUMMARIES_OFFER: unknown };
  const summariesDraft = await import("./summaries-draft");
  assert.equal(summariesMod.SUMMARIES_OFFER, summariesDraft.summariesOffer, "Summaries' exported offer is the live module's own read");
  const overseerMod = (await importSsr(new URL("../components/OverseerSettings.tsx", import.meta.url), resolveBare)) as {
    makeOverseerOffer(source: { form: () => { loaded: () => boolean; loadError: () => string | null } }, live: unknown): { failed: () => boolean; retry: () => void };
  };
  const options = Object.assign(() => undefined, { error: undefined as unknown });
  let retries = 0;
  const offer = overseerMod.makeOverseerOffer(
    { form: () => ({ loaded: () => true, loadError: () => null }) },
    [options, { refetch: () => void retries++ }] as never,
  );
  assert.equal(offer.failed(), false, "no options error: no couldn't-check banner");
  options.error = new Error("down");
  assert.equal(offer.failed(), true, "the options error shows the couldn't-check banner");
  offer.retry();
  assert.equal(retries, 1, "Check Again refetches the shared live read");
  assert.ok(callsFunction(join(src, "components", "OverseerSettings.tsx"), "liveDelegateOptions"), "OverseerSettings takes the shared live delegate-options read");
  assert.ok(callsFunction(join(src, "components", "SummariesSettings.tsx"), "liveDelegateOptions"), "SummariesSettings takes the shared live delegate-options read");
  assert.ok(usesJsx(join(src, "lib", "profiles-worker-details.tsx"), "ModelWorkerRow"), "Profiles rows take the kit's live delegate-options read");
});

// Run: pnpm exec tsx --conditions=browser --test src/lib/claude-catalog.browser.test.ts. An open Settings
// tab's model rows follow the Claude list with no reopening (§app.claude-code-provider/model-table).
// Solid's reactive (browser) build and a fake server: what `fetch` answers is all that changes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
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

test("every screen with model rows reads them through the live list", () => {
  const src = join(import.meta.dirname, "..");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !n.includes(".test.") ? [p] : [];
  });
  const direct = files(src).filter((f) => /\bgetDelegateOptions\b/.test(readFileSync(f, "utf8"))).map((f) => f.slice(src.length + 1)).sort();
  assert.deepEqual(direct, ["lib/api.ts", "lib/claude-catalog.ts"], "a screen that calls getDelegateOptions itself needs its tab reopened to see a new model");
  // Profiles' rebuilt screen draws its model rows through the kit's ModelWorkerRow, whose worker core takes the shared
  // live read (src/components/form/model-worker-core.tsx); the screen's own offer read is profiles-live's.
  for (const screen of ["OverseerSettings", "SummariesSettings"])
    assert.match(readFileSync(join(src, "components", `${screen}.tsx`), "utf8"), /= liveDelegateOptions\(\);/, screen);
  assert.match(readFileSync(join(src, "lib", "profiles-worker-details.tsx"), "utf8"), /<ModelWorkerRow /, "Profiles rows take the kit's live delegate-options read");
});

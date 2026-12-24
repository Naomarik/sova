// Run: pnpm test -- src/lib/general-release-list.browser.test.ts (Solid's reactive build).
// Settings → General lists the releases while Update from holds a release (GEN-070): the real panel, whose effect asks,
// over the shared unit DOM shim (plain nodes, no browser or layout) and a stand-in server.
// Time (R6): ~2-3 s fresh (babel-preset-solid compiles the screen's graph once per run; the test is milliseconds).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { UpdatesState } from "../../shared/protocol";
import { byMark, createTestDom, createUniversalCompiler, findAll, installTestDom, textOf, type DomNode } from "./test-dom-shim.test.helper";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const doc = createTestDom();
const restoreDom = installTestDom(doc);
const compiler = createUniversalCompiler(ROOT);
const g = globalThis as Record<string, unknown>;
const stored = new Map<string, string>();
g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  restoreDom();
  compiler.dispose();
  delete g.localStorage;
});

const AT = "2026-12-01T10:00:00Z";
const STATE: UpdatesState = {
  settings: { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false },
  running: {
    head: "a".repeat(40), startedHead: "a".repeat(40), version: null, baseVersion: "v0.3.2", pastBase: 86, branch: "master", kind: "developer", canUpgrade: true, whyNot: null,
    startedAt: AT, canRestart: false, restartWhyNot: null, restartUnit: null, diskAhead: null,
  },
  lastCheck: null, checking: false, checksOff: false, nextCheckAt: null, job: null, available: false, autoRefusal: null, notesAvailable: false, releases: null,
};
const LISTED: UpdatesState = { ...STATE, releases: { at: AT, releases: [{ tag: "v0.19.0", date: "2026-11-30", newest: true, running: false }] } as never };

/** Each ask for the list, answered by hand. */
const asks: ((r: Response) => void)[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost").pathname;
  if (path === "/api/updates") return Response.json(STATE);
  if (path === "/api/updates/releases") return new Promise<Response>((r) => asks.push(r));
  return Response.json({ error: "no route" }, { status: 404 });
}) as typeof fetch;

const solid = await import("solid-js");
const shim = (await import(compiler.shimUrl)) as { insert(parent: DomNode, accessor: () => unknown): void };
const { setUpdatesState } = await import("./updates");
const { GeneralPanel } = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/components/GeneralSettings.tsx"))).href)) as typeof import("../components/GeneralSettings");

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 1));
};

test("a refused release listing is said, isn't asked again by itself, and is asked again when the source is picked again; a list that arrives ends the refusal", { timeout: 20_000 }, async () => {
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  const dispose = solid.createRoot((d) => {
    shim.insert(root, () => solid.createComponent(GeneralPanel, {}));
    return d;
  });
  /** Picks a source in the select, as a person does. */
  const pick = async (key: string) => {
    const select = findAll(root, (n) => n.tag === "select" && n.props?.id === "setting-general.update-source")[0];
    assert.ok(select, "Update from is drawn");
    (select.props!.onChange as (e: unknown) => void)({ currentTarget: { value: key } });
    await settle();
  };
  const refuse = async () => {
    asks.at(-1)!(Response.json({ error: "Sova is restarting" }, { status: 503 }));
    await settle();
  };
  const said = () => byMark(root, "general.update-source#listing").map((n) => textOf(n)).join(" ");
  const REFUSED = /Couldn't list the releases\. Sova is restarting\./;
  try {
    await settle();
    assert.equal(asks.length, 0, "nothing is listed for the stable releases");
    await pick("release");
    assert.equal(asks.length, 1);
    assert.match(said(), /Listing releases…/);
    await refuse();
    assert.match(said(), REFUSED);
    setUpdatesState({ ...STATE });
    await settle();
    assert.equal(asks.length, 1, "neither the refusal nor a fresh state of the updates asks again");

    await pick("stable");
    assert.equal(asks.length, 1, "leaving asks nothing");
    await pick("release");
    assert.equal(asks.length, 2, "picked again: asked again, once");
    assert.doesNotMatch(said(), REFUSED);
    await refuse();
    assert.match(said(), REFUSED);
    assert.equal(asks.length, 2);

    setUpdatesState(LISTED); // Check Now's answer
    await settle();
    assert.doesNotMatch(textOf(root), /Couldn't list the releases/);
    setUpdatesState({ ...STATE });
    await settle();
    assert.equal(asks.length, 3, "a list that is gone later is asked for, not still refused");
  } finally {
    dispose();
  }
});

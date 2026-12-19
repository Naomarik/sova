// Run: pnpm test -- scripts/bundle-size.test.ts
// The size guard's measurement: the first-load set is index.html's own scripts and stylesheet
// plus the build manifest's statically imported chunks, and a lazy chunk in `chunks` alone stays
// out of it. Gzipped, the set is what the guard compares with its limit. Each screen is also measured
// at every openable address (its plain open, its Kit page's sections and item addresses, the account
// provider tabs and the merge-queue project form): a user-action chunk listed for an address counts
// toward that address's open closure and only that address's.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FIND_FACTS_MODULE, FIRST_LOAD_LIMIT, SETTINGS_FRAME_LIMIT, SETTINGS_FRAME_MODULE, SETTINGS_LATER_LIMIT, findFactsInFrame, fixtureInBuild, firstLoadFiles, measureFirstLoad, measureSettings, settingsLimitProblems } from "./bundle-size.ts";

function fixture() {
  const dist = mkdtempSync(join(tmpdir(), "sova-bundle-size-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(
    join(dist, "index.html"),
    '<script type="module" crossorigin src="/assets/entry.js"></script><link rel="stylesheet" crossorigin href="/assets/entry.css">',
  );
  writeFileSync(
    join(dist, "assets", "sova-chunks.json"),
    JSON.stringify({
      first: ["/assets/entry.js", "/assets/vendor.js", "/assets/entry.css"],
      chunks: ["/assets/entry.js", "/assets/vendor.js", "/assets/entry.css", "/assets/lazy-screen.js"],
    }),
  );
  for (const file of ["entry.js", "vendor.js", "entry.css", "lazy-screen.js"]) writeFileSync(join(dist, "assets", file), `/* ${file} */\n`.repeat(file === "lazy-screen.js" ? 500 : 20));
  return dist;
}

test("the first load is the entry, what it statically imports, and index.html's stylesheet", () => {
  const files = firstLoadFiles(fixture());
  assert.deepEqual(files, ["/assets/entry.css", "/assets/entry.js", "/assets/vendor.js"]);
});

test("a chunk only listed in the build's whole chunk list is not first load", () => {
  assert.ok(!firstLoadFiles(fixture()).includes("/assets/lazy-screen.js"));
});

test("the measurement sums raw and gzipped bytes of exactly that set", () => {
  const load = measureFirstLoad(fixture());
  assert.equal(load.files.length, 3);
  assert.equal(load.raw, load.files.reduce((n, f) => n + f.raw, 0));
  assert.equal(load.gzip, load.files.reduce((n, f) => n + f.gzip, 0));
  assert.ok(load.gzip > 0 && load.gzip < load.raw);
});

test("the guard has a positive limit set from the measured first load", () => {
  assert.ok(FIRST_LOAD_LIMIT > 0);
});

test("a named first-load file that is missing fails rather than measuring less", () => {
  const dist = fixture();
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify({ first: ["/assets/missing.js"] }));
  assert.throws(() => measureFirstLoad(dist), /ENOENT|no such file/i);
});

/** The fixture with a chunk graph: the entry and vendor first; the Settings frame imports a shared helper and its CSS,
    and loads two screens later: one shares the frame's helper and the entry's vendor and adds its own part, one is
    already loaded through another way and adds nothing. */
function settingsFixture() {
  const dist = fixture();
  // Every fixture carries its own sourceRoot and empty registries: tests must never read the repo's real registry files.
  mkdirSync(join(dist, "scripts"), { recursive: true });
  writeFileSync(join(dist, "scripts", "on-open-groups.json"), "{}\n");
  writeFileSync(join(dist, "scripts", "user-action-imports.json"), "{}\n");
  const node = (module: string | null, imports: string[] = [], dynamic: string[] = [], css: string[] = []) => ({ module, imports, dynamic, css });
  const graph = {
    "/assets/entry.js": node("src/main.tsx", ["/assets/vendor.js"], ["/assets/frame.js"]),
    "/assets/vendor.js": node(null),
    "/assets/frame.js": node(SETTINGS_FRAME_MODULE, ["/assets/vendor.js", "/assets/helper.js"], ["/assets/screen.js", "/assets/helper.js"], ["/assets/frame.css"]),
    "/assets/helper.js": node(null),
    "/assets/screen.js": node("src/components/GeneralSettings.tsx", ["/assets/helper.js", "/assets/vendor.js", "/assets/part.js"]),
    "/assets/part.js": node(null),
  };
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify({ first: ["/assets/entry.js", "/assets/vendor.js", "/assets/entry.css"], chunks: Object.keys(graph), graph }));
  for (const file of ["frame.js", "helper.js", "screen.js", "part.js", "frame.css"]) writeFileSync(join(dist, "assets", file), `/* ${file} */\n`.repeat(50));
  return dist;
}

test("the Settings frame is its chunk, what that imports and its CSS, less the first load", async () => {
  const dist = settingsFixture();
  const load = (await measureSettings(dist, dist))!;
  assert.deepEqual(load.frame.files, ["/assets/frame.css", "/assets/frame.js", "/assets/helper.js"]);
  assert.ok(load.frame.gzip > 0);
});

test("each chunk the frame loads later counts only what neither the first load nor the frame holds", async () => {
  const dist = settingsFixture();
  const load = (await measureSettings(dist, dist))!;
  assert.deepEqual(
    load.later.map((c) => [c.name, c.files]),
    [["src/components/GeneralSettings.tsx", ["/assets/part.js", "/assets/screen.js"]]],
    "the screen's chunk and its own part; the frame's helper, loaded by import() too, is not a later chunk",
  );
});

test("no chunk graph, or no frame in it, is no answer rather than a frame of nothing", async () => {
  const empty = fixture();
  assert.equal(await measureSettings(empty, empty), null);
  const dist = settingsFixture();
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify({ first: [], graph: { "/assets/entry.js": { module: "src/main.tsx", imports: [], dynamic: [], css: [] } } }));
  assert.equal(await measureSettings(dist, dist), null);
});

test("the Settings limits: the frame's is under each later chunk's", () => {
  assert.ok(SETTINGS_FRAME_LIMIT > 0 && SETTINGS_FRAME_LIMIT < SETTINGS_LATER_LIMIT);
});

test("the typing fixture is caught in a production build by its module name or its mount marker", () => {
  assert.deepEqual(fixtureInBuild(settingsFixture()), [], "a clean build holds no fixture");
  const byModule = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(byModule, "assets", "sova-chunks.json"), "utf8")) as { graph: Record<string, { module: string | null }> };
  manifest.graph["/assets/fixture.js"] = { module: "server/typing-fixture/Fixture.tsx" };
  writeFileSync(join(byModule, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  assert.deepEqual(fixtureInBuild(byModule), ["server/typing-fixture/Fixture.tsx"], "a fixture module in the chunk graph is caught");
  const byMarker = settingsFixture();
  writeFileSync(join(byMarker, "assets", "lazy-screen.js"), "window.__typingFixtureMount = () => {};");
  assert.deepEqual(fixtureInBuild(byMarker), ["/assets/lazy-screen.js"], "a fixture marker in an asset is caught");
});

test("any module under server/typing-fixture/ folded into another chunk is caught, renamed or not", () => {
  const folded = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(folded, "assets", "sova-chunks.json"), "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[] }>;
  };
  manifest.graph["/assets/screen.js"]!.modules = ["src/components/GeneralSettings.tsx", "server/typing-fixture/renamed-data.ts"];
  writeFileSync(join(folded, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  assert.deepEqual(fixtureInBuild(folded), ["server/typing-fixture/renamed-data.ts"], "a fixture module folded into a screen's chunk is caught even with no marker");
});

test("the Settings frame guard catches find-facts readers in its static closure, never a lazy import()", () => {
  assert.deepEqual(findFactsInFrame(settingsFixture()), [], "a clean build holds no fact readers in the frame");
  const manifestOf = (dist: string) => JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as { graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }> };
  const withReaders = settingsFixture();
  const bad = manifestOf(withReaders);
  bad.graph["/assets/find-facts.js"] = { module: FIND_FACTS_MODULE, modules: [FIND_FACTS_MODULE], imports: [], dynamic: [], css: [] };
  bad.graph["/assets/frame.js"]!.imports.push("/assets/find-facts.js");
  writeFileSync(join(withReaders, "assets", "sova-chunks.json"), JSON.stringify(bad));
  assert.deepEqual(findFactsInFrame(withReaders), [FIND_FACTS_MODULE], "a statically imported reader chunk is caught");
  const lazy = settingsFixture();
  const good = manifestOf(lazy);
  good.graph["/assets/find-facts.js"] = { module: FIND_FACTS_MODULE, modules: [FIND_FACTS_MODULE], imports: [], dynamic: [], css: [] };
  good.graph["/assets/frame.js"]!.dynamic.push("/assets/find-facts.js");
  writeFileSync(join(lazy, "assets", "sova-chunks.json"), JSON.stringify(good));
  assert.deepEqual(findFactsInFrame(lazy), [], "a chunk the frame loads by import() is not in its closure");
});

test("a screen's open cost adds every recursive on-mount import() chunk, each file counted once", async () => {
  const dist = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }>;
  };
  const node = (module: string | null, imports: string[] = [], dynamic: string[] = [], css: string[] = []) => ({ module, modules: module ? [module] : [], imports, dynamic, css });
  manifest.graph["/assets/screen.js"]!.dynamic = ["/assets/editor.js"];
  manifest.graph["/assets/editor.js"] = node("src/components/Editor.tsx", ["/assets/editor-part.js"], ["/assets/editor-sub.js", "/assets/part.js"]);
  manifest.graph["/assets/editor-part.js"] = node(null);
  manifest.graph["/assets/editor-sub.js"] = node("src/components/EditorSub.tsx");
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  for (const file of ["editor.js", "editor-part.js", "editor-sub.js"]) writeFileSync(join(dist, "assets", file), `/* ${file} */\n`.repeat(30));
  const load = (await measureSettings(dist, dist))!;
  const screen = load.later.find((c) => c.name === "src/components/GeneralSettings.tsx")!;
  assert.deepEqual(screen.entry.files, ["/assets/part.js", "/assets/screen.js"], "entry is the screen chunk and its static imports only");
  assert.deepEqual(screen.onMount.files, ["/assets/editor-part.js", "/assets/editor-sub.js", "/assets/editor.js"], "the on-mount chunk, its static part, and its own on-mount chunk; the entry's part is counted once");
  assert.deepEqual(screen.files, ["/assets/editor-part.js", "/assets/editor-sub.js", "/assets/editor.js", "/assets/part.js", "/assets/screen.js"]);
  assert.equal(screen.gzip, screen.entry.gzip + screen.onMount.gzip);
  assert.equal(new Set(screen.files).size, screen.files.length, "no file counted twice");
});

/** A screen with a user-action import and an unmarked on-mount import, plus optional user-action registry and test. */
function userActionFixture(opts: { source?: string; registry?: Record<string, unknown> | null; test?: string | null } = {}) {
  const root = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(root, "assets", "sova-chunks.json"), "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }>;
  };
  const node = (module: string | null, imports: string[] = [], dynamic: string[] = [], css: string[] = []) => ({ module, modules: module ? [module] : [], imports, dynamic, css });
  manifest.graph["/assets/screen.js"] = node("src/components/Screen.tsx", ["/assets/helper.js", "/assets/vendor.js", "/assets/part.js"], ["/assets/action.js", "/assets/mount.js"]);
  manifest.graph["/assets/action.js"] = node("src/components/Action.tsx");
  manifest.graph["/assets/mount.js"] = node("src/components/Mount.tsx");
  writeFileSync(join(root, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  for (const file of ["action.js", "mount.js"]) writeFileSync(join(root, "assets", file), `/* ${file} */\n`.repeat(20));
  mkdirSync(join(root, "src", "components"), { recursive: true });
  mkdirSync(join(root, "scripts"), { recursive: true });
  writeFileSync(
    join(root, "src", "components", "Screen.tsx"),
    opts.source ?? 'const onAction = () => import(/* user-action */ "./Action");\nconst onMount = () => import("./Mount");\nexport { onAction, onMount };\n',
  );
  if (opts.registry !== null) {
    writeFileSync(
      join(root, "scripts", "user-action-imports.json"),
      JSON.stringify(opts.registry ?? { "src/components/Screen.tsx:./Action": { test: "src/user-action.test.ts", addresses: [] } }),
    );
  }
  if (opts.test !== null) writeFileSync(join(root, "src", "user-action.test.ts"), opts.test ?? 'test("user-action ./Action: not requested on open, requested after the click", () => {});\n');
  return root;
}

test("a dynamic import marked user-action is left out of a screen's open cost; an unmarked one counts", async () => {
  const root = userActionFixture();
  const load = (await measureSettings(root, root))!;
  const screen = load.later.find((c) => c.name === "src/components/Screen.tsx")!;
  assert.deepEqual(screen.entry.files, ["/assets/part.js", "/assets/screen.js"]);
  assert.deepEqual(screen.onMount.files, ["/assets/mount.js"], "only the unmarked dynamic import counts toward open; the user-action one is left out");
  assert.ok(!screen.files.includes("/assets/action.js"));
});

test("user-action marker is exact: near-miss spellings and a line comment are red", async () => {
  for (const source of [
    'const onAction = () => import(/* user-actions */ "./Action");\nexport { onAction };\n',
    'const onAction = () => import(/* useraction */ "./Action");\nexport { onAction };\n',
    'const onAction = () => import(/* user-action please */ "./Action");\nexport { onAction };\n',
    'const onAction = () => import(// user-action\n"./Action");\nexport { onAction };\n',
  ]) {
    const root = userActionFixture({ source, registry: null, test: null });
    await assert.rejects(
      measureSettings(root, root),
      /near-miss user-action marker in src\/components\/Screen\.tsx for "\.\/Action": use the exact block comment \/\* user-action \*\/ between the import keyword and the specifier/,
      source,
    );
  }
});

test("a user-action marker on a module-scope import is red", async () => {
  const root = userActionFixture({ source: 'const pending = import(/* user-action */ "./Action");\nexport { pending };\n' });
  await assert.rejects(
    measureSettings(root, root),
    /user-action marker on a module-scope import "\.\/Action" in src\/components\/Screen\.tsx: move the import into a function, arrow or method body/,
  );
});

test("a user-action import that is not registered is red and names what to do", async () => {
  const root = userActionFixture({ registry: null });
  await assert.rejects(
    measureSettings(root, root),
    /user-action import "src\/components\/Screen\.tsx:\.\/Action" is not registered: add "src\/components\/Screen\.tsx:\.\/Action": \{ "test": "<repo-relative test file>", "addresses": \[\] \} to scripts\/user-action-imports\.json/,
  );
});

test("a user-action registry entry with no addresses list is red and names the fix", async () => {
  for (const registry of [
    { "src/components/Screen.tsx:./Action": "src/user-action.test.ts" },
    { "src/components/Screen.tsx:./Action": { test: "src/user-action.test.ts" } },
  ]) {
    const root = userActionFixture({ registry });
    await assert.rejects(measureSettings(root, root), /has no addresses list: .*addresses.*scripts\/user-action-imports\.json/);
  }
});

test("a registered user-action import whose test file is missing is red", async () => {
  const root = userActionFixture({ registry: { "src/components/Screen.tsx:./Action": { test: "src/missing.test.ts", addresses: [] } }, test: null });
  await assert.rejects(
    measureSettings(root, root),
    /user-action import "src\/components\/Screen\.tsx:\.\/Action" test file "src\/missing\.test\.ts" does not exist/,
  );
});

test("a registered user-action import whose test does not reference the specifier is red (stale test)", async () => {
  const root = userActionFixture({ test: 'test("clicks something", () => {});\n' });
  await assert.rejects(
    measureSettings(root, root),
    /user-action import "src\/components\/Screen\.tsx:\.\/Action" test file "src\/user-action\.test\.ts" does not reference the specifier "\.\/Action"/,
  );
});

test("a registered user-action entry whose import no longer exists is red", async () => {
  const root = userActionFixture({
    source: 'const onMount = () => import("./Mount");\nexport { onMount };\n',
    registry: { "src/components/Screen.tsx:./Action": { test: "src/user-action.test.ts", addresses: [] } },
  });
  await assert.rejects(
    measureSettings(root, root),
    /user-action registry entry "src\/components\/Screen\.tsx:\.\/Action" no longer matches an import marked user-action/,
  );
});

/** A screen whose on-open imports PartA and PartB are both marked one-of group provider-parts, plus optional
    registry and exclusivity test files under the fixture root. */
function onOpenGroupFixture(opts: { registry?: Record<string, unknown> | null; test?: string; source?: string } = {}) {
  const dist = settingsFixture();
  const root = dist;
  const manifest = JSON.parse(readFileSync(join(root, "assets", "sova-chunks.json"), "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }>;
  };
  const node = (module: string | null, imports: string[] = [], dynamic: string[] = [], css: string[] = []) => ({ module, modules: module ? [module] : [], imports, dynamic, css });
  manifest.graph["/assets/screen.js"] = node("src/components/Screen.tsx", ["/assets/helper.js", "/assets/vendor.js", "/assets/part.js"], ["/assets/part-a.js", "/assets/part-b.js"]);
  manifest.graph["/assets/part-a.js"] = node("src/components/PartA.tsx", ["/assets/a-part.js"], ["/assets/a-sub.js"]);
  manifest.graph["/assets/part-b.js"] = node("src/components/PartB.tsx", ["/assets/b-part.js"]);
  manifest.graph["/assets/a-part.js"] = node(null);
  manifest.graph["/assets/a-sub.js"] = node("src/components/ASub.tsx");
  manifest.graph["/assets/b-part.js"] = node(null);
  writeFileSync(join(root, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  for (const [file, n] of [["part-a.js", 80], ["part-b.js", 30], ["a-part.js", 5], ["a-sub.js", 5], ["b-part.js", 5]] as const) {
    writeFileSync(join(root, "assets", file), `/* ${file} */\n`.repeat(n));
  }
  mkdirSync(join(root, "src", "components"), { recursive: true });
  mkdirSync(join(root, "scripts"), { recursive: true });
  writeFileSync(
    join(root, "src", "components", "Screen.tsx"),
    opts.source ??
      'const a = () => import(/* on-open: one-of provider-parts */ "./PartA");\nconst b = () => import(/* on-open: one-of provider-parts */ "./PartB");\nexport { a, b };\n',
  );
  if (opts.registry !== null) writeFileSync(join(root, "scripts", "on-open-groups.json"), JSON.stringify(opts.registry ?? { "provider-parts": "src/provider-parts.test.ts" }));
  if (opts.test !== undefined) writeFileSync(join(root, "src", "provider-parts.test.ts"), opts.test);
  return root;
}

test("an on-open one-of group counts its largest member and that member's own closure, never the sum", async () => {
  const root = onOpenGroupFixture({ test: 'test("provider-parts: at most one provider editor mounts", () => {});\n' });
  const load = (await measureSettings(root, root))!;
  const screen = load.later.find((c) => c.name === "src/components/Screen.tsx")!;
  assert.deepEqual(screen.entry.files, ["/assets/part.js", "/assets/screen.js"]);
  assert.deepEqual(screen.onMount.files, ["/assets/a-part.js", "/assets/a-sub.js", "/assets/part-a.js"], "the larger member plus its static and on-mount closure; the smaller group member and its part are not counted");
  assert.ok(!screen.files.includes("/assets/part-b.js") && !screen.files.includes("/assets/b-part.js"));
  assert.equal(screen.gzip, screen.entry.gzip + screen.onMount.gzip, "each counted file once, not the group's sum");
});

test("an on-open group member that statically imports the entry chunk counts only the largest member, once", async () => {
  const root = onOpenGroupFixture({ test: 'test("provider-parts: at most one provider editor mounts", () => {});\n' });
  const manifestPath = join(root, "assets", "sova-chunks.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { graph: Record<string, { imports: string[] }> };
  manifest.graph["/assets/part-a.js"]!.imports.push("/assets/screen.js");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const load = (await measureSettings(root, root))!;
  const screen = load.later.find((c) => c.name === "src/components/Screen.tsx")!;
  assert.deepEqual(screen.onMount.files, ["/assets/a-part.js", "/assets/a-sub.js", "/assets/part-a.js"], "the member's static import back to the entry chunk must not walk the entry's group again");
  assert.ok(!screen.files.includes("/assets/part-b.js") && !screen.files.includes("/assets/b-part.js"), "the smaller member and its closure are not counted");
  assert.equal(screen.gzip, screen.entry.gzip + screen.onMount.gzip);
});

test("an on-open one-of group that is not registered is red and names what to do", async () => {
  const root = onOpenGroupFixture({ registry: {}, test: 'test("provider-parts", () => {});\n' });
  await assert.rejects(measureSettings(root, root), /on-open group "provider-parts" is not registered: add "provider-parts".*scripts\/on-open-groups\.json/);
});

test("an on-open one-of group whose registered test file is missing is red and names the test", async () => {
  const root = onOpenGroupFixture({ registry: { "provider-parts": "src/missing-provider-parts.test.ts" } });
  await assert.rejects(measureSettings(root, root), /on-open group "provider-parts" test file "src\/missing-provider-parts\.test\.ts" does not exist/);
});

test("an on-open marker naming an unknown group is red and shows the marker syntax", async () => {
  const root = onOpenGroupFixture({ source: 'const a = () => import(/* on-open: one-of */ "./PartA");\nexport { a };\n' });
  await assert.rejects(measureSettings(root, root), /unknown group in an on-open marker in src\/components\/Screen\.tsx: write a block comment "on-open: one-of <group>"/);
});

test("an on-open group's test file that does not reference the group is red (stale test)", async () => {
  const root = onOpenGroupFixture({
    registry: { "provider-parts": "src/provider-parts.test.ts" },
    test: 'test("some other group", () => {});\n',
  });
  await assert.rejects(measureSettings(root, root), /on-open group "provider-parts" test file "src\/provider-parts\.test\.ts" does not reference "provider-parts"/);
});

/** A screen fixture with Kit's pages, the screen loader and the screen source, so the guard can list and measure every
    openable address. The default screen is Alignment (a screen Kit draws, so every section of its page is listed):
    its page has sections "choices" and "review" and the item address "spec"; its chunk loads an unmarked mount chunk
    and, on a user action, an Action chunk with its own static part and on-mount chunk. */
function addressFixture(opts: {
  screen?: string;
  module?: string;
  pages?: string | null;
  source?: string;
  registry?: Record<string, unknown> | null;
  test?: string | null;
  extraScreens?: { screen: string; module: string; chunk: string; source?: string }[];
  extraFiles?: Record<string, string>;
} = {}) {
  const root = settingsFixture();
  const manifestPath = join(root, "assets", "sova-chunks.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }>;
  };
  const node = (module: string | null, imports: string[] = [], dynamic: string[] = [], css: string[] = []) => ({ module, modules: module ? [module] : [], imports, dynamic, css });
  const screen = opts.screen ?? "alignment";
  const modulePath = opts.module ?? "src/components/AlignmentScreen.tsx";
  const entries = [{ screen, module: modulePath, chunk: "/assets/screen.js", source: opts.source }, ...(opts.extraScreens ?? [])];
  for (const entry of entries) {
    const dynamic = entry.chunk === "/assets/screen.js" ? ["/assets/action.js", "/assets/mount.js"] : [];
    manifest.graph[entry.chunk] = node(entry.module, ["/assets/helper.js", "/assets/vendor.js"], dynamic);
    if (!["/assets/screen.js"].includes(entry.chunk)) manifest.graph["/assets/frame.js"]!.dynamic.push(entry.chunk);
    mkdirSync(join(root, entry.module.split("/").slice(0, -1).join("/")), { recursive: true });
    writeFileSync(
      join(root, entry.module),
      entry.source ?? (entry.chunk === "/assets/screen.js" ? 'const onAction = () => import(/* user-action */ "./Action");\nconst onMount = () => import("./Mount");\nexport { onAction, onMount };\n' : "export const screen = 1;\n"),
    );
  }
  manifest.graph["/assets/action.js"] = node("src/components/Action.tsx", ["/assets/action-part.js"], ["/assets/action-sub.js"]);
  manifest.graph["/assets/action-part.js"] = node(null);
  manifest.graph["/assets/action-sub.js"] = node("src/components/ActionSub.tsx");
  manifest.graph["/assets/mount.js"] = node("src/components/Mount.tsx");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  for (const [file, n] of [["action.js", 40], ["action-part.js", 10], ["action-sub.js", 10], ["mount.js", 10]] as const) {
    writeFileSync(join(root, "assets", file), opts.extraFiles?.[file] ?? `/* ${file} */\n`.repeat(n));
  }
  for (const entry of entries) {
    if (entry.chunk === "/assets/screen.js") continue;
    const file = entry.chunk.replace(/^\/assets\//, "");
    writeFileSync(join(root, "assets", file), opts.extraFiles?.[file] ?? `/* ${file} */\n`.repeat(20));
  }
  for (const [file, content] of Object.entries(opts.extraFiles ?? {})) if (!["action.js", "action-part.js", "action-sub.js", "mount.js"].includes(file)) writeFileSync(join(root, "assets", file), content);
  mkdirSync(join(root, "src", "components", "settings"), { recursive: true });
  mkdirSync(join(root, "src", "lib", "settings-pages"), { recursive: true });
  const loader = entries
    .map((entry) => {
      const base = entry.module.replace(/\.(tsx?|jsx?)$/, "");
      const rel = base.startsWith("src/components/settings/") ? `./${base.slice("src/components/settings/".length)}` : `../${base.slice("src/components/".length)}`;
      return `  ${JSON.stringify(entry.screen)}: () => import(${JSON.stringify(rel)}),`;
    })
    .join("\n");
  writeFileSync(join(root, "src", "components", "settings", "screens.tsx"), `export const SCREEN_CHUNKS = {\n${loader}\n};\n`);
  if (opts.pages !== null) {
    writeFileSync(
      join(root, "src", "lib", "settings-pages", "index.ts"),
      opts.pages ??
        `export const PAGES = {\n  alignment: {\n    screen: "alignment",\n    sections: [\n      { id: "choices", title: "Choices", items: [] },\n      { id: "review", title: "Review", items: [{ editor: "e", settings: [], addresses: ["spec"] }] },\n    ],\n  },\n};\n`,
    );
  }
  if (opts.registry !== null) {
    writeFileSync(
      join(root, "scripts", "user-action-imports.json"),
      JSON.stringify(opts.registry ?? { [`${modulePath}:./Action`]: { test: "src/alignment-address.test.ts", addresses: [] } }),
    );
  }
  if (opts.test !== null) {
    writeFileSync(join(root, "src", "alignment-address.test.ts"), opts.test ?? 'test("user-action ./Action: loads only after the click", () => {});\n');
  }
  return root;
}

test("a screen's per-address costs list Kit's page sections and item addresses and the merge-queue project form", async () => {
  const root = addressFixture({
    pages: `export const PAGES = {\n  accounts: { screen: "accounts", sections: [] },\n  "merge-queue": { screen: "merge-queue", sections: [] },\n};\n`,
    screen: "accounts",
    module: "src/components/AccountsScreen.tsx",
    extraScreens: [{ screen: "merge-queue", module: "src/components/MergeQueueScreen.tsx", chunk: "/assets/queue.js" }],
  });
  const load = (await measureSettings(root, root))!;
  const accounts = load.later.find((c) => c.screen === "accounts")!;
  assert.deepEqual(
    accounts.addresses!.map((a) => a.address),
    [
      "#/settings/accounts",
      "#/settings/accounts/claude",
      "#/settings/accounts/openai",
      "#/settings/accounts/antigravity",
      "#/settings/accounts/ollama-cloud",
      "#/settings/accounts/deepseek",
      "#/settings/accounts/zai",
      "#/settings/accounts/fireworks",
      "#/settings/accounts/other",
    ],
  );
  assert.deepEqual(accounts.addresses!.map((a) => a.kind), ["screen", "account", "account", "account", "account", "account", "account", "account", "account"]);
  const queue = load.later.find((c) => c.screen === "merge-queue")!;
  assert.deepEqual(queue.addresses!.map((a) => [a.address, a.kind]), [
    ["#/settings/merge-queue", "screen"],
    ["#/settings/merge-queue/<prj_…>", "project"],
  ]);
  const alignment = addressFixture();
  const alignLoad = (await measureSettings(alignment, alignment))!;
  const screen = alignLoad.later.find((c) => c.screen === "alignment")!;
  assert.deepEqual(screen.addresses!.map((a) => [a.address, a.kind]), [
    ["#/settings/alignment", "screen"],
    ["#/settings/alignment/section/choices", "section"],
    ["#/settings/alignment/section/review", "section"],
    ["#/settings/alignment/section/spec", "section"],
  ]);
  assert.equal(screen.addresses![0]!.gzip, screen.gzip, "the plain screen address is the screen's own open cost");
});

test("a user-action part listed for an address counts in that address's open closure only", async () => {
  const root = addressFixture({
    registry: {
      "src/components/AlignmentScreen.tsx:./Action": { test: "src/alignment-address.test.ts", addresses: ["#/settings/alignment/section/review"] },
    },
    test: 'test("user-action ./Action at #/settings/alignment/section/review: loads at mount there, only after the click elsewhere", () => {});\n',
  });
  const load = (await measureSettings(root, root))!;
  const screen = load.later.find((c) => c.screen === "alignment")!;
  const address = (hash: string) => screen.addresses!.find((a) => a.address === hash)!;
  assert.ok(!screen.files.includes("/assets/action.js"), "the plain open leaves the user-action part out");
  const review = address("#/settings/alignment/section/review");
  assert.deepEqual(review.files, ["/assets/action-part.js", "/assets/action-sub.js", "/assets/action.js", "/assets/mount.js", "/assets/screen.js"], "the address adds the part and its own static and on-mount closure, each once");
  assert.equal(review.gzip, review.entry.gzip + review.onMount.gzip);
  assert.equal(new Set(review.files).size, review.files.length, "each file counted once");
  for (const other of ["#/settings/alignment", "#/settings/alignment/section/choices", "#/settings/alignment/section/spec"]) {
    assert.ok(!address(other).files.includes("/assets/action.js"), `${other} must not count the part listed for review`);
  }
  assert.equal(address("#/settings/alignment/section/choices").gzip, screen.gzip, "addresses that mount nothing extra cost the screen's plain open");
});

test("an address over the screen's limit is red even when the screen's plain open fits", async () => {
  let seed = 88172645463325252n;
  let noise = "";
  for (let i = 0; i < 6000; i++) {
    seed ^= seed << 13n;
    seed &= 0xffffffffffffffffn;
    seed ^= seed >> 7n;
    seed ^= seed << 17n;
    seed &= 0xffffffffffffffffn;
    noise += seed.toString(16).padStart(16, "0");
  }
  const root = addressFixture({
    extraFiles: { "action.js": noise },
    registry: {
      "src/components/AlignmentScreen.tsx:./Action": { test: "src/alignment-address.test.ts", addresses: ["#/settings/alignment/section/review"] },
    },
    test: 'test("user-action ./Action at #/settings/alignment/section/review", () => {});\n',
  });
  const load = (await measureSettings(root, root))!;
  const screen = load.later.find((c) => c.screen === "alignment")!;
  const review = screen.addresses!.find((a) => a.address === "#/settings/alignment/section/review")!;
  assert.ok(screen.gzip < SETTINGS_LATER_LIMIT, "the screen's plain open fits under 40 KB");
  assert.ok(review.gzip > SETTINGS_LATER_LIMIT, "the address that mounts the big part goes over 40 KB");
  const problems = settingsLimitProblems(load);
  assert.ok(problems.some((p) => p.includes("screen alignment at #/settings/alignment/section/review") && p.includes("over the 40 KB limit")), problems.join("\n"));
});

test("a user-action entry's address must be an openable address of its screen, never a guess or the plain open", async () => {
  const cases: [string, RegExp][] = [
    [
      "#/settings/alignment/section/nope",
      /lists address "#\/settings\/alignment\/section\/nope", which is not an openable address of alignment \(it does not resolve to a section or part of that screen\)/,
    ],
    ["#/settings/alignment/whatever", /lists address "#\/settings\/alignment\/whatever", which is not a route the frame opens \(unknown route form\)/],
    ["#/settings/alignment", /lists the plain screen address "#\/settings\/alignment" of alignment/],
  ];
  for (const [address, pattern] of cases) {
    const root = addressFixture({
      registry: { "src/components/AlignmentScreen.tsx:./Action": { test: "src/alignment-address.test.ts", addresses: [address] } },
      test: `test("user-action ./Action at ${address}", () => {});\n`,
    });
    await assert.rejects(measureSettings(root, root), pattern, address);
  }
});

test("a user-action entry's address that opens another screen is red", async () => {
  const root = addressFixture({
    pages: `export const PAGES = {\n  alignment: { screen: "alignment", sections: [{ id: "review", items: [] }] },\n  profiles: { screen: "profiles", sections: [] },\n};\n`,
    extraScreens: [{ screen: "profiles", module: "src/components/ProfilesScreen.tsx", chunk: "/assets/profiles.js" }],
    registry: { "src/components/AlignmentScreen.tsx:./Action": { test: "src/alignment-address.test.ts", addresses: ["#/settings/profiles"] } },
    test: 'test("user-action ./Action at #/settings/profiles", () => {});\n',
  });
  await assert.rejects(measureSettings(root, root), /lists address "#\/settings\/profiles", which opens profiles rather than alignment/);
});

test("a user-action entry whose test does not name its address is red", async () => {
  const root = addressFixture({
    registry: { "src/components/AlignmentScreen.tsx:./Action": { test: "src/alignment-address.test.ts", addresses: ["#/settings/alignment/section/review"] } },
    test: 'test("user-action ./Action: only after the click", () => {});\n',
  });
  await assert.rejects(measureSettings(root, root), /test file "src\/alignment-address\.test\.ts" does not reference the address "#\/settings\/alignment\/section\/review"/);
});

test("a user-action entry's addresses cannot be checked without the screen list: fails closed", async () => {
  const root = userActionFixture({
    registry: { "src/components/Screen.tsx:./Action": { test: "src/user-action.test.ts", addresses: ["#/settings/alignment/section/review"] } },
    test: 'test("user-action ./Action at #/settings/alignment/section/review", () => {});\n',
  });
  await assert.rejects(measureSettings(root, root), /lists addresses \(#\/settings\/alignment\/section\/review\) but the screens' openable addresses could not be listed: src\/components\/settings\/screens\.tsx is missing/);
});

test("a screen whose addresses cannot be listed fails closed, naming the screen and the fix", async () => {
  const noPages = addressFixture({ pages: null });
  await assert.rejects(measureSettings(noPages, noPages), /cannot list the openable addresses of screen "alignment": src\/lib\/settings-pages\/index\.ts is missing/);
  const noScreenPage = addressFixture({ pages: 'export const PAGES = { profiles: { screen: "profiles", sections: [] } };\n' });
  await assert.rejects(measureSettings(noScreenPage, noScreenPage), /cannot list the openable addresses of screen "alignment": src\/lib\/settings-pages\/index\.ts has no page for it/);
  const badSection = addressFixture({ pages: 'export const PAGES = { alignment: { screen: "alignment", sections: [{ id: "Bad Id", items: [] }] } };\n' });
  await assert.rejects(measureSettings(badSection, badSection), /the page address "Bad Id" .* is not a route the frame opens \(unknown route form/);
  const wrongScreen = addressFixture({ pages: 'export const PAGES = { alignment: { screen: "general", sections: [] } };\n' });
  await assert.rejects(measureSettings(wrongScreen, wrongScreen), /its page in src\/lib\/settings-pages\/index\.ts says it is "general"'s/);
  const unknownTab = addressFixture({
    screen: "bogus",
    module: "src/components/Bogus.tsx",
    pages: 'export const PAGES = { bogus: { screen: "bogus", sections: [] } };\n',
  });
  await assert.rejects(measureSettings(unknownTab, unknownTab), /cannot list the openable addresses of screen "bogus": "#\/settings\/bogus" is not a route the frame opens/);
});

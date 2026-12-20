// Run: pnpm test -- scripts/bundle-size.test.ts
// The size guard's measurement: the first-load set is index.html's own scripts and stylesheet
// plus the build manifest's statically imported chunks, and a lazy chunk in `chunks` alone stays
// out of it. Gzipped, the set is what the guard compares with its limit. Each screen is also measured
// at every openable address (its plain open, its Kit page's sections and item addresses, the account
// provider tabs and the merge-queue project form): a user-action chunk listed for an address counts
// toward that address's open closure and only that address's.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FIND_FACTS_MODULE, FIRST_LOAD_LIMIT, SETTINGS_FRAME_LIMIT, SETTINGS_FRAME_MODULE, SETTINGS_LATER_LIMIT, findFactsInFrame, findIndexFormProblems, fixtureInBuild, firstLoadFiles, laterLimitFor, measureFirstLoad, measureSettings, reportSettingsSizeWarnings, settingsLimitProblems } from "./bundle-size.ts";
import { buildProofFiles } from "./write-user-action-proofs.ts";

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

test("the Settings frame is found by its modules list when its chunk has no facade module", async () => {
  const dist = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as { graph: Record<string, { module: string | null; modules?: string[] }> };
  manifest.graph["/assets/frame.js"]!.module = null;
  manifest.graph["/assets/frame.js"]!.modules = ["src/lib/settings-draft.ts", SETTINGS_FRAME_MODULE];
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  const load = (await measureSettings(dist, dist))!;
  assert.ok(load.frame.files.includes("/assets/frame.js"), "the frame chunk is measured by the module it holds");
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

test("the find index's built closure must hold no src/components/form/** module", () => {
  assert.deepEqual(findIndexFormProblems(JSON.parse(readFileSync(join(settingsFixture(), "assets", "sova-chunks.json"), "utf8")).graph), [], "a clean build's find index holds no form-kit module");
  const dist = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }>;
  };
  manifest.graph["/assets/find-index.js"] = { module: "src/lib/settings/find-index.ts", modules: ["src/lib/settings/find-index.ts"], imports: ["/assets/find-part.js"], dynamic: [], css: [] };
  manifest.graph["/assets/find-part.js"] = { module: null, modules: ["src/lib/settings/find-core.ts", "src/components/form/page.tsx"], imports: [], dynamic: [], css: [] };
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  assert.match(findIndexFormProblems(manifest.graph).join(" "), /find box's index chunk .* statically loads Settings form-kit module\(s\) src\/components\/form\/page\.tsx/);
  assert.deepEqual(findIndexFormProblems(manifest.graph, new Set(["/assets/find-part.js"])), [], "form modules already on the first load are not added by the find index");
});

test("the size guard validates malformed model and list save values", async () => {
  const pagesFor = (screen: string) => `export const PAGES = { ${screen}: { screen: ${JSON.stringify(screen)}, sections: [] } };\n`;
  const registry = (screen: string, setting: string, value: unknown) => ({
    "src/components/AlignmentScreen.tsx:./Action": {
      screen,
      world: "src/lib/alignment-world.test.helper.ts",
      addresses: [],
      click: { save: { edit: { setting, value } } },
    },
  });
  const model = addressFixture({ screen: "decisions", pages: pagesFor("decisions"), source: MARKED_SOURCE, registry: registry("decisions", "decisions.fallback", 42) });
  await assert.rejects(measureSettings(model, model), /save edit for "decisions\.fallback" on screen "decisions": value does not pass its declared rule \(a model value must be a model object\)/);
  const list = addressFixture({ screen: "accounts", pages: pagesFor("accounts"), source: MARKED_SOURCE, registry: registry("accounts", "accounts.pool-order", [1, 2]) });
  await assert.rejects(measureSettings(list, list), /save edit for "accounts\.pool-order" on screen "accounts": value does not pass its declared rule \(every list item must be a string\)/);
});

test("the size guard validates a save trigger's declared setting and rule", async () => {
  const entry = (edit: { setting: string; value: unknown }) => ({
    "src/components/AlignmentScreen.tsx:./Action": {
      screen: "alignment",
      world: "src/lib/alignment-world.test.helper.ts",
      addresses: [],
      click: { save: { edit } },
    },
  });
  const badSetting = addressFixture({ source: MARKED_SOURCE, registry: entry({ setting: "alignment.nope", value: true }) });
  await assert.rejects(
    measureSettings(badSetting, badSetting),
    /user-action registry entry "src\/components\/AlignmentScreen\.tsx:\.\/Action": save edit for "alignment\.nope" on screen "alignment": setting is not declared on screen "alignment"/,
  );
  const badValue = addressFixture({ source: MARKED_SOURCE, registry: entry({ setting: "alignment.review", value: "yes" }) });
  await assert.rejects(
    measureSettings(badValue, badValue),
    /save edit for "alignment\.review" on screen "alignment": value does not pass its declared rule/,
  );
});

test("measureSettings enforces the find-index guard over the build graph", async () => {
  const dist = settingsFixture();
  const manifest = JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as {
    graph: Record<string, { module: string | null; modules?: string[]; imports: string[]; dynamic: string[]; css: string[] }>;
  };
  manifest.graph["/assets/find-index.js"] = { module: "src/lib/settings/find-index.ts", modules: ["src/lib/settings/find-index.ts"], imports: ["/assets/find-part.js"], dynamic: [], css: [] };
  manifest.graph["/assets/find-part.js"] = { module: null, modules: ["src/lib/settings/find-core.ts", "src/components/form/page.tsx"], imports: [], dynamic: [], css: [] };
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  await assert.rejects(
    measureSettings(dist, dist),
    /the find box's index chunk \(\/assets\/find-index\.js\) statically loads Settings form-kit module\(s\) src\/components\/form\/page\.tsx/,
  );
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

/** A screen with a user-action import and an unmarked on-mount import, plus optional user-action registry. */
function userActionFixture(opts: { source?: string; registry?: Record<string, unknown> | null } = {}) {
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
  if (opts.registry !== null) writeFileSync(join(root, "scripts", "user-action-imports.json"), JSON.stringify(opts.registry ?? {}));
  return root;
}

test("user-action marker is exact: near-miss spellings and a line comment are red", async () => {
  for (const source of [
    'const onAction = () => import(/* user-actions */ "./Action");\nexport { onAction };\n',
    'const onAction = () => import(/* useraction */ "./Action");\nexport { onAction };\n',
    'const onAction = () => import(/* user-action please */ "./Action");\nexport { onAction };\n',
    'const onAction = () => import(// user-action\n"./Action");\nexport { onAction };\n',
  ]) {
    const root = userActionFixture({ source, registry: null });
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

test("a marked import whose function is called at module scope (or an IIFE) is red: it runs at mount, not in a handler", async () => {
  const called = userActionFixture({ source: 'const load = () => import(/* user-action */ "./Action");\nload();\nexport {};\n' });
  await assert.rejects(measureSettings(called, called), /user-action import "src\/components\/Screen\.tsx:\.\/Action" runs at module load: its function "load" is called at module scope/);
  const iife = userActionFixture({ source: 'const p = (() => import(/* user-action */ "./Action"))();\nexport { p };\n' });
  await assert.rejects(measureSettings(iife, iife), /user-action import "src\/components\/Screen\.tsx:\.\/Action" runs at module load: the function holding it is called where it is written/);
});

test("a marked user-action import that resolves to no chunk is red, naming the import and specifier", async () => {
  const root = userActionFixture({ source: 'const load = () => import(/* user-action */ "./Missing");\nexport { load };\n' });
  await assert.rejects(measureSettings(root, root), /user-action import "src\/components\/Screen\.tsx:\.\/Missing" resolves to no chunk in the build graph: "\.\/Missing" from src\/components\/Screen\.tsx names no built module/);
});

test("a user-action import that is not registered is red and names the generated-proof entry shape", async () => {
  const root = userActionFixture({ registry: null });
  await assert.rejects(
    measureSettings(root, root),
    /user-action import "src\/components\/Screen\.tsx:\.\/Action" is not registered: add "src\/components\/Screen\.tsx:\.\/Action": \{ "screen": "<settings screen>", "world": "src\/lib\/<screen>-r1\.test\.helper\.ts", "addresses": \[\], "click": \{ "mark": "<data-item mark>" \} or \{ "text": "<visible label>" \} \}/,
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

/** The marked import source most user-action fixtures use: ./Action on a click, ./Mount unmarked on mount. */
const MARKED_SOURCE = 'const onAction = () => import(/* user-action */ "./Action");\nconst onMount = () => import("./Mount");\nexport { onAction, onMount };\n';

/** A screen fixture with Kit's pages, the screen loader and the screen source, so the guard can list and measure every
    openable address. The default screen is Alignment (a screen Kit draws, so every section of its page is listed):
    its page has sections "choices" and "review" and the item address "spec"; its chunk loads an unmarked mount chunk
    and, on a user action, an Action chunk with its own static part and on-mount chunk. The default source is clean
    (no marked import); pass source/source MARKED_SOURCE and a registry entry with a generated proof when measuring a
    user-action import. */
function addressFixture(opts: {
  screen?: string;
  module?: string;
  pages?: string | null;
  source?: string;
  registry?: Record<string, unknown> | null;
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
    writeFileSync(join(root, entry.module), entry.source ?? "export const clean = 1;\n");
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
  // Source modules of the chunks the fixture graph names, so the generated proof can resolve its target.
  for (const [file, content] of [
    ["src/components/Action.tsx", "export const action = 1;\n"],
    ["src/components/ActionPart.tsx", "export const actionPart = 1;\n"],
    ["src/components/ActionSub.tsx", "export const actionSub = 1;\n"],
    ["src/components/Mount.tsx", "export const mount = 1;\n"],
  ] as const) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), content);
  }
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
  writeFileSync(join(root, "src", "lib", "alignment-world.test.helper.ts"), 'export const WORLD = { fetch: async () => Response.json({}) };\n');
  if (opts.registry !== null) writeFileSync(join(root, "scripts", "user-action-imports.json"), JSON.stringify(opts.registry ?? {}));
  return root;
}

/** Regenerates the fixture's generated proof files from its registry (as the repo's writer does) and writes them. */
async function writeProofs(root: string): Promise<void> {
  const { files, problems } = await buildProofFiles(root);
  assert.deepEqual(problems, [], "the fixture's registry and pages are valid");
  for (const [rel, text] of files) {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

const ALIGNMENT_ADDRESSES = ["#/settings/alignment", "#/settings/alignment/section/choices", "#/settings/alignment/section/review", "#/settings/alignment/section/spec"];
const ALIGNMENT_CLICK_ENTRY = (addresses: string[], extra: Record<string, unknown> = {}) => ({
  "src/components/AlignmentScreen.tsx:./Action": { screen: "alignment", world: "src/lib/alignment-world.test.helper.ts", addresses, click: { text: "Load" }, ...extra },
});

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
    source: MARKED_SOURCE,
    registry: ALIGNMENT_CLICK_ENTRY(["#/settings/alignment/section/review"]),
  });
  await writeProofs(root);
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

test("an address over the screen's limit is a report-only warning even when the screen's plain open fits", async () => {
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
    source: MARKED_SOURCE,
    extraFiles: { "action.js": noise },
    registry: ALIGNMENT_CLICK_ENTRY(["#/settings/alignment/section/review"]),
  });
  await writeProofs(root);
  const load = (await measureSettings(root, root))!;
  const screen = load.later.find((c) => c.screen === "alignment")!;
  const review = screen.addresses!.find((a) => a.address === "#/settings/alignment/section/review")!;
  assert.ok(screen.gzip < SETTINGS_LATER_LIMIT, "the screen's plain open fits under 40 KB");
  assert.ok(review.gzip > SETTINGS_LATER_LIMIT, "the address that mounts the big part goes over 40 KB");
  const warnings = settingsLimitProblems(load);
  assert.ok(warnings.some((p) => p.includes("screen alignment at #/settings/alignment/section/review") && p.includes("over the 40 KB limit")), warnings.join("\n"));
  const printed: string[] = [];
  assert.deepEqual(reportSettingsSizeWarnings(load, (line) => printed.push(line)), warnings);
  assert.ok(
    printed.some((line) => line.includes("warning") && line.includes("report-only") && line.includes("screen alignment at #/settings/alignment/section/review") && line.includes("over the 40 KB limit")),
    printed.join("\n"),
  );
});

test("a user-action entry's address must be an openable address of its screen, never a guess or the plain open", async () => {
  const cases: [string, RegExp][] = [
    ["#/settings/alignment/section/nope", /lists address "#\/settings\/alignment\/section\/nope", which is not an openable address of alignment \(unknown route form or unresolvable part\)/],
    ["#/settings/alignment/whatever", /lists address "#\/settings\/alignment\/whatever", which is not an openable address of alignment/],
    ["#/settings/alignment", /lists the plain screen address "#\/settings\/alignment" of alignment/],
  ];
  for (const [address, pattern] of cases) {
    const root = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([address]) });
    await assert.rejects(measureSettings(root, root), pattern, address);
  }
});

test("a user-action entry's address that opens another screen is red", async () => {
  const root = addressFixture({
    source: MARKED_SOURCE,
    pages: `export const PAGES = {\n  alignment: { screen: "alignment", sections: [{ id: "review", items: [] }] },\n  profiles: { screen: "profiles", sections: [] },\n};\n`,
    extraScreens: [{ screen: "profiles", module: "src/components/ProfilesScreen.tsx", chunk: "/assets/profiles.js" }],
    registry: ALIGNMENT_CLICK_ENTRY(["#/settings/profiles"]),
  });
  await assert.rejects(measureSettings(root, root), /lists address "#\/settings\/profiles", which opens profiles rather than alignment/);
});

test("VACUOUS_TEST: a comment-only or hand-edited registry test is red — the proof file must equal the generated text byte for byte", async () => {
  // The desk's attack: old registry shape naming a comment-only test file is not the generated-proof shape.
  const old = addressFixture({ source: MARKED_SOURCE, registry: { "src/components/AlignmentScreen.tsx:./Action": { test: "src/alignment-address.test.ts", addresses: ["#/settings/alignment/section/review"] } } });
  writeFileSync(join(old, "src", "alignment-address.test.ts"), "// ./Action #/settings/alignment/section/review\n// no test here, just a comment naming both.\n");
  await assert.rejects(measureSettings(old, old), /is not the generated-proof shape: write \{ "screen": "<settings screen>", "world": "src\/lib\/<screen>-r1\.test\.helper\.ts", "addresses": \[\.\.\.\], "click"/);
  // A no-op test placed at the generated path is red too: its bytes are not the generated file.
  const noop = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY(["#/settings/alignment/section/review"]) });
  mkdirSync(join(noop, "src", "lib"), { recursive: true });
  writeFileSync(join(noop, "src", "lib", "user-action-alignment.generated.test.ts"), '// ./Action #/settings/alignment/section/review\ntest("noop", () => {});\n');
  await assert.rejects(measureSettings(noop, noop), /generated user-action proof "src\/lib\/user-action-alignment\.generated\.test\.ts" does not match the generated text for screen "alignment": run node --import tsx scripts\/write-user-action-proofs\.ts/);
});

test("UNLISTED_PART: a marked import whose loader is called at module load is red even with a generated proof and addresses: []", async () => {
  const root = addressFixture({
    source: 'const load = () => import(/* user-action */ "./Action");\nload();\nexport {};\n',
    registry: ALIGNMENT_CLICK_ENTRY([]),
  });
  await writeProofs(root);
  await assert.rejects(measureSettings(root, root), /user-action import "src\/components\/AlignmentScreen\.tsx:\.\/Action" runs at module load: its function "load" is called at module scope/);
});

test("UNRESOLVED_MARKED: a marked import that resolves to no chunk is red, naming the import", async () => {
  const root = addressFixture({
    source: 'const load = () => import(/* user-action */ "./Missing");\nexport { load };\n',
    registry: ALIGNMENT_CLICK_ENTRY([]),
  });
  await assert.rejects(measureSettings(root, root), /user-action import "src\/components\/AlignmentScreen\.tsx:\.\/Missing" resolves to no chunk in the build graph/);
});

test("a generated proof file that is missing, or stale with no registry entries, is red", async () => {
  const missing = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([]) });
  await assert.rejects(measureSettings(missing, missing), /generated user-action proof "src\/lib\/user-action-alignment\.generated\.test\.ts" is missing for screen "alignment": run node --import tsx scripts\/write-user-action-proofs\.ts/);
  const stale = addressFixture();
  mkdirSync(join(stale, "src", "lib"), { recursive: true });
  writeFileSync(join(stale, "src", "lib", "user-action-alignment.generated.test.ts"), "// stale\n");
  await assert.rejects(measureSettings(stale, stale), /generated user-action proof "src\/lib\/user-action-alignment\.generated\.test\.ts" matches no registry entries/);
});

test("a user-action registry entry must name its screen, its addresses and exactly one click target", async () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ addresses: [], click: { text: "Load" } }, /has no screen: name the Settings screen it belongs to/],
    [{ screen: "alignment", click: { text: "Load" } }, /addresses must be a list of openable address hashes/],
    [{ screen: "alignment", addresses: [] }, /has no click target: add "click": \{ "mark": "<data-item mark>" \}, \{ "text": "<visible label>" \} or \{ "save": \{ "edit": \{ "setting": "<declared setting id>", "value": <a valid value> \} \} \}/],
    [{ screen: "alignment", addresses: [], click: {} }, /click must name exactly one target/],
    [{ screen: "alignment", addresses: [], click: { mark: "m", text: "t" } }, /click must name exactly one target/],
    [{ screen: "bogus", addresses: [], click: { text: "Load" } }, /names screen "bogus", which is not one of the Settings screens/],
  ];
  for (const [entry, pattern] of cases) {
    const root = addressFixture({ source: MARKED_SOURCE, registry: { "src/components/AlignmentScreen.tsx:./Action": entry } });
    await assert.rejects(measureSettings(root, root), pattern);
  }
  const stale = addressFixture({ source: "export const clean = 1;\n", registry: ALIGNMENT_CLICK_ENTRY([]) });
  await assert.rejects(measureSettings(stale, stale), /user-action registry entry "src\/components\/AlignmentScreen\.tsx:\.\/Action" no longer matches an import marked user-action/);
});

test("a screen with user-action entries and no world fixture is red naming the fix; a missing world file is red too", async () => {
  const noWorld = addressFixture({ source: MARKED_SOURCE, registry: { "src/components/AlignmentScreen.tsx:./Action": { screen: "alignment", addresses: [], click: { text: "Load" } } } });
  await assert.rejects(measureSettings(noWorld, noWorld), /has no world fixture: add "world": "src\/lib\/<screen>-r1\.test\.helper\.ts"/);
  const missingWorld = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([], { world: "src/lib/missing-world.test.helper.ts" }) });
  await assert.rejects(measureSettings(missingWorld, missingWorld), /user-action world fixture "src\/lib\/missing-world\.test\.helper\.ts" does not exist under the source root \(screen alignment\)/);
  const twoWorlds = addressFixture({
    source: MARKED_SOURCE,
    registry: {
      ...ALIGNMENT_CLICK_ENTRY([]),
      "src/components/Action.tsx:./ActionSub": { screen: "alignment", world: "src/lib/other-world.test.helper.ts", addresses: [], click: { text: "Load" } },
    },
  });
  writeFileSync(join(twoWorlds, "src", "lib", "other-world.test.helper.ts"), "export const WORLD = {};\n");
  writeFileSync(join(twoWorlds, "src", "components", "Action.tsx"), 'export const load = () => import(/* user-action */ "./ActionSub");\n');
  await assert.rejects(measureSettings(twoWorlds, twoWorlds), /name different world fixtures .* a screen has one world/);
});

test("world rules at the guard: a test-helper world must export WORLD with a fetch function; click.loads names only entries of the screen", async () => {
  const arbitrary = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([], { world: "src/components/Action.tsx" }) });
  await assert.rejects(measureSettings(arbitrary, arbitrary), /has no world fixture: add "world": "src\/lib\/<screen>-r1\.test\.helper\.ts"/);
  const noExport = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([]) });
  writeFileSync(join(noExport, "src", "lib", "alignment-world.test.helper.ts"), "export const NOT_WORLD = 1;\n");
  await assert.rejects(measureSettings(noExport, noExport), /user-action world fixture "src\/lib\/alignment-world\.test\.helper\.ts" must export WORLD/);
  const noFetch = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([]) });
  writeFileSync(join(noFetch, "src", "lib", "alignment-world.test.helper.ts"), "export const WORLD = {};\n");
  await assert.rejects(measureSettings(noFetch, noFetch), /WORLD must have a fetch function/);
  const badLoads = addressFixture({ source: MARKED_SOURCE, registry: ALIGNMENT_CLICK_ENTRY([], { click: { text: "Load", loads: ["src/components/AlignmentScreen.tsx:./Other"] } }) });
  await assert.rejects(measureSettings(badLoads, badLoads), /click\.loads names "src\/components\/AlignmentScreen\.tsx:\.\/Other", which is not a user-action import of screen "alignment"/);
  const otherTarget = addressFixture({
    source: 'const onAction = () => import(/* user-action */ "./Action");\nexport { onAction };\n',
    registry: {
      ...ALIGNMENT_CLICK_ENTRY([], { click: { text: "Load", loads: ["src/components/Action.tsx:./ActionSub"] } }),
      "src/components/Action.tsx:./ActionSub": { screen: "alignment", world: "src/lib/alignment-world.test.helper.ts", addresses: [], click: { text: "Other" } },
    },
  });
  writeFileSync(join(otherTarget, "src", "components", "Action.tsx"), 'export const load = () => import(/* user-action */ "./ActionSub");\n');
  await writeProofs(otherTarget).catch(() => undefined);
  await assert.rejects(measureSettings(otherTarget, otherTarget), /click\.loads names "src\/components\/Action\.tsx:\.\/ActionSub", whose click target differs/);
});

test("EMPTY_SCREEN_CHUNKS / MISSING_SCREENS / MISSING_SCREEN_ENTRY and unlistable addresses fail closed", async () => {
  const empty = addressFixture();
  writeFileSync(join(empty, "src", "components", "settings", "screens.tsx"), "export const SCREEN_CHUNKS = {};\n");
  await assert.rejects(measureSettings(empty, empty), /src\/components\/settings\/screens\.tsx's SCREEN_CHUNKS is empty: add every Settings screen's loader/);
  const missingScreens = addressFixture();
  rmSync(join(missingScreens, "src", "components", "settings", "screens.tsx"));
  await assert.rejects(measureSettings(missingScreens, missingScreens), /src\/components\/settings\/screens\.tsx is missing while src\/lib\/settings-pages\/index\.ts exists/);
  const missingEntry = addressFixture({
    pages: `export const PAGES = {\n  alignment: { screen: "alignment", sections: [] },\n  profiles: { screen: "profiles", sections: [] },\n};\n`,
    extraScreens: [{ screen: "profiles", module: "src/components/ProfilesScreen.tsx", chunk: "/assets/profiles.js" }],
  });
  writeFileSync(join(missingEntry, "src", "components", "settings", "screens.tsx"), 'export const SCREEN_CHUNKS = {\n  alignment: () => import("../AlignmentScreen"),\n};\n');
  await assert.rejects(measureSettings(missingEntry, missingEntry), /cannot list the openable addresses of screen "profiles": src\/lib\/settings-pages\/index\.ts has its page, but src\/components\/settings\/screens\.tsx's SCREEN_CHUNKS has no entry for it/);
  const noPages = addressFixture({ pages: null });
  await assert.rejects(measureSettings(noPages, noPages), /cannot list the openable addresses of screen "alignment": src\/lib\/settings-pages\/index\.ts is missing/);
  const noScreenPage = addressFixture({ pages: 'export const PAGES = { profiles: { screen: "profiles", sections: [] } };\n' });
  await assert.rejects(measureSettings(noScreenPage, noScreenPage), /src\/lib\/settings-pages\/index\.ts has a page for "profiles", which is not one of SETTINGS_TABS|has its page, but/);
  const badSection = addressFixture({ pages: 'export const PAGES = { alignment: { screen: "alignment", sections: [{ id: "Bad Id", items: [] }] } };\n' });
  await assert.rejects(measureSettings(badSection, badSection), /the page address "Bad Id" .* is not a route the frame opens \(unknown route form/);
  const wrongScreen = addressFixture({ pages: 'export const PAGES = { alignment: { screen: "general", sections: [] } };\n' });
  await assert.rejects(measureSettings(wrongScreen, wrongScreen), /its page in src\/lib\/settings-pages\/index\.ts says it is "general"'s/);
  const unknownTab = addressFixture({
    screen: "bogus",
    module: "src/components/Bogus.tsx",
    pages: 'export const PAGES = { bogus: { screen: "bogus", sections: [] } };\n',
  });
  await assert.rejects(measureSettings(unknownTab, unknownTab), /SCREEN_CHUNKS names "bogus", which is not one of SETTINGS_TABS|is not a route the frame opens/);
});

test("a user-action entry registered without a screen list fails closed", async () => {
  const root = userActionFixture({
    registry: { "src/components/Screen.tsx:./Action": { screen: "alignment", world: "src/lib/screen-world.test.helper.ts", addresses: [], click: { text: "Load" } } },
  });
  await assert.rejects(measureSettings(root, root), /is registered, but the Settings screens' openable addresses could not be listed/);
});

test("Settings size limits are report-only: the frame, screens at every address and the find index warn but pass, and accounts uses the 40 KB default", () => {
  const cost = (gzip: number) => ({ name: "n", files: ["f"], gzip });
  const screenLoad = (screen: string, address: string, kind: "screen" | "section" | "account" | "project", gzip: number) => ({
    name: `src/components/${screen}.tsx`,
    screen,
    files: ["f"],
    gzip,
    entry: cost(0),
    onMount: cost(gzip),
    addresses: [{ name: "n", files: ["f"], gzip, address, kind, entry: cost(0), onMount: cost(gzip) }],
  });
  const loadOf = (...later: unknown[]) => ({ frame: { name: "frame", files: [], gzip: 0 }, later }) as never;
  const kb425 = 42.5 * 1024;
  assert.equal(laterLimitFor({ name: "src/components/AccountsSettings.tsx", screen: "accounts" }), 40 * 1024);
  assert.equal(laterLimitFor({ name: "src/components/GeneralSettings.tsx", screen: "general" }), 40 * 1024);
  assert.equal(laterLimitFor({ name: "src/lib/settings/find-index.ts" }), 48 * 1024);
  const accountsOver = settingsLimitProblems(loadOf(screenLoad("accounts", "#/settings/accounts/claude", "account", kb425)));
  assert.equal(accountsOver.length, 1);
  assert.match(accountsOver[0]!, /screen accounts at #\/settings\/accounts\/claude is 42\.5 KB gzipped, over the 40 KB limit for screen accounts/);
  const over = settingsLimitProblems(loadOf(screenLoad("accounts", "#/settings/accounts/claude", "account", 44 * 1024)));
  assert.equal(over.length, 1);
  assert.match(over[0]!, /screen accounts at #\/settings\/accounts\/claude is 44\.0 KB gzipped, over the 40 KB limit for screen accounts/);
  const general = settingsLimitProblems(loadOf(screenLoad("general", "#/settings/general", "screen", kb425)));
  assert.match(general[0]!, /over the 40 KB limit for screen general/);
  const frame = settingsLimitProblems({ frame: { name: "frame", files: ["/assets/frame.js"], gzip: 21 * 1024 }, later: [] } as never);
  assert.equal(frame.length, 1);
  assert.match(frame[0]!, /the Settings frame is 21\.0 KB gzipped, over its 20 KB limit/);
  const find = settingsLimitProblems(
    loadOf({ name: "src/lib/settings/find-index.ts", files: ["/assets/find.js"], gzip: 49 * 1024, entry: cost(49 * 1024), onMount: cost(0) }),
  );
  assert.equal(find.length, 1);
  assert.match(find[0]!, /the find box's index/);
  assert.match(find[0]!, /over the 48 KB limit/);
  const all: string[] = [];
  const load = { frame: { name: "frame", files: ["/assets/frame.js"], gzip: 21 * 1024 }, later: [screenLoad("accounts", "#/settings/accounts/claude", "account", 44 * 1024)] } as never;
  assert.equal(reportSettingsSizeWarnings(load, (line) => all.push(line)).length, 2);
  assert.ok(all.every((line) => line.includes("warning") && line.includes("report-only by the user's ruling")), all.join("\n"));
});

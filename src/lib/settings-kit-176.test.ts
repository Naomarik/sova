// Run: pnpm test -- src/lib/settings-kit-176.test.ts
// Item 176: the build guard (beside the frame and shared-page guards) that fails when shared/settings/declare.ts
// appears in the Settings frame's chunk closure or in any screen's chunk closure (the screen panels and their own
// declarations modules the frame loads dynamically, with what they import statically), and fails closed when the
// manifest can't be measured. The find box's index and the fact readers are later chunks, not a screen's on-open
// chunk, and are skipped.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { declareGuardCheck, declareGuardProblems, DECLARE_MODULE, SETTINGS_FRAME_MODULE, type GuardManifest } from "./settings-kit/declare-guard";

function capturing<T>(fn: () => T): { result: T; errors: string[]; logs: string[] } {
  const errors: string[] = [];
  const logs: string[] = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    return { result: fn(), errors, logs };
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
}

function scratch(manifest: GuardManifest): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "kit-176-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const FRAME = "/assets/SettingsDialog.js";
const DECLARE = "/assets/declare.js";
const graphBase: NonNullable<GuardManifest["graph"]> = {
  "/assets/index.js": { module: "index.html", modules: ["src/App.tsx"], imports: [] },
  "/assets/decl-runtime.js": { module: null, modules: ["shared/settings/decl-runtime.ts"], imports: [] },
  [DECLARE]: { module: null, modules: [DECLARE_MODULE], imports: [] },
  [FRAME]: { module: SETTINGS_FRAME_MODULE, modules: [SETTINGS_FRAME_MODULE], imports: ["/assets/decl-runtime.js"], dynamic: ["/assets/OverseerSettings.js", "/assets/overseer.js", "/assets/find-index.js", "/assets/read-settings-facts.js"] },
  "/assets/OverseerSettings.js": { module: "src/components/OverseerSettings.tsx", modules: ["src/components/OverseerSettings.tsx"], imports: ["/assets/decl-runtime.js"] },
  "/assets/overseer.js": { module: "shared/settings/overseer.ts", modules: ["shared/settings/overseer.ts"], imports: ["/assets/decl-runtime.js"] },
  "/assets/find-index.js": { module: "src/lib/settings/find-index.ts", modules: ["src/lib/settings/find-index.ts"], imports: ["/assets/decl-runtime.js"] },
  // A fact reader is still a skipped later chunk (item 180: only the find box's index came off the skip list).
  "/assets/read-settings-facts.js": { module: "src/lib/settings/read-settings-facts.ts", modules: ["src/lib/settings/read-settings-facts.ts"], imports: [DECLARE] },
};

test("item 176: the guard fails when declare.ts sits in a screen panel's or a screen declarations module's chunk closure, naming the screen chunk and the chunk that holds declare.ts", () => {
  const panel = { ...graphBase, [FRAME]: { ...graphBase[FRAME]!, dynamic: ["/assets/OverseerSettings.js", "/assets/overseer.js"] }, "/assets/OverseerSettings.js": { module: "src/components/OverseerSettings.tsx", modules: ["src/components/OverseerSettings.tsx"], imports: ["/assets/decl-runtime.js", DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: panel }), [
    `the screen chunk /assets/OverseerSettings.js (src/components/OverseerSettings.tsx) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  // A screen's own declarations chunk (dynamic from the frame too) importing declare.ts is flagged the same way.
  const decl = { ...graphBase, "/assets/overseer.js": { module: "shared/settings/overseer.ts", modules: ["shared/settings/overseer.ts"], imports: [DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: decl }), [
    `the screen chunk /assets/overseer.js (shared/settings/overseer.ts) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  // Through a static import chain, too.
  const chain = { ...graphBase, "/assets/OverseerSettings.js": { module: "src/components/OverseerSettings.tsx", modules: ["src/components/OverseerSettings.tsx"], imports: ["/assets/mid.js"] }, "/assets/mid.js": { module: null, modules: ["src/lib/x.ts"], imports: [DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: chain }), [
    `the screen chunk /assets/OverseerSettings.js (src/components/OverseerSettings.tsx) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  const { dir, cleanup } = scratch({ first: ["/assets/index.js"], graph: panel });
  try {
    const { result, errors } = capturing(() => declareGuardCheck(dir));
    assert.equal(result, false, "the build guard fails");
    const msg = errors.join("\n");
    assert.match(msg, /shared\/settings\/declare\.ts must ship with no screen and not the Settings frame \(item 176\)/);
    assert.match(msg, /\/assets\/OverseerSettings\.js .* loads shared\/settings\/declare\.ts/);
  } finally {
    cleanup();
  }
});

test("item 176: the guard fails when declare.ts is in the Settings frame's own chunk closure", () => {
  const frame = { ...graphBase, [FRAME]: { module: SETTINGS_FRAME_MODULE, modules: [SETTINGS_FRAME_MODULE], imports: ["/assets/decl-runtime.js", DECLARE], dynamic: [] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: frame }), [
    `the Settings frame's chunk closure loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
});

test("item 176 + 180: the guard passes when declare.ts is only in a skipped fact reader, names the chunks it checked (the find box's index included), and FAILS when the find-index chunk carries declare.ts", () => {
  const manifest = { first: ["/assets/index.js"], graph: graphBase };
  assert.deepEqual(declareGuardProblems(manifest), [], "declare.ts in a skipped fact reader is not the frame's or a checked chunk's closure; find-index is clean");
  const { dir, cleanup } = scratch(manifest);
  try {
    const { result, errors, logs } = capturing(() => declareGuardCheck(dir));
    assert.equal(result, true, `clean manifest passes: ${errors.join(" ")}`);
    assert.match(logs.join("\n"), /settings declare guard: shared\/settings\/declare\.ts is in no screen chunk closure \(3 screen chunks checked\) and not the Settings frame/);
  } finally {
    cleanup();
  }
  // Item 180, red first: the forced scenario Accounts reported — the find-index chunk statically carries declare.ts
  // (through src/lib/settings/search.ts). The old guard skipped the find index and passed it; the new one fails it,
  // naming the find-index chunk.
  const forced = { ...graphBase, "/assets/find-index.js": { module: "src/lib/settings/find-index.ts", modules: ["src/lib/settings/find-index.ts", "src/lib/settings/search.ts"], imports: ["/assets/decl-runtime.js", DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: forced }), [
    `the screen chunk /assets/find-index.js (src/lib/settings/find-index.ts) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  const bad = scratch({ first: ["/assets/index.js"], graph: forced });
  try {
    const { result, errors } = capturing(() => declareGuardCheck(bad.dir));
    assert.equal(result, false, "the forced find-index scenario fails the build guard");
    assert.match(errors.join("\n"), /\/assets\/find-index\.js .* loads shared\/settings\/declare\.ts \(in \/assets\/declare\.js\)/);
  } finally {
    bad.cleanup();
  }
});

test("item 176: the frame chunk is found by its modules list when Rollup leaves its facade null (the frame folds a shared chunk)", () => {
  const folded = {
    first: ["/assets/index.js"],
    graph: {
      ...graphBase,
      [FRAME]: { module: null, modules: ["src/lib/settings-draft.ts", SETTINGS_FRAME_MODULE], imports: ["/assets/decl-runtime.js"], dynamic: ["/assets/OverseerSettings.js", "/assets/overseer.js"] },
    },
  };
  assert.deepEqual(declareGuardProblems(folded), []);
  const bad = {
    ...folded,
    graph: {
      ...folded.graph,
      [FRAME]: { ...folded.graph[FRAME], imports: ["/assets/decl-runtime.js", DECLARE] },
    },
  };
  assert.deepEqual(declareGuardProblems(bad), [`the Settings frame's chunk closure loads ${DECLARE_MODULE} (in ${DECLARE})`]);
});

test("item 176: the guard fails closed on a missing manifest, a manifest with no modules, or a frame chunk that lists no dynamic imports", () => {
  const empty = mkdtempSync(join(tmpdir(), "kit-176-"));
  try {
    assert.equal(capturing(() => declareGuardCheck(empty)).result, false, "no manifest fails closed");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
  assert.deepEqual(declareGuardProblems({ graph: { "/assets/a.js": { module: "x.ts" } } }), ["the chunk manifest lists no modules, so declare.ts can't be checked"]);
  const noDynamic = { first: [], graph: { [FRAME]: { module: SETTINGS_FRAME_MODULE, modules: [SETTINGS_FRAME_MODULE] } } };
  assert.deepEqual(declareGuardProblems(noDynamic), [`the Settings frame chunk ${FRAME} lists no dynamic imports, so its screens' chunk closures can't be checked`]);
});

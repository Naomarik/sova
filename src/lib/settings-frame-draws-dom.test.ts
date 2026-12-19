// The parts the Settings frame draws for each screen (lib/settings/frame-draws.ts) carry their marks
// `frame:<screen>#<part>`, rendered server-side (Solid's SSR build), so a screen's own parity check skips exactly
// these. Each listed part is found drawn with its mark; a part the list names but the frame draws unmarked fails.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { joinFooter } from "./settings-draft";
import { FRAME_DRAWS, type FrameDraw } from "./settings/frame-draws";
import { PAGES } from "./settings/pages";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (fn: () => unknown) => renderToString(fn as never).replace(/ data-hk="[^"]*"/g, "").replaceAll(/<!--[^>]*-->/g, "");
const { SettingsDialog, ScreenHead, ChunkNotice } = await importSsr(new URL("../components/SettingsDialog.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const realFetch = globalThis.fetch;
const leaves: (() => void)[] = [];
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const leave of leaves.splice(0)) leave();
});

/** The elements carrying a mark, by mark: their opening tag and what they hold. */
function marked(out: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of out.matchAll(/<([a-z0-9]+)\b[^>]*\bdata-item="(frame:[^"]+)"[^>]*>/g)) found.set(m[2]!, out.slice(m.index!, m.index! + 600));
  return found;
}

test("every part the frame draws for a screen carries its frame mark, and the list is exactly those parts", () => {
  globalThis.fetch = (async () => Response.json({})) as typeof fetch;
  // An edited form with a problem on Overseer, so the footer's line names that screen's field problem.
  leaves.push(
    joinFooter({
      screen: "overseer",
      label: "Overseer",
      saves: "staged",
      dirty: () => true,
      problem: () => "Overseer: Limit must be a whole number.",
      saving: () => false,
      error: () => null,
      save: async () => ({ status: "skipped" }),
      discard() {},
      reset() {},
    } as never),
  );
  const dialog = marked(html(() => SettingsDialog({ onClose() {} })));
  const head = marked(html(() => ScreenHead({ id: "memory", title: "Memory", scope: { where: { word: "This computer", place: "computer", synced: false }, save: "Saves at once" } })));
  const failed = marked(html(() => ChunkNotice({ id: "mesh", title: "Mesh", state: { kind: "failed" }, retry() {} })));

  const drawn: Record<FrameDraw, { mark: string; in: Map<string, string>; shows: RegExp }> = {
    "way-in": { mark: "frame:keyboard#way-in", in: dialog, shows: /^<button[^>]*role="tab"[\s\S]*Keyboard/ },
    heading: { mark: "frame:general#heading", in: dialog, shows: /<h3 class="settings-page-title"[^>]*>General<\/h3>/ },
    "chunk-loading": { mark: "frame:general#chunk-loading", in: dialog, shows: /Loading General…/ },
    "field-problems": { mark: "frame:overseer#field-problems", in: dialog, shows: /Overseer: Limit must be a whole number\./ },
    where: { mark: "frame:memory#where", in: head, shows: /<span class="chip">This computer<\/span>[\s\S]*Saves at once/ },
    "chunk-error": { mark: "frame:mesh#chunk-error", in: failed, shows: /Couldn&#39;t load Mesh\.|Couldn't load Mesh\./ },
  };
  assert.deepEqual(Object.keys(drawn).sort(), [...FRAME_DRAWS].sort(), "the test covers every part the list names");
  for (const part of FRAME_DRAWS) {
    const d = drawn[part];
    const el = d.in.get(d.mark);
    assert.ok(el, `${part}: drawn with its mark ${d.mark}`);
    assert.match(el, d.shows, `${part}: the marked element is the part itself`);
  }
  // Every rail entry is a way in, marked with its own screen.
  for (const p of PAGES) assert.ok(dialog.has(`frame:${p.id}#way-in`), `${p.id}: its rail entry carries frame:${p.id}#way-in`);
  // No frame mark names a part the list doesn't (shell parts aside: they belong to no screen).
  const strays = [...dialog.keys(), ...head.keys(), ...failed.keys()].filter((m) => !m.startsWith("frame:shell#") && !FRAME_DRAWS.includes(m.slice(m.indexOf("#") + 1) as FrameDraw));
  assert.deepEqual(strays, []);
});

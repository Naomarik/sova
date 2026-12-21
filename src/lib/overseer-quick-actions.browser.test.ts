// Run: pnpm test src/lib/overseer-quick-actions.browser.test.ts (Solid's reactive build). The Overseer page's read of
// its settings: the composer's quick actions as read at mount, read again each time the Settings dialog closes (never
// while it stays open, never at mount twice), and none while the read failed.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createRoot } from "solid-js";
import type { OverseerQuickAction, OverseerSettingsInfo } from "../../shared/protocol";
import { createOverseerSettingsRead } from "./overseer-quick-actions";
import { closeSettings, openSettings } from "./settings-nav";

if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");

const qa = (id: string): OverseerQuickAction => ({ id, label: id, description: "", prompt: `${id}.` });
const info = (list: OverseerQuickAction[]) => ({ settings: { quickActions: list } }) as unknown as OverseerSettingsInfo;
const settle = () => new Promise((r) => setTimeout(r, 0));

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  closeSettings();
});

/** The page mounted on a stand-in server whose saved list is `saved.list`; `reads` counts its reads. */
function mount(saved: { list: OverseerQuickAction[] | null; reads: number }) {
  return createRoot((d) => {
    dispose = d;
    return createOverseerSettingsRead(async () => {
      saved.reads++;
      if (!saved.list) throw new Error("down");
      return info(saved.list);
    });
  });
}

test("the composer's quick actions are read at mount and again each time Settings closes, not while it stays open", async () => {
  const saved = { list: [qa("tidy")] as OverseerQuickAction[] | null, reads: 0 };
  const page = mount(saved);
  await settle();
  assert.deepEqual(page.quickActions(), [qa("tidy")]);
  assert.equal(saved.reads, 1);

  openSettings("overseer");
  saved.list = [qa("plan"), qa("land")];
  openSettings("general");
  await settle();
  assert.deepEqual(page.quickActions(), [qa("tidy")], "kept while Settings stays open");
  assert.equal(saved.reads, 1);

  closeSettings();
  await settle();
  assert.deepEqual(page.quickActions(), [qa("plan"), qa("land")]);
  assert.equal(saved.reads, 2);
});

test("while the settings read fails the composer offers no quick actions", async () => {
  const saved = { list: null as OverseerQuickAction[] | null, reads: 0 };
  const page = mount(saved);
  await settle();
  assert.deepEqual(page.quickActions(), []);
  openSettings("overseer");
  saved.list = [qa("tidy")];
  closeSettings();
  await settle();
  assert.deepEqual(page.quickActions(), [qa("tidy")]);
});

// The action ids people's saved keys hang on (src/commands/key-ids.json): Settings → Keyboard saves each changed key
// under its row's id (keyboard-sets.json's overrides and defaults), so renaming a row would drop the key someone gave it without a
// word. The list is append-only: a new rebindable row adds its id; a row removed or renamed moves its old id to
// `retired`, which no row may take again.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KEY_DEFAULTS } from "../../shared/key-defaults";
import { MAX_DEFAULTS } from "../../shared/keyboard-sets";
import { normalizeChord } from "../lib/key-bindings";
import { KEYS } from "./keys";

const file = JSON.parse(readFileSync(new URL("./key-ids.json", import.meta.url), "utf8")) as { ids: string[]; retired: string[] };
const live = KEYS.filter((r) => r.rebindable).map((r) => r.id as string);

test("every rebindable row's id is listed, and every listed id is a rebindable row's", () => {
  assert.deepEqual(live.filter((id) => !file.ids.includes(id)), [], "a new rebindable row: add its id at the end of src/commands/key-ids.json's ids");
  assert.deepEqual(
    file.ids.filter((id) => !live.includes(id)),
    [],
    "a listed id has no row: a row was removed or renamed, so saved keys under that id stop working; move the old id to retired (src/commands/key-ids.json)",
  );
});

test("shared/key-defaults has one default for each listed id, in canonical form, and each row's default is the one there", () => {
  assert.deepEqual(Object.keys(KEY_DEFAULTS).sort(), [...file.ids].sort(), "a new or retired id: add or remove its line in shared/key-defaults.ts (null: no default key)");
  for (const r of KEYS.filter((r) => r.rebindable)) assert.deepEqual(r.defaultChord, KEY_DEFAULTS[r.id], r.id);
  const chords = Object.values(KEY_DEFAULTS).flatMap((d) => (d && typeof d === "object" ? [d.mac, d.other] : [d])).filter((c) => c !== null);
  assert.deepEqual(chords.filter((c) => normalizeChord(c) !== c), []);
});

test("ids and retired ids are listed once each, and a retired id is never a row again", () => {
  assert.equal(new Set(file.ids).size, file.ids.length, "an id listed twice");
  assert.equal(new Set(file.retired).size, file.retired.length, "a retired id listed twice");
  assert.ok(file.ids.length + file.retired.length <= MAX_DEFAULTS, "a set holds a default for each, retired ones too: raise MAX_DEFAULTS (shared/keyboard-sets.ts, with its size cap)");
  assert.deepEqual(file.retired.filter((id) => file.ids.includes(id) || live.includes(id)), [], "a retired id is in use again: retired ids are never reused");
});

test("the ids first shipped stay listed, live or retired", () => {
  // Each one may hold someone's saved key. Deleting one from the file, rather than retiring it, fails here.
  const first = [
  "palette.open", "overseer.open", "settings.open", "session.new", "session.next", "session.prev",
  "session.next-quick", "session.prev-quick", "go.settings", "go.projects", "go.overseer", "go.usage",
  "go.agents", "nav.back", "nav.forward", "go.overview", "go.orgs", "go.shares",
  "go.mesh", "sidebar.toggle", "sidebar.search", "shortcuts.open", "model.picker", "chat.changes",
  "chat.worktrees", "session.archive", "session.rename", "chat.focus", "chat.hide-tools", "chat.hide-thinking",
  "chat.copy-reply", "chat.project", "chat.attach", "chat.playbooks", "details.toggle", "details.tab1",
  "details.tab2", "details.tab3", "details.tab4", "details.tab5", "details.tab6", "details.tab7",
  "details.tab8", "settings-tab.general", "settings-tab.models", "settings-tab.accounts", "settings-tab.mcp-servers", "settings-tab.search",
  "settings-tab.extensions", "settings-tab.alignment", "settings-tab.profiles", "settings-tab.overseer", "settings-tab.notifications", "settings-tab.decisions",
  "settings-tab.summaries", "settings-tab.memory", "settings-tab.organizations", "settings-tab.merge-queue", "settings-tab.themes", "settings-tab.keyboard",
  "settings-tab.mesh", "settings-tab.public-links", "settings-tab.outreach", "settings-tab.voice", "settings-tab.experimental",
  ];
  const kept = new Set([...file.ids, ...file.retired]);
  assert.deepEqual(first.filter((id) => !kept.has(id)), []);
});

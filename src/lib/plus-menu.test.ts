// The composer's "+" menu (lib/plus-menu): Attach images first, then Playbooks, a separator and the two Hide
// toggles; each row can't act exactly when the command palette's row of the same act can't, and says the same why.
import assert from "node:assert/strict";
import { test } from "node:test";
import { composerSession, plusMenu, plusRows, type PlusFacts, type PlusRowId } from "./plus-menu";
import { ACTION_COPY, actionBlocked, type ActionId, type PaletteChat } from "./palette";
import { CHAT_REASON } from "../commands/chat-acts";
import { COMPOSER_MENU_NAMES } from "./menu-place";

const OFF = "This session is open in the terminal.";
const every: PlusFacts[] = [];
for (const off of [null, OFF])
  for (const playbooks of [true, false])
    for (const hideTools of [true, false]) for (const hideThinking of [true, false]) every.push({ off, playbooks, hideTools, hideThinking });

/** The palette's row for the same act, and its label there. */
const PALETTE: Record<PlusRowId, { id: ActionId; label: string }> = {
  attach: { id: "attach", label: ACTION_COPY.attach },
  playbooks: { id: "playbooks", label: ACTION_COPY.playbooks },
  "hide-tools": { id: "hide-tools", label: ACTION_COPY.hideTools(false) },
  "hide-thinking": { id: "hide-thinking", label: ACTION_COPY.hideThinking(false) },
};

const chatOf = (f: PlusFacts): PaletteChat => ({
  off: f.off,
  composer: true,
  hideTools: f.hideTools,
  hideThinking: f.hideThinking,
  playbooks: f.playbooks,
  archive: null,
  rename: null,
  model: true,
  project: null,
  reply: null,
});

test("Attach images first, then Playbooks; a separator; then the two toggles, ticked while that part is hidden", () => {
  for (const f of every) {
    const rows = plusRows(f);
    assert.deepEqual(
      rows.map((r) => [r.id, r.role, r.checked ?? null, !!r.sepBefore]),
      [
        ["attach", "menuitem", null, false],
        ["playbooks", "menuitem", null, false],
        ["hide-tools", "menuitemcheckbox", f.hideTools, true],
        ["hide-thinking", "menuitemcheckbox", f.hideThinking, false],
      ],
    );
  }
});

test("each row is the palette's act: its label, and it can't act exactly when that row can't, for the same reason", () => {
  for (const f of every)
    for (const r of plusRows(f)) {
      assert.equal(r.label, PALETTE[r.id].label);
      assert.equal(r.reason, actionBlocked(PALETTE[r.id].id, { chat: chatOf(f), unfolded: true }), `${r.id} ${JSON.stringify(f)}`);
    }
  // The edges, by hand: a chat that takes no input says its own reason on both acts and none on the toggles; a
  // watch view can't send a playbook.
  const reasons = (f: PlusFacts) => plusRows(f).map((r) => r.reason);
  assert.deepEqual(reasons({ off: OFF, playbooks: false, hideTools: false, hideThinking: false }), [OFF, OFF, null, null]);
  assert.deepEqual(reasons({ off: null, playbooks: false, hideTools: false, hideThinking: false }), [null, CHAT_REASON.noPlaybooks, null, null]);
  assert.deepEqual(reasons({ off: null, playbooks: true, hideTools: true, hideThinking: true }), [null, null, null, null]);
});

test("extensions' rows come after every one of Sova's, each group's in declared order; with none the menu is Sova's alone", () => {
  const f = every[0]!;
  assert.deepEqual(plusMenu(f), plusRows(f));
  const entry = (extension: string, name: string, summary?: string) => ({ extension, extensionTitle: extension.toUpperCase(), name, label: name, ...(summary ? { summary } : {}) });
  const groups = [
    { extension: "b", title: "B", entries: [entry("b", "two", "Second"), entry("b", "one")] },
    { extension: "a", title: "A", entries: [entry("a", "x")] },
  ];
  const all = plusMenu(f, groups);
  assert.deepEqual(all.slice(0, plusRows(f).length), plusRows(f));
  assert.deepEqual(all.slice(plusRows(f).length), [
    { id: "ext:b:two", label: "two", summary: "Second", from: { extension: "b", title: "B" }, entry: groups[0]!.entries[0] },
    { id: "ext:b:one", label: "one", from: { extension: "b", title: "B" }, entry: groups[0]!.entries[1] },
    { id: "ext:a:x", label: "x", from: { extension: "a", title: "A" }, entry: groups[1]!.entries[0] },
  ]);
});

test("a Lookbook box's menu is Attach images alone, whatever its chat could do and whatever extensions add", () => {
  const added = [{ extension: "a", title: "A", entries: [{ extension: "a", extensionTitle: "A", name: "x", label: "x" }] }];
  for (const f of every) {
    assert.ok(plusMenu(f, added).some((r) => "entry" in r), "a chat's own box shows the extension's row");
    const rows = plusMenu({ ...f, attachOnly: true }, added);
    assert.deepEqual(rows, plusRows(f).slice(0, 1));
    assert.deepEqual(rows.map((r) => r.id), ["attach"]);
  }
});

test("every name Sova's rows show, or their toggles showed, is one an extension's row can't take", () => {
  for (const f of every) for (const r of plusRows(f)) assert.ok(COMPOSER_MENU_NAMES.includes(r.label), r.label);
});

test("extensions add rows in an ordinary chat of this computer's that takes your messages, and in no other", () => {
  const here = { linked: false, archived: false, readOnly: false };
  assert.equal(composerSession({ id: "s1" }, here), "s1");
  for (const s of [undefined, { id: "s1", overseer: true as const }, { id: "s1", projectOverseer: { projectId: "p" } }, { id: "s1", queueChat: { role: "thread" as const } }, { id: "s1", queueChat: { role: "reviewer" as const } }, { id: "s1", checkChat: { extension: "notes", title: "Notes" } }])
    assert.equal(composerSession(s, here), undefined, JSON.stringify(s));
  for (const k of ["linked", "archived", "readOnly"] as const) assert.equal(composerSession({ id: "s1" }, { ...here, [k]: true }), undefined, k);
});

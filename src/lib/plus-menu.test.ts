// The composer's "+" menu (lib/plus-menu): Attach images first, then Playbooks, a separator and the two Hide
// toggles; each row can't act exactly when the command palette's row of the same act can't, and says the same why.
import assert from "node:assert/strict";
import { test } from "node:test";
import { plusRows, type PlusFacts, type PlusRowId } from "./plus-menu";
import { ACTION_COPY, actionBlocked, type ActionId, type PaletteChat } from "./palette";
import { CHAT_REASON } from "../commands/chat-acts";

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

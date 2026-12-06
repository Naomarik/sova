// The composer's model panel rows (§chat.composer/composer-flyout): the Model row, then the thinking ladder. A locked
// model (an Antigravity chat with messages) opens no list: its row claims no popup and carries the reason instead.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANTIGRAVITY_SWITCH_REASON } from "../../shared/antigravity";
import type { ModelControl } from "../components/ModelMenu";
import { modelPanelRows } from "./model-panel";

const control = (o: { ref: string; locked?: boolean }): ModelControl => ({
  model: () => o.ref,
  pending: () => null,
  blocked: () => (o.locked ? { title: ANTIGRAVITY_SWITCH_REASON } : null),
  choose: () => {},
  ...(o.locked !== undefined ? { locked: () => o.locked! } : {}),
});
const modelRow = (c: ModelControl) => modelPanelRows({ model: c, thinking: null, levels: [], openPicker: () => {} })[0]!;

test("an open model row is a submenu: its chevron and popup, no reason", () => {
  const row = modelRow(control({ ref: "claude-code-cli/claude-opus-5-5" }));
  assert.equal(row.chevron, true);
  assert.equal(row.popup, true);
  assert.equal(row.reason, undefined);
});

test("a locked model row claims no popup and no list, and carries the reason for assistive technology", () => {
  const row = modelRow(control({ ref: "antigravity-cli/gemini-4-neon", locked: true }));
  assert.equal(row.chevron, false);
  assert.equal(row.popup, false, "no aria-haspopup");
  assert.equal(row.reason, ANTIGRAVITY_SWITCH_REASON);
  assert.equal(row.disabled, false, "it still opens, to show the reason");
});

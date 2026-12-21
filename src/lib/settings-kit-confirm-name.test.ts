// Run: pnpm test -- src/lib/settings-kit-confirm-name.test.ts
// Item 131: a confirm group's accessible name can be declared on the action/setting (plain data, its `{…}`
// placeholders filled from item 101's values) or set per placement (ButtonRow's confirmCopy.name), falling back to
// `${name}?`; a placement can put its confirmAction before Cancel (confirmActionBeforeCancel).
import assert from "node:assert/strict";
import { test } from "node:test";
import { action as declareAction } from "../../shared/settings/declare";
import type { ConfirmAnswer, Transport } from "../../shared/settings-kit";
import { createAction } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const ok: Transport = async () => Response.json({});
const groupLabel = (out: string): string | undefined => /<div class="confirm" role="group" aria-label="([^"]*)"/.exec(out)?.[1];
const saved = async () => ({ status: "saved" as const, notes: [] });
const probe = (id: string, extra: Record<string, unknown> = {}) =>
  declareAction({ id, label: "Restart Sova", words: ["restart"], effects: [{ context: "server", when: "at-once", by: ["server/app.ts"] }], ...extra } as never);

/** Presses with an ask that stays open, so the confirm is drawn; answers when told. */
function open(binding: ReturnType<typeof createAction>) {
  let answer!: (a: ConfirmAnswer) => void;
  void binding.press(() => new Promise<ConfirmAnswer>((r) => (answer = r)));
  return { close: (yes: boolean) => answer(yes) };
}

test("item 131: a declared confirmName names the confirm group (no '?'), and its {…} placeholders fill from item 101's values", async () => {
  const plain = createAction(probe("general.probe-name", { confirm: "Do it?", confirmName: "Confirm the restart" }), saved, ok, plainCells);
  open(plain);
  assert.equal(plain.asking()?.name, "Confirm the restart", "asking() carries the declared group name");
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: plain }))), "Confirm the restart");

  const filled = createAction(
    probe("general.probe-go-back", { confirm: "Go back to {version}?", confirmName: "Confirm going back to {version}" }),
    saved,
    ok,
    plainCells,
    { values: { version: "v0.18.2" } },
  );
  open(filled);
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: filled }))), "Confirm going back to v0.18.2", "the declared group name's placeholder is filled from the same values as the question");
  assert.throws(
    () => createAction(probe("general.probe-go-back", { confirm: "Go back to {version}?", confirmName: "Confirm going back to {version}" }), saved, ok, plainCells, { values: {} }),
    /\{version\}/,
    "a missing value throws naming the placeholder",
  );
});

test("item 131: per-placement confirmCopy.name overrides the declared name or the ${name}? fallback, and fills its own {…}", async () => {
  const bare = createAction(probe("general.probe-fallback", { confirm: "Do it?" }), saved, ok, plainCells);
  open(bare);
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: bare }))), "Restart Sova?", "fallback: the button's name and '?'");
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: bare, label: "Upgrade Now" }))), "Upgrade Now?", "fallback uses the placement's label and name");
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: bare, label: "Upgrade Now", name: "Upgrade to v0.19.0" }))), "Upgrade to v0.19.0?");
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: bare, confirmCopy: { name: "Confirm the upgrade" } }))), "Confirm the upgrade", "placement name wins");

  const withValues = createAction(probe("general.probe-values", { confirm: "Do it?" }), saved, ok, plainCells, { values: { version: "v0.18.2" } });
  open(withValues);
  assert.equal(
    groupLabel(html(() => buttons.ButtonRow({ action: withValues, confirmCopy: { name: "Confirm going back to {version}" } }))),
    "Confirm going back to v0.18.2",
    "a placement's {…} fills from the action's values",
  );

  const named = createAction(probe("general.probe-declared", { confirm: "Do it?", confirmName: "Confirm the upgrade" }), saved, ok, plainCells);
  open(named);
  assert.equal(groupLabel(html(() => buttons.ButtonRow({ action: named }))), "Confirm the upgrade");
  assert.equal(
    groupLabel(html(() => buttons.ButtonRow({ action: named, confirmCopy: { name: "Confirm going back to v0.18.2" } }))),
    "Confirm going back to v0.18.2",
    "a placement overrides the declared name",
  );
});

test("item 131: confirmActionBeforeCancel puts a placement's confirmAction between the confirm button and Cancel", async () => {
  const parent = createAction(probe("general.probe-order", { confirm: "Do it?" }), saved, ok, plainCells);
  const notes = createAction(
    declareAction({ id: "general.probe-notes", label: "Read Their Notes", words: ["notes"], effects: [{ context: "server", when: "at-once", by: ["server/app.ts"] }] } as never),
    saved,
    ok,
    plainCells,
  );
  open(parent);
  const order = (out: string): number[] => [
    out.indexOf('data-item="general.probe-order#now"'),
    out.indexOf('data-item="general.probe-notes"'),
    out.indexOf('data-item="general.probe-order#cancel"'),
  ];
  const after = order(html(() => buttons.ButtonRow({ action: parent, confirmAction: notes })));
  assert.ok(after[0]! >= 0 && after[1]! >= 0 && after[2]! >= 0, "all three buttons are drawn inside the open confirm");
  assert.ok(after[0]! < after[2]! && after[2]! < after[1]!, "default order: confirm, Cancel, then confirmAction");
  const before = order(html(() => buttons.ButtonRow({ action: parent, confirmAction: notes, confirmActionBeforeCancel: true })));
  assert.ok(before[0]! >= 0 && before[1]! >= 0 && before[2]! >= 0, "all three buttons are drawn");
  assert.ok(before[0]! < before[1]! && before[1]! < before[2]!, "confirmActionBeforeCancel: confirm, confirmAction, Cancel");
});

test("item 131: declaring a blank confirmName, or one with no question, is refused", () => {
  assert.throws(() => probe("general.probe-blank", { confirm: "Do it?", confirmName: "  " }), /confirm group name/);
  assert.throws(() => probe("general.probe-noq", { confirmName: "Confirm the restart" }), /asks no question|confirm group name/);
});

// Run: pnpm test -- src/lib/settings-kit-button-icon.test.ts
// Item 139: a ButtonRow's (or its declared part's) plain-data icon is drawn before the label with the existing Icon
// component, decorative (aria-hidden), and its small look (`size: "sm"`) adds button-sm beside button; the accessible
// name and visible label are unchanged (today's Voice: Use These Settings is button-sm; Revert to Previous has
// <Icon name="undo" small />).
import assert from "node:assert/strict";
import { test } from "node:test";
import { action as declareAction } from "../../shared/settings/declare";
import type { Transport } from "../../shared/settings-kit";
import { createAction, createActionPart } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { accessibleOf } = await import("./settings-kit/r1.test.helper");

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const ok: Transport = async () => Response.json({});
const saved = async () => ({ status: "saved" as const, notes: [] });
const effects = [{ context: "server", when: "at-once", by: ["server/app.ts"] }];
const decl = declareAction({
  id: "general.probe-icon",
  label: "Probe",
  words: ["probe"],
  effects,
  parts: [
    { key: "revert", label: "Revert to Previous", icon: "undo", iconSmall: true, size: "sm" },
    { key: "plain", label: "Plain Part" },
  ],
} as never);

test("item 139: a part's icon is drawn before the label, decorative, and its size sm adds button-sm; the accessible name is the label alone", () => {
  const revert = createActionPart(decl, "revert", saved, ok, plainCells);
  const out = html(() => buttons.ButtonRow({ action: revert }));
  const btn = /<button\b[^>]*>[\s\S]*?<\/button>/.exec(out)![0];
  assert.match(btn, /class="button button-sm"/, "size sm adds button-sm beside button");
  const iconAt = btn.indexOf('<span class="icon icon-sm"');
  const labelAt = btn.indexOf("Revert to Previous");
  assert.ok(iconAt >= 0, "the icon is drawn before the label");
  assert.ok(labelAt > iconAt, "the icon comes before the label text");
  assert.match(btn, /style="--icon:url\(\/icons\/undo\.svg\)"/, "the existing Icon component draws the named icon");
  const open = btn.slice(0, btn.indexOf(">") + 1);
  const iconTag = /<span class="icon[^"]*"[^>]*>/.exec(btn)![0];
  assert.match(iconTag, /aria-hidden="true"/, "the icon is decorative");
  const { name } = accessibleOf(out, open, btn);
  assert.equal(name, "Revert to Previous", "the accessible name is the label alone");
  assert.equal(/\saria-label="[^"]*"/.test(open), false, "no aria-label is added");
  // A part with neither draws button alone and no icon.
  const plain = html(() => buttons.ButtonRow({ action: createActionPart(decl, "plain", saved, ok, plainCells) }));
  assert.match(plain, /<button[^>]*class="button"[^>]*>Plain Part<\/button>/);
  assert.doesNotMatch(plain, /class="icon/);
});

test("item 139: a placement's icon/iconSmall/size on ButtonRow draws them, overriding a part's declaration", () => {
  const action = createAction(declareAction({ id: "general.probe-undo", label: "Undo", words: ["undo"], effects } as never), saved, ok, plainCells);
  const out = html(() => buttons.ButtonRow({ action, icon: "undo", iconSmall: true, size: "sm" }));
  const btn = /<button\b[^>]*>[\s\S]*?<\/button>/.exec(out)![0];
  assert.match(btn, /class="button button-sm"/, "the placement's size sm adds button-sm");
  assert.ok(btn.indexOf('<span class="icon icon-sm"') >= 0, "the placement's small icon is drawn");
  assert.ok(btn.indexOf("undo.svg") >= 0 && btn.indexOf("undo.svg") < btn.indexOf("Undo"), "before the label");
  // Placement icon overrides the part's declared icon; iconSmall false overrides the part's true; part size stays.
  const revert = createActionPart(decl, "revert", saved, ok, plainCells);
  const over = html(() => buttons.ButtonRow({ action: revert, icon: "check", iconSmall: false }));
  const overBtn = /<button\b[^>]*>[\s\S]*?<\/button>/.exec(over)![0];
  assert.match(overBtn, /check\.svg/, "the placement's icon is drawn");
  assert.doesNotMatch(overBtn, /undo\.svg/, "the placement's icon wins over the part's");
  assert.doesNotMatch(overBtn, /icon-sm/, "iconSmall: false wins over the part's small icon");
  assert.match(overBtn, /class="button button-sm"/, "the part's size sm still applies");
  assert.ok(overBtn.indexOf("check.svg") < overBtn.indexOf("Revert to Previous"));
});

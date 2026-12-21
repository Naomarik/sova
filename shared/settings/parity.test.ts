// The parity gate of the Settings rebuild (a15): every item of today's Settings inventory
// (shared/settings/parity/<screen>.json, brought in by scripts/settings-parity-import.mjs) maps to something
// declared, on every screen that has its declarations, and every declaration is something an item shows.
// An item leaves only by the user's decision, written in `dropped`; numbering has no gaps otherwise.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { DECLARED_SCREENS, RETIRED, SCREENS, declOf, isAction, isSetting, settingsList, type Screen } from "./index";
import { WAYS, wayOf } from "./ways";
import { ACTION_PARTS, LOCAL_PARTS, PARTS_OF_ACTIONS, isActionPart, isPartOfAction } from "./action-parts.test.helper";
import { readParity } from "./parity-files.test.helper";

interface Item {
  kind: string;
  /** The item's wording in the inventory: a mapping is reviewed against it, and cleared when it changes. */
  text: string;
  to: string | null;
}
const parity = readParity();
const left = JSON.parse(readFileSync(join(import.meta.dirname, "undeclared.json"), "utf8")) as { screens: string[]; frames: string[] };
/** Screens and frames whose items may still be unmapped. */
const undeclared = new Set([...left.screens, ...left.frames]);

/**
 * What the screen's frame (Stage 2's page list) holds, never a setting: an item mapped there names one of these. `where`:
 * the line beside a heading saying where it is kept, how it saves and when it applies (al_1 a8).
 */
const FRAME_PARTS = ["heading", "intro", "form", "loading", "load-error", "save-error", "save-notes", "stored-in", "way-in", "field-problems", "empty", "search", "scope", "where"] as const;
/**
 * The dialog's own shell has a few parts no screen has: its size and folding, the rail of screens, the note under the
 * rail saying how many screens are below and in which group (`rail-more`, al_1 a6), the footer (Save Changes, Cancel,
 * Close and the status), and what closing asks.
 */
const SHELL_PARTS = ["layout", "rail", "rail-more", "footer", "close"] as const;
/** The frame's own controls: the screen's search box, and its scope (which project, account or link it shows). Each keeps nothing. */
const FRAME_CONTROLS = ["search", "scope"] as const;
/**
 * A scope item whose wording says it is kept somewhere, checked against the code and found to keep nothing (the
 * inventory's "kept" named where the page lives): why, with the file read. Any other scope that says it is kept is
 * a setting, never the frame.
 */
const SCOPE_NOT_KEPT: Record<string, string> = {
  "MQ-002": "src/components/settings/MergeQueueSettings.tsx: the project shown is a signal of the page (picked), from the address or the first project; nothing stores it",
  "SHL-004": "src/lib/settings-nav.ts: the screen shown is a signal of the page (openTab), from the opener or the address, forgotten when Settings closes; nothing stores it",
};
/** Why a scope item can't be the frame's, or null. */
function scopeProblem(id: string, item: Item): string | null {
  if (item.to?.endsWith("#scope") !== true || !item.to.startsWith("frame:")) return null;
  return /kept: (?!n\/a|not kept)/.test(item.text) && !SCOPE_NOT_KEPT[id] ? "says it is kept: a setting, unless the code shows it keeps nothing (SCOPE_NOT_KEPT)" : null;
}
/** The frame's own buttons (Try Again after a failed read, a way in): every other button is an action or part of a setting. */
const FRAME_BUTTONS = ["load-error", "way-in"] as const;
/** The dialog's own shell and the ways into it, not a screen: their items map to its frame. */
const NOT_SCREENS = ["shell", "ways"];

const screenOfItem = (id: string): string => parity.screens[id.split("-")[0]!]!;

/**
 * A button may hold a setting only as the way it is chosen today (Profiles' Make Default, staged with the form):
 * mapped to `<id>#choose`, on a setting that saves with the form or at once and whose value is one pick
 * (a choice, a model, or a text naming one thing). Any other button stays an action or a part of a setting.
 */
const CHOOSE = "choose";
const CHOOSE_KINDS: readonly string[] = ["choice", "model", "text"];
function choosable(to: string): boolean {
  const [id, part] = to.split("#");
  const d = declOf(id!);
  return part === CHOOSE && !!d && isSetting(d) && (d.save === "staged" || d.save === "immediate") && CHOOSE_KINDS.includes(d.kind);
}
/**
 * A button may hold a list setting only as the way its order is set today (Accounts' Up and Down on the pool's
 * accounts): mapped to `<id>#order`, on a list setting that saves at once or with the form.
 */
const ORDER = "order";
function orderable(to: string): boolean {
  const [id, part] = to.split("#");
  const d = declOf(id!);
  return part === ORDER && !!d && isSetting(d) && (d.save === "staged" || d.save === "immediate") && d.kind === "list";
}
/**
 * A button may hold an editor's value only as the way its entries are changed today (Keyboard's key button on each
 * action's row: press it, then the key): mapped to `<id>#entry`, on a composite setting that saves at once.
 */
const ENTRY = "entry";
function entryOf(to: string): boolean {
  const [id, part] = to.split("#");
  const d = declOf(id!);
  return part === ENTRY && !!d && isSetting(d) && d.save === "immediate" && d.kind === "composite";
}
/**
 * A control that keeps nothing and only feeds a button (Outreach's pairing phone number, the typed UNLINK): mapped to
 * `<action id>#input`, allowed only where its wording says it saves by that action. Any other control is a setting.
 */
const INPUT = "input";
const feedsAction = (item: Item): boolean => /saves: action; kept: /.test(item.text);
/**
 * An inventory item that is two controls of today's screen written as one (Themes' Light and Dark lists, side by side):
 * the other settings it holds besides the one it maps to, each reviewed against the code. Only a control mapped to a
 * setting of the same screen may list them, and each must be a setting of that screen.
 */
const ALSO_HOLDS: Record<string, { ids: readonly string[]; why: string }> = {
  "THM-006": { ids: ["themes.dark"], why: "src/components/SettingsDialog.tsx: one single-choice list per base, Light's and Dark's; the item names both" },
  "MSH-012": {
    ids: ["mesh.on"],
    why: "src/components/MeshSettings.tsx:76 (today: the subscriptions Toggle shows only with `meshOn() && draft()?.sync.logins`); shared/settings/mesh.ts declares mesh.on as the visibleWhen that hides the sync rows while the mesh is off",
  },
};
/** Whether a declaration id is a visibleWhen condition fact (item 11: a probe fact shown only by hiding what depends on it). */
const visibleWhenCondition = (id: string): boolean => settingsList().some((d) => d.visibleWhen?.setting === id);
/** Why `ids` can't be held by a control mapped to `to`, or null. */
function heldProblem(to: string, ids: readonly string[]): string | null {
  const screen = to.split(".")[0];
  const bad = ids.filter((o) => {
    const d = declOf(o);
    return o === to || o.split(".")[0] !== screen || !d || !(isSetting(d) || visibleWhenCondition(o));
  });
  return bad.length ? bad.join(", ") : null;
}
/** Why an ALSO_HOLDS row is wrong, or null. */
function alsoProblem(id: string, item: Item | undefined): string | null {
  const also = ALSO_HOLDS[id];
  if (!also) return null;
  if (!item || item.kind !== "control" || !item.to || item.to.includes("#") || item.to.includes(":")) return "only a control mapped to a setting holds others";
  const bad = heldProblem(item.to, also.ids);
  return bad || !also.why.trim() ? `holds what it can't: ${bad || "no why"}` : null;
}
/** Whether an item holds the setting `id`: a control mapped to it (or reviewed as holding it too), or a button that chooses it or sets its order. */
const holds = (t: Item, id: string, itemId?: string): boolean =>
  (t.kind === "control" && (t.to === id || (itemId !== undefined && alsoProblem(itemId, t) === null && !!ALSO_HOLDS[itemId]?.ids.includes(id)))) || (t.kind === "button" && ((t.to === `${id}#${CHOOSE}` && choosable(t.to)) || (t.to === `${id}#${ORDER}` && orderable(t.to)) || (t.to === `${id}#${ENTRY}` && entryOf(t.to))));

/** Why a target is no target, or null when it names something real. */
function targetProblem(item: Item, to: string): string | null {
  if (to.startsWith("frame:")) {
    const m = /^frame:([a-z-]+)#([a-z0-9-]+)$/.exec(to);
    if (!m) return "a frame target is frame:<screen>#<part>";
    if (![...SCREENS, ...NOT_SCREENS].includes(m[1]!)) return `no screen ${m[1]}`;
    const parts: readonly string[] = m[1] === "shell" ? [...FRAME_PARTS, ...SHELL_PARTS] : FRAME_PARTS;
    // A titled section's heading is the frame's part `section-<id>` (item 30): the page's section id, its heading's mark.
    const sectionHeading = m[1] !== "shell" && /^section-[a-z0-9][a-z0-9-]*$/.test(m[2]!);
    if (!parts.includes(m[2]!) && !sectionHeading) return `the frame has no part ${m[2]} (${parts.join(", ")})`;
    // A screen's search box filters what it shows, its scope picks what it shows; both keep nothing: the frame's only controls.
    if (item.kind === "control" && !(FRAME_CONTROLS as readonly string[]).includes(m[2]!)) return "a control is a setting, never the frame, unless it is the screen's search box or its scope";
    if (item.kind !== "control" && (FRAME_CONTROLS as readonly string[]).includes(m[2]!)) return `only a control is the frame's ${m[2]}`;
    // A button that does something is an action with its own proof: only the frame's own buttons stay in it.
    if (item.kind === "button" && !NOT_SCREENS.includes(m[1]!) && !(FRAME_BUTTONS as readonly string[]).includes(m[2]!)) return `a button in the frame only as ${FRAME_BUTTONS.join(" or ")}`;
    return null;
  }
  // A way into Settings (shared/settings/ways.ts): only the "Ways in" items map there, each to a way listed.
  if (to.startsWith("way:")) return item.kind !== "way-in" ? "only a way in maps to a way" : wayOf(to.slice(4)) ? null : `no way ${to.slice(4)} in shared/settings/ways.ts`;
  if (to.startsWith("retired:")) {
    const [, store, key] = to.split(":");
    return RETIRED.some((r) => r.store === store && r.key === key) ? null : `${store}:${key} isn't retired`;
  }
  const [id, part] = to.split("#");
  const d = declOf(id!);
  if (!d) return `${id} isn't declared`;
  if (part !== undefined && !/^[a-z][a-z0-9-]*$/.test(part)) return `bad part "${part}"`;
  if (item.kind === "control" && part === INPUT && isAction(d) && feedsAction(item)) return null;
  if (item.kind === "control" && (part !== undefined || !isSetting(d))) return "a control maps to a setting itself, or to `<action>#input` when it only feeds that button";
  if (item.kind === "button" && part === undefined && !isAction(d)) return "a button maps to an action, or to a part of a setting";
  if (item.kind === "button" && part === CHOOSE && !choosable(to)) return `a button chooses only a staged or immediate ${CHOOSE_KINDS.join(", ")} setting`;
  if (item.kind === "button" && part === ORDER && !orderable(to)) return "a button sets the order only of a staged or immediate list setting";
  if (item.kind === "button" && part === ENTRY && !entryOf(to)) return "a button edits only a composite setting that saves at once";
  return null;
}

test("every item belongs to a known screen, and only the user's decision leaves a gap in its numbering", () => {
  const byPrefix = new Map<string, number[]>();
  for (const id of [...Object.keys(parity.items), ...Object.keys(parity.dropped)]) {
    const [prefix, n] = id.split("-");
    assert.ok(parity.screens[prefix!], `${id}: no screen for ${prefix}`);
    byPrefix.set(prefix!, [...(byPrefix.get(prefix!) ?? []), Number(n)]);
  }
  for (const s of Object.values(parity.screens)) assert.ok([...SCREENS, ...NOT_SCREENS].includes(s), s);
  for (const [prefix, ns] of byPrefix) {
    const missing = Array.from({ length: Math.max(...ns) }, (_, i) => i + 1).filter((n) => !ns.includes(n));
    assert.deepEqual(missing, [], `${prefix}: numbers missing with no decision in dropped`);
  }
  for (const [id, i] of Object.entries(parity.items)) assert.ok(typeof i.text === "string" && i.text.trim(), `${id} has no wording`);
  for (const [id, why] of Object.entries(parity.dropped)) assert.ok(why.trim() && !parity.items[id], `${id}: dropped needs the decision, and the item gone`);
});

describe("on every screen with its declarations, every item maps to something real", () => {
  for (const screen of [...SCREENS, ...NOT_SCREENS].filter((s) => !undeclared.has(s)))
    test(screen, () => {
      const items = Object.entries(parity.items).filter(([id]) => screenOfItem(id) === screen);
      assert.deepEqual(items.filter(([, i]) => i.to === null).map(([id]) => id), [], "unmapped");
      const wrong = items.flatMap(([id, i]) => {
        const why = targetProblem(i, i.to!);
        return why ? [`${id} → ${i.to}: ${why}`] : [];
      });
      assert.deepEqual(wrong, []);
      assert.deepEqual(items.flatMap(([id, i]) => (scopeProblem(id, i) ? [`${id}: ${scopeProblem(id, i)}`] : [])), []);
      // One search box and one scope at most: a second would be a control the frame can't hold.
      for (const part of FRAME_CONTROLS) assert.ok(items.filter(([, i]) => i.to === `frame:${screen}#${part}`).length <= 1, `${screen} has more than one ${part}`);
      for (const [id, i] of items) {
        const target = i.to!.startsWith("frame:") ? i.to!.slice(6).split("#")[0] : i.to!.startsWith("retired:") ? screen : i.to!.startsWith("way:") ? "ways" : i.to!.split(".")[0];
        assert.equal(target, screen, `${id} maps to another screen's ${i.to}`);
      }
    });
});

describe("every declaration is something today's screen shows", () => {
  for (const screen of DECLARED_SCREENS)
    test(screen, () => {
      const entries = Object.entries(parity.items).filter(([id]) => screenOfItem(id) === screen);
      const targets = entries.map(([, i]) => i);
      const decls = settingsList().filter((d) => d.id.startsWith(`${screen}.`));
      const shown = (id: string) => entries.some(([itemId, t]) => t.to === id || t.to?.startsWith(`${id}#`) || holds(t, id, itemId));
      const elsewhere = (d: (typeof decls)[number]) => isSetting(d) && d.setElsewhere !== undefined;
      assert.deepEqual(decls.filter((d) => !elsewhere(d) && !shown(d.id)).map((d) => d.id), [], "declared, and no inventory item shows it");
      const controlled = (id: string) => entries.some(([itemId, t]) => holds(t, id, itemId));
      // A setting saved today but set outside Settings (setElsewhere) has no control here to hold it.
      const held = (d: (typeof decls)[number]) => !isSetting(d) || d.setElsewhere !== undefined || controlled(d.id);
      assert.deepEqual(decls.filter((d) => !held(d)).map((d) => d.id), [], "a setting no control of today's screen holds");
    });
});

test("each item reviewed as two controls is a control mapped to a setting, holding only settings of its own screen", () => {
  assert.deepEqual(Object.keys(ALSO_HOLDS).flatMap((id) => (alsoProblem(id, parity.items[id]) ? [`${id}: ${alsoProblem(id, parity.items[id])}`] : [])), []);
  // The check itself: a button, a part, another screen's setting or the item's own target can't be listed.
  const control = (to: string): Item => ({ kind: "control", text: "x", to });
  assert.equal(alsoProblem("THM-006", control("themes.light")), null);
  assert.ok(alsoProblem("THM-006", { kind: "button", text: "x", to: "themes.light" }));
  assert.ok(alsoProblem("THM-006", control("themes.light#part")));
  assert.ok(alsoProblem("THM-006", control("themes.dark")), "its own target");
  assert.ok(alsoProblem("THM-006", control("general.recent-count")), "another screen's");
  assert.ok(holds(control("themes.light"), "themes.dark", "THM-006"));
  assert.ok(!holds(control("themes.light"), "themes.dark", "THM-007"));
  // A control may also hold a visibleWhen condition fact (item 11: mesh.on), never another fact or a setting it doesn't name.
  assert.equal(heldProblem("mesh.subscriptions", ["mesh.on"]), null);
  assert.equal(heldProblem("mesh.subscriptions", ["general.version"]), "general.version", "a fact no visibleWhen names is held by nothing");
  assert.equal(heldProblem("mesh.subscriptions", ["public-links.route"]), "public-links.route", "another screen's fact");
  assert.ok(holds(control("mesh.subscriptions"), "mesh.on", "MSH-012"));
});

test("a button that does something on a setting's or an action's part is its binding's to prove, unless reviewed as only the page's", () => {
  // Each reviewed one is such a button, with why, read in a file that is there.
  const bad = Object.entries(LOCAL_PARTS).flatMap(([id, why]) => {
    const file = why.split(":")[0]!;
    return (isActionPart(parity.items[id]) || isPartOfAction(parity.items[id])) && why.trim() && existsSync(join(import.meta.dirname, "..", "..", file)) ? [] : [`${id}: ${why.slice(0, 60)}`];
  });
  assert.deepEqual(bad, []);
  // The rest are the parts the bindings must name (server/settings-proof: a binding's parts), each a declared setting's.
  assert.ok(ACTION_PARTS.length > 0);
  for (const p of ACTION_PARTS) assert.ok(Object.values(parity.items).some((i) => i.to === p && isActionPart(i)), p);
  // And the steps of an action that do something are its binding's to name the same way.
  assert.ok(PARTS_OF_ACTIONS.length > 0);
  for (const p of PARTS_OF_ACTIONS) assert.ok(Object.values(parity.items).some((i) => i.to === p && isPartOfAction(i)), p);
});

test("every way into Settings listed is one today's inventory shows", () => {
  const shown = new Set(Object.values(parity.items).flatMap((i) => (i.to?.startsWith("way:") ? [i.to.slice(4)] : [])));
  assert.deepEqual(WAYS.map((w) => w.id).filter((id) => !shown.has(id)), [], "listed in shared/settings/ways.ts, and no Ways in item maps to it");
  // The check itself: a way's target names a listed way, and only a way in maps there; the shell's own parts are the shell's.
  const wayIn = (to: string): Item => ({ kind: "way-in", text: "x", to });
  assert.equal(targetProblem(wayIn("way:gear"), "way:gear"), null);
  assert.ok(targetProblem(wayIn("way:nowhere"), "way:nowhere"));
  assert.ok(targetProblem({ kind: "button", text: "x", to: "way:gear" }, "way:gear"));
  assert.equal(targetProblem({ kind: "state", text: "x", to: "frame:shell#footer" }, "frame:shell#footer"), null);
  // Frame's parts: the shell's search box and its rail note; each screen's heading and its where line.
  assert.equal(targetProblem({ kind: "control", text: "x", to: "frame:shell#search" }, "frame:shell#search"), null);
  assert.equal(targetProblem({ kind: "state", text: "x", to: "frame:shell#rail-more" }, "frame:shell#rail-more"), null);
  assert.ok(targetProblem({ kind: "state", text: "x", to: "frame:general#rail-more" }, "frame:general#rail-more"));
  for (const screen of SCREENS)
    for (const part of ["heading", "where"]) assert.equal(targetProblem({ kind: "state", text: "x", to: `frame:${screen}#${part}` }, `frame:${screen}#${part}`), null, `frame:${screen}#${part}`);
  assert.ok(targetProblem({ kind: "state", text: "x", to: "frame:general#footer" }, "frame:general#footer"));
  // A titled section's heading: frame:<screen>#section-<id>, a fact of that screen (item 30). Never a section of the shell, never a malformed slug.
  for (const screen of SCREENS) {
    const to = `frame:${screen}#section-summary-sizes`;
    assert.equal(targetProblem({ kind: "fact", text: "x", to }, to), null, to);
  }
  assert.ok(targetProblem({ kind: "fact", text: "x", to: "frame:shell#section-x" }, "frame:shell#section-x"));
  assert.ok(targetProblem({ kind: "fact", text: "x", to: "frame:general#section-" }, "frame:general#section-"));
  assert.ok(targetProblem({ kind: "fact", text: "x", to: "frame:general#sections-x" }, "frame:general#sections-x"));
});

test("the check itself: a button holds a setting only by choosing a staged one-pick setting", () => {
  const button = (to: string): Item => ({ kind: "button", text: "x", to });
  assert.equal(targetProblem(button("profiles.default#choose"), "profiles.default#choose"), null);
  assert.ok(holds(button("profiles.default#choose"), "profiles.default"));
  // A plain button, or one on another part, holds nothing.
  assert.ok(!holds(button("profiles.default#make-default"), "profiles.default"));
  assert.ok(!holds(button("profiles.default"), "profiles.default"));
  // An action done at once can't be chosen; nor can an editor over many values.
  assert.ok(targetProblem(button("profiles.restore-library#choose"), "profiles.restore-library#choose"));
  assert.ok(!holds(button("profiles.restore-library#choose"), "profiles.restore-library"));
  assert.ok(targetProblem(button("profiles.yours#choose"), "profiles.yours#choose"));
  assert.ok(!holds(button("profiles.yours#choose"), "profiles.yours"));
  // A control is still never a part.
  assert.ok(targetProblem({ kind: "control", text: "x", to: "profiles.default#choose" }, "profiles.default#choose"));
});

test("the check itself: a button holds a list only by setting its order", () => {
  const button = (to: string): Item => ({ kind: "button", text: "x", to });
  assert.equal(targetProblem(button("accounts.pool-order#order"), "accounts.pool-order#order"), null);
  assert.ok(holds(button("accounts.pool-order#order"), "accounts.pool-order"));
  assert.ok(!holds(button("accounts.pool-order#account"), "accounts.pool-order"));
  // Only a list's order: an editor over many values, or a one-pick setting, isn't held by Up and Down.
  assert.ok(targetProblem(button("accounts.claude-order#order"), "accounts.claude-order#order"));
  assert.ok(!holds(button("accounts.claude-order#order"), "accounts.claude-order"));
  assert.ok(targetProblem(button("accounts.pool-keeper#order"), "accounts.pool-keeper#order"));
  assert.ok(targetProblem({ kind: "control", text: "x", to: "accounts.pool-order#order" }, "accounts.pool-order#order"));
});

test("the check itself: a button holds an editor only by editing one that saves at once", () => {
  const button = (to: string): Item => ({ kind: "button", text: "x", to });
  assert.equal(targetProblem(button("keyboard.sets#entry"), "keyboard.sets#entry"), null);
  assert.ok(holds(button("keyboard.sets#entry"), "keyboard.sets"));
  assert.ok(!holds(button("keyboard.sets#reset"), "keyboard.sets"));
  // Not an editor saved with the form, not a one-pick setting, not an action.
  assert.ok(targetProblem(button("themes.mode#entry"), "themes.mode#entry"));
  assert.ok(targetProblem(button("profiles.yours#entry"), "profiles.yours#entry"));
  assert.ok(!holds(button("profiles.yours#entry"), "profiles.yours"));
  assert.ok(targetProblem(button("keyboard.reset-all#entry"), "keyboard.reset-all#entry"));
  assert.ok(targetProblem({ kind: "control", text: "x", to: "keyboard.sets#entry" }, "keyboard.sets#entry"));
});

test("the check itself: a control feeds a button only as its input, and only when it saves by the action", () => {
  const control = (text: string): Item => ({ kind: "control", text, to: "outreach.unlink#input" });
  assert.equal(targetProblem(control("Type UNLINK — saves: action; kept: host; x.tsx:1"), "outreach.unlink#input"), null);
  assert.ok(targetProblem(control("Type UNLINK — saves: footer; kept: host; x.tsx:1"), "outreach.unlink#input"));
  assert.ok(targetProblem(control("Type UNLINK — saves: action; kept: host; x.tsx:1"), "outreach.sender#input"), "a setting's part is no input");
  assert.ok(targetProblem(control("Type UNLINK — saves: action; kept: host; x.tsx:1"), "outreach.unlink#other"));
  assert.ok(!holds(control("x — saves: action; kept: host"), "outreach.unlink"));
});

test("the check itself: a scope that says it is kept is a setting, unless reviewed", () => {
  const scope = (text: string): Item => ({ kind: "control", text, to: "frame:merge-queue#scope" });
  assert.ok(scopeProblem("X-001", scope("Select — saves: n/a; kept: browser; src/x.tsx:1")));
  assert.equal(scopeProblem("X-001", scope("Select — saves: n/a; kept: not kept; src/x.tsx:1")), null);
  assert.equal(scopeProblem("X-001", scope("Select — saves: n/a; kept: n/a; src/x.tsx:1")), null);
  assert.equal(scopeProblem("MQ-002", scope("Select — saves: n/a; kept: browser; src/x.tsx:1")), null);
  assert.ok(targetProblem({ kind: "button", text: "x", to: "frame:merge-queue#scope" }, "frame:merge-queue#scope"));
  assert.equal(targetProblem(scope("x"), "frame:merge-queue#scope"), null);
});

test("the screens left to declare are the ones whose items may still be unmapped", () => {
  const unmappedScreens = new Set(Object.entries(parity.items).filter(([, i]) => i.to === null).map(([id]) => screenOfItem(id)));
  for (const s of unmappedScreens) assert.ok(undeclared.has(s), `${s} has unmapped items but is declared`);
  for (const f of left.frames) assert.ok(NOT_SCREENS.includes(f), `${f} isn't a part of the dialog outside the screens`);
  const declared: Screen[] = DECLARED_SCREENS;
  for (const s of declared) assert.ok(!undeclared.has(s));
});

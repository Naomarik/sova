// The parity gate of the Settings rebuild (a15): every item of today's Settings inventory
// (shared/settings/parity.json, brought in by scripts/settings-parity-import.mjs) maps to something
// declared, on every screen that has its declarations, and every declaration is something an item shows.
// An item leaves only by the user's decision, written in `dropped`; numbering has no gaps otherwise.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { DECLARED_SCREENS, RETIRED, SCREENS, declOf, isAction, isSetting, settingsList, type Screen } from "./index";

interface Item {
  kind: string;
  /** The item's wording in the inventory: a mapping is reviewed against it, and cleared when it changes. */
  text: string;
  to: string | null;
}
const parity = JSON.parse(readFileSync(join(import.meta.dirname, "parity.json"), "utf8")) as {
  screens: Record<string, string>;
  dropped: Record<string, string>;
  items: Record<string, Item>;
};
const left = JSON.parse(readFileSync(join(import.meta.dirname, "undeclared.json"), "utf8")) as { screens: string[]; frames: string[] };
/** Screens and frames whose items may still be unmapped. */
const undeclared = new Set([...left.screens, ...left.frames]);

/** What the screen's frame (Stage 2's page list) holds, never a setting: an item mapped there names one of these. */
const FRAME_PARTS = ["heading", "intro", "form", "loading", "load-error", "save-error", "save-notes", "stored-in", "way-in", "field-problems", "empty", "search"] as const;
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
/** Whether an item holds the setting `id`: a control mapped to it, or a button that chooses it. */
const holds = (t: Item, id: string): boolean => (t.kind === "control" && t.to === id) || (t.kind === "button" && t.to === `${id}#${CHOOSE}` && choosable(t.to));

/** Why a target is no target, or null when it names something real. */
function targetProblem(item: Item, to: string): string | null {
  if (to.startsWith("frame:")) {
    const m = /^frame:([a-z-]+)#([a-z-]+)$/.exec(to);
    if (!m) return "a frame target is frame:<screen>#<part>";
    if (![...SCREENS, ...NOT_SCREENS].includes(m[1]!)) return `no screen ${m[1]}`;
    if (!(FRAME_PARTS as readonly string[]).includes(m[2]!)) return `the frame has no part ${m[2]} (${FRAME_PARTS.join(", ")})`;
    // A screen's search box filters what it shows and keeps nothing: the one control the frame holds.
    if (item.kind === "control" && m[2] !== "search") return "a control is a setting, never the frame, unless it is the screen's search box";
    // A button that does something is an action with its own proof: only the frame's own buttons stay in it.
    if (item.kind === "button" && !NOT_SCREENS.includes(m[1]!) && !(FRAME_BUTTONS as readonly string[]).includes(m[2]!)) return `a button in the frame only as ${FRAME_BUTTONS.join(" or ")}`;
    return null;
  }
  if (to.startsWith("retired:")) {
    const [, store, key] = to.split(":");
    return RETIRED.some((r) => r.store === store && r.key === key) ? null : `${store}:${key} isn't retired`;
  }
  const [id, part] = to.split("#");
  const d = declOf(id!);
  if (!d) return `${id} isn't declared`;
  if (part !== undefined && !/^[a-z][a-z0-9-]*$/.test(part)) return `bad part "${part}"`;
  if (item.kind === "control" && (part !== undefined || !isSetting(d))) return "a control maps to a setting itself";
  if (item.kind === "button" && part === undefined && !isAction(d)) return "a button maps to an action, or to a part of a setting";
  if (item.kind === "button" && part === CHOOSE && !choosable(to)) return `a button chooses only a staged or immediate ${CHOOSE_KINDS.join(", ")} setting`;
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
      for (const [id, i] of items) {
        const target = i.to!.startsWith("frame:") ? i.to!.slice(6).split("#")[0] : i.to!.startsWith("retired:") ? screen : i.to!.split(".")[0];
        assert.equal(target, screen, `${id} maps to another screen's ${i.to}`);
      }
    });
});

describe("every declaration is something today's screen shows", () => {
  for (const screen of DECLARED_SCREENS)
    test(screen, () => {
      const targets = Object.entries(parity.items).filter(([id]) => screenOfItem(id) === screen).map(([, i]) => i);
      const decls = settingsList().filter((d) => d.id.startsWith(`${screen}.`));
      const shown = (id: string) => targets.some((t) => t.to === id || t.to?.startsWith(`${id}#`));
      const elsewhere = (d: (typeof decls)[number]) => isSetting(d) && d.setElsewhere !== undefined;
      assert.deepEqual(decls.filter((d) => !elsewhere(d) && !shown(d.id)).map((d) => d.id), [], "declared, and no inventory item shows it");
      const controlled = (id: string) => targets.some((t) => holds(t, id));
      // A setting saved today but set outside Settings (setElsewhere) has no control here to hold it.
      const held = (d: (typeof decls)[number]) => !isSetting(d) || d.setElsewhere !== undefined || controlled(d.id);
      assert.deepEqual(decls.filter((d) => !held(d)).map((d) => d.id), [], "a setting no control of today's screen holds");
    });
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

test("the screens left to declare are the ones whose items may still be unmapped", () => {
  const unmappedScreens = new Set(Object.entries(parity.items).filter(([, i]) => i.to === null).map(([id]) => screenOfItem(id)));
  for (const s of unmappedScreens) assert.ok(undeclared.has(s), `${s} has unmapped items but is declared`);
  for (const f of left.frames) assert.ok(NOT_SCREENS.includes(f), `${f} isn't a part of the dialog outside the screens`);
  const declared: Screen[] = DECLARED_SCREENS;
  for (const s of declared) assert.ok(!undeclared.has(s));
});

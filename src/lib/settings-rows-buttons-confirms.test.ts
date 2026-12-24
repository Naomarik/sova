// The Settings kit's buttons, confirms and button-like rows (button-row, part-pick, part-save, key-recorder),
// rendered with Solid's SSR build and read through the shared SSR DOM-query helper: marks, roles, aria wiring, labels,
// text and control state instead of markup strings.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { action as declareAction } from "../../shared/settings/declare";
import { SETTINGS } from "../../shared/settings/index";
import type { ConfirmAnswer, FormSpec, PartSpec, Transport } from "../../shared/settings-kit";
import { PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../shared/public-links-limits";
import { createForm } from "./settings-kit/form";
import { createAction, createActionPart } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { domOf, renderSsrHtml, renderSsrHtml as html } from "./settings-rows-dom.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const rows = await importSsr(new URL("./settings-kit/rows-and-buttons.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = rows;
const pp = await importSsr(new URL("../components/form/part-pick.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const ps = await importSsr(new URL("../components/form/part-save.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const keyRow = await importSsr(new URL("../components/form/key-recorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const checkNow = SETTINGS["general.check-now"];

describe("button row", () => {
  const action = (over: Record<string, () => unknown> = {}) => ({
    decl: checkNow,
    press: async () => ({ status: "saved", notes: [] }),
    running: over.running ?? (() => false),
    error: over.error ?? (() => null),
    disabled: over.disabled ?? (() => null),
    asking: over.asking ?? (() => null),
    typed: over.typed ?? (() => ""),
    input: () => {},
  });

  test("default: the declared label on a button with its parity mark, and its hint", async () => {
    const d = domOf(() => buttons.ButtonRow({ action: action(), hint: "Asks Sova about updates now." }));
    const root = d.mark("general.check-now");
    assert.equal(root.tag, "div");
    assert.equal(d.attr(root, "data-row"), "general.check-now");
    const button = d.one("button");
    assert.equal(d.attr(button, "type"), "button");
    assert.equal(d.text(button), "Check Now");
    assert.equal(d.name(button), "Check Now");
    assert.equal(d.disabled(button), false);
    assert.equal(d.aria(button, "busy"), undefined);
    assert.equal(d.ariaDisabled(button), false);
    assert.ok(d.text(root).includes("Asks Sova about updates now."));
    assert.equal(d.role("alert").length, 0);
    assert.equal(d.role("group").length, 0);
  });

  test("running: the button waits, says it is busy, and is aria-disabled (not natively disabled) so focus stays (item 119)", async () => {
    const d = domOf(() => buttons.ButtonRow({ action: action({ running: () => true }) }));
    const b = d.one("button");
    assert.equal(d.ariaDisabled(b), true);
    assert.equal(d.disabled(b), false, "no native disabled while its own press runs");
    assert.equal(d.aria(b, "busy"), "true");
  });

  test("a failed press's words are shown on the row", async () => {
    const d = domOf(() => buttons.ButtonRow({ action: action({ error: () => ({ message: "Couldn't check for updates. Nothing changed.", partial: false }) }) }));
    assert.equal(d.text(d.role("alert")[0]!), "Couldn't check for updates. Nothing changed.");
  });

  test("disabled with why: the button waits, its reason its accessible description only (no visible line, so no layout shift)", async () => {
    const d = domOf(() => buttons.ButtonRow({ action: action({ disabled: () => "Updates are off on this computer." }) }));
    const b = d.one("button");
    assert.equal(d.disabled(b), true);
    assert.deepEqual(d.describedBy(b), ["action-general.check-now-why"]);
    const why = d.byId("action-general.check-now-why")!;
    assert.equal(d.text(why), "Updates are off on this computer.");
    assert.equal(d.classes(why).includes("visually-hidden"), true, "the reason is drawn for screen readers only");
    assert.ok(d.descText(b).includes("Updates are off on this computer."));
    assert.equal(d.text(d.root).split("Updates are off on this computer.").length - 1, 1, "the reason is drawn once (no visible duplicate)");
    // A button held because another action runs: off, and its reason is the description alone.
    const held = domOf(() => buttons.ButtonRow({ action: action({ disabled: () => "Another action is running." }) }));
    const hb = held.one("button");
    assert.equal(held.disabled(hb), true);
    assert.deepEqual(held.describedBy(hb), ["action-general.check-now-why"]);
    assert.equal(held.text(held.byId("action-general.check-now-why")!), "Another action is running.");
    assert.equal(held.text(held.root).split("Another action is running.").length - 1, 1, "the reason is drawn once (no visible duplicate)");
  });

  // While its page reads, an off button waits as a field row does (ReadingScope stands in for PageView).
  const inPage = (reading: boolean, a: ReturnType<typeof action>) =>
    domOf(() =>
      rows.ReadingScope({
        screen: "general",
        reading: () => reading,
        get children() {
          return buttons.ButtonRow({ action: a });
        },
      }),
    );

  test("while the page reads, an off button names the page's line, draws no why of its own, and its row is busy", async () => {
    const d = inPage(true, action({ disabled: () => "Updates are off on this computer." }));
    const b = d.one("button");
    assert.equal(d.disabled(b), true);
    assert.equal(d.aria(d.mark("general.check-now"), "busy"), "true");
    assert.deepEqual(d.describedBy(b), ["settings-general-not-read"]);
    assert.equal(d.byId("action-general.check-now-why"), undefined);
    assert.ok(!d.text(d.root).includes("Updates are off"));
  });

  test("once the read ends (or fails), nothing is busy and the button says its own why", async () => {
    const d = inPage(false, action({ disabled: () => "Updates are off on this computer." }));
    assert.equal(d.aria(d.root, "busy"), undefined);
    assert.equal(d.byTag("button").some((b) => d.describedBy(b).some((id) => id.includes("not-read"))), false);
    const why = d.byId("action-general.check-now-why")!;
    assert.equal(d.classes(why).includes("visually-hidden"), true);
    assert.equal(d.text(why), "Updates are off on this computer.");
  });

  test("a button made with its screen's look: its busy words while it runs, and nothing drawn while it doesn't apply", async () => {
    const t: Transport = async () => Response.json({});
    let release!: () => void;
    let hidden = false;
    const made = createAction(
      SETTINGS["decisions.test"],
      () => new Promise((resolve) => (release = () => resolve({ status: "saved", notes: [] }))),
      t,
      plainCells,
      { busy: "Asking…", hidden: () => hidden },
    );
    assert.equal(domOf(() => buttons.ButtonRow({ action: made })).text(domOf(() => buttons.ButtonRow({ action: made })).one("button")), "Test Decisions");
    const pressed = made.press(async () => true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(made.running(), true);
    const busy = domOf(() => buttons.ButtonRow({ action: made }));
    assert.equal(busy.text(busy.one("button")), "Asking…");
    assert.ok(!busy.text(busy.mark("decisions.test")).includes("Test Decisions"));
    release();
    await pressed;
    hidden = true;
    assert.equal(html(() => buttons.ButtonRow({ action: made })), "", "left out: nothing drawn");
    // A button with no busy words keeps its label while it runs.
    const plain = domOf(() => buttons.ButtonRow({ action: action({ running: () => true }) }));
    assert.equal(plain.text(plain.one("button")), "Check Now");
  });

  test("a button that is on while the page reads doesn't wait", async () => {
    const d = inPage(true, action());
    assert.equal(d.aria(d.mark("general.check-now"), "busy"), undefined);
    const b = d.one("button");
    assert.equal(d.aria(b, "busy"), undefined);
    assert.deepEqual(d.describedBy(b), []);
    assert.equal(d.disabled(b), false);
    assert.equal(d.ariaDisabled(b), false);
  });

  test("item 82: a per-placement label is the button's visible words and its accessible name (Manage office, Retry, Shortening 37 titles…)", async () => {
    const placed = domOf(() => buttons.ButtonRow({ action: action(), label: "Manage office" }));
    const pb = placed.one("button");
    assert.equal(placed.text(pb), "Manage office");
    assert.equal(placed.attr(pb, "aria-label"), undefined, "the visible label is the name already");
    assert.equal(placed.name(pb), "Manage office");
    assert.notEqual(placed.text(pb), "Check Now");
    const root = placed.mark("general.check-now");
    assert.equal(placed.attr(root, "data-row"), "general.check-now", "the declaration's mark stays on the row root");
    assert.equal(placed.attr(pb, "data-item"), undefined, "the opener has no part mark by default");
    // A later render reads the label again (a view hands it the current words, e.g. "Shortening <n> titles…").
    const later = domOf(() => buttons.ButtonRow({ action: action(), label: "Shortening 37 titles…" }));
    assert.equal(later.text(later.one("button")), "Shortening 37 titles…");
    // Label and busy words: the screen's busy word still wins while the action runs.
    const t: Transport = async () => Response.json({});
    let release!: () => void;
    const made = createAction(
      SETTINGS["decisions.test"],
      () => new Promise((resolve) => (release = () => resolve({ status: "saved", notes: [] }))),
      t,
      plainCells,
      { busy: "Asking…" },
    );
    const pressed = made.press(async () => true);
    await new Promise((r) => setTimeout(r, 0));
    const busy = domOf(() => buttons.ButtonRow({ action: made, label: "Manage office" }));
    assert.equal(busy.text(busy.one("button")), "Asking…");
    release();
    await pressed;
  });

  test("item 78: a per-row accessible name sets aria-label while the visible label stays the declaration's", async () => {
    const out = domOf(() => buttons.ButtonRow({ action: action(), name: "Remove Notes" }));
    const b = out.one("button");
    assert.equal(out.text(b), "Check Now");
    assert.equal(out.attr(b, "aria-label"), "Remove Notes");
    assert.equal(out.name(b), "Remove Notes");
    // With a placement label too, the name still wins the accessible name.
    const both = domOf(() => buttons.ButtonRow({ action: action(), label: "Manage", name: "Manage office" }));
    const bb = both.one("button");
    assert.equal(both.text(bb), "Manage");
    assert.equal(both.attr(bb, "aria-label"), "Manage office");
    assert.equal(both.name(bb), "Manage office");
  });

  test("item 90: look destructive and quiet each give the button its own look class, distinct from each other and neutral, keeping mark, label and hint", async () => {
    const neutral = domOf(() => buttons.ButtonRow({ action: action(), hint: "A hint." }));
    const destructive = domOf(() => buttons.ButtonRow({ action: action(), look: "destructive", hint: "A hint." }));
    const quiet = domOf(() => buttons.ButtonRow({ action: action(), look: "quiet", hint: "A hint." }));
    const cls = (d: typeof neutral) => d.classes(d.one("button"));
    const added = (a: string[], b: string[]) => a.filter((t) => !b.includes(t));
    const n = cls(neutral);
    const dCls = cls(destructive);
    const qCls = cls(quiet);
    assert.equal(added(dCls, n).length, 1, "destructive adds one look class");
    assert.equal(added(qCls, n).length, 1, "quiet adds one look class");
    assert.notDeepEqual(added(dCls, n), added(qCls, n), "the two looks are distinct");
    assert.equal(added(n, dCls).length, 0, "destructive changes no other class");
    assert.equal(added(n, qCls).length, 0, "quiet changes no other class");
    for (const d of [neutral, destructive, quiet]) {
      const root = d.mark("general.check-now");
      assert.equal(d.attr(root, "data-row"), "general.check-now");
      assert.equal(d.text(d.one("button")), "Check Now");
      assert.ok(d.text(root).includes("A hint."));
    }
  });

  test("item 95: a button's title is plain data, drawn as the button's title attribute", async () => {
    const d = domOf(() => buttons.ButtonRow({ action: action(), title: "Check which updates this source offers now" }));
    const b = d.one("button");
    assert.equal(d.attr(b, "title"), "Check which updates this source offers now");
    assert.equal(d.attr(d.mark("general.check-now"), "data-row"), "general.check-now");
    // Its name stays its label: a tooltip is not a name.
    assert.equal(d.attr(b, "aria-label"), undefined);
    assert.equal(d.name(b), "Check Now");
  });
});

describe("confirm options", () => {
  const options = [
    { key: "delete-data", label: "Also delete its data", default: false },
    { key: "keep-copy", label: "Keep a copy", default: true },
  ];

  test("each option is a checkbox labelled with the declared words, inside label.confirm-option marked <id>#<key>, checked by default or the value given", async () => {
    const d = domOf(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: {}, onChange: () => {} }));
    assert.equal(d.byMark("extensions.remove#delete-data").length, 1);
    assert.equal(d.byMark("extensions.remove#keep-copy").length, 1);
    const box = (key: string) => {
      const label = d.mark(`extensions.remove#${key}`, "label");
      const input = d.one("input", label);
      return { label, input };
    };
    const del = box("delete-data");
    const keep = box("keep-copy");
    assert.equal(d.attr(del.input, "type"), "checkbox");
    assert.equal(d.checked(del.input), false, "off unless its default or value says on");
    assert.equal(d.labelText(del.input), "Also delete its data");
    assert.equal(d.checked(keep.input), true, "checked by its default");
    assert.equal(d.labelText(keep.input), "Keep a copy");
    const changed = domOf(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: { "delete-data": true, "keep-copy": false }, onChange: () => {} }));
    assert.equal(changed.checked(changed.one("input", changed.mark("extensions.remove#delete-data"))), true, "the value given wins over the default");
    assert.equal(changed.checked(changed.one("input", changed.mark("extensions.remove#keep-copy"))), false, "and can turn a default off");
    const waiting = domOf(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: {}, onChange: () => {}, disabled: true }));
    const waitingBoxes = waiting.byTag("input");
    assert.equal(waitingBoxes.length, 2, "busy: two option boxes");
    for (const b of waitingBoxes) {
      assert.equal(waiting.ariaDisabled(b), true, "busy: every box waits, drawn aria-disabled");
      assert.equal(waiting.disabled(b), false, "busy: no native disabled (focus stays)");
    }
    assert.equal(html(() => buttons.ConfirmOptions({ id: "extensions.remove", options: [], values: {}, onChange: () => {} })), "", "no options, no box");
  });

  test("item 116: each option is one whole-row label.confirm-option (the phone tap target) wrapping only its checkbox and its .confirm-option-label words, in that order", async () => {
    const d = domOf(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: {}, onChange: () => {} }));
    assert.equal(d.byTag("label").length, 2, "one label per option");
    for (const o of options) {
      const label = d.mark(`extensions.remove#${o.key}`, "label");
      const kids = label.children.filter((c) => c.tag !== "#text" || (c.text ?? "").trim() !== "");
      assert.deepEqual(kids.map((c) => c.tag), ["input", "span", "span"], "only its checkbox, the box drawn for it and its label words, in that order");
      assert.equal(d.attr(kids[0]!, "type"), "checkbox");
      assert.equal(d.text(kids[2]!), o.label);
      assert.equal(d.labelText(kids[0]!), o.label, "the wrapping label names the box");
    }
  });

  test("a button row draws no option before its confirm asks", async () => {
    const probe = declareAction({
      id: "extensions.probe-confirm",
      label: "Remove",
      confirm: "Remove it?",
      confirmOptions: options,
      effects: [{ context: "extensions", when: "at-once", by: ["server/app.ts"] }],
    });
    const made = createAction(probe, async () => ({ status: "saved", notes: [] }), async () => Response.json({}), plainCells);
    const d = domOf(() => buttons.ButtonRow({ action: made }));
    assert.equal(d.text(d.one("button")), "Remove");
    assert.equal(d.byMark("extensions.probe-confirm#delete-data").length, 0);
    assert.equal(d.byMark("extensions.probe-confirm#keep-copy").length, 0);
    assert.ok(!d.text(d.root).includes("Also delete its data") && !d.text(d.root).includes("Keep a copy"));
    assert.equal(d.role("group").length, 0);
  });
});

describe("confirms (item 65, 101, 110)", () => {
  const noTransport: Transport = async () => {
    throw new Error("no transport");
  };
  const probe = (spec: {
    id: string;
    label: string;
    confirm?: string;
    confirmBy?: { module: string; name: string };
    confirmGate?: { label: string; word: string; field: string };
    confirmOptions?: { key: string; label: string; default?: boolean }[];
  }) => declareAction({ ...spec, effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }] });

  test("item 65: an open confirm draws every question line inside its group (default parts #confirm/#now/#cancel, or confirmCopy.parts), its own button words, and a confirmAction as its own ButtonRow labelled from its declaration", async () => {
    const decl = probe({ id: "general.probe-confirm-lines", label: "Restart Sova", confirm: "ignored", confirmBy: { module: "src/lib/restart.ts", name: "restartConfirmText" } });
    const action = createAction(decl, async () => ({ status: "saved", notes: [] }), noTransport, plainCells, { question: () => ["First line.", "Second line."] });
    const confirmAction = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), noTransport, plainCells);
    // A named state opens the confirm on the binding: press with an ask that waits.
    void action.press(() => new Promise<ConfirmAnswer>(() => {}));
    const plain = domOf(() => buttons.ButtonRow({ action }));
    const group = plain.mark("general.probe-confirm-lines#confirm");
    assert.equal(group.tag, "div");
    assert.equal(plain.attr(group, "role"), "group");
    assert.equal(plain.aria(group, "label"), "Restart Sova?");
    assert.deepEqual(plain.byTag("p", group).map((p) => plain.text(p)), ["First line.", "Second line."], "every line of the question is drawn inside the group");
    assert.equal(plain.text(plain.mark("general.probe-confirm-lines#now")), "Restart Sova");
    assert.equal(plain.text(plain.mark("general.probe-confirm-lines#cancel")), "Cancel");
    assert.equal(plain.byMark("general.check-now").length, 0);
    // confirmCopy: own button words and part names; confirmAction as its own ButtonRow inside the group.
    const out = domOf(() =>
      buttons.ButtonRow({ action, confirmCopy: { confirm: "Restart Now", cancel: "Dismiss", parts: { question: "confirm-back", yes: "back-now" } }, confirmAction }),
    );
    const back = out.mark("general.probe-confirm-lines#confirm-back");
    assert.equal(out.attr(back, "role"), "group");
    assert.equal(out.aria(back, "label"), "Restart Sova?");
    assert.equal(out.text(out.mark("general.probe-confirm-lines#back-now")), "Restart Now");
    assert.equal(out.text(out.mark("general.probe-confirm-lines#cancel")), "Dismiss");
    const extra = out.mark("general.check-now");
    assert.equal(out.attr(extra, "data-row"), "general.check-now");
    assert.equal(out.text(out.one("button", extra)), "Check Now", "the confirmAction is drawn as its own ButtonRow labelled from its declaration");
    assert.equal(out.byTag("button").length, 4, "trigger, yes, cancel and the confirmAction's own button");
    // Closed before any press: no confirm is drawn.
    const closed = createAction(decl, async () => ({ status: "saved", notes: [] }), noTransport, plainCells, { question: () => ["First line."] });
    assert.equal(domOf(() => buttons.ButtonRow({ action: closed })).role("group").length, 0);
  });

  test("item 110: a gated confirm draws one labelled input marked <id>#input; the confirm button is off until the box is exactly the word (case-sensitive, untrimmed)", async () => {
    const decl = probe({ id: "general.probe-gate", label: "Unlink Number", confirm: "Unlinking logs this device out.", confirmGate: { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" } });
    const action = createAction(decl, async () => ({ status: "saved", notes: [] }), noTransport, plainCells);
    void action.press(() => new Promise<ConfirmAnswer>(() => {}));
    const read = () => domOf(() => buttons.ButtonRow({ action }));
    let d = read();
    const wrapper = d.mark("general.probe-gate#input");
    assert.equal(wrapper.tag, "div");
    const input = d.one("input", wrapper);
    assert.equal(d.labelText(input), "Type UNLINK to confirm");
    assert.equal(d.text(d.byTag("label", wrapper)[0]!), "Type UNLINK to confirm");
    assert.equal(d.disabled(d.mark("general.probe-gate#now")), true, "empty: the confirm button is off");
    for (const wrong of ["unlink", "UNLINK ", " UNLINK", "UNLINK!"]) {
      action.input(wrong);
      d = read();
      assert.equal(d.disabled(d.mark("general.probe-gate#now")), true, `"${wrong}" must keep the confirm button off`);
      assert.equal(d.attr(d.one("input", d.mark("general.probe-gate#input")), "value"), wrong, `the box keeps what was typed: ${wrong}`);
    }
    action.input("UNLINK");
    d = read();
    assert.equal(d.disabled(d.mark("general.probe-gate#now")), false, "the exact word turns the confirm button on");
    assert.equal(d.text(d.mark("general.probe-gate#cancel")), "Cancel");
  });
});

describe("item 119: a control off while its own write runs keeps keyboard focus (aria-disabled, no native disabled)", () => {
  test("item 122: ButtonRow over a confirmBy action whose builder answers null presses straight through and draws no confirm group", async () => {
    const decl = SETTINGS["outreach.reconnect"];
    let ran = 0;
    const action = createAction(decl, async () => (ran++, { status: "saved", notes: [] }), (async () => Response.json({})) as Transport, plainCells, { question: () => null });
    const before = domOf(() => buttons.ButtonRow({ action }));
    assert.equal(before.text(before.one("button")), "Reconnect Now");
    assert.equal(before.role("group").length, 0, "no confirm is drawn before the press");
    let asked = 0;
    const out = await action.press(async () => (asked++, true));
    assert.deepEqual(out, { status: "saved", notes: [] });
    assert.equal(asked, 0, "the builder answered null: nothing asked");
    assert.equal(ran, 1, "the press ran");
    const after = domOf(() => buttons.ButtonRow({ action }));
    assert.equal(after.role("group").length, 0, "no confirm was opened");
    assert.equal(action.asking(), null);
  });

  test("item 125: ButtonRow's root carries the action's mark around the opener and its inline confirm; the opener keeps a part mark or none", async () => {
    const action = createAction(SETTINGS["outreach.unlink"], async () => ({ status: "saved", notes: [] }), (async () => new Response("{}")) as Transport, plainCells);
    void action.press(() => new Promise<ConfirmAnswer>(() => {}));
    const out = domOf(() => buttons.ButtonRow({ action }));
    const marked = out.byMark("outreach.unlink");
    assert.equal(marked.length, 1, "the action's mark is drawn once, on the row root");
    const root = marked[0]!;
    assert.equal(root.tag, "div", "the root carries the action's mark");
    assert.equal(out.attr(root, "data-row"), "outreach.unlink");
    assert.ok(out.text(root).includes("Unlink Number"), "the opener's label sits inside the action mark");
    assert.ok(out.text(root).includes("Unlinking logs this device out of WhatsApp"), "the confirm's question sits inside the same action mark (OUT-073)");
    const opener = out.byTag("button", root)[0]!;
    assert.equal(out.attr(opener, "data-item"), undefined, "the opener has no mark of its own by default");
    const withPart = domOf(() => buttons.ButtonRow({ action, part: "open" }));
    const openBtn = withPart.mark("outreach.unlink#open", "button");
    assert.equal(withPart.text(openBtn), "Unlink Number");
    assert.equal(withPart.byMark("outreach.unlink").length, 1, "the root keeps the action's mark");
  });

  test("item 128: a change on an ignored (aria-disabled) checkbox/switch snaps the box back to what it showed and applies nothing", async () => {
    let applied = 0;
    const box = { checked: true };
    assert.equal(rows.checkboxChange(box, false, true, () => applied++), false, "the ignored change reports not applied");
    assert.equal(box.checked, false, "the box is put back to its pre-event state so nothing visibly flips");
    assert.equal(applied, 0, "nothing is picked");
    const box2 = { checked: true };
    assert.equal(rows.checkboxChange(box2, false, false, () => applied++), true, "a change while on is applied");
    assert.equal(applied, 1);
    assert.equal(box2.checked, true, "the box keeps the change it made");
  });

  test("button: while the action runs it is aria-disabled without native disabled; a declared reason keeps native disabled", () => {
    const a = (over: { running?: () => boolean; disabled?: () => string | null }) => ({
      decl: checkNow,
      press: async () => ({ status: "saved" as const, notes: [] }),
      running: over.running ?? (() => false),
      error: () => null,
      disabled: over.disabled ?? (() => null),
      asking: () => null,
      typed: () => "",
      input: () => {},
    });
    const running = domOf(() => buttons.ButtonRow({ action: a({ running: () => true }) }));
    assert.equal(running.ariaDisabled(running.one("button")), true);
    assert.equal(running.disabled(running.one("button")), false, "no native disabled while its own press runs");
    const declared = domOf(() => buttons.ButtonRow({ action: a({ disabled: () => "Updates are off on this computer." }) }));
    assert.equal(declared.disabled(declared.one("button")), true);
    assert.equal(declared.ariaDisabled(declared.one("button")), false);
  });
});

describe("part action row (item 52)", () => {
  const withParts = declareAction({
    id: "general.check-now",
    label: "Check Now",
    effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }],
    parts: [{ key: "cancel", label: "Cancel" }, { key: "retry", label: "Try Again", confirm: "Try again?" }],
  });
  const noTransport: Transport = async () => Response.json({});

  test("ButtonRow over an ActionPartBinding: the part's mark <action id>#<key>, its declared label, busy word, disabled why and refusal", async () => {
    const part = createActionPart(withParts, "cancel", async () => ({ status: "refused", message: "Nothing was canceled.", partial: false }), noTransport, plainCells, { busy: "Canceling…" });
    const d0 = domOf(() => buttons.ButtonRow({ action: part } as never));
    const root = d0.mark("general.check-now#cancel");
    assert.equal(root.tag, "div");
    assert.equal(d0.attr(root, "data-row"), "general.check-now#cancel");
    assert.equal(d0.text(d0.one("button", root)), "Cancel");
    assert.equal(d0.disabled(d0.one("button", root)), false);
    // A refused press draws the reason on the part's row, as for a declared action.
    await part.press(async () => true);
    const refused = domOf(() => buttons.ButtonRow({ action: part } as never));
    assert.equal(refused.text(refused.role("alert")[0]!), "Nothing was canceled.");
    // Disabled says why for screen readers only.
    const off = createActionPart(withParts, "cancel", async () => ({ status: "saved", notes: [] }), noTransport, plainCells, { disabled: () => "Already canceled." });
    const offOut = domOf(() => buttons.ButtonRow({ action: off } as never));
    assert.equal(offOut.disabled(offOut.one("button")), true);
    const why = offOut.byId("action-general.check-now#cancel-why")!;
    assert.equal(offOut.text(why), "Already canceled.");
    assert.equal(offOut.classes(why).includes("visually-hidden"), true);
    assert.equal(offOut.descText(offOut.one("button")).includes("Already canceled."), true);
    // Running: its busy word, aria-busy and aria-disabled without native disabled (item 119).
    let release!: () => void;
    const hung = new Promise<void>((r) => (release = r));
    const running = createActionPart(withParts, "cancel", async () => {
      await hung;
      return { status: "saved", notes: [] };
    }, noTransport, plainCells, { busy: "Canceling…" });
    const p = running.press(async () => true);
    const busyOut = domOf(() => buttons.ButtonRow({ action: running } as never));
    const bb = busyOut.one("button");
    assert.equal(busyOut.ariaDisabled(bb), true);
    assert.equal(busyOut.aria(bb, "busy"), "true");
    assert.equal(busyOut.disabled(bb), false, "no native disabled while its own press runs");
    assert.equal(busyOut.text(bb), "Canceling…");
    release();
    await p;
    // A part with its own question draws its inline confirm with the part's marks (<base>#<key>#confirm/#now/#cancel).
    const retry = createActionPart(withParts, "retry", async () => ({ status: "saved", notes: [] }), noTransport, plainCells);
    void retry.press(() => new Promise<ConfirmAnswer>(() => {}));
    const confirmOut = domOf(() => buttons.ButtonRow({ action: retry } as never));
    const group = confirmOut.mark("general.check-now#retry#confirm");
    assert.equal(confirmOut.attr(group, "role"), "group");
    assert.equal(confirmOut.aria(group, "label"), "Try Again?");
    assert.equal(confirmOut.text(confirmOut.byTag("p", group)[0]!), "Try again?");
    assert.equal(confirmOut.text(confirmOut.mark("general.check-now#retry#now")), "Try Again");
    assert.equal(confirmOut.text(confirmOut.mark("general.check-now#retry#cancel")), "Cancel");
  });
});

const MODEL = "ggml-large-v3-turbo-q5_0" as const;
const OTHER = "ggml-large-v3-turbo-q8_0" as const;
type Gateway = { publicUrl?: string; port?: number } | null;
const GW = "public-links.gateway" as const;
const URL_PART: PartSpec<Gateway, string> = { key: "publicUrl", label: "Public address", kind: "text", rule: PUBLIC_URL_RULE };
const PORT_PART: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number", rule: SHARE_PORT_RULE };

/** A staged form over Public links' gateway with its part bindings, over plain cells and an in-memory server. */
async function gatewayForm(initial: Gateway, mode: "ok" | "fail" | "hang" = "ok") {
  const state = { doc: initial, writes: [] as unknown[], release: null as (() => void) | null };
  const hang = mode === "hang" ? new Promise<void>((r) => (state.release = r)) : null;
  const spec: FormSpec<typeof GW> = {
    screen: "public-links",
    label: "Public links",
    save: "staged",
    settings: [GW],
    read: async () => ({ values: { [GW]: state.doc } as never }),
    async write(_t, next) {
      if (hang) await hang;
      if (mode === "fail") return { ok: false, outcome: "refused", message: "The local port is taken.", partial: false };
      state.writes.push(next);
      state.doc = (next as Record<typeof GW, Gateway>)[GW];
      return { ok: true, read: { values: { [GW]: state.doc } as never } };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells, { outside: () => "self" });
  await form.load();
  return { form, state, port: form.part(GW, PORT_PART), url: form.part(GW, URL_PART) };
}

describe("part-pick button (item 120)", () => {
  test("string render: the button carries <field id>#<part>, its plain-data label and name, and picks the value only through the binding", async () => {
    const field = await bindForTest("voice.model", { stored: MODEL });
    const d = domOf(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Use This Model" }));
    const b = d.mark("voice.model#choose");
    assert.equal(b.tag, "button");
    assert.equal(d.attr(b, "type"), "button");
    assert.equal(d.attr(b, "data-part-pick"), "voice.model");
    assert.equal(d.text(b), "Use This Model");
    assert.equal(d.name(b), "Use This Model");
    assert.equal(d.attr(b, "aria-label"), undefined, "no aria-label: the visible label names it");
    assert.equal(d.disabled(b), false, "on when the field is read and the screen gives no reason");
    const named = domOf(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Use This Model", name: "Use This Model for llama" }));
    assert.equal(named.attr(named.one("button"), "aria-label"), "Use This Model for llama");
    pp.chooseValue(field, OTHER);
    assert.equal(field.value(), OTHER, "the press picked the value through the field binding");
    assert.equal(field.dirty(), true, "the pick is the form's edit");
  });

  test("rule: a value the field refuses throws at render and on the press — a choice's choices, a part's or field's rule, a kind's type", async () => {
    const choice = await bindForTest("voice.model", { stored: MODEL });
    assert.equal(pp.pickProblem(choice, OTHER), null);
    assert.equal(pp.pickProblem(choice, "not-a-model" as never), 'voice.model has no choice "not-a-model"');
    assert.throws(
      () => html(() => pp.PartPickButton({ field: choice, part: "choose", value: "not-a-model" as never, label: "Use This Model" })),
      /settings kit: voice\.model has no choice "not-a-model"/,
    );
    assert.throws(() => pp.chooseValue(choice, "not-a-model" as never), /has no choice/);
    assert.equal(choice.value(), MODEL, "a refused value is never picked");
    // A composite's parts: a text part's rule and a whole-number part's rule (the shared rules the server checks).
    const { problemOf } = await import("../../shared/form-rules");
    const { port, url, form } = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 });
    assert.equal(pp.pickProblem(port, 4900), null);
    assert.equal(pp.pickProblem(port, 0), problemOf(SHARE_PORT_RULE, 0));
    assert.equal(pp.pickProblem(port, 70000), problemOf(SHARE_PORT_RULE, 70000));
    assert.equal(pp.pickProblem(url, "https://links.example.com"), null);
    assert.equal(pp.pickProblem(url, "http://x.example.com"), problemOf(PUBLIC_URL_RULE, "http://x.example.com"));
    assert.throws(
      () => html(() => pp.PartPickButton({ field: port, part: "choose", value: 70000, label: "Use This Port" })),
      new RegExp(problemOf(SHARE_PORT_RULE, 70000)!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
    pp.chooseValue(port, 4900);
    assert.equal(port.value(), 4900, "a valid pick reaches the part binding");
    assert.equal(form.field(GW).value() && (form.field(GW).value() as { port?: number }).port, 4900, "and the composite's draft");
    // A field with a custom text rule: the rule's own sentence refuses a bad value.
    const key = await bindForTest("decisions.jev-key", { stored: "" });
    assert.equal(pp.pickProblem(key, "nope"), "That doesn't look like a Jev key.");
    const good = `ts_${"a".repeat(32)}`;
    assert.equal(pp.pickProblem(key, good), null);
    pp.chooseValue(key, good);
    assert.equal(key.value(), good);
    // Kinds with a type of their own.
    const sw = await bindForTest("alignment.visuals", { stored: false });
    assert.equal(pp.pickProblem(sw, true), null);
    assert.equal(pp.pickProblem(sw, "true" as never), "alignment.visuals is a switch: pick true or false");
  });

  test("desk 6 S1: PartPickButton's copy takes a filled item template — the screen's filled words name it as they are (visible and aria-label), no braces left", async () => {
    const field = await bindForTest("voice.model", { stored: MODEL });
    const filled = renderSsrHtml(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Remove Get Things Moving" }));
    const d = domOf(filled);
    assert.equal(d.text(d.one("button")), "Remove Get Things Moving", "the filled item template draws as the visible words and accessible name");
    assert.equal(d.name(d.one("button")), "Remove Get Things Moving");
    assert.equal(d.attr(d.one("button"), "aria-label"), undefined, "no aria-label: the filled visible words name it");
    assert.doesNotMatch(filled, /\{[^}]*\}/, "the template was filled by the screen: no placeholder braces left");
    const named = domOf(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Done", name: "Done editing Get Things Moving" }));
    const nb = named.one("button");
    assert.equal(named.attr(nb, "aria-label"), "Done editing Get Things Moving", "a filled name template names it when the visible label repeats");
    assert.equal(named.text(nb), "Done");
  });

  test("off states: a declared reason is native disabled with its why words for screen readers; reading names the page line; its own write is aria-disabled and ignores the press", async () => {
    const field = await bindForTest("voice.model", { stored: MODEL });
    const value = OTHER;
    const own = domOf(() => pp.PartPickButton({ field, part: "choose", value, label: "Use This Model", disabled: "Stop Calibration first." }));
    const ob = own.one("button");
    assert.equal(own.disabled(ob), true);
    assert.deepEqual(own.describedBy(ob), ["part-pick-voice.model-choose-why"]);
    const why = own.byId("part-pick-voice.model-choose-why")!;
    assert.equal(own.text(why), "Stop Calibration first.");
    assert.equal(own.classes(why).includes("visually-hidden"), true);
    assert.ok(own.descText(ob).includes("Stop Calibration first."));
    assert.equal(own.text(own.root).split("Stop Calibration first.").length - 1, 1, "the reason is drawn once, for screen readers only");
    assert.equal(pp.pickOff(field, "Stop Calibration first.").ignore, true, "a press is ignored while the reason holds");
    // Reading: native disabled, names the page's one line, draws no why of its own.
    const reading = await bindForTest("voice.model", { stored: MODEL, loaded: false });
    const readOut = domOf(() => pp.PartPickButton({ field: reading, part: "choose", value, label: "Use This Model" }));
    assert.equal(readOut.disabled(readOut.one("button")), true);
    assert.deepEqual(readOut.describedBy(readOut.one("button")), ["settings-voice-not-read"]);
    assert.equal(readOut.byId("part-pick-voice.model-choose-why"), undefined, "draws no why line of its own");
    // Its own write: aria-disabled (no native disabled) so focus stays, busy, and the press is ignored (item 119).
    const saving = await bindForTest("voice.model", { stored: MODEL }, { atOnce: () => ({ state: "saving" }), disabled: () => "Saving…" });
    const savingOut = domOf(() => pp.PartPickButton({ field: saving, part: "choose", value, label: "Use This Model" }));
    const sb = savingOut.one("button");
    assert.equal(savingOut.ariaDisabled(sb), true);
    assert.equal(savingOut.aria(sb, "busy"), "true");
    assert.equal(savingOut.disabled(sb), false, "no native disabled while its own write runs");
    assert.equal(pp.pickOff(saving, null).ignore, true, "a press while its own write runs is ignored");
  });
});

const KEY = `ts_${"a".repeat(32)}`;

describe("part-save button (item 126)", () => {
  const saveButton = (d: ReturnType<typeof domOf>, id: string) => d.byAttr("data-part-save", id, "button")[0]!;

  test("string render: marked data-part-save=<field id>, its plain-data label, and a press saves through the form, calling onSaved only when the save lands", async () => {
    const { form, state, port } = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 });
    port.input("4900");
    const d = domOf(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    const b = saveButton(d, "public-links.gateway#port");
    assert.equal(b.tag, "button");
    assert.equal(d.attr(b, "type"), "button");
    assert.equal(d.text(b), "Save Port");
    assert.equal(d.disabled(b), false, "on while the typed value is valid and changed");
    let saved = 0;
    await ps.pressPartSave(port, () => saved++);
    assert.equal(saved, 1, "onSaved runs once the save landed");
    assert.equal(port.value(), 4900);
    assert.equal(form.dirty(), false, "the form saved the typed value");
    assert.deepEqual(state.writes, [{ [GW]: { publicUrl: "https://share.example.com", port: 4900 } }]);
    // A field binding (Decisions' key): the same button saves its typed value through the immediate form.
    const key = await bindForTest("decisions.jev-key", { stored: "" });
    key.input(KEY);
    const kd = domOf(() => ps.PartSaveButton({ field: key, label: "Save Key" }));
    const kb = saveButton(kd, "decisions.jev-key");
    assert.equal(kd.text(kb), "Save Key");
    assert.equal(kd.disabled(kb), false);
    let keySaved = 0;
    assert.equal(key.value(), KEY, "the typed key is the field's draft before the save");
    await ps.pressPartSave(key, () => keySaved++);
    assert.equal(keySaved, 1);
    assert.equal(key.form.dirty(), false, "clean once saved");
    // A refused save calls no onSaved, keeps the typed text and leaves the button on to retry.
    const failed = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 }, "fail");
    failed.port.input("4900");
    let refusedSaved = 0;
    await ps.pressPartSave(failed.port, () => refusedSaved++);
    assert.equal(refusedSaved, 0, "onSaved never runs for a refusal");
    assert.equal(failed.port.text(), "4900", "the typed value stays");
    assert.equal(failed.port.dirty(), true);
    const retry = domOf(() => ps.PartSaveButton({ field: failed.port, label: "Save Port" }));
    assert.equal(retry.disabled(saveButton(retry, "public-links.gateway#port")), false);
  });

  test("off while the value is invalid or unchanged, or the field is disabled, or its form is saving", async () => {
    const { port } = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 });
    // Unchanged: off, natively disabled, a press ignored.
    const clean = domOf(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    const cb = saveButton(clean, "public-links.gateway#port");
    assert.equal(clean.disabled(cb), true);
    assert.equal(clean.ariaDisabled(cb), false);
    assert.equal(ps.saveOff(port).ignore, true);
    // Invalid: off in the shared rule's own words.
    port.input("0");
    assert.equal(port.problem(), "The local port must be a whole number from 1 to 65,535.");
    const bad = domOf(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    assert.equal(bad.disabled(saveButton(bad, "public-links.gateway#port")), true);
    assert.equal(ps.saveOff(port).ignore, true);
    // Valid and changed: on.
    port.input("4900");
    const on = domOf(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    assert.equal(on.disabled(saveButton(on, "public-links.gateway#port")), false);
    assert.equal(ps.saveOff(port).ignore, false);
    // A declared reason from the binding: native disabled, its reason drawn for screen readers only.
    const key = await bindForTest("decisions.jev-key", { stored: "" }, { disabled: () => "The key is set by SOVA_JEV_KEY." });
    const why = domOf(() => ps.PartSaveButton({ field: key, label: "Save Key" }));
    const wb = saveButton(why, "decisions.jev-key");
    assert.equal(why.disabled(wb), true);
    assert.deepEqual(why.describedBy(wb), ["part-save-decisions.jev-key-why"]);
    const whyNode = why.byId("part-save-decisions.jev-key-why")!;
    assert.equal(why.text(whyNode), "The key is set by SOVA_JEV_KEY.");
    assert.equal(why.classes(whyNode).includes("visually-hidden"), true);
    assert.ok(why.descText(wb).includes("The key is set by SOVA_JEV_KEY."));
    assert.equal(why.text(why.root).split("The key is set by SOVA_JEV_KEY.").length - 1, 1, "the reason is drawn once, for screen readers only");
    // Reading: native disabled, names the page's one line, draws no why of its own.
    const reading = await bindForTest("decisions.jev-key", { stored: "", loaded: false });
    const readOut = domOf(() => ps.PartSaveButton({ field: reading, label: "Save Key" }));
    const rb = saveButton(readOut, "decisions.jev-key");
    assert.equal(readOut.disabled(rb), true);
    assert.deepEqual(readOut.describedBy(rb), ["settings-decisions-not-read"]);
    assert.equal(readOut.byId("part-save-decisions.jev-key-why"), undefined, "draws no why line of its own");
    // Its own write: aria-disabled (no native disabled), busy, and a press is ignored (item 119).
    const hung = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 }, "hang");
    hung.port.input("4900");
    const save = hung.form.save();
    const writing = domOf(() => ps.PartSaveButton({ field: hung.port, label: "Save Port" }));
    const wrb = saveButton(writing, "public-links.gateway#port");
    assert.equal(writing.ariaDisabled(wrb), true);
    assert.equal(writing.aria(wrb, "busy"), "true");
    assert.equal(writing.disabled(wrb), false, "no native disabled while its own write runs");
    assert.equal(ps.saveOff(hung.port).ignore, true, "a press while its own write runs is ignored");
    hung.state.release!();
    await save;
    assert.equal(hung.form.dirty(), false);
    const after = domOf(() => ps.PartSaveButton({ field: hung.port, label: "Save Port" }));
    assert.equal(after.disabled(saveButton(after, "public-links.gateway#port")), true, "off again once saved and unchanged");
  });
});

describe("item 100: the key-recorder row", () => {
  const GWK = "public-links.gateway" as const;
  type Whole = { chord?: string | null } | null;
  /** A part of public-links.gateway holding a chord string or null (as Keyboard's per-action key part will). */
  const CHORD_PART: PartSpec<Whole, string | null> = {
    key: "session.new",
    label: "New session",
    kind: "text",
    read: (whole) => whole?.chord ?? null,
    toValue: (whole, part) => ({ ...(whole ?? {}), chord: part }),
  };

  /** A form over the composite, read with `chord` stored; `load` false leaves it unread. */
  async function form(chord: string | null = null, load = true) {
    const spec: FormSpec<typeof GWK> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: [GWK],
      read: async () => ({ values: { [GWK]: { chord } } }) as never,
      write: async () => ({ ok: true, read: { values: { [GWK]: { chord } } } }) as never,
    };
    const f = createForm(spec, (async () => new Response("{}")) as Transport, plainCells, { outside: () => "self" });
    if (load) await f.load();
    return { f, part: f.part(GWK, CHORD_PART) };
  }

  test("no key: the part's label, a button saying No key, its current key in its accessible name, and Click to record", async () => {
    const { part } = await form(null);
    const d = domOf(() => keyRow.KeyRecorderRow({ field: part }));
    const root = d.mark("public-links.gateway#session.new");
    assert.equal(root.tag, "div");
    assert.equal(d.text(d.byId("setting-public-links.gateway#session.new-label")!), "New session");
    const b = d.one("button");
    assert.equal(d.attr(b, "type"), "button");
    assert.equal(d.aria(b, "pressed"), "false");
    assert.equal(d.aria(b, "label"), "Change the key for New session (now no key)");
    assert.equal(d.attr(b, "title"), "Click, then press the new key");
    assert.equal(d.aria(b, "invalid"), undefined);
    assert.deepEqual(d.describedBy(b), ["setting-public-links.gateway#session.new-hint"]);
    assert.equal(d.disabled(b), false);
    assert.equal(d.text(b), "No key");
    // The hint line is the row's when placeholder; with no hint there is no #applies mark, and no problem, why or Changed.
    const when = d.byAttr("data-when", "public-links.gateway#session.new")[0]!;
    assert.equal(when.tag, "span");
    assert.equal(d.text(when), "");
    assert.equal(d.byMark("public-links.gateway#session.new#applies").length, 0);
    assert.equal(d.byMark("public-links.gateway#session.new#problems").length, 0);
    assert.equal(d.byId("setting-public-links.gateway#session.new-why"), undefined);
    assert.equal(d.byId("setting-public-links.gateway#session.new-changed"), undefined);
  });

  test("holding a chord: the button shows the formatted chord (and its name says it), not the no-key look; the button carries the screen's mark when given", async () => {
    const { part } = await form("Alt+N");
    const d = domOf(() => keyRow.KeyRecorderRow({ field: part, buttonMark: "keyboard.sets#entry" }));
    const b = d.mark("keyboard.sets#entry", "button");
    assert.equal(d.text(b), "Alt+N");
    assert.equal(d.aria(b, "label"), "Change the key for New session (now Alt+N)");
    // A modifier chord off a Mac formats as Ctrl; the part's own value is unchanged.
    const { part: mod } = await form("Mod+K");
    const ctrl = domOf(() => keyRow.KeyRecorderRow({ field: mod }));
    const cb = ctrl.one("button");
    assert.equal(ctrl.text(cb), "Ctrl+K");
    assert.equal(ctrl.aria(cb, "label"), "Change the key for New session (now Ctrl+K)");
  });

  test("copy is plain data: its words replace the defaults (placeholders filled), and hint and notes draw their marks", async () => {
    const { part } = await form(null);
    const d = domOf(() =>
      keyRow.KeyRecorderRow({
        field: part,
        copy: {
          noKey: "Unbound",
          name: "Record {label} (currently {key})",
          hint: "Click a key to change it.",
          notes: { moved: "Sova's default is now Alt+J." },
        },
      }),
    );
    assert.equal(d.text(d.one("button")), "Unbound");
    assert.equal(d.aria(d.one("button"), "label"), "Record New session (currently no key)");
    assert.ok(d.text(d.mark("public-links.gateway#session.new#applies")).includes("Click a key to change it."));
    assert.equal(d.text(d.mark("public-links.gateway#session.new#moved")), "Sova's default is now Alt+J.");
    // The defaults are exported as data too (no functions).
    assert.equal(keyRow.KEY_RECORDER_WORDS.noKey, "No key");
    assert.equal(keyRow.KEY_RECORDER_WORDS.waiting, "Press a second key for a sequence, or Enter to keep {first}.");
  });

  test("changed: the row says Changed (never a bar) and the button is described by the plain word, its name kept", async () => {
    const { part } = await form("Alt+N");
    part.pick("Alt+G");
    const d = domOf(() => keyRow.KeyRecorderRow({ field: part }));
    const changed = d.byId("setting-public-links.gateway#session.new-changed")!;
    assert.equal(d.text(changed), "Changed");
    const b = d.one("button");
    assert.deepEqual(d.describedBy(b), ["setting-public-links.gateway#session.new-changed", "setting-public-links.gateway#session.new-hint"]);
    assert.ok(d.descText(b).includes("Changed"));
    assert.equal(d.text(d.byId("setting-public-links.gateway#session.new-label")!), "New session");
    assert.equal(d.aria(b, "label"), "Change the key for New session (now Alt+G)");
  });

  test("problem: the button is invalid and described by its problem line under <part>#problems", async () => {
    const { part } = await form("Alt+N");
    const bad = { ...part, problem: () => "That isn't a key Sova can use." } as never;
    const d = domOf(() => keyRow.KeyRecorderRow({ field: bad }));
    const b = d.one("button");
    assert.equal(d.aria(b, "invalid"), "true");
    assert.ok(d.describedBy(b).includes("setting-public-links.gateway#session.new-error"));
    assert.ok(d.descText(b).includes("That isn't a key Sova can use."));
    const p = d.mark("public-links.gateway#session.new#problems");
    assert.equal(d.text(p), "That isn't a key Sova can use.");
  });

  test("disabled with why: the button waits, its reason written on the row (and pinned marks it)", async () => {
    const { part } = await form("Alt+N");
    const off = { ...part, disabled: () => "Your keyboard sets are from a newer Sova." } as never;
    const d = domOf(() => keyRow.KeyRecorderRow({ field: off }));
    const b = d.one("button");
    assert.equal(d.disabled(b), true);
    const why = d.byId("setting-public-links.gateway#session.new-why")!;
    assert.equal(d.text(why), "Your keyboard sets are from a newer Sova.");
    assert.deepEqual(d.describedBy(b), ["setting-public-links.gateway#session.new-why", "setting-public-links.gateway#session.new-hint"]);
    assert.ok(d.descText(b).includes("Your keyboard sets are from a newer Sova."));
    // Pinned by another source: its why line carries the #pinned mark.
    const pinned = { ...part, inForce: () => ({ value: "Alt+P", why: "overridden", from: "Set by a profile." }), disabled: () => "Set by a profile." } as never;
    const pinnedOut = domOf(() => keyRow.KeyRecorderRow({ field: pinned }));
    assert.equal(pinnedOut.byMark("public-links.gateway#session.new#pinned").length, 1);
  });

  test("unread: the row is busy, the button is off and names the page's one Not read yet line; hidden when not shown", async () => {
    const { part } = await form(null, false);
    assert.equal(part.disabled(), "Not read yet.");
    const d = domOf(() => keyRow.KeyRecorderRow({ field: part }));
    assert.equal(d.aria(d.mark("public-links.gateway#session.new"), "busy"), "true");
    const b = d.one("button");
    assert.equal(d.disabled(b), true);
    assert.deepEqual(d.describedBy(b), ["settings-public-links-not-read", "setting-public-links.gateway#session.new-hint"]);
    assert.equal(d.byId("setting-public-links.gateway#session.new-why"), undefined);
    assert.ok(!d.text(d.mark("public-links.gateway#session.new")).includes("Not read yet"));
    const hidden = { ...part, shown: () => false } as never;
    assert.equal(html(() => keyRow.KeyRecorderRow({ field: hidden })), "");
  });
});

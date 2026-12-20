// The Settings kit's list row (src/components/form/list-row.tsx) and reorder controls (src/components/form/reorder.tsx),
// rendered with Solid's SSR build and read through the shared SSR DOM-query helper: marks, labels, aria wiring, roles,
// text and control state instead of markup strings.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EXCLUSIONS_RULE } from "../../shared/decision-limits";
import type { FormSpec, PartSpec, ReorderCopy } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm, same } from "./settings-kit/form";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { domOf, renderSsrHtml as html } from "./settings-rows-dom.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const listRow = await importSsr(new URL("../components/form/list-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const rr = await importSsr(new URL("../components/form/reorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

describe("list row", () => {
  test("default: one editable line per item over the binding, Remove each, Add Item, hint as #applies", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "/srv/x"] });
    const d = domOf(() => listRow.ListRow({ field, copy: { hint: "Sessions in these folders are never checked.", placeholder: "~/work/client" } }));
    assert.equal(d.mark("decisions.exclusions").tag, "div");
    assert.equal(d.text(d.byId("setting-decisions.exclusions-label")!), "Folders");
    const inputs = d.byTag("input");
    assert.deepEqual(inputs.map((i) => d.attr(i, "value")), ["~/work", "/srv/x"]);
    assert.deepEqual(inputs.map((i) => d.aria(i, "label")), ["Folders 1", "Folders 2"]);
    assert.equal(d.attr(inputs[0]!, "placeholder"), "~/work/client");
    const buttons = d.byTag("button");
    const removes = buttons.filter((b) => d.text(b) === "Remove");
    assert.equal(removes.length, 2);
    assert.deepEqual(removes.map((b) => d.aria(b, "label")), ["Remove Folders 1", "Remove Folders 2"]);
    const add = buttons.find((b) => d.text(b) === "Add Item")!;
    assert.equal(d.attr(add, "type"), "button");
    assert.ok(d.text(d.mark("decisions.exclusions#applies")).includes("Sessions in these folders are never checked."));
    assert.equal(d.byId("setting-decisions.exclusions-changed"), undefined);
    assert.equal(d.byMark("decisions.exclusions#problems").length, 0);
    assert.ok(d.controls().every((c) => !d.disabled(c)), "nothing is disabled");
  });

  test("empty list: no item lines, Add Item still offers the first", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: [] });
    const d = domOf(() => listRow.ListRow({ field }));
    assert.equal(d.byTag("input").length, 0);
    assert.ok(d.byTag("button").some((b) => d.text(b) === "Add Item"));
  });

  test("changed: the row says Changed and draws the binding's items as they are", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: [], picked: ["~/work", "/opt", ""] });
    assert.equal(field.dirty(), true);
    const d = domOf(() => listRow.ListRow({ field }));
    const changed = d.byId("setting-decisions.exclusions-changed")!;
    assert.equal(d.text(changed), "Changed");
    assert.ok(d.text(d.mark("decisions.exclusions")).includes("Changed"));
    assert.equal(d.byTag("input").length, 3);
  });

  test("problem: the field's one sentence from the real Folders rule, wired to every line, items kept", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "relative"] });
    const problem = EXCLUSIONS_RULE.issue("~/work\nrelative");
    assert.equal(field.problem(), problem);
    assert.equal(problem, '"relative" isn\'t a full path. Start it with / or ~/.');
    assert.deepEqual(field.value(), ["~/work", "relative"], "the draft items stay while the list fails its rule");
    const d = domOf(() => listRow.ListRow({ field }));
    const problems = d.byMark("decisions.exclusions#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.text(problems[0]!), '"relative" isn\'t a full path. Start it with / or ~/.');
    const inputs = d.byTag("input");
    assert.ok(inputs.every((i) => d.aria(i, "invalid") === "true"));
    for (const i of inputs) {
      assert.deepEqual(d.describedBy(i), ["setting-decisions.exclusions-error", "setting-decisions.exclusions-changed", "setting-decisions.exclusions-hint"]);
      assert.ok(d.descText(i).includes('"relative" isn\'t a full path. Start it with / or ~/.'));
      assert.ok(d.descText(i).includes("Changed"));
    }
    assert.equal(d.attr(inputs[0]!, "value"), "~/work");
  });

  test("disabled with why: every line, Remove and Add wait, and the reason is written", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work"] }, { disabled: () => "Saving…" });
    const d = domOf(() => listRow.ListRow({ field }));
    const inputs = d.byTag("input");
    const buttons = d.byTag("button");
    assert.equal(inputs.length, 1);
    assert.equal(buttons.length, 2, "Remove and Add Item");
    for (const c of [...inputs, ...buttons]) assert.equal(d.disabled(c), true);
    assert.equal(d.text(d.byId("setting-decisions.exclusions-why")!), "Saving…");
  });

  test("hidden by visibleWhen: the row draws nothing", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work"] }, { shown: () => false });
    const out = html(() => listRow.ListRow({ field }));
    assert.equal(out, "");
  });

  test("draws no copy of its own: its lines follow the binding on every render", async () => {
    const one = await bindForTest("decisions.exclusions", { stored: ["/a"] });
    const two = await bindForTest("decisions.exclusions", { stored: ["/a", "/b"] });
    assert.equal(domOf(() => listRow.ListRow({ field: one })).byTag("input").length, 1);
    assert.equal(domOf(() => listRow.ListRow({ field: two })).byTag("input").length, 2);
  });

  test("item 95: a list row draws copy.title as the title attribute of its marked element", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["/a"] });
    const d = domOf(() => listRow.ListRow({ field, copy: { title: "Sessions in these folders are never checked." } }));
    assert.equal(d.attr(d.mark("decisions.exclusions"), "title"), "Sessions in these folders are never checked.");
    assert.equal(d.attr(domOf(() => listRow.ListRow({ field })).mark("decisions.exclusions"), "title"), undefined);
  });
});

describe("list row: lines mode (item 17, decisions.exclusions)", () => {
  test("splitLines trims each line and drops blanks, as the Folders rule reads them", () => {
    assert.deepEqual(listRow.splitLines("  ~/work \n\n/srv/x\r\n"), ["~/work", "/srv/x"]);
    assert.deepEqual(listRow.splitLines("\n  \n"), []);
    assert.deepEqual(listRow.splitLines("relative/path"), ["relative/path"]);
  });

  test("draws one textarea (rows from copy, mono, placeholder, label, one item per line) instead of lines and Add/Remove", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "/srv/x"] });
    const d = domOf(() =>
      listRow.ListRow({
        field,
        copy: {
          lines: { rows: 3 },
          placeholder: "~/work/client",
          hint: "One per line. Sessions in these folders, and their subfolders, are never checked.",
        },
      }),
    );
    assert.equal(d.mark("decisions.exclusions").tag, "div");
    const ta = d.one("textarea");
    assert.equal(d.attr(ta, "rows"), "3");
    assert.equal(d.attr(ta, "placeholder"), "~/work/client");
    assert.equal(d.aria(ta, "label"), "Folders");
    assert.equal(d.attr(ta, "spellcheck"), "false");
    assert.equal(d.attr(ta, "value"), "~/work\n/srv/x");
    assert.equal(d.byTag("input").length, 0, "no line boxes beside the textarea");
    assert.equal(d.byTag("button").length, 0, "no add row or remove buttons");
    assert.ok(d.text(d.mark("decisions.exclusions#applies")).includes("One per line. Sessions in these folders, and their subfolders, are never checked."));
    assert.equal(d.byId("setting-decisions.exclusions-changed"), undefined);
    assert.equal(d.byMark("decisions.exclusions#problems").length, 0);
    assert.ok(d.controls().every((c) => !d.disabled(c)));
  });

  test("problem: the rule's own sentence (a relative path; 101 folders) is wired to the textarea (line 94)", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "relative"] });
    const d = domOf(() => listRow.ListRow({ field, copy: { lines: { rows: 3 } } }));
    const ta = d.one("textarea");
    assert.equal(d.aria(ta, "invalid"), "true");
    assert.equal(d.text(d.mark("decisions.exclusions#problems")), '"relative" isn\'t a full path. Start it with / or ~/.');
    assert.ok(d.describedBy(ta).includes("setting-decisions.exclusions-error"));
    assert.ok(d.descText(ta).includes('"relative" isn\'t a full path. Start it with / or ~/.'));
    const many = Array.from({ length: 101 }, (_, i) => `/srv/p${i}`);
    const tooMany = await bindForTest("decisions.exclusions", { stored: many });
    const manyOut = html(() => listRow.ListRow({ field: tooMany, copy: { lines: { rows: 3 } } }));
    assert.ok(manyOut.includes("That's 101 folders. Use at most 100."));
    // A picked list goes through the same rule's sentence.
    const picked = await bindForTest("decisions.exclusions", { stored: [] });
    picked.pick(listRow.splitLines("  ~/work \n\nrelative \n"));
    assert.deepEqual(picked.value(), ["~/work", "relative"]);
    assert.equal(picked.problem(), EXCLUSIONS_RULE.issue("~/work\nrelative"));
  });

  test("disabled with why: the textarea waits and the reason is written; changed says Changed", async () => {
    const off = await bindForTest("decisions.exclusions", { stored: ["~/work"] }, { disabled: () => "Saving…" });
    const d = domOf(() => listRow.ListRow({ field: off, copy: { lines: { rows: 3 } } }));
    assert.equal(d.disabled(d.one("textarea")), true);
    assert.equal(d.text(d.byId("setting-decisions.exclusions-why")!), "Saving…");
    const changed = await bindForTest("decisions.exclusions", { stored: [], picked: ["/a", "/b"] });
    const changedOut = html(() => listRow.ListRow({ field: changed, copy: { lines: { rows: 3 } } }));
    assert.ok(changedOut.includes("Changed"));
  });
});

test("item 119: while the row's own form saves, every input and button is aria-disabled without native disabled; on again once it lands", async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  const spec: FormSpec<"decisions.exclusions"> = {
    screen: "decisions",
    label: "Test",
    save: "staged",
    settings: ["decisions.exclusions"],
    read: async () => ({ values: { "decisions.exclusions": [] } }),
    write: async () => {
      await wait;
      return { ok: true, read: { values: { "decisions.exclusions": ["~/a"] } } };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells);
  await form.load();
  const field = form.field("decisions.exclusions");
  field.pick([""]);
  const save = form.save();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(form.saving(), true, "the form's own write is in flight");
  const d = domOf(() => listRow.ListRow({ field }));
  const tags = d.controls();
  assert.equal(tags.length, 3, "one line box, Remove and Add Item");
  for (const c of tags) {
    assert.equal(d.ariaDisabled(c), true, `aria-disabled while its own form saves: <${c.tag}>`);
    assert.equal(d.disabled(c), false, `no native disabled (focus stays): <${c.tag}>`);
  }
  release();
  await save;
  const after = domOf(() => listRow.ListRow({ field }));
  assert.ok(after.controls().every((c) => !c.attrs["aria-disabled"] && !after.disabled(c)), "on again once the save landed");
});

test("item 133: while the list row's own form saves, its line inputs and textarea are readOnly and aria-disabled (no native disabled)", async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  const make = async (stored: string[]) => {
    const spec: FormSpec<"decisions.exclusions"> = {
      screen: "decisions",
      label: "Test",
      save: "staged",
      settings: ["decisions.exclusions"],
      read: async () => ({ values: { "decisions.exclusions": stored } }),
      write: async () => {
        await wait;
        return { ok: true, read: { values: { "decisions.exclusions": ["~/a", "~/b"] } } };
      },
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells);
    await form.load();
    const field = form.field("decisions.exclusions");
    field.pick([...stored, "~/b"]);
    const save = form.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(form.saving(), true);
    return { field, save };
  };
  const lines = await make(["~/a"]);
  const lineOut = domOf(() => listRow.ListRow({ field: lines.field }));
  for (const c of lineOut.controls()) {
    if (c.tag === "input") assert.equal(lineOut.readOnly(c), true, "line input readOnly while held");
    assert.equal(lineOut.ariaDisabled(c), true, "aria-disabled while held");
    assert.equal(lineOut.disabled(c), false, "no native disabled");
  }
  const areaOut = domOf(() => listRow.ListRow({ field: lines.field, copy: { lines: { rows: 4 } } }));
  const area = areaOut.one("textarea");
  assert.equal(areaOut.readOnly(area), true, "textarea readOnly while held");
  assert.equal(areaOut.ariaDisabled(area), true);
  assert.equal(areaOut.disabled(area), false, "no native disabled on the textarea");
  release();
  await lines.save;
  const after = domOf(() => listRow.ListRow({ field: lines.field }));
  assert.ok(after.controls().every((c) => !after.readOnly(c) && !after.ariaDisabled(c)), "editable again once settled");
});

const COPY: ReorderCopy = { up: "Up", down: "Down", upName: "Move {item} up", downName: "Move {item} down" };

type Gateway = { publicUrl?: string; port?: number; order?: string[] } | null;
const GW = "public-links.gateway" as const;
/** A list part of the staged gateway composite: its `order` array, read and written through the composite's value. */
const ORDER_PART: PartSpec<Gateway, string[]> = {
  key: "order",
  label: "Order",
  kind: "list",
  read: (whole) => whole?.order ?? [],
  toValue: (whole, order) => ({ ...(whole ?? {}), order }),
};

/** A staged form over Public links' gateway with its list part binding, over plain cells and an in-memory server. */
async function gatewayForm(initial: Gateway, mode: "ok" | "hang" = "ok") {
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
      state.writes.push(next);
      state.doc = (next as Record<typeof GW, Gateway>)[GW];
      return { ok: true, read: { values: { [GW]: state.doc } as never } };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells, { outside: () => "self" });
  await form.load();
  return { form, state, part: form.part(GW, ORDER_PART) };
}

const settle = async (form: { saving(): boolean }) => {
  for (let i = 0; i < 100 && form.saving(); i++) await new Promise((r) => setTimeout(r, 1));
};

describe("reorder controls (item 123)", () => {
  test("moveItem moves one place and answers null at either end; reorderBy picks the moved order through the binding", async () => {
    assert.equal(rr.moveItem(["a", "b", "c"], 0, -1), null, "nothing above the first");
    assert.deepEqual(rr.moveItem(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
    assert.deepEqual(rr.moveItem(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
    assert.equal(rr.moveItem(["a", "b", "c"], 2, 1), null, "nothing below the last");
    assert.equal(rr.moveItem([], 0, 1), null);
    assert.equal(rr.moveItem(["a"], 0, 1), null);
    assert.equal(rr.moveItem(["a", "b"], 5, 1), null, "an index off the list moves nothing");
    assert.equal(rr.reorderName("Move {item} up", "Login 1"), "Move Login 1 up");
    assert.equal(rr.reorderName("Move Login 1 up", "Login 1"), "Move Login 1 up", "a template with no {item} is used as it is");

    // A staged form: the press stages the new order; the footer's save writes it through the same form.
    const staged = await bindForTest("decisions.exclusions", { stored: ["~/a", "/b", "/c"] });
    assert.deepEqual(rr.reorderBy(staged, 1, -1), ["/b", "~/a", "/c"]);
    assert.deepEqual(staged.value(), ["/b", "~/a", "/c"], "the moved order is the field's draft");
    assert.equal(staged.dirty(), true);
    assert.deepEqual(ownerHolds(staged), ["~/a", "/b", "/c"], "nothing written before the footer's save");
    assert.deepEqual(await staged.form.save(), { status: "saved", notes: [] });
    assert.deepEqual(ownerHolds(staged), ["/b", "~/a", "/c"], "the save wrote the new order");

    // An immediate form: the press saves the new order at once through the form.
    const immediate = await bindForTest("accounts.pool-order", { stored: ["dev-a", "dev-b", "dev-c"] });
    assert.deepEqual(rr.reorderBy(immediate, 1, 1), ["dev-a", "dev-c", "dev-b"]);
    await settle(immediate.form);
    assert.deepEqual(ownerHolds(immediate), ["dev-a", "dev-c", "dev-b"], "the immediate form saved the new order");
    assert.equal(immediate.dirty(), false);
  });

  test("string render: the marks, the plain-data visible labels and accessible names, and a press through the field", async () => {
    const { part, state } = await gatewayForm({ publicUrl: "https://share.example.com", order: ["a", "b", "c"] });
    const d = domOf(() => rr.ReorderButtons({ field: part, index: 1, item: "Login 2 of a@example.com", count: 3, copy: COPY, part: "move" }));
    const root = d.mark("public-links.gateway#move");
    assert.equal(root.tag, "span");
    assert.deepEqual(["data-reorder", "data-reorder-index", "data-reorder-count"].map((a) => d.attr(root, a)), ["public-links.gateway", "1", "3"]);
    assert.equal(d.byTag("button").length, 2, "Up and Down");
    const up = d.byAttr("data-reorder-by", "up", "button")[0]!;
    const down = d.byAttr("data-reorder-by", "down", "button")[0]!;
    assert.deepEqual([d.attr(up, "type"), d.text(up), d.name(up)], ["button", "Up", "Move Login 2 of a@example.com up"]);
    assert.deepEqual([d.attr(down, "type"), d.text(down), d.name(down)], ["button", "Down", "Move Login 2 of a@example.com down"]);
    assert.ok(d.byTag("button").every((b) => !d.disabled(b) && !d.ariaDisabled(b)));
    assert.ok(d.byTag("button").every((b) => d.describedBy(b).every((id) => !id.endsWith("-why"))), "no why line is drawn");
    // The words are plain data: other words render as given, never a kit literal.
    const other: ReorderCopy = { up: "Earlier", down: "Later", upName: "Shift {item} earlier", downName: "Shift {item} later" };
    const custom = domOf(() => rr.ReorderButtons({ field: part, index: 0, item: "Device", count: 2, copy: other, part: "move" }));
    const cUp = custom.byAttr("data-reorder-by", "up", "button")[0]!;
    const cDown = custom.byAttr("data-reorder-by", "down", "button")[0]!;
    assert.deepEqual([cUp.attrs["aria-label"], custom.text(cUp)], ["Shift Device earlier", "Earlier"]);
    assert.deepEqual([cDown.attrs["aria-label"], custom.text(cDown)], ["Shift Device later", "Later"]);
    // A press moves the item through the field, staged in the form's draft.
    assert.deepEqual(rr.reorderBy(part, 1, 1), ["a", "c", "b"]);
    assert.deepEqual(part.value(), ["a", "c", "b"]);
    assert.deepEqual(state.writes, [], "a staged form writes nothing until its save");
    assert.deepEqual(await (part.form as never as { save(): Promise<unknown> }).save(), { status: "saved", notes: [] });
    assert.ok(same(state.doc?.order, ["a", "c", "b"]), "the save wrote the moved order into the composite's value");
  });

  test("first item's Up and last item's Down are off, as today's Accounts login order; fewer than two items draws nothing", async () => {
    const { part } = await gatewayForm({ order: ["a", "b", "c"] });
    const first = domOf(() => rr.ReorderButtons({ field: part, index: 0, item: "A", count: 3, copy: COPY, part: "move" }));
    const firstUp = first.byAttr("data-reorder-by", "up", "button")[0]!;
    const firstDown = first.byAttr("data-reorder-by", "down", "button")[0]!;
    assert.equal(first.disabled(firstUp), true, "the first item's Up is off");
    assert.equal(first.ariaDisabled(firstUp), false, "a declared edge keeps native disabled");
    assert.equal(first.disabled(firstDown), false, "the first item's Down is on");
    const last = domOf(() => rr.ReorderButtons({ field: part, index: 2, item: "C", count: 3, copy: COPY, part: "move" }));
    const lastUp = last.byAttr("data-reorder-by", "up", "button")[0]!;
    const lastDown = last.byAttr("data-reorder-by", "down", "button")[0]!;
    assert.equal(last.disabled(lastUp), false, "the last item's Up is on");
    assert.equal(last.disabled(lastDown), true, "the last item's Down is off");
    // Fewer than two items: nothing drawn.
    assert.equal(html(() => rr.ReorderButtons({ field: part, index: 0, item: "A", count: 1, copy: COPY, part: "move" })), "");
    assert.equal(html(() => rr.ReorderButtons({ field: part, index: 0, item: "A", count: 0, copy: COPY, part: "move" })), "");
  });

  test("off states: a declared reason is native disabled with a visually hidden why; reading names the page's line; its own write is aria-disabled and ignored (item 119)", async () => {
    const { part, form } = await gatewayForm({ order: ["a", "b", "c"] });
    // The screen's own reason (busy): native disabled, the why written for screen readers only.
    const busy = domOf(() => rr.ReorderButtons({ field: part, index: 1, item: "B", count: 3, copy: COPY, part: "move", disabled: "One action is running." }));
    assert.equal(busy.byTag("button").filter((b) => busy.disabled(b)).length, 2);
    const whyId = "reorder-public-links-gateway-1-B-why";
    const why = busy.byId(whyId)!;
    assert.equal(busy.text(why), "One action is running.");
    assert.equal(busy.classes(why).includes("visually-hidden"), true, "the reason is for screen readers only");
    assert.ok(busy.byTag("button").every((b) => busy.describedBy(b).includes(whyId) && busy.descText(b).includes("One action is running.")));
    assert.equal(busy.text(busy.root).split("One action is running.").length - 1, 1, "the reason is drawn once, for screen readers only");
    assert.equal(rr.reorderOff(part, "One action is running.", false).ignore, true, "a press is ignored");
    // Reading: natively disabled, naming the page's one "Not read yet." line, drawing no why of its own.
    const reading = await bindForTest("decisions.exclusions", { stored: [], loaded: false });
    const readOut = domOf(() => rr.ReorderButtons({ field: reading, index: 1, item: "B", count: 3, copy: COPY }));
    assert.equal(readOut.byTag("button").filter((b) => readOut.disabled(b)).length, 2);
    for (const b of readOut.byTag("button")) assert.deepEqual(readOut.describedBy(b), ["settings-decisions-not-read"]);
    assert.ok(readOut.byTag("button").every((b) => readOut.describedBy(b).every((id) => !id.endsWith("-why"))), "draws no why line of its own");
    // Its own write: aria-disabled (no native disabled), busy, and a press is ignored, so focus stays.
    rr.reorderBy(part, 1, -1);
    const save = (form as never as { save(): Promise<unknown> }).save();
    const writing = domOf(() => rr.ReorderButtons({ field: part, index: 1, item: "B", count: 3, copy: COPY, part: "move" }));
    for (const b of writing.byTag("button")) {
      assert.equal(writing.ariaDisabled(b), true);
      assert.equal(writing.aria(b, "busy"), "true");
      assert.equal(writing.disabled(b), false, "no native disabled while its own write runs");
    }
    assert.equal(rr.reorderOff(part, null, false).ignore, true, "a press while its own write runs is ignored");
    await save;
    const after = domOf(() => rr.ReorderButtons({ field: part, index: 1, item: "B", count: 3, copy: COPY, part: "move" }));
    assert.ok(after.byTag("button").every((b) => !after.disabled(b) && !after.ariaDisabled(b)));
  });

  test("a list part (PartSpec.kind: list) is picked whole: never typed, never a non-array; its moved order goes into the composite", async () => {
    const { part, state, form } = await gatewayForm({ publicUrl: "https://share.example.com", order: ["a", "b"] });
    assert.throws(() => part.input("x"), /the part Order is a list: it is picked, not typed/);
    assert.throws(() => part.pick("nope" as never), /public-links\.gateway#order is a list: pick a list/);
    assert.deepEqual(part.value(), ["a", "b"]);
    assert.deepEqual(rr.reorderBy(part, 0, 1), ["b", "a"]);
    assert.deepEqual(part.value(), ["b", "a"], "the list part reads its moved order from the composite's draft");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.doc, { publicUrl: "https://share.example.com", order: ["b", "a"] });
  });

  test("a list part of an immediate composite saves its moved order at once", async () => {
    type Order = { order: string[] };
    const ID = "accounts.claude-order" as const;
    const state = { doc: { order: ["a", "b", "c"] } as Order, writes: [] as unknown[] };
    const spec: FormSpec<typeof ID> = {
      screen: "accounts",
      label: "Accounts",
      save: "immediate",
      settings: [ID],
      read: async () => ({ values: { [ID]: state.doc } as never }),
      async write(_t, next) {
        state.writes.push(next);
        state.doc = (next as Record<typeof ID, Order>)[ID];
        return { ok: true, read: { values: { [ID]: state.doc } as never } };
      },
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells);
    await form.load();
    const part = form.part(ID, {
      key: "order",
      label: "Login order",
      kind: "list",
      read: (whole) => (whole as Order | undefined)?.order ?? [],
      toValue: (_whole, order) => ({ order: order as string[] }),
    });
    assert.deepEqual(rr.reorderBy(part, 2, -1), ["a", "c", "b"]);
    await settle(form);
    assert.equal(state.writes.length, 1, "an immediate form wrote the moved order once, with no separate save press");
    assert.deepEqual(state.doc.order, ["a", "c", "b"]);
    assert.deepEqual(part.value(), ["a", "c", "b"]);
  });
});

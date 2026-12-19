// Run: pnpm test -- src/lib/settings-rows-reorder.test.ts
// The Settings kit's reorder controls (src/components/form/reorder.tsx, item 123): Up and Down on one item of a
// list, saving the new order through the list's field binding (a list setting's field or a list part of a composite,
// PartSpec.kind: "list") — staged forms stage it, immediate forms save it at once. String renders over real bindings:
// the marks, the plain-data labels and accessible names, the first item's Up and the last item's Down off (as today's
// Accounts login order, src/components/AccountsSettings.tsx:108-122, :243-256), fewer than two items drawing nothing,
// and the off states (a declared reason native disabled with a visually hidden why, reading naming the page's line,
// its own write aria-disabled and ignored, item 119).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { FormSpec, PartSpec, ReorderCopy } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm, same } from "./settings-kit/form";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rr = await importSsr(new URL("../components/form/reorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const count = (out: string, piece: RegExp | string) => (typeof piece === "string" ? out.split(piece).length - 1 : (out.match(piece)?.length ?? 0));
const hasDisabled = (tag: string) => /\sdisabled(?:=""|\s|>)/.test(tag);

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
    const out = html(() => rr.ReorderButtons({ field: part, index: 1, item: "Login 2 of a@example.com", count: 3, copy: COPY, part: "move" }));
    assert.match(out, /^<span class="cluster reorder" data-reorder="public-links\.gateway" data-reorder-index="1" data-reorder-count="3" data-item="public-links\.gateway#move">/);
    assert.equal(count(out, /<button /g), 2, "Up and Down");
    assert.match(out, /<button type="button" class="button button-sm button-ghost" data-reorder-by="up" aria-label="Move Login 2 of a@example\.com up"[^>]*>Up<\/button>/);
    assert.match(out, /<button type="button" class="button button-sm button-ghost" data-reorder-by="down" aria-label="Move Login 2 of a@example\.com down"[^>]*>Down<\/button>/);
    assert.doesNotMatch(out, /\sdisabled|aria-disabled|row-why/);
    // The words are plain data: other words render as given, never a kit literal.
    const other: ReorderCopy = { up: "Earlier", down: "Later", upName: "Shift {item} earlier", downName: "Shift {item} later" };
    const custom = html(() => rr.ReorderButtons({ field: part, index: 0, item: "Device", count: 2, copy: other, part: "move" }));
    assert.match(custom, /aria-label="Shift Device earlier"[^>]*>Earlier<\/button>/);
    assert.match(custom, /aria-label="Shift Device later"[^>]*>Later<\/button>/);
    // A press moves the item through the field, staged in the form's draft.
    assert.deepEqual(rr.reorderBy(part, 1, 1), ["a", "c", "b"]);
    assert.deepEqual((part.value() as string[]), ["a", "c", "b"]);
    assert.deepEqual(state.writes, [], "a staged form writes nothing until its save");
    assert.deepEqual(await (part.form as never as { save(): Promise<unknown> }).save(), { status: "saved", notes: [] });
    assert.ok(same(state.doc?.order, ["a", "c", "b"]), "the save wrote the moved order into the composite's value");
  });

  test("first item's Up and last item's Down are off, as today's Accounts login order; fewer than two items draws nothing", async () => {
    const { part } = await gatewayForm({ order: ["a", "b", "c"] });
    const first = html(() => rr.ReorderButtons({ field: part, index: 0, item: "A", count: 3, copy: COPY, part: "move" }));
    const firstUp = /<button[^>]*data-reorder-by="up"[^>]*>/.exec(first)![0];
    const firstDown = /<button[^>]*data-reorder-by="down"[^>]*>/.exec(first)![0];
    assert.ok(hasDisabled(firstUp), "the first item's Up is off");
    assert.doesNotMatch(firstUp, /aria-disabled/, "a declared edge keeps native disabled");
    assert.ok(!hasDisabled(firstDown), "the first item's Down is on");
    const last = html(() => rr.ReorderButtons({ field: part, index: 2, item: "C", count: 3, copy: COPY, part: "move" }));
    const lastUp = /<button[^>]*data-reorder-by="up"[^>]*>/.exec(last)![0];
    const lastDown = /<button[^>]*data-reorder-by="down"[^>]*>/.exec(last)![0];
    assert.ok(!hasDisabled(lastUp), "the last item's Up is on");
    assert.ok(hasDisabled(lastDown), "the last item's Down is off");
    // Fewer than two items: nothing drawn (today's `Show when={count > 1}`).
    assert.equal(html(() => rr.ReorderButtons({ field: part, index: 0, item: "A", count: 1, copy: COPY, part: "move" })), "");
    assert.equal(html(() => rr.ReorderButtons({ field: part, index: 0, item: "A", count: 0, copy: COPY, part: "move" })), "");
  });

  test("off states: a declared reason is native disabled with a visually hidden why; reading names the page's line; its own write is aria-disabled and ignored (item 119)", async () => {
    const { part, form } = await gatewayForm({ order: ["a", "b", "c"] });
    // The screen's own reason (busy): native disabled, the why written for screen readers only.
    const busy = html(() => rr.ReorderButtons({ field: part, index: 1, item: "B", count: 3, copy: COPY, part: "move", disabled: "One action is running." }));
    assert.equal(count(busy, /<button[^>]*\sdisabled/g), 2);
    assert.match(busy, /aria-describedby="reorder-public-links-gateway-1-B-why"/);
    assert.match(busy, /<span class="visually-hidden row-why" id="reorder-public-links-gateway-1-B-why">One action is running\.<\/span>/);
    assert.doesNotMatch(busy, /class="field-hint row-why"/);
    assert.equal(rr.reorderOff(part, "One action is running.", false).ignore, true, "a press is ignored");
    // Reading: natively disabled, naming the page's one "Not read yet." line, drawing no why of its own.
    const reading = await bindForTest("decisions.exclusions", { stored: [], loaded: false });
    const readOut = html(() => rr.ReorderButtons({ field: reading, index: 1, item: "B", count: 3, copy: COPY }));
    assert.equal(count(readOut, /<button[^>]*\sdisabled/g), 2);
    assert.match(readOut, /aria-describedby="settings-decisions-not-read"/);
    assert.doesNotMatch(readOut, /row-why/);
    // Its own write: aria-disabled (no native disabled), busy, and a press is ignored, so focus stays.
    rr.reorderBy(part, 1, -1);
    const save = (form as never as { save(): Promise<unknown> }).save();
    const writing = html(() => rr.ReorderButtons({ field: part, index: 1, item: "B", count: 3, copy: COPY, part: "move" }));
    assert.equal(count(writing, /aria-disabled="true"/g), 2);
    assert.equal(count(writing, /aria-busy="true"/g), 2);
    assert.doesNotMatch(writing, /\sdisabled(?:=""|\s|>)/, "no native disabled while its own write runs");
    assert.equal(rr.reorderOff(part, null, false).ignore, true, "a press while its own write runs is ignored");
    await save;
    assert.doesNotMatch(html(() => rr.ReorderButtons({ field: part, index: 1, item: "B", count: 3, copy: COPY, part: "move" })), /disabled/);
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

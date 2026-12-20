// Item 66: a number row carrying `copy.repairOnBlur` is drawn by the screen's number drawer (`rowDrawers.number`,
// NUMBER_ROW_DRAWER from src/components/form/number-row.tsx); without it PageView throws naming the prop and the
// setting. A named state that leaves the box with invalid text draws the repaired value, its `<id>#repair` mark and
// announces the screen's sentence (General's GEN-004); a state whose row has no repairOnBlur keeps the raw text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FormRead, FormSpec, Page, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { drawNamedStates, loadR1Screen, quotesOf, saysQuote, textsOfMark } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];

const fixture = new URL("./settings-kit/number-repair-fixture.test.helper.tsx", import.meta.url);
const num = await loadR1Screen("general", { component: fixture, words: "REPAIR_WORDS", rowDrawers: "REPAIR_DRAWERS", states: "REPAIR_STATES" });
const ANNOUNCE = "Recent shows {n} sessions.";

/** A form spec over one or more general number settings: a read of `values`, a write that answers what it got. */
function specFor(label: string, save: "immediate" | "staged", settings: readonly string[], values: Record<string, unknown>): FormSpec<any> {
  const t: Transport = async () => Response.json({});
  const spec: FormSpec<any> = {
    screen: "general",
    label,
    save,
    settings: settings as never,
    read: async (): Promise<FormRead<any>> => ({ values: { ...values } as never }),
    write: async (_t: Transport, next: Values<any>): Promise<WriteAnswer<any>> => ({ ok: true, read: { values: next } }),
  };
  void t;
  return spec;
}

test("item 66: PageView routes a number row with copy.repairOnBlur to rowDrawers.number; a missing drawer throws naming the prop and the setting", async () => {
  const spec = specFor("Sidebar and transcript", "immediate", ["general.recent-count"], { "general.recent-count": 5 });
  const form = createForm(spec, (async () => Response.json({})) as never, plainCells);
  await form.load();
  const page = {
    screen: "general",
    sections: [{ id: "sidebar-transcript", title: "Sidebar and transcript", items: [{ row: "general.recent-count", copy: { repairOnBlur: { announce: ANNOUNCE } } }] }],
  } as unknown as Page<"general">;
  assert.throws(
    () => html(() => num.PageView({ page, forms: [form], words: num.words })),
    /PageView needs rowDrawers\.number for general\.recent-count/,
    "no silent plain number row for a row asking repair on blur: the missing drawer names the prop and the setting",
  );
  const out = html(() => num.PageView({ page, forms: [form], words: num.words, rowDrawers: num.rowDrawers }));
  assert.match(out, /<div data-item="general\.recent-count#repair"><div class="row-number" data-item="general\.recent-count"/, "the row is drawn by NUMBER_ROW_DRAWER inside its repair mark");
  assert.match(out, /<input[^>]*id="setting-general\.recent-count"[^>]*value="5"/);
});

test("item 66: a named state that leaves the box with invalid text draws the repaired value and its mark, and announces GEN-004's sentence; a row without repairOnBlur keeps the raw text", async () => {
  const specs: FormSpec<any>[] = [
    specFor("Sidebar and transcript", "immediate", ["general.recent-count"], { "general.recent-count": 5 }),
    specFor("Worker", "staged", ["general.worker-priority"], { "general.worker-priority": 10 }),
  ];
  const page = {
    screen: "general",
    sections: [
      {
        id: "sidebar-transcript",
        title: "Sidebar and transcript",
        items: [
          { row: "general.recent-count", copy: { repairOnBlur: { announce: ANNOUNCE } } },
          { row: "general.worker-priority", copy: {} },
        ],
      },
    ],
  } as unknown as Page<"general">;
  const { announcement, unannounce } = await import("./ui-state");
  const states = num.states!;
  const draw = async (name: "repaired" | "raw") => {
    const forms = specs.map((spec) => createForm(spec, (async () => Response.json({})) as never, plainCells));
    for (const f of forms) await f.load();
    clearSpoken();
    await new Promise((r) => setTimeout(r, 0));
    await states[name]!.enter({ forms });
    await new Promise((r) => setTimeout(r, 0));
    const spoken = announcement();
    clearSpoken();
    const out = html(() => num.PageView({ page, forms, words: num.words, rowDrawers: num.rowDrawers }));
    return { out, spoken };
  };
  const clearSpoken = () => {
    const held = announcement();
    if (held) unannounce(held);
  };
  // The state left the count box with 999: the row's blur repair made it the nearest count (20) and said so.
  const repaired = await draw("repaired");
  assert.equal(attr(repaired.out, "input", "value"), "20", "the repaired count is drawn, not the invalid text");
  assert.match(repaired.out, /<div data-item="general\.recent-count#repair">/, "the repair mark is drawn");
  assert.doesNotMatch(repaired.out, /value="999"/, "the invalid text is gone");
  assert.equal(repaired.spoken, "Recent shows 20 sessions.", "the repaired count is announced in the screen's sentence");
  // R1's quote check for GEN-004: its quoted sentence is found inside the repair mark (the announcement counts).
  const parity = JSON.parse(readFileSync(new URL("../../shared/settings/parity/general.json", import.meta.url), "utf8")) as { items: Record<string, { text: string; to: string }> };
  const gen004 = parity.items["GEN-004"]!;
  assert.equal(gen004.to, "general.recent-count#repair");
  const inside = textsOfMark(gen004.to, repaired.out, [], [repaired.spoken]);
  const quotes = quotesOf(gen004.text);
  assert.ok(quotes.length > 0 && quotes.every((q) => saysQuote(q, inside)), `every GEN-004 quote is found inside ${gen004.to}: ${quotes}`);
  // The state left the priority box holding invalid text with no repairOnBlur: the raw text stays, its problem is drawn and nothing is said.
  const raw = await draw("raw");
  assert.equal(attr(raw.out, "input", "value"), "5", "the recent-count row is untouched in the raw state");
  assert.match(raw.out, /id="setting-general\.worker-priority"[^>]*aria-invalid="true"[^>]*value="999"/, "a row without repairOnBlur keeps the raw text");
  assert.match(raw.out, /data-item="general\.worker-priority#problems"[^>]*>Worker priority must be a whole number from 0 to 19\.<\/span>/, "its rule's sentence is drawn");
  assert.doesNotMatch(raw.out, /data-item="general\.worker-priority#repair"/, "no repair mark on a row without repairOnBlur");
  assert.equal(raw.spoken, "", "nothing announced without repairOnBlur");
});

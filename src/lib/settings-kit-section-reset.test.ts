// Item 75b: a Reset to Defaults button in a section's head (`Section.reset`, change 59): drawn by the screen's reset
// drawer in the section's head beside the title, with its parity mark and label; stages the named settings' defaults
// through the same field bindings as a reset item (Save writes them); off while every setting named holds its default
// or a save runs; missing drawer throws naming the prop; a folded section draws it in its head too.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, Page } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { plainCells } from "./settings-kit/cells";
import { loadR1Screen, sectionResetProblems } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { click, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, textOf } from "./test-dom-shim.test.helper";

const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const align = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  words: "ALIGNMENT_WORDS",
  views: "ALIGNMENT_VIEWS",
  rowDrawers: "ALIGNMENT_ROW_DRAWERS",
});
const withFold = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  helper: new URL("./settings-kit/fold-fixture.test.helper.tsx", import.meta.url),
  words: "FIXTURE_R1_WORDS",
  views: "FIXTURE_R1_VIEWS",
  rowDrawers: "FIXTURE_R1_DRAWERS",
});

function server(init: { align?: Record<string, unknown> } = {}) {
  const s = { align: { version: 1, style: "pm", visuals: false, eagerness: "eager", ...init.align }, review: false, puts: [] as string[] };
  const t = async (path: string, req?: { method?: string; body?: string }) => {
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push(`${path} ${JSON.stringify(body)}`);
      if (path === "/api/settings/align") s.align = body;
      else s.review = body.alignment.review;
    }
    return path === "/api/settings/align" ? Response.json({ settings: s.align, file: "mode-align.json" }) : Response.json({ alignment: { review: s.review } });
  };
  return { s, t };
}

async function loaded(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(ALIGNMENT_FORM, t as never, plainCells);
  await form.load();
  return { s, form };
}

/** A page with one section whose head resets the given settings; its body is empty. */
const headPage = (settings: readonly ("alignment.visuals" | "alignment.style" | "alignment.eagerness")[], title = "Defaults"): Page<"alignment"> => ({
  screen: "alignment",
  sections: [
    {
      id: "defaults",
      title,
      reset: { settings, label: "Reset to Defaults", part: "alignment.reset" },
      items: [],
    },
  ],
});

const render = (form: FormBinding<any>, page: Page<"alignment"> = headPage(["alignment.visuals"])) =>
  html(() => align.PageView({ page, forms: [form], words: align.words, views: align.views, rowDrawers: align.rowDrawers }));

const resetButton = (out: string) => /<div class="cluster" data-item="alignment\.reset"><button ([^>]*)>([^<]*)<\/button>/.exec(out) ?? [];

test("item 75b: a section's head reset is drawn in the section head with its mark and label, and only when there is work", async () => {
  const { form } = await loaded({ align: { visuals: true } });
  const out = render(form);
  const head = /<div class="form-head">([\s\S]*?)<div class="form-body/.exec(out)?.[1] ?? "";
  assert.match(head, /<div class="cluster" data-item="alignment\.reset"><button type="button" class="button button-ghost">Reset to Defaults<\/button><\/div>/, "the reset sits in the section head, at its end, under its mark");
  assert.match(head, /<h3 class="form-title"/, "the title stays in the head");
  assert.doesNotMatch(resetButton(out)[1] ?? "", /disabled/, "a setting is away from its default: the head reset has work");
  assert.deepEqual(sectionResetProblems("alignment", headPage(["alignment.visuals"]), out), []);
  // At defaults the button is off; a staged edit away from the default turns it on; an unnamed setting's edit leaves it off.
  const { form: atDefaults } = await loaded();
  assert.match(resetButton(render(atDefaults))[1] ?? "", /disabled/, "all at their defaults: off");
  atDefaults.field("alignment.style").pick("simplified");
  assert.match(resetButton(render(atDefaults))[1] ?? "", /disabled/, "a setting the reset doesn't name doesn't turn it on");
  atDefaults.field("alignment.visuals").pick(true);
  assert.doesNotMatch(resetButton(render(atDefaults))[1] ?? "", /disabled/, "a staged edit of a named setting: on");
});

test("item 75b: a head reset without the screen's reset drawer throws naming the prop and the mark", async () => {
  const { form } = await loaded({ align: { visuals: true } });
  assert.throws(
    () => html(() => align.PageView({ page: headPage(["alignment.visuals"]), forms: [form], words: align.words, rowDrawers: { ...align.rowDrawers, reset: undefined } })),
    /PageView needs rowDrawers\.reset for alignment\.reset/,
    "no silent blank head reset: the missing drawer names the prop and the mark",
  );
});

test("item 75b: a folded section's head reset is drawn in the fold's head, beside its summary, with its mark and label", async () => {
  const { form } = await loaded({ align: { visuals: true } });
  const page = { screen: "alignment", sections: [{ id: "advanced", title: "Advanced", fold: { summary: "Advanced" }, reset: { settings: ["alignment.visuals"], label: "Reset to Defaults", part: "alignment.reset" }, items: [] }] } as never;
  const out = html(() => withFold.PageView({ page, forms: [form], words: withFold.words, views: withFold.views, rowDrawers: withFold.rowDrawers }));
  assert.match(out, /class="fold-summary sec-fold"/, "the fold's summary button heads it");
  assert.deepEqual(sectionResetProblems("alignment", page as Page<"alignment">, out), [], "the reset mark and label are inside the fold's section head");
  assert.match(out, /aria-expanded="false"/, "the fold stays closed: its head reset is drawn in the head, opened as a reset item would");
});

// DOM: mount PageView with the reset drawer over the alignment form and press the head reset.
function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./settings-kit/head-reset-fixture.test.helper.tsx", import.meta.url).pathname);
  const fixture = import(fixtureUrl);
  const shim = import(compiler.shimUrl);
  const solid = import(new URL("./solid.js", import.meta.resolve("solid-js")).href) as Promise<typeof import("solid-js")>;
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  return Promise.all([fixture, shim, solid]).then(([fx, sh, so]) => ({
    doc,
    root,
    fixture: fx,
    shim: sh,
    solid: so,
    cleanup: () => {
      restore();
      compiler.dispose();
    },
  }));
}

test("item 75b: pressing a head reset stages the named settings' defaults only, through their fields; nothing is written until Save", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    const { s, form } = await loaded({ align: { visuals: true, style: "simplified" } });
    const dispose = shim.render(
      () => solid.createComponent(fixture.HeadReset, { page: headPage(["alignment.visuals", "alignment.style"]), form, words: align.words }),
      root,
    );
    await new Promise((r) => setTimeout(r, 0));
    const button = findAll(root, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === "Reset to Defaults")[0]!;
    assert.ok(button, "the head reset button is drawn");
    assert.equal(button.props?.disabled, false, "a named setting is away from its default");
    click(button);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(form.field("alignment.visuals").value(), false, "Visuals staged its default");
    assert.equal(form.field("alignment.style").value(), "pm", "Writing style staged its default (Project manager)");
    assert.equal(form.field("alignment.eagerness").value(), "eager", "the unnamed Eagerness keeps its value (eager)");
    assert.ok(form.dirty(), "staged: the form is dirty, Save offers the write");
    assert.deepEqual(s.puts, [], "nothing is written by the press itself");
    assert.equal((await form.save()).status, "saved");
    assert.deepEqual(s.puts, ['/api/settings/align {"version":1,"style":"pm","visuals":false}'], "Save writes the staged defaults");
    dispose();
  } finally {
    cleanup();
  }
});

test("a group's own reset is drawn beside its legend, never in the group's name; a folded group with one throws", async () => {
  const { form } = await loaded({ align: { visuals: true } });
  const reset = { settings: ["alignment.visuals"], label: "Reset to Defaults", part: "alignment.reset" } as const;
  const draw = (group: Record<string, unknown>) =>
    html(() =>
      withFold.PageView({
        page: { screen: "alignment", sections: [{ id: "plain", title: "Plans", items: [{ group: "Drawings", reset, items: [{ row: "alignment.visuals" }], ...group }] }] } as unknown as Page<"alignment">,
        forms: [form],
        words: withFold.words,
        views: withFold.views,
        rowDrawers: withFold.rowDrawers,
      }),
    );
  const out = draw({});
  const legend = /<legend class="form-legend">([\s\S]*?)<\/legend>/.exec(out)?.[1] ?? "";
  assert.match(legend, /Drawings/);
  assert.doesNotMatch(legend, /Reset to Defaults/, "the button is no part of the group's name");
  assert.match(out, /<\/legend><span class="form-group-end"><div class="cluster" data-item="alignment\.reset"><button type="button" class="button button-ghost">Reset to Defaults<\/button>/);
  assert.throws(() => draw({ fold: { summary: "Drawings" } }), /a folded group takes no reset/);
});

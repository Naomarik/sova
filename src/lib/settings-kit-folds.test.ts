// Run: pnpm test -- src/lib/settings-kit-folds.test.ts
// Folds in the kit: hide-not-unmount bodies, exclusive groups, section asks, the fold/reset/group/button drawers and
// their errors (item 68 + desk 6), and R1's before-read check over fold summaries — a plain fold's summary is a
// view-only local button and an exclusive fold's summary stays usable while reading (items 171/185).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FieldBinding, FoldView, FormBinding, Page } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { PAGE as ALIGNMENT_PAGE } from "./settings-pages/alignment";
import { plainCells } from "./settings-kit/cells";
import { loadR1Screen, beforeReadProblems, exclusiveFoldProblems, readingLineProblems } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { click, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, textOf } from "./test-dom-shim.test.helper";

// ── item 68: fold, group and reset drawers ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const foldFx = await importSsr(new URL("./settings-kit/fold-fixture.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");

const align = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  words: "ALIGNMENT_WORDS",
  views: "ALIGNMENT_VIEWS",
  rowDrawers: "ALIGNMENT_ROW_DRAWERS",
});

const foldAlign = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  helper: new URL("./settings-kit/fold-fixture.test.helper.tsx", import.meta.url),
  words: "FIXTURE_R1_WORDS",
  views: "FIXTURE_R1_VIEWS",
  rowDrawers: "FIXTURE_R1_DRAWERS",
});

function server() {
  const s = { align: { version: 1, style: "pm", visuals: false }, review: false, puts: [] as string[] };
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

async function loaded() {
  const { s, t } = server();
  const form = createForm(ALIGNMENT_FORM, t as never, plainCells);
  await form.load();
  return { s, form };
}

const foldedPage = (extra: Partial<Page<"alignment">> = {}): Page<"alignment"> => ({
  screen: "alignment",
  sections: [
    {
      id: "choices",
      title: "Plan choices",
      fold: { summary: "Plan choices", status: "status" },
      items: [{ row: "alignment.eagerness" } as never, { group: "Style", items: [{ row: "alignment.style" }] } as never],
    },
    {
      id: "review",
      title: "Adversarial review",
      items: [{ row: "alignment.review" }],
    },
  ],
  ...extra,
});

test("item 68: a fold's summary is words, its status names a view, and its closed body is not drawn until opened", async () => {
  const { form } = await loaded();
  const out = html(() =>
    foldAlign.PageView({ page: foldedPage(), forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }),
  );
  assert.match(out, /<section class="form-section" data-section="choices"/);
  assert.match(out, /class="fold-summary sec-fold" aria-expanded="false"[^>]*>[\s\S]*?<span class="icon icon-sm fold-twisty"[^>]*aria-hidden="true"/);
  assert.match(out, /<span class="form-title visually-hidden"[^>]*>Plan choices/, "title equal to summary is visually hidden");
  assert.match(out, /<span class="fold-summary-text">Plan choices<\/span>/);
  assert.match(out, /<span class="fold-status">Open by default<\/span>/, "the status view draws in the summary");
  assert.match(out, /<section class="form-section" data-section="review"[\s\S]*data-item="alignment\.review"/, "unfolded section draws normally");
  assert.doesNotMatch(out, /data-item="alignment\.eagerness"/, "closed fold draws none of its body");
  assert.doesNotMatch(out, /class="fold-body"/, "closed, never-seen fold has no body node at all");
});

test("desk 6 B4: a fold's status view is drawn only once the page has read successfully — not while reading, not after a failed read", async () => {
  const { t } = server();
  const render = (forms: FormBinding<any>[]) =>
    html(() => foldAlign.PageView({ page: foldedPage(), forms, words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }));
  const unread = createForm(ALIGNMENT_FORM, t as never, plainCells);
  const readingOut = render([unread]);
  assert.match(readingOut, /<span class="fold-summary-text">Plan choices<\/span>/, "the fold summary itself stays while reading");
  assert.doesNotMatch(readingOut, /class="fold-status"/, "no live status before the read (master gates content on loaded() && d(): OverseerSettings.tsx:255)");
  const failed = createForm({ ...ALIGNMENT_FORM, read: async () => { throw new Error("down"); } } as never, t as never, plainCells);
  await failed.load();
  assert.ok(!failed.loaded() && failed.loadError() !== null, "the read failed");
  assert.doesNotMatch(render([failed]), /class="fold-status"/, "no live status built from defaults after a failed read");
  const { form } = await loaded();
  assert.match(render([form]), /<span class="fold-status">Open by default<\/span>/, "the status view draws once the read lands");
});

test("item 68: PageView throws naming the prop when a fold, reset, group or button item lacks its drawer", async () => {
  const { form } = await loaded();
  assert.throws(
    () => foldAlign.PageView({ page: foldedPage(), forms: [form], words: foldAlign.words }),
    /PageView needs rowDrawers\.fold for choices/,
  );
  const resetPage = { screen: "alignment", sections: [{ id: "defaults", items: [{ reset: ["alignment.eagerness"], label: "Reset Alignment to Defaults", part: "alignment.reset" }] }] } as never;
  assert.throws(() => align.PageView({ page: resetPage, forms: [form], words: align.words, rowDrawers: { ...align.rowDrawers, reset: undefined } }), /PageView needs rowDrawers\.reset for alignment\.reset/);
  const groupPage = { screen: "alignment", sections: [{ id: "g", items: [{ group: "Style", items: [] }] }] } as never;
  assert.throws(() => align.PageView({ page: groupPage, forms: [form], words: align.words, rowDrawers: { ...align.rowDrawers, group: undefined } }), /PageView needs rowDrawers\.group for g\/0/);
  const visit = await loadR1Screen("general", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "VISIT_WORDS",
    actions: "VISIT_ACTIONS",
  });
  const buttonPage = { screen: "general", sections: [{ id: "b", items: [{ button: "general.check-now" }] }] } as never;
  assert.throws(
    () => visit.PageView({ page: buttonPage, forms: [], words: visit.words, actions: visit.actions, rowDrawers: { button: undefined } }),
    /PageView needs rowDrawers\.button for general\.check-now/,
  );
});

test("item 68: a group's legend is visually hidden when it is the fold's summary; a folded switch group is refused", async () => {
  const { form } = await loaded();
  const page = {
    screen: "alignment",
    sections: [
      { id: "g", items: [{ group: "Visuals", fold: { summary: "Visuals" }, items: [{ row: "alignment.visuals" }] }] },
    ],
  } as never;
  const out = html(() => foldAlign.PageView({ page, forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }));
  assert.match(out, /<fieldset class="field row-group fold-group" data-fold-group="g\/0"/);
  assert.match(out, /<legend class="form-legend"><button type="button" class="fold-summary group-fold" aria-expanded="false"/);
  assert.match(out, /<span class="form-legend visually-hidden" id="settings-alignment-g-0-legend">Visuals<\/span>/);
  const bad = { screen: "alignment", sections: [{ id: "g", items: [{ group: { switch: "alignment.visuals" }, fold: { summary: "Visuals" }, items: [] }] }] } as never;
  assert.throws(() => foldAlign.PageView({ page: bad, forms: [form], words: foldAlign.words, rowDrawers: foldAlign.rowDrawers }), /alignment's group alignment\.visuals folds: only a plain group folds/);
});

// DOM: mount the fold drawer over the universal renderer to drive its real click/effect behaviour.
function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./settings-kit/fold-fixture.test.helper.tsx", import.meta.url).pathname);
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

const tick = () => new Promise((r) => setTimeout(r, 0));
/** A fake form whose one choice field is a client-solid signal (the .ts form module resolves to Solid's server build in
 * this DOM test harness, so its signals would not react; the binding's shape is what fold-view reads). */
function fakeFieldForm(solid: typeof import("solid-js"), id: string, initial: string, problem: () => unknown = () => null) {
  const [value, setValue] = solid.createSignal(initial);
  const picks: string[] = [];
  const field = {
    value,
    pick: (v: string) => {
      picks.push(v);
      setValue(v);
    },
    shown: () => true,
    problem,
    toDefault: () => setValue(initial),
    decl: { default: initial },
  };
  const form = { spec: { settings: [id] }, field: () => field };
  return { form, field, picks, setValue };
}
const findSummary = (root: ReturnType<typeof makeNode>, text: string) =>
  findAll(root, (n) => n.kind === "el" && String(n.props?.class ?? "").startsWith("fold-summary") && textOf(n).includes(text))[0]!;
const findBodies = (root: ReturnType<typeof makeNode>) => findAll(root, (n) => n.kind === "el" && n.props?.class === "fold-body");
const bodyOf = (root: ReturnType<typeof makeNode>, mark: string) => {
  const probe = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === mark)[0];
  if (!probe) return undefined;
  let cur = probe.parent;
  while (cur && cur.props?.class !== "fold-body") cur = cur.parent;
  return cur;
};

test("item 68: a closed fold mounts nothing; the first open mounts its body, and once seen a close keeps it mounted hidden (ACC-006 allowance)", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    const { form } = await loaded();
    const dispose = shim.render(
      () =>
        fixture.FIXTURE_DRAWERS.fold({
          view: { page: { screen: "alignment" }, forms: [form], views: fixture.FIXTURE_VIEWS } as never,
          id: "choices",
          sectionId: "choices",
          kind: "section",
          fold: { summary: "Plan choices", status: "status" },
          section: { title: "Plan choices", items: [] },
          where: undefined,
          renderItems: () => solid.createComponent(fixture.Probe, {}),
          prefix: "choices",
        }),
      root,
    );
    await tick();
    assert.equal(fixture.PROBE.alive(), 0, "closed fold mounts nothing");
    assert.equal(findBodies(root).length, 0, "closed, never-seen fold draws no body");
    const summary = findSummary(root, "Plan choices");
    assert.equal(summary.props?.["aria-expanded"], "false");
    click(summary);
    await tick();
    assert.equal(summary.props?.["aria-expanded"], "true");
    assert.equal(fixture.PROBE.alive(), 1, "opening mounts the body");
    assert.equal(findBodies(root)[0]!.props?.hidden, false);
    click(summary);
    await tick();
    assert.equal(summary.props?.["aria-expanded"], "false");
    assert.equal(fixture.PROBE.alive(), 1, "closing hides but does not unmount: the sign-in stays alive");
    assert.equal(fixture.PROBE.cancelled(), 0, "closing calls no cancel");
    const bodies = findBodies(root);
    assert.equal(bodies.length, 1, "body stays in the page hidden");
    assert.equal(bodies[0]!.props?.hidden, true);
    assert.match(textOf(bodies[0]!), /signing in/);
    dispose();
    assert.equal(fixture.PROBE.alive(), 0, "the visit's end unmounts the body");
    assert.equal(fixture.PROBE.cancelled(), 1, "the visit's end cancels the running sign-in");
  } finally {
    cleanup();
  }
});

test("item 68: an exclusive fold group opens one member at a time and its opening writes the choice field through the binding; hiding or switching cancels nothing", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    const { form: fake, picks, setValue } = fakeFieldForm(solid, "alignment.style", "pm");
    const dispose = shim.render(
      () => solid.createComponent(fixture.TwoMembers, { view: { page: { screen: "alignment" }, forms: [fake], views: fixture.FIXTURE_VIEWS } }),
      root,
    );
    await tick();
    const openai = findSummary(root, "OpenAI");
    const claude = findSummary(root, "Claude");
    assert.equal(openai.props?.["aria-expanded"], "true", "the member whose value the field holds is open");
    assert.equal(claude.props?.["aria-expanded"], "false");
    assert.equal(fixture.PROBE.alive("providers.1"), 1, "only the open member mounts");
    assert.equal(fixture.PROBE.alive("providers.0"), 0, "the closed member never opened, so nothing mounts");
    assert.equal(bodyOf(root, "probe-providers.1")!.props?.hidden, false);
    assert.equal(bodyOf(root, "probe-providers.0"), undefined, "closed, never-opened member draws no body");
    click(claude);
    await tick();
    assert.deepEqual(picks, ["default"], "opening Claude writes its value through the choice field binding");
    assert.equal(fake.field().value(), "default");
    assert.equal(claude.props?.["aria-expanded"], "true");
    assert.equal(openai.props?.["aria-expanded"], "false", "one open at a time");
    assert.equal(fixture.PROBE.alive("providers.0"), 1, "Claude mounts on its first open");
    assert.equal(fixture.PROBE.alive("providers.1"), 1, "OpenAI stays mounted");
    assert.equal(bodyOf(root, "probe-providers.0")!.props?.hidden, false);
    assert.equal(bodyOf(root, "probe-providers.1")!.props?.hidden, true, "the other member is hidden");
    assert.equal(fixture.PROBE.cancelled("providers.0"), 0);
    assert.equal(fixture.PROBE.cancelled("providers.1"), 0, "switching members never cancels the sign-in");
    click(openai);
    await tick();
    assert.deepEqual(picks, ["default", "pm"]);
    assert.equal(fake.field().value(), "pm");
    assert.equal(bodyOf(root, "probe-providers.0")!.props?.hidden, true);
    assert.equal(bodyOf(root, "probe-providers.1")!.props?.hidden, false);
    assert.equal(fixture.PROBE.cancelled("providers.0"), 0);
    assert.equal(fixture.PROBE.cancelled("providers.1"), 0);
    dispose();
    assert.equal(fixture.PROBE.cancelled("providers.0"), 1, "the visit's end cancels Claude's sign-in");
    assert.equal(fixture.PROBE.cancelled("providers.1"), 1, "the visit's end cancels OpenAI's sign-in");
  } finally {
    cleanup();
  }
});

test("item 68: a section ask naming the section opens its fold; a blocking problem opens the fold on its own", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    const { form } = await loaded();
    const view = { page: { screen: "alignment" }, forms: [form], views: fixture.FIXTURE_VIEWS };
    const dispose = shim.render(
      () =>
        fixture.FOLD_VIEW({
          view: view as never,
          id: "choices",
          sectionId: "choices",
          kind: "section",
          fold: { summary: "Plan choices", status: "status" },
          section: { title: "Plan choices", items: [] },
          where: undefined,
          renderItems: () => solid.createComponent(fixture.Probe, {}),
          prefix: "choices",
          ask: () => fixture.FIXTURE_ASK.ask(),
        }),
      root,
    );
    const summary = findSummary(root, "Plan choices");
    await tick();
    assert.equal(summary.props?.["aria-expanded"], "false");
    fixture.FIXTURE_ASK.setAsk({ tab: "alignment", id: "choices" });
    await tick();
    assert.equal(summary.props?.["aria-expanded"], "true", "the section ask opens the fold it names");
    assert.equal(fixture.PROBE.alive(), 1);
    fixture.FIXTURE_ASK.setAsk(null);
    dispose();
    // A shown field inside the fold with a problem opens the fold on its own (and closing won't hide it).
    const [problem, setProblem] = solid.createSignal<string | null>(null);
    const { form: fake } = fakeFieldForm(solid, "alignment.style", "pm", () => problem());
    const root2 = makeNode(fx.doc, "root2");
    fx.doc.setRoot(root2);
    const dispose2 = shim.render(
      () =>
        fixture.FOLD_VIEW({
          view: { page: { screen: "alignment" }, forms: [fake], views: fixture.FIXTURE_VIEWS } as never,
          id: "choices",
          sectionId: "choices",
          kind: "section",
          fold: { summary: "Plan choices" },
          section: { title: "Plan choices", items: [{ row: "alignment.style" }] } as never,
          where: undefined,
          renderItems: () => solid.createComponent(fixture.Probe, { name: "problem" }),
          prefix: "choices",
        }),
      root2,
    );
    await tick();
    const summary2 = findSummary(root2, "Plan choices");
    assert.equal(summary2.props?.["aria-expanded"], "false");
    setProblem("Choose a style first.");
    await tick();
    assert.equal(summary2.props?.["aria-expanded"], "true", "a shown field with a problem opens its fold on its own");
    assert.equal(fixture.PROBE.alive("problem"), 1);
    // S2 (desk 6): the auto-open is latched for the visit without any press: fixing the problem leaves the fold open,
    // as master's on(issuePlace) setAdvancedOpen(true) does; the person may fold it again.
    setProblem(null);
    await tick();
    assert.equal(summary2.props?.["aria-expanded"], "true", "fixing the problem leaves the auto-opened fold open");
    click(summary2);
    await tick();
    assert.equal(summary2.props?.["aria-expanded"], "false", "the person may fold it again after the fix");
    // A problem still keeps the fold open against a press; fixing it leaves it open, and a new visit starts closed.
    setProblem("Choose a style first.");
    await tick();
    click(summary2);
    await tick();
    assert.equal(summary2.props?.["aria-expanded"], "true", "the problem keeps the fold open against a press");
    setProblem(null);
    await tick();
    assert.equal(summary2.props?.["aria-expanded"], "true", "the latch stays after the fix");
    dispose2();
    const root3 = makeNode(fx.doc, "root3");
    fx.doc.setRoot(root3);
    const dispose3 = shim.render(
      () =>
        fixture.FOLD_VIEW({
          view: { page: { screen: "alignment" }, forms: [fake], views: fixture.FIXTURE_VIEWS } as never,
          id: "choices",
          sectionId: "choices",
          kind: "section",
          fold: { summary: "Plan choices" },
          section: { title: "Plan choices", items: [{ row: "alignment.style" }] } as never,
          where: undefined,
          renderItems: () => solid.createComponent(fixture.Probe, { name: "problem" }),
          prefix: "choices",
        }),
      root3,
    );
    await tick();
    assert.equal(findSummary(root3, "Plan choices").props?.["aria-expanded"], "false", "a new visit starts closed: the latch is the visit's alone");
    dispose3();
  } finally {
    cleanup();
  }
});

test("desk 6 S2b: a fold opened through openFolds latches open once openFolds drops it; the person can fold it then, and a new visit starts closed", async () => {
  const fx = await mountFixture();
  const { doc, fixture, shim, solid, cleanup } = fx;
  try {
    const { form } = await loaded();
    const [folds, setFolds] = solid.createSignal<string[]>(["choices"]);
    const view = { page: { screen: "alignment" }, forms: [form], views: fixture.FIXTURE_VIEWS, get openFolds() { return folds(); } };
    const draw = (root: ReturnType<typeof makeNode>) =>
      shim.render(
        () =>
          fixture.FOLD_VIEW({
            view: view as never,
            id: "choices",
            sectionId: "choices",
            kind: "section",
            fold: { summary: "Plan choices" },
            section: { title: "Plan choices", items: [] },
            where: undefined,
            renderItems: () => solid.createComponent(fixture.Probe, { name: "openfolds" }),
            prefix: "choices",
          }),
        root,
      );
    const root = makeNode(doc, "root-of");
    doc.setRoot(root);
    const dispose = draw(root);
    await tick();
    const summary = findSummary(root, "Plan choices");
    assert.equal(summary.props?.["aria-expanded"], "true", "openFolds opens the fold");
    setFolds([]);
    await tick();
    assert.equal(summary.props?.["aria-expanded"], "true", "openFolds dropping it leaves the fold open (master's setAdvancedOpen(true) stays until folded)");
    click(summary);
    await tick();
    assert.equal(summary.props?.["aria-expanded"], "false", "the person can fold it once openFolds drops it");
    dispose();
    const root2 = makeNode(doc, "root-of2");
    doc.setRoot(root2);
    const dispose2 = draw(root2);
    await tick();
    assert.equal(findSummary(root2, "Plan choices").props?.["aria-expanded"], "false", "a new visit starts closed: the latch is the visit's alone (openFolds is empty)");
    dispose2();
  } finally {
    cleanup();
  }
});

test("desk-6 item 177: a fold whose status gate is handed a plain object instead of a FormBinding throws the named error at mount; a real FormBinding still works", async () => {
  const { form } = await loaded();
  const props = (view: unknown, items: readonly unknown[] = []) =>
    ({
      view: view as never,
      id: "choices",
      sectionId: "choices",
      kind: "section",
      fold: { summary: "Plan choices", status: "status" },
      section: { title: "Plan choices", items } as never,
      where: undefined,
      renderItems: () => null,
      prefix: "choices",
    }) as never;
  // The status gate checks view.forms[...]'s loaded()/loadError(): a plain stand-in fails at mount, named.
  assert.throws(
    () => foldFx.FOLD_VIEW(props({ page: { screen: "alignment" }, forms: [{}], views: foldAlign.views })),
    /fold choices: forms\[0\] is not a FormBinding \(needs loaded\/loadError\)/,
    "a plain object in view.forms throws the named error at mount, never f.loaded is not a function later",
  );
  // A field binding whose form isn't a FormBinding is named by its own id.
  const plainForm = { spec: { settings: ["alignment.style"] }, loaded: () => true, loadError: () => null, field: () => ({ decl: { id: "alignment.style" }, form: {}, shown: () => true, problem: () => null }) };
  assert.throws(
    () => foldFx.FOLD_VIEW(props({ page: { screen: "alignment" }, forms: [plainForm], views: foldAlign.views }, [{ row: "alignment.style" }])),
    /fold choices: alignment\.style's form is not a FormBinding \(needs loaded\/loadError\)/,
  );
  // A fold with no status (no status read gate) and a real FormBinding still render as before.
  const ok = html(() => foldFx.FOLD_VIEW(props({ page: { screen: "alignment" }, forms: [form], views: foldAlign.views }, [{ row: "alignment.style" }])));
  assert.match(ok, /<span class="fold-status">Open by default<\/span>/);
  const noStatus = html(() =>
    foldAlign.PageView({ page: foldedPage(), forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }),
  );
  assert.match(noStatus, /<span class="fold-status">Open by default<\/span>/);
});

test("item 68: R1's named states open folds by id (openFolds) and draw the body's rows inside them", async () => {
  const { loadR1Screen: load, drawNamedStates } = await import("./settings-kit/r1.test.helper");
  const screen = await load("alignment", {
    component: new URL("./settings-kit/r1-states.test.helper.tsx", import.meta.url),
    words: "STATE_WORDS",
    states: "FOLD_STATES",
    rowDrawers: "STATE_ROW_DRAWERS",
  });
  const { STATE_SPECS } = await import("./settings-kit/r1-states.test.helper");
  const page = { screen: "alignment", sections: [{ id: "choices", title: "Plan choices", fold: { summary: "Plan choices" }, items: [{ row: "alignment.review" }] }] };
  const states = await drawNamedStates(screen, page as never, STATE_SPECS, html);
  const closed = states.find((st) => st.name === "closed")!;
  const open = states.find((st) => st.name === "open")!;
  assert.doesNotMatch(closed.out, /data-item="alignment\.review"/, "closed state draws no body rows");
  assert.match(open.out, /aria-expanded="true"/);
  assert.match(open.out, /data-item="alignment\.review"/, "a named state naming the fold id opens its body");
});
}

// ── items 171/185: before-read fold summaries ──
{
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");

const foldAlign = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  helper: new URL("./settings-kit/fold-fixture.test.helper.tsx", import.meta.url),
  words: "FIXTURE_R1_WORDS",
  views: "FIXTURE_R1_VIEWS",
  rowDrawers: "FIXTURE_R1_DRAWERS",
});

test("item 171: while the form reads, a plain fold's summary is a registered view-only local button and an exclusive fold's summary stays usable (master's Accounts tabs), so R1's before-read check passes; a disabled exclusive summary is red", () => {
  // The form has not read: value undefined, every row busy, the page says "Not read yet.".
  const form = createForm(ALIGNMENT_FORM, (async () => new Response("{}")) as never, plainCells);
  const page = {
    screen: "alignment",
    sections: [
      { id: "choices", title: "Plan choices", fold: { summary: "Plan choices" }, items: [{ row: "alignment.eagerness" }, { group: "Style", items: [{ row: "alignment.style" }] }] },
      {
        id: "providers",
        items: [
          { group: "Project manager", fold: { summary: "Project manager", exclusive: { field: "alignment.style", value: "pm" } }, items: [{ row: "alignment.style" }] },
          { group: "Simplified", fold: { summary: "Simplified", exclusive: { field: "alignment.style", value: "simplified" } }, items: [] },
        ],
      },
    ],
  } as unknown as Page<"alignment">;
  const out = html(() => foldAlign.PageView({ page, forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }));
  const plain = /<button[^>]*class="fold-summary sec-fold"[^>]*>/.exec(out)?.[0] ?? "";
  assert.ok(plain, `the plain fold's summary is drawn while reading: ${out}`);
  assert.match(plain, /\sdata-local="Fold"/, "a plain fold's summary is a view-only local button");
  assert.doesNotMatch(plain, /\sdisabled/, "and usable while reading");
  const exclusive = [...out.matchAll(/<button[^>]*class="fold-summary group-fold"[^>]*>/g)].map((m) => m[0]);
  assert.equal(exclusive.length, 2, "both exclusive fold summaries are drawn while reading");
  for (const tag of exclusive) {
    assert.match(tag, /\sdata-fold="exclusive"/, "an exclusive fold's summary carries its own marker, never data-local");
    assert.doesNotMatch(tag, /\sdata-local=/, "an exclusive fold writes its choice field, so it is not a local button");
    assert.doesNotMatch(tag, /\sdisabled/, "master's Accounts tabs stay usable while loading (ProviderKeys.tsx:104-128)");
  }
  assert.deepEqual(beforeReadProblems(out), [], "R1's before-read check passes: the plain fold is a registered local button, the exclusive summaries the kit's usable fold summaries");
  assert.deepEqual(exclusiveFoldProblems(out), []);
  assert.deepEqual(readingLineProblems(out, "settings-alignment-not-read"), []);
  const off = '<button type="button" class="fold-summary group-fold" aria-expanded="false" aria-controls="fold-alignment-p" data-fold="exclusive" disabled>Providers</button>';
  assert.deepEqual(exclusiveFoldProblems(off), [/<button[^>]*>/.exec(off)![0]], "an exclusive fold summary drawn while reading is red if it is disabled");
});

const declaredFoldPage = () =>
  ({
    screen: "alignment",
    sections: [
      { id: "choices", title: "Plan choices", fold: { summary: "Plan choices" }, items: [{ row: "alignment.eagerness" }, { group: "Style", items: [{ row: "alignment.style" }] }] },
      {
        id: "providers",
        items: [
          { group: "Project manager", fold: { summary: "Project manager", exclusive: { field: "alignment.style", value: "pm" } }, items: [{ row: "alignment.style" }] },
          { group: "Simplified", fold: { summary: "Simplified", exclusive: { field: "alignment.style", value: "simplified" } }, items: [] },
        ],
      },
    ],
  }) as unknown as Page<"alignment">;

test("item 185: every declared fold's summary must be present and usable while reading — a reading guard that hides the folds passes the old disabled-only check vacuously and reds the new one naming the fold", async () => {
  const page = declaredFoldPage();
  const form = createForm(ALIGNMENT_FORM, (async () => new Response("{}")) as never, plainCells);
  // A reading guard like Accounts' <Show when={!reading()}>: the fold and group drawers draw nothing until the form has read.
  const drawers = foldAlign.rowDrawers!;
  const guardedDrawers = {
    ...drawers,
    fold: ((p: never) => (form.loaded() ? drawers.fold!(p) : null)) as never,
    group: ((p: never) => (form.loaded() ? drawers.group!(p) : null)) as never,
  };
  const hidden = html(() => foldAlign.PageView({ page, forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: guardedDrawers }));
  assert.doesNotMatch(hidden, /data-fold="exclusive"/, "the reading guard hides every fold summary while reading");
  assert.deepEqual(exclusiveFoldProblems(hidden), [], "the old check passes vacuously: no exclusive summary tag exists, so none is disabled");
  const { foldSummaryProblems } = await import("./settings-kit/r1.test.helper");
  const problems = foldSummaryProblems(page, hidden);
  assert.equal(problems.length, 3, `all three declared folds are named as missing while reading: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((p) => p.includes('\"Plan choices\"') && p.includes("choices")), `names the plain folded section: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((p) => p.includes('\"Project manager\"') && p.includes("providers/0")), `names the first exclusive group fold: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((p) => p.includes('\"Simplified\"') && p.includes("providers/1")), `names the second exclusive group fold: ${JSON.stringify(problems)}`);
});

test("item 185: a reading render with every declared fold summary present and enabled passes; a disabled declared summary (plain or exclusive) is red naming the fold; a section hidden by its own conditions while reading is skipped", async () => {
  const page = declaredFoldPage();
  const form = createForm(ALIGNMENT_FORM, (async () => new Response("{}")) as never, plainCells);
  const out = html(() => foldAlign.PageView({ page, forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }));
  const { declaredFoldsOf, foldSummaryProblems } = await import("./settings-kit/r1.test.helper");
  assert.deepEqual(
    declaredFoldsOf(page).map((f) => `${f.kind}:${f.where}:${f.summary}:${f.exclusive}`),
    ["section:choices:Plan choices:false", "group:providers/0:Project manager:true", "group:providers/1:Simplified:true"],
    "declared folds: the folded section and each folded group, named where the page declares them",
  );
  assert.deepEqual(foldSummaryProblems(page, out), [], "every declared summary is present and usable while reading");
  const plainOff = out.replace('<button type="button" class="fold-summary sec-fold"', '<button type="button" class="fold-summary sec-fold" disabled');
  assert.notEqual(plainOff, out, "the plain summary tag was found to disable");
  const plainProblems = foldSummaryProblems(page, plainOff);
  assert.equal(plainProblems.length, 1, `one disabled plain summary is one problem: ${JSON.stringify(plainProblems)}`);
  assert.ok(plainProblems[0]!.includes('\"Plan choices\"') && plainProblems[0]!.includes("choices") && /disabled/.test(plainProblems[0]!), `names the disabled plain fold: ${plainProblems[0]}`);
  const exclusiveOff = out.replace('<button type="button" class="fold-summary group-fold"', '<button type="button" class="fold-summary group-fold\" disabled');
  const exclusiveProblems = foldSummaryProblems(page, exclusiveOff);
  assert.equal(exclusiveProblems.length, 1, `one disabled exclusive summary is one problem: ${JSON.stringify(exclusiveProblems)}`);
  assert.ok(exclusiveProblems[0]!.includes('\"Project manager\"') && exclusiveProblems[0]!.includes("providers/0") && /disabled/.test(exclusiveProblems[0]!), `names the disabled exclusive fold: ${exclusiveProblems[0]}`);
  // A folded section hidden by its own condition while reading is checked in its own state, not here.
  const conditional = {
    screen: "alignment",
    sections: [
      { id: "later", fold: { summary: "Later" }, when: { setting: "alignment.style", equals: "pm" }, items: [{ row: "alignment.style" }] },
      { id: "choices", fold: { summary: "Plan choices" }, items: [{ row: "alignment.eagerness" }] },
    ],
  } as unknown as Page<"alignment">;
  const conditionalOut = html(() => foldAlign.PageView({ page: conditional, forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }));
  assert.deepEqual(foldSummaryProblems(conditional, conditionalOut, new Set(["later"])), [], "a hidden folded section is skipped while reading");
  assert.equal(foldSummaryProblems(conditional, conditionalOut).length, 1, "without the hidden skip the missing conditional section is named");
});
}

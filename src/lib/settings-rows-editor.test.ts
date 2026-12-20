// Run: pnpm test -- src/lib/settings-rows-editor.test.ts
// The Settings kit's Editor host (src/components/form/editor.tsx): a bespoke editor drawn from a page
// `editor` item over a real FormBinding (src/lib/settings-kit/form.ts), rendered with Solid's SSR
// build (src/lib/align-card-ssr.mjs). The host hands the editor EditorProps with one live field
// binding per item setting and the page's copy; an unknown editor key throws; picking through the
// editor's field changes the form and shows in the rows.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EditorProps, FormRead, FormSpec, PartSpec, Transport } from "../../shared/settings-kit";
import { dirtyForms, joinFooter } from "./settings-draft";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const host = await importSsr(new URL("../components/form/editor.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

type Ids = "alignment.eagerness" | "alignment.review";
const values = (): FormRead<Ids> => ({ values: { "alignment.eagerness": "eager", "alignment.review": false } });
const spec: FormSpec<Ids> = {
  screen: "alignment",
  label: "Probe",
  save: "staged",
  settings: ["alignment.eagerness", "alignment.review"],
  read: async () => values(),
  write: async (_t, next) => ({ ok: true, read: { values: next } }),
};
const noTransport = async () => {
  throw new Error("no transport");
};
const eagernessCopy = {
  choices: {
    eager: { label: "Eager", hint: "Opens a card." },
    careful: { label: "Careful", hint: "Only when you ask." },
  },
};

describe("editor host", () => {
  test("builds EditorProps from the form and the item: one live binding per setting, the page's copy, and draws the named editor", async () => {
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    let seen: EditorProps<Ids> | undefined;
    const out = html(() =>
      host.Editor({
        item: {
          editor: "probe",
          settings: ["alignment.eagerness", "alignment.review"] as const,
          copy: { intro: "Bespoke words for this editor." },
        },
        forms: [form],
        editors: {
          probe: (p: EditorProps<Ids>) => {
            seen = p;
            return rows.SwitchRow({ field: p.fields["alignment.review"], copy: { hint: p.copy?.intro } });
          },
        },
      }),
    );
    assert.ok(seen, "the named editor was drawn");
    assert.deepEqual(Object.keys(seen!.fields).sort(), ["alignment.eagerness", "alignment.review"]);
    assert.equal(seen!.fields["alignment.review"], form.field("alignment.review"), "the binding is the form's own");
    assert.equal(seen!.fields["alignment.eagerness"], form.field("alignment.eagerness"));
    assert.deepEqual(seen!.copy, { intro: "Bespoke words for this editor." });
    assert.match(out, /data-item="alignment\.review"/);
    assert.match(out, /Draw when it helps|Adversarial review/);
    assert.match(out, /Bespoke words for this editor\./);
    assert.doesNotMatch(out, /Changed/);
  });

  test("an editor changes a value only through its fields: a pick reaches the form and the next draw shows it", async () => {
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    const draw = (p: EditorProps<Ids>) =>
      rows.ChoiceRow({
        field: p.fields["alignment.eagerness"],
        copy: { ...eagernessCopy, hint: p.copy?.note },
      });
    const item = { editor: "probe", settings: ["alignment.eagerness"] as const, copy: { note: "Pick one." } };
    let seen!: EditorProps<Ids>;
    const editors = {
      probe: (p: EditorProps<Ids>) => {
        seen = p;
        return draw(p);
      },
    };
    const before = html(() => host.Editor({ item, forms: [form], editors }));
    assert.match(before, /data-item="alignment\.eagerness#eager"><input[^>]*checked/);
    assert.doesNotMatch(before, /Changed/);
    seen.fields["alignment.eagerness"].pick("careful");
    assert.equal(form.field("alignment.eagerness").value(), "careful");
    assert.equal(form.dirty(), true);
    const after = html(() => host.Editor({ item, forms: [form], editors }));
    assert.match(after, /data-item="alignment\.eagerness#careful"><input[^>]*checked/);
    assert.match(after, /Changed/);
  });

  test("the host hands the editor the form's own part, so a composite's parts bind through it (item 56b)", async () => {
    type Gateway = Record<string, unknown> | null;
    const gwSpec: FormSpec<"public-links.gateway"> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: ["public-links.gateway"],
      read: async () => ({ values: { "public-links.gateway": { publicUrl: "https://share.example.com", port: 4802 } } }),
      write: async (_t, next) => ({ ok: true, read: { values: next } }),
    };
    const form = createForm(gwSpec, noTransport, plainCells, { outside: () => "self" });
    await form.load();
    const part: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number" };
    let seen!: EditorProps<"public-links.gateway">;
    const out = html(() =>
      host.Editor({
        item: { editor: "probe", settings: ["public-links.gateway"] as const },
        forms: [form],
        editors: {
          probe: (p: EditorProps<"public-links.gateway">) => {
            seen = p;
            return rows.NumberRow({ field: p.part("public-links.gateway", part), copy: { hint: "The port it listens on." } });
          },
        },
      }),
    );
    assert.equal(seen.part("public-links.gateway", part), form.part("public-links.gateway", part), "the editor's part is the form's own binding");
    assert.equal(seen.part("public-links.gateway", part).decl.id, "public-links.gateway#port");
    assert.match(out, /data-item="public-links\.gateway#port"/);
    assert.match(out, /The port it listens on\./);
  });

  test("only the item's settings become fields; an editor key the screen doesn't supply throws", async () => {
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    let seen: EditorProps<Ids> | undefined;
    html(() =>
      host.Editor({
        item: { editor: "probe", settings: ["alignment.review"] as const },
        forms: [form],
        editors: {
          probe: (p: EditorProps<Ids>) => {
            seen = p;
            return rows.SwitchRow({ field: p.fields["alignment.review"] });
          },
        },
      }),
    );
    assert.deepEqual(Object.keys(seen!.fields), ["alignment.review"]);
    assert.equal(seen!.copy, undefined);
    assert.throws(
      () =>
        host.Editor({
          item: { editor: "missing", settings: ["alignment.review"] as const },
          forms: [form],
          editors: {},
        }),
      /no editor "missing" on this screen/,
    );
  });

  test("item 104: ButtonRow renders inside a G3 editor over editor.actions, so a screen's editor buttons are kit rows (no raw <button>)", async () => {
    const { createAction } = await import("./settings-kit/actions");
    const { SETTINGS } = await import("../../shared/settings/index");
    const { declaredDrawnProblems } = await import("./settings-kit/r1.test.helper");
    const fixture = await importSsr(new URL("./settings-kit/editor-button.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    const action = createAction(SETTINGS["alignment.reset"], async () => ({ status: "saved", notes: [] as string[] }), noTransport, plainCells);
    const editors = {
      "button-editor": (p: EditorProps<Ids>) => fixture.EditorWithButton({ id: "alignment.eagerness", action, field: p.fields["alignment.review"] }),
    };
    const item = { editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"] as const };
    const out = html(() => host.Editor({ item, forms: [form], editors }));
    const root = /<fieldset class="editor" data-item="alignment\.eagerness">[\s\S]*<\/fieldset>/.exec(out)?.[0] ?? "";
    assert.match(root, /<div class="field row-button" data-row="alignment\.reset" data-item="alignment\.reset"><div class="cluster"><button[^>]*type="button"[^>]*class="button"[^>]*>Reset Alignment to Defaults<\/button>/, "ButtonRow's own kit row and button (not a raw <button>), inside the editor's root");
    assert.equal([...out.matchAll(/<button\b/g)].length, 1, "the editor draws no other button");
    assert.equal([...root.matchAll(/data-item="alignment\.eagerness"/g)].length, 1, "the root is the editor's own mark");
    // R1's declared-drawn check: the action is drawn inside the editor's root; it passes when declared, and an
    // undeclared action inside an editor is red (so the editor lists it in editor.actions).
    assert.deepEqual(declaredDrawnProblems("alignment", [{ editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"], actions: ["alignment.reset"] }], [out]), []);
    assert.deepEqual(declaredDrawnProblems("alignment", [{ editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"] }], [out]), ["editor button-editor: draws action alignment.reset, which it doesn't declare (actions)"]);
  });

  test("item 98: an editor's settings may span several forms: each field is its form's, part(id) calls that form, and each form saves, fails and reverts on its own (the footer counts both)", async () => {
    type Ids2 = "public-links.gateway" | "public-links.log-visitors";
    const writeModes = { a: "fail" as "fail" | "ok", b: "ok" as "fail" | "ok" };
    const writes: Record<string, unknown>[] = [];
    const makeTransport = (which: "a" | "b"): Transport => async (_path, init) => {
      if (!init?.method) return Response.json({});
      if (writeModes[which] === "fail") return Response.json({ error: "Gateway couldn't be saved." }, { status: 400 });
      writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return Response.json({});
    };
    const specA: FormSpec<"public-links.gateway"> = {
      screen: "public-links",
      label: "Gateway",
      save: "staged",
      settings: ["public-links.gateway"],
      read: async () => ({ values: { "public-links.gateway": { publicUrl: "https://share.example.com", port: 4802 } } }),
      write: async (t, next) => {
        const r = await t("/api/gateway", { method: "PUT", body: JSON.stringify(next) });
        return r.ok ? { ok: true, read: { values: next } } : { ok: false, outcome: "refused", message: "Gateway couldn't be saved.", partial: false };
      },
    };
    const specB: FormSpec<"public-links.log-visitors"> = {
      screen: "public-links",
      label: "Visitor logging",
      save: "staged",
      settings: ["public-links.log-visitors"],
      read: async () => ({ values: { "public-links.log-visitors": false } }),
      write: async (t, next) => {
        const r = await t("/api/log", { method: "PUT", body: JSON.stringify(next) });
        return r.ok ? { ok: true, read: { values: next } } : { ok: false, outcome: "refused", message: "Couldn't save.", partial: false };
      },
    };
    const formA = createForm(specA, makeTransport("a"), plainCells, { outside: () => "self" });
    const formB = createForm(specB, makeTransport("b"), plainCells);
    await Promise.all([formA.load(), formB.load()]);
    const part: PartSpec<Record<string, unknown> | null, number> = { key: "port", label: "Local port", kind: "number" };
    let seen!: EditorProps<Ids2>;
    const out = html(() =>
      host.Editor({
        item: { editor: "probe", settings: ["public-links.gateway", "public-links.log-visitors"] as const },
        forms: [formA, formB],
        editors: {
          probe: (p: EditorProps<Ids2>) => {
            seen = p;
            return rows.SwitchRow({ field: p.fields["public-links.log-visitors"] });
          },
        },
      }),
    );
    assert.match(out, /data-item="public-links\.log-visitors"/);
    assert.equal(seen.fields["public-links.gateway"], formA.field("public-links.gateway"), "each field is the form holding it");
    assert.equal(seen.fields["public-links.gateway"].form, formA);
    assert.equal(seen.fields["public-links.log-visitors"], formB.field("public-links.log-visitors"));
    assert.equal(seen.fields["public-links.log-visitors"].form, formB);
    assert.equal(seen.part("public-links.gateway", part), formA.part("public-links.gateway", part), "part(id, spec) calls the form holding the setting");
    // Both forms dirty: the footer counts both.
    seen.part("public-links.gateway", part).input("4900");
    seen.fields["public-links.log-visitors"].pick(true);
    const leaveA = joinFooter(formA);
    const leaveB = joinFooter(formB);
    try {
      assert.deepEqual(dirtyForms().map((f) => f.label).sort(), ["Gateway", "Visitor logging"], "the footer counts both forms");
      // One form's save fails, the other's lands: the landed one is saved, the failed one keeps its draft and says why.
      const [a, b] = await Promise.all([formA.save(), formB.save()]);
      assert.equal(a.status, "refused");
      assert.equal(b.status, "saved");
      assert.equal(formA.error()?.message, "Gateway couldn't be saved.");
      assert.equal(formB.error(), null);
      assert.deepEqual(seen.fields["public-links.gateway"].value(), { publicUrl: "https://share.example.com", port: 4900 }, "the failed form keeps its draft");
      assert.equal(formA.dirty(), true, "the failed form still waits");
      assert.equal(formB.dirty(), false, "the landed form is clean");
      assert.deepEqual(writes, [{ "public-links.log-visitors": true }], "only the landed form wrote");
      // The failed form reverts on its own, leaving the landed one as it is.
      formA.discard();
      assert.deepEqual(formA.field("public-links.gateway").value(), { publicUrl: "https://share.example.com", port: 4802 });
      assert.equal(formA.dirty(), false);
      assert.equal(formB.field("public-links.log-visitors").value(), true, "the other form keeps what landed");
    } finally {
      leaveA();
      leaveB();
    }
  });
});

test("item 107 (change 13): the Editor host wraps its drawing in a marker, passes the page's offer read, and draws its copy.unchecked banner (Check Again calls offer.retry once; a working read clears it)", async () => {
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  const unchecked = { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" };
  let seen!: EditorProps<Ids>;
  let retries = 0;
  let fails = true;
  const offer = { failed: () => fails, retry: () => void retries++ };
  const editors = {
    probe: (p: EditorProps<Ids>) => {
      seen = p;
      return rows.SwitchRow({ field: p.fields["alignment.review"] });
    },
  };
  const item = { editor: "probe", settings: ["alignment.eagerness", "alignment.review"] as const, copy: { unchecked } };
  const draw = () => html(() => host.Editor({ item, forms: [form], editors, offer }));
  const out = draw();
  assert.match(out, /^<div class="editor-host" data-editor="probe">/);
  assert.match(out, /<div data-item="alignment\.eagerness#options-unchecked"><div class="banner banner-warn" role="status">/);
  assert.ok(out.includes("Couldn't check which models are offered."), "the banner's title from copy.unchecked");
  assert.ok(out.includes("Your saved choices stay, marked not verified."), "the banner's body from copy.unchecked");
  assert.match(out, />Check Again<\/button>/);
  assert.equal(seen.offer, offer, "the editor gets the page's offer read");
  // The banner is the editor's declared words, not literals in the host.
  const other = html(() =>
    host.Editor({ item: { ...item, copy: { unchecked: { ...unchecked, retry: "Check Once More" } } }, forms: [form], editors, offer }),
  );
  assert.match(other, />Check Once More<\/button>/);
  // Check Again calls the offer read's retry once per press; a failed re-read keeps the banner and a successful one clears it.
  const { checkAgain } = await import("../components/form/model-catalog");
  checkAgain(offer.retry);
  assert.equal(retries, 1, "Check Again calls the offer read's retry exactly once");
  assert.match(draw(), /#options-unchecked/, "a failed re-read keeps the editor's banner");
  fails = false;
  assert.doesNotMatch(draw(), /#options-unchecked/, "a successful re-read clears the editor's banner");
  // No unchecked copy: no banner, even while the offer read failed.
  fails = true;
  const noCopy = html(() => host.Editor({ item: { editor: "probe", settings: ["alignment.eagerness", "alignment.review"] as const }, forms: [form], editors, offer }));
  assert.doesNotMatch(noCopy, /#options-unchecked/);
});

// Run: pnpm test -- src/lib/settings-rows-editor.test.ts
// The Settings kit's Editor host (src/components/form/editor.tsx): a bespoke editor drawn from a page
// `editor` item over a real FormBinding (src/lib/settings-kit/form.ts), rendered with Solid's SSR
// build (src/lib/align-card-ssr.mjs). The host hands the editor EditorProps with one live field
// binding per item setting and the page's copy; an unknown editor key throws; picking through the
// editor's field changes the form and shows in the rows.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EditorProps, FormRead, FormSpec, PartSpec } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const host = await importSsr(new URL("../components/form/editor.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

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
        form,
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
    const before = html(() => host.Editor({ item, form, editors }));
    assert.match(before, /data-item="alignment\.eagerness#eager"><input[^>]*checked/);
    assert.doesNotMatch(before, /Changed/);
    seen.fields["alignment.eagerness"].pick("careful");
    assert.equal(form.field("alignment.eagerness").value(), "careful");
    assert.equal(form.dirty(), true);
    const after = html(() => host.Editor({ item, form, editors }));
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
    const form = createForm(gwSpec, noTransport, plainCells);
    await form.load();
    const part: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number" };
    let seen!: EditorProps<"public-links.gateway">;
    const out = html(() =>
      host.Editor({
        item: { editor: "probe", settings: ["public-links.gateway"] as const },
        form,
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
        form,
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
          form,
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
    const out = html(() => host.Editor({ item, form, editors }));
    const root = /<fieldset class="editor" data-item="alignment\.eagerness">[\s\S]*<\/fieldset>/.exec(out)?.[0] ?? "";
    assert.match(root, /<div class="field row-button" data-row="alignment\.reset"><div class="cluster"><button[^>]*type="button"[^>]*class="button"[^>]*data-item="alignment\.reset"[^>]*>Reset Alignment to Defaults<\/button>/, "ButtonRow's own kit row and button (not a raw <button>), inside the editor's root");
    assert.equal([...out.matchAll(/<button\b/g)].length, 1, "the editor draws no other button");
    assert.equal([...root.matchAll(/data-item="alignment\.eagerness"/g)].length, 1, "the root is the editor's own mark");
    // R1's declared-drawn check: the action is drawn inside the editor's root; it passes when declared, and an
    // undeclared action inside an editor is red (so the editor lists it in editor.actions).
    assert.deepEqual(declaredDrawnProblems("alignment", [{ editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"], actions: ["alignment.reset"] }], [out]), []);
    assert.deepEqual(declaredDrawnProblems("alignment", [{ editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"] }], [out]), ["editor button-editor: draws action alignment.reset, which it doesn't declare (actions)"]);
  });
});

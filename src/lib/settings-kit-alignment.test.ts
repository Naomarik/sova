// Settings → Alignment on the Settings kit (the pilot): its one staged form over two stores
// (src/lib/settings-forms/alignment.ts) driven through createForm over a fake server of the two routes, and its page
// (src/lib/settings-pages/alignment.ts) string-rendered by the kit's PageView (src/components/form/page.tsx) for its
// sections and hints. Every parity item of the screen is checked by the generated R1 render test
// (src/lib/settings-kit-r1-alignment.test.ts, src/lib/settings-kit/r1.test.helper.ts). First run in a fresh checkout compiles the
// kit's TSX for SSR (2-5 s); later runs reuse .cache/settings-kit-ssr (0.2-0.3 s).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { PAGE } from "./settings-pages/alignment";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
// PageView and Alignment's own words and views, from one compiled SSR graph (cached by file content).
const { PageView, tryAgain, words, views, rowDrawers } = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  words: "ALIGNMENT_WORDS",
  views: "ALIGNMENT_VIEWS",
  rowDrawers: "ALIGNMENT_ROW_DRAWERS",
});

type AlignFile = AlignSettingsInfo["settings"];

/** The two routes: the mode's file (its strict body) and Sova's settings (a patch); `fail` refuses one store's write. */
function server(init: { align?: Partial<AlignFile>; review?: boolean } = {}) {
  const s = {
    align: { version: 1, style: "pm", visuals: false, ...init.align } as AlignFile,
    review: init.review ?? false,
    puts: [] as string[],
    fail: null as null | { store: "align" | "web"; status: number; error: string },
    readFails: false,
  };
  const t: Transport = async (path, req) => {
    if (s.readFails && !req?.method) return Response.json({ error: "boom" }, { status: 500 });
    const store = path === "/api/settings/align" ? "align" : path === "/api/settings" ? "web" : null;
    if (!store) return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push(`${store} ${JSON.stringify(body)}`);
      if (s.fail?.store === store) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (store === "align") s.align = body;
      else s.review = body.alignment.review;
    }
    return store === "align" ? Response.json({ settings: s.align, file: "mode-align.json" }) : Response.json({ alignment: { review: s.review } });
  };
  return { s, t };
}

async function loaded(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(ALIGNMENT_FORM, t, plainCells);
  await form.load();
  return { s, form };
}

test("one form: a file with no eagerness reads as Eager; only the store that changed is written; Eager is no field", async () => {
  const { s, form } = await loaded();
  assert.equal(form.field("alignment.eagerness").value(), "eager");
  form.field("alignment.review").pick(true);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, ['web {"alignment":{"review":true}}'], "review alone: Sova's settings only");
  s.puts.length = 0;
  form.field("alignment.eagerness").pick("careful");
  form.field("alignment.style").pick("simplified");
  await form.save();
  assert.deepEqual(s.puts, ['align {"version":1,"style":"simplified","visuals":false,"eagerness":"careful"}'], "the file whole, Careful named");
  s.puts.length = 0;
  form.field("alignment.eagerness").pick("eager");
  await form.save();
  assert.deepEqual(s.puts, ['align {"version":1,"style":"simplified","visuals":false}'], "Eager as no field, the bytes an older device accepts");
  assert.ok(!form.dirty());
});

test("a refusal keeps the edits in the server's words; one store landing and the other not is a partial save", async () => {
  const { s, form } = await loaded();
  s.fail = { store: "align", status: 400, error: "Expected JSON body { version: 1, style, visuals, eagerness? }" };
  form.field("alignment.style").pick("default");
  form.field("alignment.review").pick(true);
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: s.fail.error, partial: true, http: 400 });
  assert.equal(s.review, true, "review landed");
  assert.deepEqual(form.error(), { message: s.fail.error, partial: true });
  assert.ok(form.dirty(), "the edit waits");
  assert.equal(form.field("alignment.review").saved(), true, "the read takes what landed");
  assert.ok(!form.field("alignment.review").dirty() && form.field("alignment.style").dirty(), "what landed is no longer an edit; the rest is");
  s.fail = { store: "web", status: 500, error: "disk full" };
  form.field("alignment.style").pick("pm");
  form.field("alignment.review").pick(false);
  const alone = await form.save();
  assert.equal(alone.status, "failed");
  assert.deepEqual(form.error(), { message: "disk full", partial: false, setting: "alignment.review" }, "nothing else was written: not partial");
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** The page as the screen draws it (its own words and views), over a form of the test's. */
const render = (form: FormBinding<any>) => html(() => PageView({ page: PAGE, forms: [form], words, views, rowDrawers }));

test("the sections are the brief's, in order, and every hint is today's, timing sentences included", async () => {
  const { form } = await loaded();
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["choices", "review", "connected", "defaults"]);
  assert.match(out, /<div class="cluster" data-item="alignment.reset"><button type="button" class="button button-ghost"[^>]*>Reset Alignment to Defaults<\/button>/, "the unheaded last block's button, under its mark");
  assert.deepEqual([...out.matchAll(/<h3 class="sec-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["Plan choices", "Adversarial review", "Connected settings"]);
  for (const words of [
    "Either way, nothing is built until you confirm a card. Reaches open chats at their next message.",
    "Applies to sessions you start after saving.",
  ]) {
    assert.ok(out.includes(words), words);
  }
  assert.ok(!/When work begins|How a plan reads|Added to a plan/.test(out), "none of J's sample captions");
});

test("the options' names and one-line descriptions are today's, in order; the legends and switch labels are today's", async () => {
  const { form } = await loaded();
  const out = render(form);
  const options = [...out.matchAll(/<span class="choice-title"[^>]*>([^<]*)<\/span>(?:<span class="choice-desc"[^>]*>([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(options, [
    ["Eager", "Opens an alignment card for any request that implies work, and leans toward asking first."],
    ["Careful", "Opens one when you want something changed; questions get their answer in chat."],
    ["Project manager", "Screens, wording and behaviour only; no code. Technical detail folded into notes."],
    ["Simplified", "Short sentences in everyday words, fewer items."],
    ["Technical", "Files, code and technical trade-offs in the plan."],
  ]);
  assert.deepEqual([...out.matchAll(/<legend class="[^"]*">([^<]+)</g)].map((m) => m[1]!.trim()), ["Eagerness", "Writing style", "Visuals"]);
  for (const label of ["Draw when it helps", "Adversarial review"]) assert.ok(out.includes(`<span class="toggle-title">${label}`), label);
});

test("Reset Alignment to Defaults stages Plan choices' defaults only; Adversarial review keeps its value", async () => {
  const { s, form } = await loaded({ align: { style: "simplified", visuals: true, eagerness: "careful" }, review: true });
  const items: readonly object[] = (PAGE.sections as readonly { items: readonly object[] }[]).flatMap((x) => x.items);
  const reset = items.find((i) => "reset" in i) as { reset: readonly string[] };
  for (const id of reset.reset) form.field(id as "alignment.style").toDefault();
  assert.deepEqual(
    ["alignment.eagerness", "alignment.style", "alignment.visuals", "alignment.review"].map((id) => form.field(id as "alignment.style").value()),
    ["eager", "pm", false, true],
  );
  assert.deepEqual(s.puts, [], "staged: nothing written until Save");
  await form.save();
  assert.deepEqual(s.puts, ['align {"version":1,"style":"pm","visuals":false}']);
});

test("Reset Alignment to Defaults is off while every setting it names holds its default, on again once one doesn't", async () => {
  const button = (out: string) => /<div class="cluster" data-item="alignment.reset"><button ([^>]*)>/.exec(out)?.[1] ?? "";
  const { form } = await loaded({ align: { style: "pm", visuals: false, eagerness: "eager" } });
  assert.match(button(render(form)), /disabled/, "all three at their defaults: nothing to reset");
  form.field("alignment.visuals").pick(true);
  assert.doesNotMatch(button(render(form)), /disabled/, "a staged edit away from the default: Reset has work");
  form.field("alignment.visuals").pick(false);
  form.field("alignment.review").pick(true);
  assert.match(button(render(form)), /disabled/, "Adversarial review isn't one it names");
  const { form: set } = await loaded({ align: { style: "simplified", visuals: false, eagerness: "eager" } });
  assert.doesNotMatch(button(render(set)), /disabled/, "a saved value away from the default");
});

test("a failed read's banner offers Try Again, which reads again; once read, the banner is gone", async () => {
  const { s, t } = server();
  s.readFails = true;
  const form = createForm(ALIGNMENT_FORM, t, plainCells);
  await form.load();
  const failed = render(form);
  assert.match(failed, /data-item="frame:alignment#load-error"/);
  assert.match(failed, /<button[^>]*>Try Again<\/button>/);
  s.readFails = false;
  tryAgain(form)();
  for (let i = 0; i < 50 && !form.loaded(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(form.loaded(), "Try Again didn't read the form again");
  const read = render(form);
  assert.doesNotMatch(read, /frame:alignment#load-error|Try Again/);
});

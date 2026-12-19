// Settings → Alignment on the Settings kit (the pilot): its one staged form over two stores
// (src/lib/settings-forms/alignment.ts) driven through createForm over a fake server of the two routes, and its page
// (src/lib/settings-pages/alignment.ts) string-rendered by the kit's PageView (src/components/form/page.tsx): every
// parity item of the screen (shared/settings/parity.json, ALN-001…017) is found by its mark, in the state it shows in.
// Time (R6): about 3.5 s fresh and alone, over the 2 s target. Nearly all of it is the Solid SSR compile of the
// screen's module tree (AlignmentSettings.tsx → page.tsx → rows, model row, ui.tsx); the tests themselves take ~20 ms.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import parity from "../../shared/settings/parity.json" with { type: "json" };
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { PAGE } from "./settings-pages/alignment";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const { PageView } = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const screen = await importSsr(new URL("../components/AlignmentSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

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
const render = (form: FormBinding<any>) => html(() => PageView({ page: PAGE, forms: [form], words: screen.ALIGNMENT_WORDS, views: screen.ALIGNMENT_VIEWS }));
const marks = (out: string) => new Set([...out.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]!));
const ALN = Object.entries((parity as { items: Record<string, { to: string }> }).items).filter(([id]) => id.startsWith("ALN-"));

test("the page draws every parity item of the screen by its mark, each in the state it shows in", async () => {
  assert.equal(ALN.length, 17);
  const ready = await loaded();
  const drawn = marks(render(ready.form));
  const unread = createForm(ALIGNMENT_FORM, server().t, plainCells);
  const reading = marks(render(unread));
  const bad = await loaded();
  bad.s.readFails = true;
  bad.form.reset();
  await bad.form.load();
  const readFailed = render(bad.form);
  const failed = await loaded();
  failed.s.fail = { store: "align", status: 400, error: "No" };
  failed.form.field("alignment.style").pick("default");
  await failed.form.save();
  const saveFailed = render(failed.form);

  const where: Record<string, Set<string>> = {
    "frame:alignment#loading": reading,
    "frame:alignment#load-error": marks(readFailed),
    "frame:alignment#save-error": marks(saveFailed),
  };
  const missing = ALN.filter(([, it]) => !(where[it.to] ?? drawn).has(it.to)).map(([id, it]) => `${id} → ${it.to}`);
  assert.deepEqual(missing, []);
  assert.ok(!drawn.has("frame:alignment#loading") && !drawn.has("frame:alignment#load-error"), "a read form shows neither");
  assert.match(readFailed, /Couldn't read the alignment settings\.[\s\S]*Nothing was changed\./);
  assert.match(saveFailed, /Couldn't save the change\.[\s\S]*No\. Your saved setting is unchanged\./);
});

test("the sections are the brief's, in order, and every hint is today's, timing sentences included", async () => {
  const { form } = await loaded();
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["choices", "review", "connected", "defaults"]);
  assert.match(out, /<button type="button" class="button button-ghost"[^>]*>Reset Alignment to Defaults<\/button>/, "the unheaded last block's button");
  assert.deepEqual([...out.matchAll(/<h3 class="sec-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["Plan choices", "Adversarial review", "Connected settings"]);
  for (const words of [
    "Either way, nothing is built until you confirm a card. Reaches open chats at their next message.",
    "Applies to sessions you start after saving.",
  ]) {
    assert.ok(out.includes(words), words);
  }
  assert.ok(!/When work begins|How a plan reads|Added to a plan/.test(out), "none of J's sample captions");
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

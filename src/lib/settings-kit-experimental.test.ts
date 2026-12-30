// Settings → Experimental on the Settings kit: its one staged form over Sova's settings file
// (src/lib/settings-forms/experimental.ts) driven through createForm over a fake server of /api/settings, and its
// page (src/lib/settings-pages/experimental.ts) string-rendered by the kit's PageView for its section, hint and
// warning. Every parity item of the screen is checked by the generated R1 render test
// (src/lib/settings-kit-r1-experimental.test.ts, src/lib/settings-kit/r1.test.helper.ts).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { WebSettings } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { EXPERIMENTAL_FORM } from "./settings-forms/experimental";
import { PAGE } from "./settings-pages/experimental";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const { PageView, words, views, rowDrawers, tryAgain } = await loadR1Screen("experimental", {
  component: new URL("../components/ExperimentalSettings.tsx", import.meta.url),
  words: "EXPERIMENTAL_WORDS",
  views: "EXPERIMENTAL_VIEWS",
  rowDrawers: "EXPERIMENTAL_ROW_DRAWERS",
});

const settingsOf = (antigravity: boolean): WebSettings => ({
  experimental: { antigravity },
  alignment: { review: false },
  storage: { chatHomes: true },
});

/** The one route, GET/PUT /api/settings, with the server's whole answer and a refusal. */
function server(init: { antigravity?: boolean; readFails?: boolean; olderServer?: boolean } = {}) {
  const s = {
    antigravity: init.antigravity ?? false,
    puts: [] as unknown[],
    readFails: init.readFails ?? false,
    olderServer: init.olderServer ?? false,
    fail: null as null | { status: number; error: string },
  };
  const t: Transport = async (path, req) => {
    assert.equal(path, "/api/settings");
    if (s.readFails && !req?.method) return Response.json({ error: "boom" }, { status: 500 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push(body);
      if (s.fail) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (typeof body.experimental?.antigravity === "boolean") s.antigravity = body.experimental.antigravity;
    }
    if (s.olderServer) return Response.json({});
    return Response.json(settingsOf(s.antigravity));
  };
  return { s, t };
}

async function loaded(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(EXPERIMENTAL_FORM, t, plainCells);
  await form.load();
  return { s, form };
}

test("one form reads the server's answer (off for an older server) and writes the whole form in one PUT", async () => {
  const { s, form } = await loaded();
  assert.deepEqual(EXPERIMENTAL_FORM.settings.map((id) => form.field(id).value()), [false]);
  form.field("experimental.antigravity").pick(true);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [{ experimental: { antigravity: true } }]);
  assert.deepEqual(EXPERIMENTAL_FORM.settings.map((id) => form.field(id).saved()), [true]);
  assert.ok(!form.dirty());

  const older = await loaded({ olderServer: true });
  assert.deepEqual(EXPERIMENTAL_FORM.settings.map((id) => older.form.field(id).value()), [false], "an older server that omits the part reads as off");
});

test("a refusal keeps the edit and says the saved choice is unchanged", async () => {
  const { s, form } = await loaded({ antigravity: true });
  s.fail = { status: 400, error: "Expected experimental.antigravity to be a boolean" };
  form.field("experimental.antigravity").pick(false);
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: s.fail.error, partial: false, http: 400 });
  assert.deepEqual(form.error(), { message: s.fail.error, partial: false });
  assert.ok(form.dirty(), "the edit stays");
  assert.equal(form.field("experimental.antigravity").saved(), true, "what was saved did not change");
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** The page as the screen draws it, over a form of the test's. */
const render = (form: FormBinding<any>) => html(() => PageView({ page: PAGE, forms: [form], words, views, rowDrawers }));

test("the Features section, the intro, the hint and the warning are today's words; only Antigravity is left", async () => {
  const { form } = await loaded({ antigravity: true });
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["features"]);
  assert.deepEqual([...out.matchAll(/<h3 class="form-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["Features"]);
  assert.deepEqual(
    [...out.matchAll(/<legend class="form-legend">([\s\S]*?)<\/legend>/g)].map((m) => [...m[1]!.matchAll(/<span class="toggle-title">([^<]+)<\/span>/g)].map((t) => t[1])),
    [["Antigravity (Google)"]],
    "the one part of Features, headed by its switch row in the legend",
  );
  assert.match(out, /<p class="settings-intro" data-item="frame:experimental#intro">Unfinished features, off until you turn them on\.<\/p>/);
  for (const copy of [
    "Run chats, workers and team members on your Google AI plan through Google's Antigravity program (agy), installed and signed in on this computer. Sova never reads the sign-in.",
    "Google can suspend Antigravity access for uses its terms forbid. Sova keeps to them as it reads them, which Google hasn't confirmed: agy runs every reply itself and never retries one, and no background job runs on it.",
  ])
    assert.ok(out.includes(copy), copy);
  assert.match(out, /<span class="row-note row-note-warning" data-item="experimental\.antigravity#warning"><span class="icon icon-sm"[^>]*><\/span><span>Google can suspend Antigravity access/, "the risk line is its own line under the hint, with a warning icon");
  for (const gone of ["Team briefing", "How the coordinator briefs", "Hand a chat&#39;s plan to its workers", "Hand a chat's plan to its workers"])
    assert.ok(!out.includes(gone), `the retired control is gone: ${gone}`);
  assert.ok(!/Parallel tool calls|Parallel mode|Live canvas|Stored in/.test(out), "none of J's sample content");
});

test("a failed read shows the load error with Try Again, which reads the switch again and clears the banner", async () => {
  const { s, t } = server({ readFails: true });
  const form = createForm(EXPERIMENTAL_FORM, t, plainCells);
  await form.load();
  const failed = render(form);
  assert.match(failed, /data-item="frame:experimental#load-error"/);
  assert.match(failed, /Couldn't read the experimental settings\./);
  assert.match(failed, /Nothing was changed\./, "the screen's own unchanged words");
  assert.ok(!failed.includes("boom"), "the banner never says the server's error text (kit item 118)");
  assert.match(failed, /<button type="button" class="button button-sm">Try Again<\/button>/);
  assert.ok(failed.indexOf("frame:experimental#load-error") < failed.indexOf('<section class="form-section"'), "the failed-read banner sits at the top, before the sections");
  s.readFails = false;
  tryAgain(form)();
  for (let i = 0; i < 20 && !form.loaded(); i++) await new Promise((r) => setTimeout(r, 0));
  assert.ok(form.loaded(), "Try Again read the form again");
  assert.equal(form.loadError(), null);
  const back = render(form);
  assert.ok(!back.includes("frame:experimental#load-error"), "the banner is gone once read");
  assert.ok(!back.includes("Try Again"));
  assert.match(back, /data-item="experimental\.antigravity"/);
});

test("save failures use Experimental's words: the title, the reason and the unchanged choice", async () => {
  const message = "Expected experimental.antigravity to be a boolean.";
  const { s, form } = await loaded({ antigravity: true });
  s.fail = { status: 400, error: message };
  form.field("experimental.antigravity").pick(false);
  await form.save();
  const failed = render(form);
  assert.match(failed, /data-item="frame:experimental#save-error"/);
  assert.ok(failed.includes("Couldn't save the experimental settings."), "EXP-012's title");
  assert.ok(failed.includes(`${message} Your saved choice is unchanged.`), "the reason, then Experimental's unchanged sentence");
});

test("a failed save with no answer says Sova's sentence, never the browser's \"Failed to fetch\"", async () => {
  const { UNREACHABLE } = await import("./settings-kit/http");
  assert.equal(UNREACHABLE, "The Sova server isn't reachable.", "the app's own words (src/lib/api.ts)");
  const { t } = server();
  const down: Transport = async (path, req) => {
    if (req?.method === "PUT") throw new TypeError("Failed to fetch");
    return t(path, req);
  };
  const form = createForm(EXPERIMENTAL_FORM, down, plainCells);
  await form.load();
  form.field("experimental.antigravity").pick(true);
  await form.save();
  const failed = render(form);
  assert.ok(failed.includes("Couldn't save the experimental settings."), "EXP-012's title");
  assert.ok(failed.includes(`${UNREACHABLE} Your saved choice is unchanged.`), "Sova's sentence, then Experimental's unchanged choice");
  assert.ok(!failed.includes("Failed to fetch"), "the browser's words reached the save banner");
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("Antigravity Account shows inside Features by the saved value, never by the draft", async () => {
  const { experimentalForm } = await import("./experimental-draft");
  try {
    let stored = false;
    globalThis.fetch = (async (url: string | URL) => {
      assert.equal(String(url), "/api/settings");
      return Response.json(settingsOf(stored));
    }) as typeof fetch;
    experimentalForm.reset();
    await experimentalForm.load();
    assert.ok(!render(experimentalForm).includes("Antigravity Account"), "hidden while Antigravity is saved off");
    experimentalForm.field("experimental.antigravity").pick(true);
    assert.ok(!render(experimentalForm).includes("Antigravity Account"), "a draft on turns no link on before it is saved");

    experimentalForm.reset();
    stored = true;
    await experimentalForm.load();
    const on = render(experimentalForm);
    assert.match(on, /<div class="form-actions"><button type="button" class="button" data-local="Antigravity Account">Antigravity Account<\/button><\/div>/, "shown once saved on, inside Features");
    assert.ok(on.indexOf("Antigravity Account") > on.indexOf("experimental.antigravity"), "under the Antigravity switch");
  } finally {
    experimentalForm.reset();
  }
});

test("an edit joins the footer: gatedForms and dirtyForms hold Experimental, the footer names it, and Save Changes writes it", async () => {
  const { experimentalForm } = await import("./experimental-draft");
  const draft = await import("./settings-draft");
  try {
    let stored = false;
    const puts: unknown[] = [];
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      assert.equal(String(url), "/api/settings");
      if (init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)));
        stored = true;
      }
      return Response.json(settingsOf(stored));
    }) as typeof fetch;
    experimentalForm.reset();
    await experimentalForm.load();
    assert.ok(
      draft.gatedForms().some((f) => f.label === "Experimental" && f.tab === "experimental" && f.kit === true),
      "Experimental joins the footer: Save Changes, the unsaved dot and the close question read gatedForms/dirtyForms",
    );
    assert.ok(!draft.dirtyForms().some((f) => f.label === "Experimental"));
    experimentalForm.field("experimental.antigravity").pick(true);
    assert.deepEqual(draft.dirtyForms().map((f) => f.label), ["Experimental"], "an edit joins the footer's unsaved list");
    assert.equal(draft.footerStatus({ saving: false, dirty: draft.dirtyForms(), problem: null, failed: [], lastSaved: [] }), "Unsaved: Experimental");
    const saved = await draft.saveAllDrafts();
    assert.deepEqual(saved.saved.map((f) => f.label), ["Experimental"], "Save Changes writes Experimental through its own form");
    assert.equal(puts.length, 1);
    assert.equal(draft.footerStatus({ saving: false, dirty: draft.dirtyForms(), problem: null, failed: [], lastSaved: saved.saved }), "Saved Experimental.");
  } finally {
    experimentalForm.reset();
  }
});

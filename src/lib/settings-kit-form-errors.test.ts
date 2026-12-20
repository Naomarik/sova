// Run: pnpm test -- src/lib/settings-kit-form-errors.test.ts
// A form's failed and partial reads/writes in words: one covering banner for a multi-form page's failed reads
// (item 151, Models' case), R1's partial write state for every editable form (item 153), and the kit's single q14
// partial-save sentence on every partial save, on the row for an immediate form and never doubled (item 184).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, FormSpec, Page, SettingOnlyId, Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { elementsOf, textOf, bannerProblems, R1_NOTES, loadR1Screen, partialStatesFor, primerOver, textsOfMark, unsaidWords, type R1Sentences } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";
import type { AlignSettingsInfo, WebSettings } from "../../shared/protocol";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { EXPERIMENTAL_FORM } from "./settings-forms/experimental";
import { PAGE as ALIGNMENT_PAGE } from "./settings-pages/alignment";
import { PAGE as EXPERIMENTAL_PAGE } from "./settings-pages/experimental";

// ── item 151: multi-form failed read cover ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const kit = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const POLICY_SENTENCE = "The list below may not match the server. Nothing was changed.";
const LIMITS_SENTENCE = "The At once fields are off until they load. Nothing was changed.";

/** Models' words (feat/settings-models MODELS_WORDS), with item 151's declared cover. */
const MODELS_WORDS = Object.assign(
  (form: { label: string }) =>
    form.label === "Models"
      ? {
          readFailed: "Couldn't read the model policy",
          readUnchanged: POLICY_SENTENCE,
          saveFailed: "Couldn't save the model policy.",
          saveUnchanged: "Your saved policy is unchanged.",
        }
      : {
          readFailed: "Couldn't load the request limits.",
          readUnchanged: LIMITS_SENTENCE,
          saveFailed: "Couldn't save the request limits.",
          saveUnchanged: "Your saved limits are unchanged.",
        },
  { readFailedPage: "Couldn't read the model policy", readFailedCovers: ["Models"] },
);

async function failingForm(label: string, id: string): Promise<FormBinding<any>> {
  const spec = {
    screen: "models",
    label,
    save: "staged",
    settings: [id],
    read: async () => {
      throw new Error("boom");
    },
    write: async () => ({ ok: true, read: { values: {} } }),
  } as unknown as FormSpec<any>;
  const form = createForm(spec, async () => Response.json({}), plainCells);
  await form.load();
  return form;
}

const PAGE = { screen: "models", sections: [{ id: "providers-and-models", title: "Models and providers", items: [] }] } as unknown as Page<"models">;
const render = (forms: readonly FormBinding<any>[], words: unknown) =>
  html(() => kit.PageView({ page: PAGE, forms: forms as never, words: words as never }));
const bannerText = (out: string) => textOf(elementsOf(out, "frame:models#load-error")[0] ?? "");

test("item 151 (Models' case): both forms' reads failing show ONE banner with the policy's ONE sentence; only the limits failing shows the limits sentence", async () => {
  const policy = await failingForm("Models", "alignment.visuals");
  const limits = await failingForm("Request limits", "alignment.eagerness");
  // Both failing: the policy form ("Models") covers the limits form; one sentence, the policy's, and the page's title.
  const both = render([policy, limits], MODELS_WORDS);
  assert.equal(both.split('data-item="frame:models#load-error"').length - 1, 1, "one banner for the page");
  assert.ok(bannerText(both).includes("Couldn't read the model policy"), `the policy title is drawn: ${bannerText(both)}`);
  assert.ok(bannerText(both).includes(POLICY_SENTENCE), `the policy sentence is drawn: ${bannerText(both)}`);
  assert.ok(!bannerText(both).includes(LIMITS_SENTENCE), `the covered limits sentence is NOT drawn (one sentence only): ${bannerText(both)}`);
  assert.ok(!bannerText(both).includes("The At once fields are off until they load."), "no doubled body text");
  // Only the limits failing: the banners title and sentence are the limits form's (as master :1022-1033 shows).
  const good = await (async () => {
    const spec = {
      screen: "models",
      label: "Models",
      save: "staged",
      settings: ["alignment.visuals"],
      read: async () => ({ values: { "alignment.visuals": false } }),
      write: async () => ({ ok: true, read: { values: { "alignment.visuals": false } } }),
    } as unknown as FormSpec<any>;
    const form = createForm(spec, async () => Response.json({}), plainCells);
    await form.load();
    return form;
  })();
  const onlyLimits = render([good, limits], MODELS_WORDS);
  assert.ok(bannerText(onlyLimits).includes("Couldn't load the request limits."), `the limits title is drawn: ${bannerText(onlyLimits)}`);
  assert.ok(bannerText(onlyLimits).includes(LIMITS_SENTENCE), `the limits sentence is drawn: ${bannerText(onlyLimits)}`);
  assert.ok(!bannerText(onlyLimits).includes(POLICY_SENTENCE), "the policy sentence isn't drawn when the policy read did not fail");
  // Only the policy failing: the policy's own title and sentence.
  const onlyPolicy = render([policy, good], MODELS_WORDS);
  assert.ok(bannerText(onlyPolicy).includes("Couldn't read the model policy"));
  assert.ok(bannerText(onlyPolicy).includes(POLICY_SENTENCE));
  assert.ok(!bannerText(onlyPolicy).includes(LIMITS_SENTENCE));
});

test("item 151: without a declared cover, a multi-form page keeps joining its failed forms' sentences (opt-in)", async () => {
  const policy = await failingForm("Models", "alignment.visuals");
  const limits = await failingForm("Request limits", "alignment.eagerness");
  // The same words without the cover property on them.
  const noCover = Object.assign((f: { label: string }) => (MODELS_WORDS as unknown as (x: { label: string }) => unknown)(f), { readFailedPage: "Couldn't read the model policy" });
  const out = render([policy, limits], noCover);
  assert.ok(bannerText(out).includes(POLICY_SENTENCE) && bannerText(out).includes(LIMITS_SENTENCE), "left out, both sentences are joined as before");
});

test("item 151: R1's failed-read banner check requires the covering form's sentence and forbids a covered form's different one", () => {
  const sent = { readFailed: "Couldn't read it.", readUnchanged: "A.", saveFailed: "Couldn't save it.", saveUnchanged: "Unchanged.", savedWithNotes: "Saved, with notes.", savePartial: "Your other changes were saved." };
  const renders = (readOut: string, forbidden?: readonly string[]) =>
    ({
      ready: "",
      readFailed: { out: readOut, sentences: [sent], pageTitle: "Couldn't read it.", ...(forbidden ? { forbidden } : {}) },
      saveFailed: [],
      partials: [{ out: `<div data-item="frame:models#save-error">Couldn't save it. a reason. ${sent.savePartial}</div>`, sentences: sent, immediate: false }],
      savedWithNotes: { out: `<div data-item="frame:models#save-notes">Saved, with notes. ${R1_NOTES.join(" ")}</div>`, sentences: sent, immediate: false },
    }) as never;
  const banner = (text: string) => `<div data-item="frame:models#load-error">Couldn't read it. ${text}</div>`;
  assert.deepEqual(bannerProblems("models", renders(banner("A."), ["B."])), [], "the covering sentence alone passes");
  assert.deepEqual(bannerProblems("models", renders(banner("A. B."), ["B."])), ['the read-failed banner says a covered form\'s sentence "B." when another read covers it']);
  assert.ok(bannerProblems("models", renders(banner("B."), ["B."])).some((p) => p.includes(`the read-failed banner doesn't say "A."`)), "the covering sentence is still required");
});
}

// ── item 153: R1 partial write state ──
{
const component = new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url);
const KIT_SENTENCE = "Your other changes were saved.";

test("item 153 + 184: R1 draws a partial write state for every editable form (no opt-in) and its banner says the kit's q14 sentence", async () => {
  const { OPTIONS_SPECS, PER_FORM_WORDS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component, words: "PER_FORM_WORDS" });
  const { renderToString } = await import("solid-js/web");
  const page = { screen: "alignment", sections: [{ id: "all", title: "All", items: OPTIONS_SPECS.flatMap((sp) => sp.settings.map((row) => ({ row }))) }] };
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const render = (forms: readonly FormBinding<any>[]) => html(() => screen.PageView({ page: page as never, forms, words: PER_FORM_WORDS } as never));
  const states = await partialStatesFor("alignment", OPTIONS_SPECS, screen.sentencesOf, primerOver(render));
  assert.deepEqual(states.map((s) => s.form.label), ["Align file", "Review"], "one partial state per editable form, in order — no savePartial opt-in decides");
  for (const s of states) {
    assert.equal(s.sentences.savePartial, KIT_SENTENCE, "every form's sentences carry the kit's q14 sentence");
    assert.equal(s.immediate, false);
    assert.ok(s.out.includes(KIT_SENTENCE), `${s.form.label}'s partial banner says the kit's q14 sentence`);
    assert.ok(!s.out.includes("unchanged"), "a partial banner never says the saved setting is unchanged");
  }
  const sentences: R1Sentences = states[0]!.sentences;
  const base = {
    ready: "",
    readFailed: { out: "", sentences: [] },
    saveFailed: [],
    savedWithNotes: { out: `<div data-item="frame:alignment#save-notes">${sentences.savedWithNotes} ${R1_NOTES.join(" ")}</div>`, sentences, immediate: false },
  };
  assert.deepEqual(bannerProblems("alignment", { ...base, partials: states }), [], "each form's partial banner passes with the kit's sentence");
  // Fixture banners dropping the sentence are red, one line per form.
  const dropped = states.map((s) => ({ ...s, out: s.out.split(KIT_SENTENCE).join("") }));
  assert.deepEqual(
    bannerProblems("alignment", { ...base, partials: dropped }),
    states.map(() => `the partial save doesn't say "${KIT_SENTENCE}"`),
    "a partial banner dropping the kit's sentence is red",
  );
});

test("item 153: the quote lookup for #save-error reads the partial states' banners too (textsOfMark accepts several renders)", () => {
  const failed = `<div data-item="frame:alignment#save-error"><p>Couldn't save.</p><p>boom.</p></div>`;
  const partial = `<div data-item="frame:alignment#save-error"><p>Couldn't save.</p><p>One part landed. Your other changes were saved.</p></div>`;
  const texts = textsOfMark("frame:alignment#save-error", [failed, partial], []);
  assert.deepEqual(unsaidWords('"Your other changes were saved."', texts), [], "a quote only the partial banner says is found");
  assert.deepEqual(unsaidWords('"boom."', texts), []);
  assert.deepEqual(unsaidWords('"never said"', texts), ["never said"]);
});
}

// ── item 184: the kit's q14 partial-save sentence ──
{
const { renderToString } = await import("solid-js/web");
const align = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  words: "ALIGNMENT_WORDS",
  views: "ALIGNMENT_VIEWS",
  rowDrawers: "ALIGNMENT_ROW_DRAWERS",
});
const exp = await loadR1Screen("experimental", {
  component: new URL("../components/ExperimentalSettings.tsx", import.meta.url),
  words: "EXPERIMENTAL_WORDS",
  views: "EXPERIMENTAL_VIEWS",
  rowDrawers: "EXPERIMENTAL_ROW_DRAWERS",
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const banner = (out: string, mark: string) => {
  const m = new RegExp(`<div data-item="${mark}"><div class="banner banner-(\\w+)"[^>]*>.*?<p class="banner-title">(.*?)</p>(?:<p class="banner-body">(.*?)</p>)?`).exec(out);
  return m ? { tone: m[1], title: m[2], body: m[3] } : null;
};
const rowFailed = (out: string, mark: string): string => elementsOf(out, mark).map((el) => textOf(el)).join(" ");

/** Alignment's two routes: the mode's file and Sova's settings (a patch); `fail` refuses one store's write. */
function alignServer() {
  const s = {
    align: { version: 1, style: "pm", visuals: false } as AlignSettingsInfo["settings"],
    review: false,
    fail: null as null | { store: "align" | "web"; status: number; error: string },
  };
  const t: Transport = async (path, req) => {
    const store = path === "/api/settings/align" ? "align" : path === "/api/settings" ? "web" : null;
    if (!store) return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      if (s.fail?.store === store) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (store === "align") s.align = body;
      else s.review = body.alignment.review;
    }
    return store === "align" ? Response.json({ settings: s.align, file: "mode-align.json" }) : Response.json({ alignment: { review: s.review } });
  };
  return { s, t };
}

/** Experimental's one route, PUT /api/settings, failing as the server does when the plan hand-off file refuses. */
function experimentalServer() {
  const state = { antigravity: false, alignWorkerCard: false, on: false, mode: "all" as "all" | "one" };
  const settingsOf = (): WebSettings => ({
    experimental: { antigravity: state.antigravity, alignWorkerCard: state.alignWorkerCard },
    alignment: { review: false },
    storage: { chatHomes: true },
    teamBriefing: { on: state.on, mode: state.mode, file: "/agent/team-briefing.json" },
  });
  const t: Transport = async (path, req) => {
    assert.equal(path, "/api/settings");
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      // What the server writes before the plan hand-off's own file refuses: the settings file (and briefing).
      state.antigravity = body.experimental?.antigravity ?? state.antigravity;
      state.on = body.teamBriefing?.on ?? state.on;
      return Response.json(
        { error: "The file /agent/align-worker-card.json can't be read (Expected version 1.), so it is left as it is. The rest of this save was written.", partial: true },
        { status: 400 },
      );
    }
    return Response.json(settingsOf());
  };
  return { t };
}

/** A one-row staged/immediate form whose write answers partial with the given reason. */
async function partialForm(id: "alignment.visuals" | "general.summary-line", save: "staged" | "immediate", message: string) {
  const initial = id === "alignment.visuals" ? false : true;
  const spec: FormSpec<any> = {
    screen: id.slice(0, id.indexOf(".")) as FormSpec<any>["screen"],
    label: "Test form",
    save,
    settings: [id],
    read: async () => ({ values: { [id]: initial } }),
    write: async () => ({ ok: false, outcome: "failed", message, partial: true }),
  };
  const form = createForm(spec, (async () => Response.json({})) as Transport, plainCells);
  await form.load();
  form.field(id as SettingOnlyId).pick(!initial as never);
  await form.save();
  return form;
}

test("item 184 (q14): Alignment's two-file partial save reads the reason then 'Your other changes were saved.'", async () => {
  const { s, t } = alignServer();
  // Web route refuses after the align file landed: the two-file partial save.
  s.fail = { store: "web", status: 500, error: "disk full" };
  const form = createForm(ALIGNMENT_FORM, t, plainCells);
  await form.load();
  form.field("alignment.visuals").pick(true);
  form.field("alignment.review").pick(true);
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.equal(out.partial, true);
  const page = html(() =>
    align.PageView({ page: ALIGNMENT_PAGE, forms: [form], words: align.words, views: align.views, rowDrawers: align.rowDrawers } as never),
  );
  assert.equal(banner(page, "frame:alignment#save-error")?.title, "Couldn't save the change.");
  assert.equal(banner(page, "frame:alignment#save-error")?.body, "disk full. Your other changes were saved.", "the reason, then the kit's q14 sentence");
  assert.ok(!page.includes("unchanged"), "a partial save never says the saved setting is unchanged");
});

test("item 184 (q14): the other direction and a reason with its own full stop keep one full stop and add the sentence once", async () => {
  const { s, t } = alignServer();
  s.fail = { store: "align", status: 400, error: "Expected JSON body { version: 1, style, visuals, eagerness? }." };
  const form = createForm(ALIGNMENT_FORM, t, plainCells);
  await form.load();
  form.field("alignment.style").pick("default");
  form.field("alignment.review").pick(true);
  await form.save();
  const page = html(() =>
    align.PageView({ page: ALIGNMENT_PAGE, forms: [form], words: align.words, views: align.views, rowDrawers: align.rowDrawers } as never),
  );
  assert.equal(
    banner(page, "frame:alignment#save-error")?.body,
    "Expected JSON body { version: 1, style, visuals, eagerness? }. Your other changes were saved.",
    "one full stop after the reason, then the sentence",
  );
});

test("item 184: Experimental's server partial sentence is replaced by the kit's q14 sentence (no information lost)", async () => {
  const { t } = experimentalServer();
  const form = createForm(EXPERIMENTAL_FORM, t, plainCells);
  await form.load();
  form.field("experimental.antigravity").pick(true);
  form.field("experimental.plan-to-workers").pick(true);
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(out.partial, true);
  const page = html(() =>
    exp.PageView({ page: EXPERIMENTAL_PAGE, forms: [form], words: exp.words, views: exp.views, rowDrawers: exp.rowDrawers } as never),
  );
  assert.equal(
    banner(page, "frame:experimental#save-error")?.body,
    "The file /agent/align-worker-card.json can't be read (Expected version 1.), so it is left as it is. Your other changes were saved.",
    "the refusal's own reason, then the kit's q14 sentence (the server's 'rest of this save was written' replaced, not doubled)",
  );
});

test("item 184: the kit's sentence is never doubled where a reason already ends with similar words, and a screen cannot opt out", async () => {
  const page = { screen: "alignment", sections: [{ id: "all", items: [{ row: "alignment.visuals" }] }] } as never;
  const render = (form: unknown, words: unknown = { readFailed: "Couldn't read." }) =>
    html(() => align.PageView({ page, forms: [form], words } as never));
  for (const [reason, body] of [
    ["one part didn't land", "one part didn't land. Your other changes were saved."],
    ["one part didn't land.", "one part didn't land. Your other changes were saved."],
    ["Did it save?", "Did it save? Your other changes were saved."],
    ["The file can't be read. The rest of this save was written.", "The file can't be read. The rest of this save was written."],
    ["The file can't be read. The rest of this save was written", "The file can't be read. The rest of this save was written."],
    ["Saved in part. Your other changes were saved.", "Saved in part. Your other changes were saved."],
    ["Your other changes were saved", "Your other changes were saved."],
  ] as const) {
    const form = await partialForm("alignment.visuals", "staged", reason);
    assert.equal(banner(render(form), "frame:alignment#save-error")?.body, body, `reason: ${reason}`);
  }
  // A screen passing the retired savePartial opt-in cannot change the kit's sentence.
  const form = await partialForm("alignment.visuals", "staged", "one part didn't land");
  const legacy = { readFailed: "Couldn't read.", saveFailed: "Couldn't save.", savePartial: "Your review changes were saved." };
  assert.equal(
    banner(render(form, legacy), "frame:alignment#save-error")?.body,
    "one part didn't land. Your other changes were saved.",
    "the kit's sentence is the default for every partial save; a screen's savePartial words are ignored",
  );
});

test("item 184: an immediate form's partial save says the reason and the kit sentence on its row, and draws no page banner", async () => {
  const form = await partialForm("general.summary-line", "immediate", "one part didn't land");
  const page = { screen: "general", sections: [{ id: "all", items: [{ row: "general.summary-line" }] }] } as never;
  const out = html(() => align.PageView({ page, forms: [form], words: { readFailed: "Couldn't read." } } as never));
  assert.equal(banner(out, "frame:general#save-error"), null, "an immediate form's partial save is said once, on its row");
  assert.equal(rowFailed(out, "general.summary-line#failed"), "one part didn't land. Your other changes were saved.");
});

test("item 184: R1 requires the kit's q14 sentence on every partial save, on the row for an immediate form, and no form opts out", async () => {
  const component = new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url);
  const { OPTIONS_SPECS, OWN_WORDS } = await import("./settings-kit/r1-options.test.helper");
  const { renderToString: rts } = await import("solid-js/web");
  const screen = await loadR1Screen("alignment", { component, words: "OWN_WORDS" });
  assert.equal(screen.sentencesOf({} as never).savePartial, "Your other changes were saved.", "R1's sentences always carry the kit's q14 sentence (OWN_WORDS sets none)");
  const page = { screen: "alignment", sections: [{ id: "all", title: "All", items: OPTIONS_SPECS.flatMap((sp) => sp.settings.map((row) => ({ row }))) }] };
  const render = (forms: readonly unknown[]) => rts((() => screen.PageView({ page: page as never, forms, words: OWN_WORDS } as never)) as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const states = await partialStatesFor("alignment", OPTIONS_SPECS, screen.sentencesOf, primerOver(render));
  assert.deepEqual(states.map((s) => s.form.label), ["Align file", "Review"], "a partial state is drawn for every form, not only one declaring an opt-in");
  for (const s of states) assert.match(s.out, /Your other changes were saved\./, `${s.form.label}'s partial banner says the kit's q14 sentence`);
  const sentences = states[0]!.sentences;
  const base = {
    ready: "",
    readFailed: { out: "", sentences: [] },
    saveFailed: [],
    savedWithNotes: { out: `<div data-item="frame:alignment#save-notes">${sentences.savedWithNotes} ${R1_NOTES.join(" ")}</div>`, sentences, immediate: false },
  };
  assert.deepEqual(bannerProblems("alignment", { ...base, partials: states }), [], "every partial banner passes with the kit's sentence");
  const dropped = states.map((s) => ({ ...s, out: s.out.split(sentences.savePartial).join("") }));
  assert.deepEqual(
    bannerProblems("alignment", { ...base, partials: dropped }),
    states.map(() => `the partial save doesn't say "${sentences.savePartial}"`),
    "a partial banner dropping the kit's sentence is red for every form",
  );
});
}

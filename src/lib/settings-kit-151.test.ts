// Run: pnpm test -- src/lib/settings-kit-151.test.ts
// Item 151 (Models): a multi-form page may declare which failed read covers the others (plain data
// `readFailedCovers` on its words: form labels in precedence order), so ONE banner with ONE sentence shows as today's
// Models does: both forms failing shows the model policy's sentence alone (SettingsDialog.tsx:813-827 on master);
// only the limits failing shows the limits sentence (master :1022-1033). Red first: both failing doubled the body
// with the limits sentence too.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, FormSpec, Page } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { elementsOf, textOf, bannerProblems, R1_NOTES } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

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

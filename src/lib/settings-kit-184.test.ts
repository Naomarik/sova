// Run: pnpm test -- src/lib/settings-kit-184.test.ts
// Item 184 (q14): every partial-save banner reads "<reason>. Your other changes were saved." — the kit's default for
// ANY partial save, with no per-form opt-in (savePartial is retired); never doubled when the reason already ends with
// similar words, and the reason's own full stop is kept (no double period).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignSettingsInfo, WebSettings } from "../../shared/protocol";
import type { FormSpec, SettingOnlyId, Transport } from "../../shared/settings-kit";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { EXPERIMENTAL_FORM } from "./settings-forms/experimental";
import { PAGE as ALIGNMENT_PAGE } from "./settings-pages/alignment";
import { PAGE as EXPERIMENTAL_PAGE } from "./settings-pages/experimental";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { bannerProblems, elementsOf, loadR1Screen, partialStatesFor, primerOver, R1_NOTES, textOf } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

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

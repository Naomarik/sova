// The Settings kit's page banners (src/components/form/page.tsx), rendered with Solid's SSR build over real forms
// (src/lib/settings-kit/form.ts) on a fake server: a failed read at the top with its reason, a failed save in the
// screen's words or the kit's, "Saved, with notes." while a landed save's notes stand, and an immediate form that
// says its failure on the row only.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, FormRead, FormSpec, Page, SettingOnlyId, Transport, Values } from "../../shared/settings-kit";
import type { PageViewWords, View } from "../components/form/page";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { readRoute, route } from "./settings-kit/http";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const kit = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
// Item 138: a page drawing a model row passes its drawer (ModelRow's own module); this test's fixtures draw one.
const modelRow = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const groupDrawer = await importSsr(new URL("../components/form/group.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

/** A server holding one document; `refuse` refuses a write in those words, `notes` are what a landed write says. */
function fakeServer(doc: Record<string, unknown>) {
  const s = { doc: { ...doc }, readFails: null as string | null, refuse: null as string | null, notes: [] as string[] };
  const t: Transport = async (_path, init) => {
    if (!init?.method) return s.readFails ? Response.json({ error: s.readFails }, { status: 500 }) : Response.json(s.doc);
    if (s.refuse) return Response.json({ error: s.refuse }, { status: 400 });
    s.doc = JSON.parse(String(init.body));
    return Response.json(s.doc);
  };
  return { s, t };
}

function specOf<Ids extends SettingOnlyId>(ids: readonly Ids[], save: FormSpec<Ids>["save"], s: { notes: string[] }): FormSpec<Ids> {
  const toRead = (doc: Record<string, unknown>): FormRead<Ids> => ({ values: Object.fromEntries(ids.map((id) => [id, doc[id]])) as Values<Ids> });
  return {
    screen: ids[0]!.slice(0, ids[0]!.indexOf(".")) as FormSpec<Ids>["screen"],
    label: "Test form",
    save,
    settings: ids,
    read: async (t) => toRead(await readRoute<Record<string, unknown>>(t, "/api/x")),
    async write(t, next) {
      const a = await route<Record<string, unknown>>(t, "/api/x", { method: "PUT", body: next });
      return a.ok ? { ok: true, read: toRead(a.body), notes: [...s.notes] } : { ok: false, outcome: a.outcome, message: a.message, partial: false, status: a.status };
    },
  };
}

const ALIGN: Page<"alignment"> = { screen: "alignment", sections: [{ id: "choices", title: "Plan choices", items: [{ row: "alignment.visuals" }] }] };
const GENERAL: Page<"general"> = { screen: "general", sections: [{ id: "lines", title: "Lines", items: [{ row: "general.summary-line" }] }] };
const render = (page: Page<any>, form: FormBinding<any>, words: object = { readFailed: "Couldn't read the test settings." }) =>
  html(() => kit.PageView({ page, forms: [form], words, rowDrawers: { model: modelRow.MODEL_ROW_DRAWER } }));
/** The banner under a mark: its tone, title and body. */
const banner = (out: string, mark: string) => {
  const m = new RegExp(`<div data-item="${mark}"><div class="banner banner-(\\w+)"[^>]*>.*?<p class="banner-title">(.*?)</p>(?:<p class="banner-body">(.*?)</p>)?`).exec(out);
  return m ? { tone: m[1], title: m[2], body: m[3] } : null;
};

async function staged() {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  const form = createForm(specOf(["alignment.visuals"], "staged", s), t, plainCells);
  await form.load();
  return { s, form };
}

test("a view gets the page's context: its forms, and whether it is reading them now (item 22)", async () => {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  const form = createForm(specOf(["alignment.visuals"], "staged", s), t, plainCells);
  const page: Page<"alignment"> = { screen: "alignment", sections: [{ id: "own", title: "Own", items: [{ view: "probe", parts: ["frame:alignment#probe"] }] }] };
  const probe: View = (ctx) => `${ctx.forms.length} ${ctx.reading() ? "reading" : "read"} ${ctx.forms[0]!.screen}`;
  const draw = () => html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read the test settings." }, views: { probe } }));
  assert.equal(draw().includes("1 reading alignment"), true, `a view sees the forms and that they are reading now: ${draw()}`);
  await form.load();
  assert.equal(draw().includes("1 read alignment"), true, `once read, its context says so: ${draw()}`);
  // A view written with no parameters still fits (fewer parameters are assignable).
  const plain: View = () => "own line";
  assert.match(html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read the test settings." }, views: { probe: plain } })), /own line/);
});

// Item 85: a page with more than one form names `readFailedPage`; a page with one form needs none.
type F1 = FormBinding<any>;
export const ONE_FORM_WORDS: PageViewWords<readonly [F1]> = { readFailed: "Couldn't read the alignment settings." };
export const TWO_FORM_WORDS: PageViewWords<readonly [F1, F1]> = { readFailed: "Couldn't read it.", readFailedPage: "Couldn't load the alignment settings." };
// @ts-expect-error a page with more than one form names readFailedPage: its one failed-read banner's title
export const TWO_FORM_WORDS_MISSING: PageViewWords<readonly [F1, F1]> = { readFailed: "Couldn't read it." };

test("item 92: ending a visit clears a form's save error and keeps its draft and Changed mark", async () => {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  const form = createForm(specOf(["alignment.visuals"], "staged", s), t, plainCells);
  await form.load();
  form.field("alignment.visuals").pick(true);
  s.refuse = "Couldn't save the align file";
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(form.error()?.message, "Couldn't save the align file");
  assert.equal(form.field("alignment.visuals").dirty(), true);
  kit.endVisit([form]);
  assert.equal(form.error(), null, "the visit's end clears the form's save error");
  assert.equal(form.field("alignment.visuals").value(), true, "the draft stays");
  assert.equal(form.field("alignment.visuals").dirty(), true, "Changed stays");
  const rendered = html(() => kit.PageView({ page: ALIGN, forms: [form], words: { readFailed: "Couldn't read it." } }));
  assert.equal(rendered.split('data-item="frame:alignment#save-error"').length - 1, 0, "no stale save-failed banner shows");
});

test("several forms fail to read: ONE load-error banner for the page, titled by readFailedPage, with ONE Try Again that reads every failed form (item 85)", async () => {
  const a = fakeServer({ "alignment.visuals": false });
  const b = fakeServer({ "alignment.eagerness": "eager" });
  a.s.readFails = "The align file is unreadable";
  b.s.readFails = "The Sova settings file is unreadable";
  const formA = createForm(specOf(["alignment.visuals"], "staged", a.s), a.t, plainCells);
  const formB = createForm(specOf(["alignment.eagerness"], "staged", b.s), b.t, plainCells);
  await Promise.all([formA.load(), formB.load()]);
  const page: Page<"alignment"> = { screen: "alignment", sections: [{ id: "choices", title: "Plan choices", items: [{ row: "alignment.visuals" }] }] };
  const words = { readFailed: "Couldn't read the alignment settings.", readFailedPage: "Couldn't load the alignment settings." };
  const out = html(() => kit.PageView({ page, forms: [formA, formB], words }));
  assert.equal(out.split('data-item="frame:alignment#load-error"').length - 1, 1, "one banner for the page");
  assert.equal(banner(out, "frame:alignment#load-error")?.title, "Couldn't load the alignment settings.", "the page's own readFailedPage title");
  assert.equal(banner(out, "frame:alignment#load-error")?.body, "Nothing was changed.", "the screen's own unchanged words only, never the server's text");
  assert.ok(!out.includes("The align file is unreadable") && !out.includes("The Sova settings file is unreadable"), "no server text reached the banner");
  assert.equal((out.match(/>Try Again<\/button>/g) ?? []).length, 1, "one Try Again");
  // Try Again reads every failed form again; once both reads land the banner is gone.
  a.s.readFails = null;
  b.s.readFails = null;
  kit.tryAgainFailed([formA, formB])();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(formA.loadError(), null, "the first form read again");
  assert.equal(formB.loadError(), null, "the second form read again");
  const after = html(() => kit.PageView({ page, forms: [formA, formB], words }));
  assert.equal(after.split('data-item="frame:alignment#load-error"').length - 1, 0, "the banner is gone once both read");
});

test("item 85b: with exactly ONE failed form the banner takes that form's own readFailed words; readFailedPage only when two or more failed", async () => {
  const a = fakeServer({ "alignment.visuals": false });
  const b = fakeServer({ "alignment.eagerness": "eager" });
  a.s.readFails = "The align file is unreadable";
  const formA = createForm(specOf(["alignment.visuals"], "staged", a.s), a.t, plainCells);
  const formB = createForm(specOf(["alignment.eagerness"], "staged", b.s), b.t, plainCells);
  await Promise.all([formA.load(), formB.load()]);
  const page: Page<"alignment"> = { screen: "alignment", sections: [{ id: "choices", title: "Plan choices", items: [{ row: "alignment.visuals" }] }] };
  const words = { readFailed: "Couldn't read the alignment settings.", readFailedPage: "Couldn't load the alignment settings." };
  const one = html(() => kit.PageView({ page, forms: [formA, formB], words }));
  assert.equal(one.split('data-item="frame:alignment#load-error"').length - 1, 1, "still one banner");
  assert.equal(banner(one, "frame:alignment#load-error")?.title, "Couldn't read the alignment settings.", "one failed form: that form's own title, never the page title");
  assert.equal(banner(one, "frame:alignment#load-error")?.body, "Nothing was changed.", "the screen's own unchanged words only, never the server's text");
  // The second form also failing: now two failed, the page's own readFailedPage is the title.
  b.s.readFails = "The Sova settings file is unreadable";
  await formB.load();
  const two = html(() => kit.PageView({ page, forms: [formA, formB], words }));
  assert.equal(two.split('data-item="frame:alignment#load-error"').length - 1, 1, "still one banner");
  assert.equal(banner(two, "frame:alignment#load-error")?.title, "Couldn't load the alignment settings.", "two failed forms: the page's readFailedPage title");
});

test("two forms failing: the one banner says its unchanged words once, never the server's reasons", async () => {
  const a = fakeServer({ "alignment.visuals": false });
  const b = fakeServer({ "alignment.eagerness": "eager" });
  a.s.readFails = "The settings file is unreadable";
  b.s.readFails = "The settings file is unreadable";
  const formA = createForm(specOf(["alignment.visuals"], "staged", a.s), a.t, plainCells);
  const formB = createForm(specOf(["alignment.eagerness"], "staged", b.s), b.t, plainCells);
  await Promise.all([formA.load(), formB.load()]);
  const page: Page<"alignment"> = { screen: "alignment", sections: [{ id: "choices", title: "Plan choices", items: [{ row: "alignment.visuals" }] }] };
  const out = html(() => kit.PageView({ page, forms: [formA, formB], words: { readFailed: "Couldn't read the alignment settings.", readFailedPage: "Couldn't load the alignment settings." } }));
  const body = banner(out, "frame:alignment#load-error")?.body ?? "";
  assert.equal(body, "Nothing was changed.", "one copy of the unchanged words");
  assert.ok(!out.includes("The settings file is unreadable"), "no server reason drew");
});

test("item 118: the read-failed banner says the screen's own declared words only, never the server's error text", async () => {
  const a = fakeServer({ "alignment.visuals": false });
  const secret = "EACCES: permission denied, open '/secret/place/mcp.json'";
  a.s.readFails = secret;
  const form = createForm(specOf(["alignment.visuals"], "staged", a.s), a.t, plainCells);
  await form.load();
  assert.equal(form.loadError(), secret, "the form keeps the server's reason for its own state");
  const out = render(ALIGN, form, { readFailed: "Couldn't read the MCP servers." });
  assert.equal(banner(out, "frame:alignment#load-error")?.title, "Couldn't read the MCP servers.");
  assert.equal(banner(out, "frame:alignment#load-error")?.body, "Nothing was changed.");
  assert.ok(!out.includes(secret), "the server's error text reached the banner");
  assert.ok(!out.includes("EACCES") && !out.includes("mcp.json") && !out.includes("permission denied"), "any part of the server's text reached the page");
  const own = render(ALIGN, form, { readFailed: "Couldn't read your profiles.", readUnchanged: "Your profiles are unchanged." });
  assert.deepEqual(banner(own, "frame:alignment#load-error"), { tone: "error", title: "Couldn't read your profiles.", body: "Your profiles are unchanged." });
});

test("item 21: a { switch } group draws the switch row once in its legend with its copy, and section/group where tags derive from the declarations", async () => {
  const { s, t } = fakeServer({ "alignment.visuals": false, "alignment.eagerness": "eager", "alignment.review": false, "alignment.style": "pm" });
  const form = createForm(specOf(["alignment.visuals", "alignment.eagerness", "alignment.review", "alignment.style"], "staged", s), t, plainCells);
  await form.load();
  const page: Page<"alignment"> = {
    screen: "alignment",
    sections: [
      {
        id: "features",
        title: "Features",
        items: [
          {
            group: { switch: "alignment.visuals" },
            copy: { hint: "Draw a wireframe or a flow when it helps." },
            hint: "Shared line for the group.",
            items: [
              {
                row: "alignment.eagerness",
                copy: { hint: "Either way, nothing is built until you confirm a card.", choices: { eager: { label: "Eager" }, careful: { label: "Careful" } } },
              },
            ],
          },
          { group: "Adversarial review", items: [{ row: "alignment.review", copy: { hint: "Review switch hint.", notes: { warning: "Review warning." } } }] },
          { group: "Mixed places", items: [{ row: "alignment.review" }, { row: "alignment.style", copy: { hint: "How the plan reads.", choices: { "default": { label: "Technical" }, simplified: { label: "Simplified" }, pm: { label: "Project manager" } } } }] },
        ],
      },
    ],
  };
  const draw = () => html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read." }, rowDrawers: { group: groupDrawer.GROUP_DRAWER } }));
  const out = draw();
  assert.equal(out.split('data-item="alignment.visuals"').length - 1, 1, "the switch is drawn once, in its group's legend, never also as a row inside the group");
  const legends = [...out.matchAll(/<legend class="form-legend">([\s\S]*?)<\/legend>/g)].map((m) => m[0]);
  const group = legends.find((l) => l.includes("alignment.visuals")) ?? "";
  assert.match(group, /<div class="field form-switch row-switch" data-item="alignment\.visuals"[^>]*>/);
  assert.match(group, /<span class="toggle-title">[\s\S]*Draw when it helps/);
  assert.match(group, /role="switch"/);
  assert.match(group, /Draw a wireframe or a flow when it helps\./, "the switch's copy hint draws in the legend");
  assert.match(group, /<span class="settings-scope">This computer<\/span>/, "the group's derived where tag sits beside its legend");
  assert.ok(out.includes('<p class="field-hint">Shared line for the group.</p>'), "the group's own hint stays under the legend");
  assert.match(out, /data-item="alignment\.eagerness"/, "the group body draws under the head");
  assert.match(out, /Review switch hint\./);
  assert.match(out, /Review warning\./, "the row's notes draw");
  const review = legends.find((l) => l.includes("Adversarial review")) ?? "";
  assert.match(review, /<span class="settings-scope">This host<\/span>/);
  const mixed = legends.find((l) => l.includes("Mixed places")) ?? "";
  assert.ok(mixed.length > 0);
  assert.doesNotMatch(mixed, /class="settings-scope"/, "items that disagree on the place draw no tag");
  assert.match(out, /<span class="settings-scope" data-when><\/span>/, "the section mixes two places: no section tag");
});

test("item 21: a section's where tag draws in settings-scope, follows the live syncing answer, and is omitted when the screen head says the same place", async () => {
  const { s, t } = fakeServer({ "general.chat-homes": [], "general.agent-cpu": 2, "general.summary-line": false });
  const form = createForm(specOf(["general.chat-homes", "general.agent-cpu", "general.summary-line"], "immediate", s), t, plainCells, { available: () => true });
  await form.load();
  const page: Page<"general"> = {
    screen: "general",
    sections: [
      { id: "host", title: "Host", items: [{ row: "general.chat-homes" }, { row: "general.agent-cpu" }] },
      { id: "browser", title: "Browser", items: [{ row: "general.summary-line" }] },
    ],
  };
  const draw = (syncing?: (c: "settings" | "themes" | "extensions" | "logins") => boolean) =>
    html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read." }, ...(syncing ? { syncing } : {}) }));
  const unsynced = draw();
  assert.match(unsynced, /<span class="settings-scope" data-when>This host<\/span>/, "chat-homes and agent-cpu are both on this host, neither synced");
  assert.match(unsynced, /<span class="settings-scope" data-when>This browser<\/span>/);
  const synced = draw((c) => c === "settings");
  assert.match(synced, /<span class="settings-scope" data-when><\/span>/, "web syncs and agent-cpu does not: the Host section's items disagree on synced");
  assert.match(synced, /<span class="settings-scope" data-when>This browser<\/span>/);
  // A screen whose head says the same place suppresses the section's tag: Search's one setting is on This host.
  const { s: ss, t: tt } = fakeServer({ "search.local-service": false });
  const sform = createForm(specOf(["search.local-service"], "immediate", ss), tt, plainCells);
  await sform.load();
  const searchPage: Page<"search"> = { screen: "search", sections: [{ id: "service", title: "Local search service", items: [{ row: "search.local-service" }] }] };
  const searchOut = html(() => kit.PageView({ page: searchPage, forms: [sform], words: { readFailed: "Couldn't read." } }));
  assert.match(searchOut, /<span class="settings-scope" data-when><\/span>/, "the head already says This host: the section adds no tag");
});

test("item 59: a titled section draws its live suffix view inside the same heading; no title, no suffix; a missing view throws", async () => {
  const { form } = await staged();
  const page: Page<"alignment"> = {
    screen: "alignment",
    sections: [
      { id: "sources", title: "Sources", suffix: "sources-count", items: [] },
      { id: "bare", suffix: "sources-count", items: [] },
    ],
  };
  const views = { "sources-count": () => " · 4" };
  const out = html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read it." }, views }));
  const heading = /<h3[^>]*data-item="frame:alignment#section-sources"[^>]*>[\s\S]*?<\/h3>/.exec(out)?.[0] ?? "";
  assert.match(heading, /id="settings-alignment-sources-title"/);
  assert.match(heading, /Sources/);
  assert.match(heading, / · 4/);
  assert.equal((out.match(/id="settings-alignment-bare-title"/g) ?? []).length, 0, "no title, no heading, no suffix");
  assert.throws(
    () => html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read it." }, views: {} })),
    /settings kit: alignment's page names the view sources-count, which the screen doesn't draw/,
  );
  // The suffix view gets the page's context (item 22).
  const probePage: Page<"alignment"> = { screen: "alignment", sections: [{ id: "sources", title: "Sources", suffix: "sources-count", items: [] }] };
  const probe = html(() =>
    kit.PageView({
      page: probePage,
      forms: [form],
      words: { readFailed: "Couldn't read it." },
      views: { "sources-count": (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => ` · ${ctx.forms.length} ${ctx.reading() ? "reading" : "read"}` },
    }),
  );
  assert.match(probe, /Sources · 1 read/);
});

test("a failed read: its banner is the page's first part, in the screen's own words only (never the server's), with Try Again", async () => {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  s.readFails = "The settings file is unreadable";
  const form = createForm(specOf(["alignment.visuals"], "staged", s), t, plainCells);
  await form.load();
  const out = render(ALIGN, form);
  assert.deepEqual(banner(out, "frame:alignment#load-error"), { tone: "error", title: "Couldn't read the test settings.", body: "Nothing was changed." });
  assert.ok(!out.includes("The settings file is unreadable"), "the server's reason is not drawn");
  assert.ok(out.indexOf("frame:alignment#load-error") < out.indexOf("data-section="), "above the sections");
  assert.match(out, /<button[^>]*>Try Again<\/button>/);
  const own = render(ALIGN, form, { readFailed: "Couldn't read your profiles.", readUnchanged: "Your profiles are unchanged." });
  assert.equal(banner(own, "frame:alignment#load-error")?.body, "Your profiles are unchanged.");
});

test("a failed save: after the sections, in the kit's words or the screen's own", async () => {
  const { s, form } = await staged();
  s.refuse = "Visuals can't change while a card is open";
  form.field("alignment.visuals").pick(true);
  await form.save();
  const out = render(ALIGN, form);
  assert.deepEqual(banner(out, "frame:alignment#save-error"), { tone: "error", title: "Couldn't save the change.", body: "Visuals can't change while a card is open. Your saved setting is unchanged." });
  assert.ok(out.indexOf("frame:alignment#save-error") > out.lastIndexOf("data-section="), "below the sections");
  const own = render(ALIGN, form, { readFailed: "x", saveFailed: "Couldn't save the experimental settings.", saveUnchanged: "Your experiments are unchanged." });
  assert.deepEqual(banner(own, "frame:alignment#save-error"), {
    tone: "error",
    title: "Couldn't save the experimental settings.",
    body: "Visuals can't change while a card is open. Your experiments are unchanged.",
  });
});

test("Saved, with notes.: a warning, one line per note, while nothing is unsaved; none for a save that said nothing", async () => {
  const { s, form } = await staged();
  s.notes = ["Open chats pick it up at their next message.", "The align mode reloads."];
  form.field("alignment.visuals").pick(true);
  await form.save();
  const out = render(ALIGN, form);
  assert.deepEqual(banner(out, "frame:alignment#save-notes"), {
    tone: "warn",
    title: "Saved, with notes.",
    body: "Open chats pick it up at their next message.<br>The align mode reloads.",
  });
  assert.ok(out.indexOf("frame:alignment#save-notes") > out.lastIndexOf("data-section="), "below the sections");
  form.field("alignment.visuals").pick(false);
  assert.doesNotMatch(render(ALIGN, form), /#save-notes/, "an edit makes it old news");
  s.notes = [];
  await form.save();
  assert.doesNotMatch(render(ALIGN, form), /#save-notes/, "landed, and said nothing");
});

test("an immediate form says a failed change on its row (<id>#failed) and draws no page save-error banner", async () => {
  const { s, t } = fakeServer({ "general.summary-line": false });
  const form = createForm(specOf(["general.summary-line"], "immediate", s), t, plainCells);
  await form.load();
  s.refuse = "Summary lines are off on this host";
  form.field("general.summary-line").pick(true);
  await form.save();
  assert.equal(form.error()?.message, "Summary lines are off on this host", "the form holds the failure");
  const out = render(GENERAL, form);
  assert.match(out, /data-item="general\.summary-line#failed"[^>]*>Summary lines are off on this host\.</, "said on the row");
  assert.doesNotMatch(out, /#save-error/, "and not again on the page");
});

test("a titled section's heading draws its mark frame:<screen>#section-<id>; an untitled section draws no heading mark (item 30)", async () => {
  const { form } = await staged();
  const out = render(ALIGN, form);
  assert.match(out, /<h3 class="form-title" id="settings-alignment-choices-title" data-item="frame:alignment#section-choices" tabindex="-1">Plan choices<\/h3>/);
  const untitled: Page<"alignment"> = { screen: "alignment", sections: [{ id: "opening", items: [{ row: "alignment.visuals" }] }] };
  const bare = render(untitled, form);
  assert.doesNotMatch(bare, /frame:alignment#section-opening/, "an untitled section has no heading to mark");
  assert.doesNotMatch(bare, /<h3 class="form-title"/);
});

test("no answer at all (a fetch TypeError): the banners say Sova's own words, never the browser's \"Failed to fetch\"", async () => {
  const { UNREACHABLE } = await import("./settings-kit/http");
  assert.equal(UNREACHABLE, "The Sova server isn't reachable.", "the app's own words (src/lib/api.ts)");
  const { s, t } = fakeServer({ "alignment.visuals": false });
  let down = true;
  const offline: Transport = async (path, init) => {
    if (down) throw new TypeError("Failed to fetch");
    return t(path, init);
  };
  const form = createForm(specOf(["alignment.visuals"], "staged", s), offline, plainCells);
  await form.load();
  const read = render(ALIGN, form);
  assert.deepEqual(banner(read, "frame:alignment#load-error")?.body, "Nothing was changed.");
  assert.ok(!read.includes("Failed to fetch") && !read.includes("The Sova server isn't reachable."), "only the screen's own words reached the read banner");
  // Read, then the server goes away before the save.
  down = false;
  await form.load();
  down = true;
  form.field("alignment.visuals").pick(true);
  await form.save();
  const saved = render(ALIGN, form);
  assert.deepEqual(banner(saved, "frame:alignment#save-error")?.body, "The Sova server isn't reachable. Your saved setting is unchanged.");
  assert.ok(!saved.includes("Failed to fetch"), "the browser's words reached the save banner");
  // Another transport error keeps its own words (the proof's in-process app).
  const { route } = await import("./settings-kit/http");
  const r = await route(async () => {
    throw new Error("the app threw");
  }, "/api/x");
  assert.deepEqual(r, { ok: false, outcome: "failed", message: "the app threw" });
});

test("a refused save a drawn row says: the row carries the reason and its words (role alert, #refused), and the page banner keeps its title alone", async () => {
  const { t } = fakeServer({});
  const saved = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" } as const;
  const reason = "Fallback model: that model is off for subagents";
  const spec: FormSpec<"decisions.fallback"> = {
    screen: "decisions",
    label: "Decisions",
    save: "staged",
    settings: ["decisions.fallback"],
    read: async () => ({ values: { "decisions.fallback": saved } }),
    write: async () => ({ ok: false, outcome: "refused", message: reason, partial: false, setting: "decisions.fallback" }),
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  form.field("decisions.fallback").pick(null);
  await form.save();
  assert.equal(form.error()?.setting, "decisions.fallback");
  const pageWith = (copy: object): Page<"decisions"> => ({ screen: "decisions", sections: [{ id: "fallback", title: "Fallback", items: [{ row: "decisions.fallback", copy: copy as never }] }] });
  const words = { readFailed: "Couldn't read the decision settings.", saveFailed: "Couldn't save the decision settings.", saveUnchanged: "Your saved settings are unchanged." };
  // The row says it: "<reason sentence> <refused>" under <id>#refused with role alert; the banner keeps its title alone.
  const withRefused = render(pageWith({ picker: "worker", refused: "Your saved fallback model is unchanged." }), form, words);
  assert.match(
    withRefused,
    /<span class="field-error row-refused" role="alert" data-item="decisions\.fallback#refused">Fallback model: that model is off for subagents\. Your saved fallback model is unchanged\.<\/span>/,
  );
  const b = banner(withRefused, "frame:decisions#save-error");
  assert.equal(b?.title, "Couldn't save the decision settings.");
  assert.equal(b?.body, undefined, "the banner keeps its title alone: no reason, no unchanged sentence");
  assert.ok(!withRefused.includes("Your saved settings are unchanged."));
  // The same refusal on a row without the words: the row draws no refused line and the banner says the reason and the unchanged sentence.
  const plainPage = render(pageWith({ picker: "worker" }), form, words);
  assert.doesNotMatch(plainPage, /#refused/);
  const full = banner(plainPage, "frame:decisions#save-error");
  assert.equal(full?.body, "Fallback model: that model is off for subagents. Your saved settings are unchanged.");
});

test("item 107: a page model row's couldn't-check banner follows the screen's offer read; Check Again calls its retry once; a successful re-read clears it, a failed one keeps it", async () => {
  const { createSignal } = await import("solid-js");
  const { checkAgain } = await import("../components/form/model-catalog");
  const value = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
  const spec: FormSpec<any> = {
    screen: "summaries",
    label: "Session titles",
    save: "staged",
    settings: ["summaries.titles-primary"],
    read: async () => ({ values: { "summaries.titles-primary": value } }),
    write: async () => ({ ok: true, read: { values: { "summaries.titles-primary": value } } }),
  };
  const form = createForm(spec as never, (async () => Response.json({})) as Transport, plainCells);
  await form.load();
  const unchecked = { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" };
  const page = {
    screen: "summaries",
    sections: [{ id: "titles", title: "Session titles", items: [{ row: "summaries.titles-primary", copy: { picker: "worker", unchecked } }] }],
  } as Page<any>;
  const words = { readFailed: "Couldn't read the session title settings." };
  const [failed, setFailed] = createSignal(true);
  let retries = 0;
  let succeeds = false;
  const offer = {
    failed: () => failed(),
    retry: () => {
      retries++;
      if (succeeds) setFailed(false);
    },
  };
  const draw = () => html(() => kit.PageView({ page, forms: [form], words, offer, rowDrawers: { model: modelRow.MODEL_ROW_DRAWER } }));
  const first = draw();
  assert.match(first, /<div data-item="summaries\.titles-primary#options-unchecked">/);
  assert.ok(first.includes("Couldn't check which models are offered."), "the banner's title");
  assert.ok(first.includes("Your saved choices stay, marked not verified."), "the banner's body");
  assert.match(first, />Check Again<\/button>/);
  // Check Again calls the screen's read's retry exactly once; a failed re-read keeps the banner.
  checkAgain(offer.retry);
  assert.equal(retries, 1, "Check Again calls the offer read's retry exactly once");
  assert.match(draw(), /#options-unchecked/, "a failed re-read keeps the couldn't-check banner");
  // A successful re-read clears the state: the banner goes away.
  succeeds = true;
  checkAgain(offer.retry);
  assert.equal(retries, 2);
  assert.doesNotMatch(draw(), /#options-unchecked/, "a successful re-read clears the couldn't-check banner");
  // No offer read, no failure: no banner, and no Check Again.
  const plainOut = html(() => kit.PageView({ page, forms: [form], words, rowDrawers: { model: modelRow.MODEL_ROW_DRAWER } }));
  assert.doesNotMatch(plainOut, /#options-unchecked/);
});

test("item 184 (q14): a save that landed in part always says the reason then the kit's sentence; never doubled, one full stop", async () => {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  const renderPartial = async (reason: string, words: object = { readFailed: "Couldn't read the alignment settings.", saveFailed: "Couldn't save the alignment settings." }) => {
    const partialSpec: FormSpec<"alignment.visuals"> = {
      ...specOf(["alignment.visuals"], "staged", s),
      async write() {
        return { ok: false, outcome: "failed", message: reason, partial: true };
      },
    };
    const form = createForm(partialSpec, t, plainCells);
    await form.load();
    form.field("alignment.visuals").pick(true);
    assert.equal((await form.save()).status, "failed");
    return render(ALIGN, form, words);
  };
  for (const [reason, body] of [
    ["one part didn't land", "one part didn't land. Your other changes were saved."],
    ["one part didn't land.", "one part didn't land. Your other changes were saved."],
    ["Did it save?", "Did it save? Your other changes were saved."],
    ["The file can't be read. The rest of this save was written.", "The file can't be read. The rest of this save was written."],
  ] as const) {
    const out = await renderPartial(reason);
    assert.equal(banner(out, "frame:alignment#save-error")?.body, body, `reason: ${reason}`);
    assert.ok(!out.includes("unchanged"), "a save that landed in part never says the saved setting is unchanged");
  }
  // No per-form opt-in: legacy savePartial words are ignored; the kit's sentence is the default for every form.
  const legacy = await renderPartial("one part didn't land", { readFailed: "Couldn't read the alignment settings.", savePartial: "Your review changes were saved." });
  assert.equal(banner(legacy, "frame:alignment#save-error")?.body, "one part didn't land. Your other changes were saved.", "a screen's old savePartial words are ignored");
});

test("item 40b: a section whose every item is hidden draws nothing (no heading, no row, no because words); it returns when shown", async () => {
  const { s, t } = fakeServer({ "mesh.sync-logins": true, "mesh.subscriptions": "all" });
  const form = createForm(specOf(["mesh.sync-logins", "mesh.subscriptions"], "staged", s), t, plainCells, { outside: (id: string) => (id === "mesh.on" ? true : undefined) });
  await form.load();
  const page: Page<"mesh"> = {
    screen: "mesh",
    sections: [
      { id: "subscriptions", title: "Subscriptions", items: [{ row: "mesh.subscriptions", copy: { choices: { all: { label: "All logins" }, "api-keys": { label: "API keys only" } } } }] },
      { id: "other", title: "Other", items: [{ row: "mesh.sync-logins" }] },
    ],
  };
  const draw = () => html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read the test settings." }, options: { outside: (id: string) => (id === "mesh.on" ? true : undefined) } }));
  // mesh.subscriptions' visibleWhen (mesh.sync-logins true) holds at first: its section is drawn.
  const shown0 = draw();
  assert.match(shown0, /data-section="subscriptions"/);
  assert.match(shown0, /data-item="mesh\.subscriptions"/);
  // Turn Logins off in the draft: the condition doesn't hold, the section and its row vanish.
  form.field("mesh.sync-logins").pick(false);
  const hidden = draw();
  assert.doesNotMatch(hidden, /data-section="subscriptions"/, "the hidden section's heading and body are not drawn");
  assert.doesNotMatch(hidden, /frame:mesh#section-subscriptions/);
  assert.doesNotMatch(hidden, /mesh\.subscriptions/);
  assert.ok(!hidden.includes("Turn on Logins first."), "a hidden row draws no because words");
  assert.match(hidden, /data-section="other"/);
  assert.match(hidden, /data-item="mesh\.sync-logins"/);
  // Turn Logins on in the draft: the section is drawn again, its row too, still with no because words.
  form.field("mesh.sync-logins").pick(true);
  const shown = draw();
  assert.match(shown, /data-section="subscriptions"/);
  assert.match(shown, /frame:mesh#section-subscriptions/);
  assert.match(shown, /data-item="mesh\.subscriptions"/);
  assert.ok(!shown.includes("Turn on Logins first."), "a shown row draws no because words either");
});

test("item 115: a section's when over a setting's draft hides it (equals, in, variant), even view-only or with unconditioned actions; a view item's when hides just that view", async () => {
  const { s, t } = fakeServer({ "public-links.route": "quick" });
  const form = createForm(specOf(["public-links.route"], "staged", s), t, plainCells);
  await form.load();
  const page: Page<"public-links"> = {
    screen: "public-links",
    sections: [
      { id: "free", title: "Cloudflare Free", when: { setting: "public-links.route", in: ["quick", "account"] }, items: [{ view: "tunnel", parts: ["public-links.route#tunnel"], actions: ["public-links.turn-on"] }] },
      { id: "account", title: "Cloudflare Account", when: { setting: "public-links.route", equals: "account" }, items: [{ view: "account", parts: ["public-links.route#account"] }] },
      { id: "gateway", title: "Gateway on this host", when: { setting: "public-links.route", equals: "self" }, items: [{ view: "gateway", parts: ["public-links.route#gateway"] }] },
      { id: "through", title: "Through another computer", when: { setting: "public-links.route", equals: "via", variant: true }, items: [{ view: "through", parts: ["public-links.route#through"], actions: ["public-links.resync"] }] },
      { id: "mixed", title: "Mixed", items: [{ view: "always", parts: [] }, { view: "only-ready", parts: [], when: { setting: "public-links.route", equals: "account" } }] },
      { id: "only", title: "Only conditional", items: [{ view: "only-ready", parts: [], when: { setting: "public-links.route", equals: "account" } }] },
    ],
  };
  const views = {
    tunnel: () => "Tunnel view.",
    account: () => "Account view.",
    gateway: () => "Gateway view.",
    through: () => "Through view.",
    always: () => "Always view.",
    "only-ready": () => "Only ready view.",
  };
  const draw = () => html(() => kit.PageView({ page, forms: [form], words: { readFailed: "Couldn't read." }, views: views as never }));
  const quick = draw();
  assert.match(quick, /data-section="free"/);
  assert.match(quick, /frame:public-links#section-free/);
  assert.match(quick, /Tunnel view\./);
  for (const id of ["account", "gateway", "through", "only"]) {
    assert.ok(!quick.includes(`data-section="${id}"`), `${id} is hidden on quick`);
    assert.ok(!quick.includes(`frame:public-links#section-${id}`), `${id}'s heading is hidden on quick`);
  }
  assert.match(quick, /data-section="mixed"/, "a mixed section with one unconditioned view stays");
  assert.match(quick, /Always view\./);
  assert.ok(!quick.includes("Only ready view."), "the conditioned view inside a shown section is hidden");
  form.field("public-links.route").pick("account");
  const account = draw();
  assert.match(account, /data-section="free"/);
  assert.match(account, /data-section="account"/);
  assert.match(account, /Account view\./);
  assert.match(account, /data-section="only"/, "the section of only the conditioned view shows when its condition holds");
  assert.match(account, /Only ready view\./);
  assert.ok(!account.includes('data-section="gateway"') && !account.includes('data-section="through"'));
  form.field("public-links.route").pick("self");
  const self = draw();
  assert.match(self, /data-section="gateway"/);
  assert.ok(!self.includes('data-section="free"') && !self.includes('data-section="account"'));
  form.field("public-links.route").pick({ via: { nodeId: "n1" } });
  const via = draw();
  assert.match(via, /data-section="through"/);
  assert.match(via, /Through view\./);
  assert.ok(!via.includes('data-section="gateway"') && !via.includes('data-section="account"') && !via.includes('data-section="free"'), "variant: { via } is the via route");
  assert.ok(!via.includes("Tunnel view."));
});

test("item 115: a section's or view's when over a probe fact follows PageView's probe answer (equals or in), never the forms", async () => {
  const { form } = await staged();
  const page: Page<"voice"> = {
    screen: "voice",
    sections: [
      { id: "setup", title: "Setup", when: { setting: "voice.status", in: ["unsupported", "not-installed", "needs-packages", "installing", "failed"] }, items: [{ view: "setup", parts: ["voice.setup#steps"] }] },
      { id: "engine", title: "Engine on this host", when: { setting: "voice.status", equals: "ready" }, items: [{ view: "engine", parts: ["voice.status#ready"], facts: ["voice.status"] }] },
      { id: "mixed", title: "Mixed", items: [{ view: "always", parts: [] }, { view: "ready-view", parts: [], when: { setting: "voice.status", equals: "ready" } }] },
      { id: "only", title: "Only conditional", items: [{ view: "ready-view", parts: [], when: { setting: "voice.status", equals: "ready" } }] },
    ],
  };
  const views = { setup: () => "Setup view.", engine: () => "Engine view.", always: () => "Always view.", "ready-view": () => "Ready view." };
  const asked: string[] = [];
  let status: string | undefined = "ready";
  const draw = () =>
    html(() =>
      kit.PageView({
        page,
        forms: [form],
        words: { readFailed: "Couldn't read." },
        views: views as never,
        probe: (id: string) => {
          asked.push(id);
          return id === "voice.status" ? status : undefined;
        },
      }),
    );
  const ready = draw();
  assert.match(ready, /data-section="engine"/);
  assert.match(ready, /Engine view\./);
  assert.ok(!ready.includes('data-section="setup"'));
  assert.match(ready, /Ready view\./);
  assert.match(ready, /data-section="only"/);
  assert.deepEqual([...new Set(asked)], ["voice.status"], "the probe is asked only for the fact, never for a form's setting");
  status = "unsupported";
  const setup = draw();
  assert.match(setup, /data-section="setup"/);
  assert.match(setup, /Setup view\./);
  assert.ok(!setup.includes('data-section="engine"'));
  assert.ok(!setup.includes("Ready view."), "the conditioned view is hidden");
  assert.ok(!setup.includes('data-section="only"'), "a section of only the hidden view is hidden");
  assert.match(setup, /data-section="mixed"/);
  assert.match(setup, /Always view\./);
  status = undefined;
  const unread = draw();
  assert.ok(!unread.includes('data-section="setup"') && !unread.includes('data-section="engine"') && !unread.includes("Ready view."), "an absent probe answer holds no condition");
  assert.match(unread, /data-section="mixed"/);
});

test("item 132: the page's reading line goes to the first section that isn't hidden by its condition", async () => {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  const form = createForm(specOf(["alignment.visuals"], "staged", s), t, plainCells);
  const page: Page<"alignment"> = {
    screen: "alignment",
    sections: [
      { id: "hidden", title: "Hidden", when: { setting: "alignment.visuals", equals: true }, items: [{ row: "alignment.visuals" }] },
      { id: "shown", title: "Shown", items: [{ row: "alignment.visuals" }] },
    ],
  };
  const out = render(page, form, { readFailed: "Couldn't read it." });
  assert.doesNotMatch(out, /data-section="hidden"/, "the first section is hidden by its condition");
  assert.equal((out.match(/Not read yet\./g) ?? []).length, 1, "the reading line draws once, in the first shown section");
  const shownSec = /<section[^>]*data-section="shown"[\s\S]*?<\/section>/.exec(out)?.[0] ?? "";
  assert.match(shownSec, /id="settings-alignment-not-read"/, "the reading line sits in the shown section's head");
});

test("the reading line stands beside a title: an untitled first section right above a titled one hands it on, one above another untitled keeps it", () => {
  const { s, t } = fakeServer({ "alignment.visuals": false });
  const form = createForm(specOf(["alignment.visuals"], "staged", s), t, plainCells);
  const lineIn = (second: { title?: string }): string => {
    const page: Page<"alignment"> = { screen: "alignment", sections: [{ id: "top", items: [{ row: "alignment.visuals" }] }, { id: "next", ...second, items: [{ row: "alignment.visuals" }] }] };
    const out = render(page, form, { readFailed: "Couldn't read it." });
    assert.equal((out.match(/Not read yet\./g) ?? []).length, 1);
    return /<section[^>]*data-section="(\w+)"(?:(?!<\/section>)[\s\S])*Not read yet\./.exec(out)?.[1] ?? "";
  };
  assert.equal(lineIn({ title: "Next" }), "next");
  assert.equal(lineIn({}), "top");
});

test("item 74: Page.introView draws the named view's text inside frame:<screen>#intro in place of intro; a missing view throws", async () => {
  const { form } = await staged();
  const words = { readFailed: "Couldn't read the test settings." };
  // No intro or introView: no intro element at all.
  const bare: Page<"alignment"> = { screen: "alignment", sections: [{ id: "a", title: "A", items: [{ row: "alignment.visuals" }] }] };
  assert.doesNotMatch(html(() => kit.PageView({ page: bare, forms: [form], words })), /settings-intro/);
  // intro: the plain string, as before.
  const plain: Page<"alignment"> = { ...bare, intro: "A plain line." };
  assert.match(html(() => kit.PageView({ page: plain, forms: [form], words })), /<p class="settings-intro" data-item="frame:alignment#intro">A plain line\.<\/p>/);
  // introView: the view's text, inside the same marked intro element, the view given the page's context.
  const viewed: Page<"alignment"> = { ...bare, introView: "lead" };
  const views = {
    lead: (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => `Lead for ${ctx.forms[0]!.screen}, ${ctx.reading() ? "reading" : "read"}.`,
  };
  const out = html(() => kit.PageView({ page: viewed, forms: [form], words, views }));
  assert.match(out, /<p class="settings-intro" data-item="frame:alignment#intro">Lead for alignment, read\.<\/p>/);
  assert.doesNotMatch(out, /A plain line\./, "the view's line stands in place of intro");
  // A view name the screen doesn't draw throws as any named view does.
  assert.throws(
    () => html(() => kit.PageView({ page: viewed, forms: [form], words, views: {} })),
    /settings kit: alignment's page names the view lead, which the screen doesn't draw/,
  );
});

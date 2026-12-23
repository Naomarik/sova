// Settings → Experimental on the Settings kit: its one staged form over three stores
// (src/lib/settings-forms/experimental.ts) driven through createForm over a fake server of /api/settings, and its
// page (src/lib/settings-pages/experimental.ts) string-rendered by the kit's PageView for its section, hints and
// choice cards. Every parity item of the screen is checked by the generated R1 render test
// (src/lib/settings-kit-r1-experimental.test.ts, src/lib/settings-kit/r1.test.helper.ts). First run in a fresh
// checkout compiles the kit's TSX for SSR (2-5 s); later runs reuse .cache/settings-kit-ssr (0.2-0.3 s), which is
// this file's fresh time too (it renders through the same SSR compile).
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

interface State {
  antigravity: boolean;
  alignWorkerCard: boolean;
  on: boolean;
  mode: "all" | "one";
}

const settingsOf = (s: State): WebSettings => ({
  experimental: { antigravity: s.antigravity, alignWorkerCard: s.alignWorkerCard },
  alignment: { review: false },
  storage: { chatHomes: true },
  teamBriefing: { on: s.on, mode: s.mode, file: "/agent/team-briefing.json" },
});

/** The one route, GET/PUT /api/settings, with the server's whole answer and a failure that can land part of it. */
function server(init: Partial<State> & { readFails?: boolean; olderServer?: boolean } = {}) {
  const s = {
    antigravity: init.antigravity ?? false,
    alignWorkerCard: init.alignWorkerCard ?? false,
    on: init.on ?? false,
    mode: init.mode ?? "all",
    puts: [] as unknown[],
    readFails: init.readFails ?? false,
    olderServer: init.olderServer ?? false,
    fail: null as null | { status: number; error: string; partial?: boolean; apply?: (state: State, body: any) => void },
  };
  const t: Transport = async (path, req) => {
    assert.equal(path, "/api/settings");
    if (s.readFails && !req?.method) return Response.json({ error: "boom" }, { status: 500 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push(body);
      if (s.fail) {
        s.fail.apply?.({ antigravity: s.antigravity, alignWorkerCard: s.alignWorkerCard, on: s.on, mode: s.mode }, body);
        return Response.json({ error: s.fail.error, ...(s.fail.partial ? { partial: true } : {}) }, { status: s.fail.status });
      }
      const ex = body.experimental ?? {};
      if (typeof ex.antigravity === "boolean") s.antigravity = ex.antigravity;
      if (typeof ex.alignWorkerCard === "boolean") s.alignWorkerCard = ex.alignWorkerCard;
      const tb = body.teamBriefing ?? {};
      if (typeof tb.on === "boolean") s.on = tb.on;
      if (tb.mode === "all" || tb.mode === "one") s.mode = tb.mode;
    }
    if (s.olderServer) return Response.json({});
    return Response.json(settingsOf(s));
  };
  return { s, t };
}

async function loaded(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(EXPERIMENTAL_FORM, t, plainCells);
  await form.load();
  return { s, form };
}

test("one form reads the server's answer (defaults for an older server) and writes the whole form in one PUT", async () => {
  const { s, form } = await loaded();
  assert.deepEqual(
    EXPERIMENTAL_FORM.settings.map((id) => form.field(id).value()),
    [false, false, "all", false],
  );
  form.field("experimental.antigravity").pick(true);
  form.field("experimental.team-briefing").pick(true);
  form.field("experimental.briefing-mode").pick("one");
  form.field("experimental.plan-to-workers").pick(true);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [
    {
      experimental: { antigravity: true, alignWorkerCard: true },
      teamBriefing: { on: true, mode: "one" },
    },
  ]);
  assert.deepEqual(
    EXPERIMENTAL_FORM.settings.map((id) => form.field(id).saved()),
    [true, true, "one", true],
  );
  assert.ok(!form.dirty());

  const older = await loaded({ olderServer: true });
  assert.deepEqual(
    EXPERIMENTAL_FORM.settings.map((id) => older.form.field(id).value()),
    [false, false, "all", false],
    "an older server that omits the parts reads as every switch off and all at once",
  );
});

test("a refusal that wrote the rest lands as partial: what landed stops being an edit and the plan switch stays one", async () => {
  const { s, form } = await loaded();
  // The server's answer carries its own partial sentence; the form keeps the reason and the kit's banner adds q14's sentence.
  const reason = "The file /agent/align-worker-card.json can't be read (Expected version 1.), so it is left as it is.";
  const message = `${reason} The rest of this save was written.`;
  s.fail = {
    status: 400,
    error: message,
    partial: true,
    apply: (_state, body) => {
      // What the server does before the plan hand-off's own file refuses: the settings file and team briefing landed.
      s.antigravity = body.experimental.antigravity;
      s.on = body.teamBriefing.on;
      s.mode = body.teamBriefing.mode;
    },
  };
  form.field("experimental.antigravity").pick(true);
  form.field("experimental.plan-to-workers").pick(true);
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: reason, partial: true, http: 400 });
  assert.deepEqual(form.error(), { message: reason, partial: true });
  assert.equal(form.field("experimental.antigravity").saved(), true, "Antigravity landed and is no longer an edit");
  assert.equal(form.field("experimental.plan-to-workers").saved(), false, "the plan switch did not land");
  assert.ok(!form.field("experimental.antigravity").dirty());
  assert.ok(form.field("experimental.plan-to-workers").dirty(), "the plan switch waits as the edit");
});

test("a refusal that wrote nothing keeps every edit and says nothing landed", async () => {
  const { s, form } = await loaded({ on: true });
  s.fail = { status: 400, error: "The team briefing setting can't be saved: Expected version 1." };
  form.field("experimental.team-briefing").pick(false);
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: s.fail.error, partial: false, http: 400 });
  assert.deepEqual(form.error(), { message: s.fail.error, partial: false });
  assert.ok(form.dirty(), "the edit stays");
  assert.equal(form.field("experimental.team-briefing").saved(), true, "what was saved did not change");
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** The page as the screen draws it, over a form of the test's. */
const render = (form: FormBinding<any>) => html(() => PageView({ page: PAGE, forms: [form], words, views, rowDrawers }));

test("the Features section, the intro and every hint are today's words; J's sample controls are not built", async () => {
  const { form } = await loaded({ on: true });
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["features"]);
  assert.deepEqual([...out.matchAll(/<h3 class="form-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["Features"]);
  assert.deepEqual(
    [...out.matchAll(/<legend class="form-legend">([\s\S]*?)<\/legend>/g)].map((m) => [...m[1]!.matchAll(/<span class="toggle-title">([^<]+)<\/span>/g)].map((t) => t[1])),
    [["Antigravity (Google)"], ["Team briefing"], ["Hand a chat's plan to its workers"]],
    "the three parts of Features, each headed by its own switch row in the legend",
  );
  assert.match(out, /<p class="settings-intro" data-item="frame:experimental#intro">Unfinished features, off until you turn them on\.<\/p>/);
  for (const copy of [
    "Run chats, workers and team members on your Google AI plan through Google's Antigravity program (agy), installed and signed in on this computer. Sova never reads the sign-in.",
    "Google can suspend Antigravity access for uses its terms forbid. Sova keeps to them as it reads them, which Google hasn't confirmed: agy runs every reply itself and never retries one, and no background job runs on it.",
    "A new team's members start with their role and nothing to do. Its coordinator writes each brief and starts it, instead of the chat writing every member's prompt. Off, a team is created as today: the chat writes each member's task. A team that builds from a list of what you agreed is always briefed by its coordinator.",
    "A team keeps the order it started with.",
    "A chat that is building a plan you agreed to hands it to each worker it starts, so the chat doesn't retype it. A worker's row says which plan it started from. Off, a worker gets its brief alone.",
  ])
    assert.ok(out.includes(copy), copy);
  assert.match(out, /<span class="row-note row-note-warning" data-item="experimental\.antigravity#warning"><span class="icon icon-sm"[^>]*><\/span><span>Google can suspend Antigravity access/, "the risk line is its own line under the hint, with a warning icon");
  assert.ok(!/Parallel tool calls|Parallel mode|Live canvas|Stored in/.test(out), "none of J's sample content");
  for (const label of ["Antigravity (Google)", "Team briefing", "How the coordinator briefs", "Hand a chat's plan to its workers"])
    assert.ok(out.includes(label), label);
});

test("How the coordinator briefs is round choice cards with today's option descriptions and hint", async () => {
  const { form } = await loaded({ on: true });
  const out = render(form);
  const cards = [...out.matchAll(/<label class="choice" data-item="experimental\.briefing-mode#(all|one)">([\s\S]*?)<\/label>/g)];
  assert.deepEqual(cards.map((m) => m[1]), ["all", "one"], "the declared order: All at once, then One at a time");
  for (const m of cards) {
    const radio = /<input\b[^>]*type="radio"[^>]*>/.exec(m[2]!)?.[0] ?? "";
    assert.match(radio, /name="setting-experimental\.briefing-mode"/, "one radio group, round choice cards");
  }
  const titles = [...out.matchAll(/<span class="choice-title"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  const descs = [...out.matchAll(/<span class="choice-desc"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(titles, ["All at once", "One at a time"]);
  assert.deepEqual(descs, [
    "The coordinator writes every member's brief in its first turn, so the team starts together.",
    "It writes a member's brief when the work needs one, so a later member can wait a while.",
  ]);
  assert.match(out, /<span class="field-hint row-hint" id="setting-experimental\.briefing-mode-hint">\s*<span class="row-applies"[^>]*>A team keeps the order it started with\./, "the hint sits under the cards");
  assert.match(out, /<input\b[^>]*type="radio"[^>]*value="all"[^>]*checked/, "All at once is the default");
});

test("item 21: each Features part is its switch's own group — the label is drawn once in the legend, and the where tag derives from its store", async () => {
  const { form } = await loaded({ on: true });
  const out = render(form);
  const legends = [...out.matchAll(/<legend class="form-legend">([\s\S]*?)<\/legend>/g)].map((m) => m[1]!);
  assert.equal(legends.length, 3, "one group per part, each headed by its switch");
  const heads = legends.map((l) => /<span class="toggle-title">([^<]+)<\/span>/.exec(l)?.[1] ?? "");
  assert.deepEqual(heads, ["Antigravity (Google)", "Team briefing", "Hand a chat's plan to its workers"]);
  assert.deepEqual(
    legends.map((l) => /\sdata-item="(experimental\.[^"]+)"/.exec(l)?.[1]),
    ["experimental.antigravity", "experimental.team-briefing", "experimental.plan-to-workers"],
    "each part's switch is drawn in its group's legend",
  );
  for (const label of heads) assert.equal(out.split(`<span class="toggle-title">${label}</span>`).length - 1, 1, `the switch label "${label}" is drawn once, never again as a row inside the group`);
  assert.deepEqual(
    legends.map((l) => /<span class="settings-scope">([^<]+)<\/span>/.exec(l)?.[1] ?? ""),
    ["This host", "This computer", "This computer"],
    "the where tags derive from the declarations' stores: Antigravity on this host, team briefing and plan hand-off on this computer",
  );
  assert.match(out, /<span class="settings-scope" data-when><\/span>/, "the section mixes two places: no section tag");
  assert.ok(!JSON.stringify(PAGE).includes("This host") && !JSON.stringify(PAGE).includes("This computer"), "no hand-typed where word on the page");
});

test("How the coordinator briefs shows by the draft switch, keeps its value while off, and saves it with the switch", async () => {
  const { s, form } = await loaded({ on: false, mode: "one" });
  assert.equal(form.field("experimental.briefing-mode").value(), "one", "the stored mode is kept while the switch is off");
  assert.ok(!form.field("experimental.briefing-mode").shown(), "hidden while Team briefing is off");
  assert.ok(!render(form).includes('data-item="experimental.briefing-mode"'));
  form.field("experimental.team-briefing").pick(true);
  assert.ok(form.field("experimental.briefing-mode").shown(), "shown by the draft switch, before any save");
  const shown = render(form);
  assert.match(shown, /data-item="experimental\.briefing-mode"/);
  assert.match(shown, /<input\b[^>]*type="radio"[^>]*value="one"[^>]*checked/, "the kept mode is the checked card");
  await form.save();
  assert.deepEqual(s.puts, [
    {
      experimental: { antigravity: false, alignWorkerCard: false },
      teamBriefing: { on: true, mode: "one" },
    },
  ]);
  form.field("experimental.team-briefing").pick(false);
  assert.ok(!form.field("experimental.briefing-mode").shown());
  assert.equal(form.field("experimental.briefing-mode").value(), "one", "turning the draft off keeps the mode's value");
});

test("a failed read shows the load error with Try Again, which reads the switches again and clears the banner", async () => {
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

test("save failures use Experimental's words: the title and reason, and the unchanged choice only when nothing landed", async () => {
  const message = "The team briefing setting can't be saved: Expected version 1.";
  const { s, form } = await loaded({ on: true });
  s.fail = { status: 400, error: message };
  form.field("experimental.team-briefing").pick(false);
  await form.save();
  const failed = render(form);
  assert.match(failed, /data-item="frame:experimental#save-error"/);
  assert.ok(failed.includes("Couldn't save the experimental settings."), "EXP-012's title");
  assert.ok(failed.includes(`${message} Your saved choice is unchanged.`), "the reason, then Experimental's unchanged sentence");

  const part = await loaded();
  const partialMessage = "The file /agent/align-worker-card.json can't be read (Expected version 1.), so it is left as it is. The rest of this save was written.";
  part.s.fail = { status: 400, error: partialMessage, partial: true, apply: (_st, body) => { part.s.antigravity = body.experimental.antigravity; } };
  part.form.field("experimental.antigravity").pick(true);
  part.form.field("experimental.plan-to-workers").pick(true);
  await part.form.save();
  const partial = render(part.form);
  assert.ok(partial.includes("Couldn't save the experimental settings."));
  assert.ok(
    partial.includes("The file /agent/align-worker-card.json can't be read (Expected version 1.), so it is left as it is. Your other changes were saved."),
    "the refusal's reason, then the kit's q14 sentence (the server's own trailing sentence is replaced, not doubled)",
  );
  assert.ok(!partial.includes("The rest of this save was written"), "the server's own partial sentence is not quoted as well");
  assert.ok(!partial.includes("Your saved choice is unchanged."), "a save that landed in part never says the saved choice is unchanged");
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
      return Response.json(settingsOf({ antigravity: stored, alignWorkerCard: false, on: false, mode: "all" }));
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
    assert.ok(on.indexOf("Antigravity Account") > on.indexOf("experimental.antigravity") && on.indexOf("Antigravity Account") < on.indexOf("Team briefing"), "under the Antigravity switch");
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
      return Response.json(settingsOf({ antigravity: stored, alignWorkerCard: false, on: false, mode: "all" }));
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

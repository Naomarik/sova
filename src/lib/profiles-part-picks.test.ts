// Run: pnpm test -- src/lib/profiles-part-picks.test.ts
// Profiles' three Kit 120 PartPickButtons (main-chat ruling i_4f5): Make Default, Use Default Add-Ons and Use Default
// Model are part-pick buttons over their field binding, each staging exactly its value. The screen mounts over a fake
// server (PageView over Profiles' own page, views and editors) and each pick is applied through the form binding it
// names, then the staged draft is read back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderToString } from "solid-js/web";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { OPTIONS, listingFixture } from "./profiles-test-fixture.test.helper";
import { libraryPart, mergedDraft, rowsPart } from "./profiles-parts";
import { plainStarts, type DraftRow } from "./profiles-settings";
import { setProfilesOverride } from "./profiles-state";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import { PAGE } from "./settings-pages/profiles";
import { defaultPickOf, libraryWithoutTeams, rowsWithoutAddOns } from "./profiles-settings";

const screen = await loadR1Screen("profiles", {
  component: new URL("../components/ProfilesSettings.tsx", import.meta.url),
  helper: new URL("../components/ProfilesSettings.r1.test.helper.tsx", import.meta.url),
  words: "PROFILES_WORDS",
  views: "PROFILES_VIEWS",
  editors: "PROFILES_EDITORS",
  actions: "PROFILES_ACTIONS",
  offer: "PROFILES_OFFER",
  states: "PROFILES_STATES",
  primeFrom: "profile: yours",
});

const clean = (html: string) => html.replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
// The lazy bodies, compiled for Solid SSR; rendered directly where their buttons live (the screen's wrapper loads
// them on click in profiles-user-action.browser.test.ts).
const startsModule = await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./profiles-starts-body.tsx", import.meta.url)))).href);
const detailsModule = await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./profiles-worker-details.tsx", import.meta.url)))).href);

async function mounted(opts: { openRows?: string[]; fallback?: boolean; part?: "models" | "start" } = {}) {
  const world = listingFixture();
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  await form.load();
  setProfilesOverride({
    listing: world.listing(),
    library: world.library() as never,
    options: OPTIONS as never,
    delegateSettings: { backends: OPTIONS.backends } as never,
    teamDefaults: { defaults: { coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } } } as never,
    models: null,
    picked: "user:other",
    part: opts.part ?? "models",
    openRows: opts.openRows ?? ["coordinator"],
  });
  const d = mergedDraft(form.field("profiles.yours").value(), form.field("profiles.helpers").value(), form.field("profiles.default").value());
  const rows: DraftRow[] = d.rows.map((r) => ({ ...r, starts: { ...plainStarts(), mode: "normal", minorModes: ["align", "spec"] } }));
  form.part("profiles.yours" as never, rowsPart() as never).pick(rows as never);
  if (opts.fallback) {
    const lib = mergedDraft(form.field("profiles.yours").value(), form.field("profiles.helpers").value(), form.field("profiles.default").value()).library;
    for (const h of Object.values(lib)) h.delegate.planning.fallback = { backend: "pi", model: "zai/glm-5.3", effort: "low" } as never;
    form.part("profiles.helpers" as never, libraryPart() as never).pick(lib as never);
  }
  const draw = () =>
    clean(
      renderToString(() =>
        screen.PageView({
          page: PAGE,
          forms: [form],
          words: screen.words,
          views: screen.views,
          editors: screen.editors,
          actions: screen.actions,
          offer: screen.offer,
        } as never),
      ),
    );
  return { world, form, draw };
}

test("the screen draws Make Default, Use Default Add-Ons and Use Default Model as Kit 120 PartPickButtons with their plain-data labels", async () => {
  const m = await mounted();
  const models = m.draw();
  const starts = clean(renderToString(() => startsModule.StartsView({ forms: [m.form] })));
  const details = clean(renderToString(() => detailsModule.WorkerDetails({ kind: "team", form: m.form, lib: "other", teamRole: "coordinator", label: "Coordinator" })));
  for (const [html, mark, field, label] of [
    [models, "profiles.default#make-default", "profiles.default", "Make Default"],
    [details, "profiles.helpers#use-default-model", "profiles.helpers", "Use Default Model"],
    [starts, "profiles.yours#use-default-add-ons", "profiles.yours", "Use Default Add-Ons"],
  ] as const) {
    const button = new RegExp(`<button\\b[^>]*data-item="${mark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`).exec(html)?.[0] ?? "";
    assert.ok(button, `${mark} is drawn`);
    assert.ok(button.includes(`data-part-pick="${field}"`), `${mark} is a PartPickButton over ${field}: ${button}`);
    assert.ok(new RegExp(`>${label}</button>`).test(html), `${mark} shows its label "${label}"`);
  }
});

test("each PartPickButton stages exactly its value through its field binding", async () => {
  const { form } = await mounted();
  const before = mergedDraft(form.field("profiles.yours").value(), form.field("profiles.helpers").value(), form.field("profiles.default").value());
  // Make Default: the profile's stored id.
  const other = defaultPickOf({ key: "user:other", wire: { id: "other" } } as never);
  assert.equal(other, "other");
  form.field("profiles.default").pick(other as never);
  assert.equal(form.field("profiles.default").value(), "other", "Make Default stages the profile id");
  assert.equal(mergedDraft(form.field("profiles.yours").value(), form.field("profiles.helpers").value(), form.field("profiles.default").value()).default, "user:other");
  // Use Default Add-Ons: the rows with this profile's add-ons back to not set.
  const rowsValue = { rows: rowsWithoutAddOns(before.rows, "user:mine") };
  assert.equal(rowsValue.rows.find((r) => r.key === "user:mine")!.starts!.minorModes, undefined, "the value clears only the add-ons");
  assert.deepEqual(rowsValue.rows.filter((r) => r.key !== "user:mine"), before.rows.filter((r) => r.key !== "user:mine"), "other profiles stay");
  form.field("profiles.yours").pick(rowsValue as never);
  assert.deepEqual(form.field("profiles.yours").value(), rowsValue, "Use Default Add-Ons stages exactly its value");
  // Use Default Model: the library with this profile's teams back to the chat's own model.
  const libValue = { library: libraryWithoutTeams(before.library, "mine") };
  assert.equal(libValue.library.mine!.teams, null);
  assert.deepEqual(libValue.library.other, before.library.other, "other libraries stay");
  form.field("profiles.helpers").pick(libValue as never);
  assert.deepEqual(form.field("profiles.helpers").value(), libValue, "Use Default Model stages exactly its value");
});

test("a fallback worker row draws no Remove button of its own; the route's Add/Remove Fallback is today's only control", async () => {
  const { form, draw } = await mounted({ openRows: ["planning"], fallback: true });
  const html = clean(renderToString(() => detailsModule.WorkerDetails({ kind: "delegate", form, lib: "other", route: "planning", label: "Planning" })));
  assert.doesNotMatch(html, /data-item="profiles\.helpers#fallback"/, "the worker rows draw no fallback control");
  // It sits on the open row's own line, beside the route's name.
  const toggles = [...draw().matchAll(/<button\b[^>]*data-item="profiles\.helpers#fallback"[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
  assert.equal(toggles.length, 1, "one fallback control for the open route (today's UI)");
  assert.match(toggles[0]!, /Remove Fallback/, "the one toggle says Remove Fallback while a fallback is set");
  const fallbackRow = /data-item="profiles\.helpers#delegate-planning-fallback:[^"]+"/.exec(html);
  assert.ok(fallbackRow, "the fallback worker row is drawn");
});

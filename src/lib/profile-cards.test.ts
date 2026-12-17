// Run: pnpm test -- src/lib/profile-cards.test.ts. The profile cards' pure parts: the caption line
// and the Settings summary line, the groups and the filter threshold, a card's unusable reason, the System context fold's open
// state, and that Recent lists profile sessions.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ListedProfile, ProfilesListing } from "../../shared/profiles";
import type { SessionSummary } from "../../shared/protocol";
import { CARD_FILTER_AFTER, cardCount, cardMatches, cardUnusable, chatDetailsLine, mySettingsCaption, mySettingsCaptionParts, pickerProfiles, pickerSections, profileCaption, profileCaptionParts, profileSettingsLine, profileSummary } from "./profiles";
import { modeGlyphs } from "./mode-glyphs";
import { recentEligible } from "./recent";
import { setSetupContextOpen, setupContextOpen } from "./setup-fold";

const SUBAGENTS = [
  { id: "off", footprint: "the agent picks" },
  { id: "claude-subs", footprint: "Opus 5.5 · Sonnet 5.5" },
];
const listed = (id: string, extra: Partial<ListedProfile> = {}): ListedProfile => ({
  id,
  label: id[0]!.toUpperCase() + id.slice(1),
  icon: "wrench",
  description: "",
  remove: [],
  grant: [],
  singleton: false,
  limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 },
  overseerMayStart: false,
  source: "user",
  key: `user:${id}`,
  ...extra,
});
const listing = (yours: ListedProfile[], extra: Partial<ProfilesListing> = {}): ProfilesListing => ({
  builtins: [listed("default", { source: "sova", key: "sova:default", label: "My settings" })],
  yours,
  yoursFile: "/x/session-profiles.json",
  project: { state: "none", profiles: [] },
  problems: [],
  hidden: [],
  running: {},
  ...extra,
});

test("a card's caption: what it sets, in order, else its description", () => {
  assert.equal(
    profileCaption({ model: "claude-code-cli/claude-opus-5-5", thinking: "high", subagents: "claude-subs", description: "ignored" }, SUBAGENTS),
    "Opus 5.5 · high · helpers: Opus 5.5 · Sonnet 5.5",
  );
  assert.equal(profileCaption({ model: "deepseek/deepseek-v4", description: "" }, SUBAGENTS), "deepseek-v4");
  assert.equal(profileCaption({ subagents: "off", description: "" }, SUBAGENTS), "helpers: off");
  assert.equal(profileCaption({ subagents: "gone", description: "" }, SUBAGENTS), "helpers: gone", "an id this device lacks reads as the id");
  assert.equal(profileCaption({ thinking: "low", description: "" }), "low");
  assert.equal(profileCaption({ description: "Reads sessions; no shell." }, SUBAGENTS), "Reads sessions; no shell.");
});

test("a card's caption and the Settings summary add the mode and minor modes only when the profile sets them", () => {
  assert.equal(
    profileCaption({ thinking: "high", mode: "delegate", minorModes: ["align", "spec", "vis"], description: "ignored" }),
    "high · delegate · align, spec, vis",
  );
  assert.equal(profileCaption({ minorModes: [], description: "ignored" }), "no minor modes", "[] is said, never left out");
  assert.equal(profileCaption({ mode: "normal", description: "" }), "normal");
  const sum = (p: Partial<Parameters<typeof profileSummary>[0]>) => profileSummary({ remove: [], grant: [], singleton: false, ...p });
  assert.equal(sum({ grant: ["sessions.read"], singleton: true, mode: "delegate", minorModes: ["spec"] }), "reads sessions · One at a time · delegate · spec");
  assert.equal(sum({ minorModes: [] }), "no minor modes");
  assert.equal(sum({ remove: ["web"] }), "no web", "a profile that sets neither: as before");
  assert.equal(sum({}), "Nothing changed");
});

test("the grid's groups leave hidden profiles out, never My settings; the filter shows past 9 cards", () => {
  const l = listing([listed("a"), listed("b")], { hidden: ["user:b", "sova:default"] });
  const g = pickerProfiles(l);
  assert.equal(g.mine?.key, "sova:default", "My settings is its own card, whatever the hidden list says");
  assert.deepEqual(g.builtins, [], "Default is not among the shipped ones");
  assert.deepEqual(g.yours.map((p) => p.key), ["user:a"]);
  assert.equal(cardCount(g), 3, "My settings, a and Custom…");
  const many = pickerProfiles(listing(Array.from({ length: 8 }, (_, i) => listed(`p${i}`))));
  assert.equal(cardCount(many), 10);
  assert.ok(cardCount(many) > CARD_FILTER_AFTER);
  assert.ok(!(cardCount(pickerProfiles(listing(Array.from({ length: 7 }, (_, i) => listed(`p${i}`))))) > CARD_FILTER_AFTER), "9 cards: no field");
  assert.equal(cardMatches({ label: "Claude session" }, "  claude "), true);
  assert.equal(cardMatches({ label: "Claude session" }, "deep"), false);
  assert.equal(cardMatches({ label: "Claude session" }, ""), true);
});

test("the picker's order: My settings, Yours, This project, then a shipped profile", () => {
  const shipped = listed("ship", { source: "sova", key: "sova:ship" });
  const proj = listed("proj", { source: "project", key: "project:/w#proj", project: "/w", projectName: "w" });
  const g = pickerProfiles(listing([listed("mine-1")], { builtins: [listing([]).builtins[0]!, shipped], project: { state: "ok", name: "w", root: "/w", profiles: [proj] } }));
  const s = pickerSections(g);
  assert.deepEqual(
    s.map((x) => [x.label, x.cards.map((p) => p.key)]),
    [
      [null, ["sova:default"]],
      ["Yours", ["user:mine-1"]],
      ["This project (w)", ["project:/w#proj"]],
      ["Built in", ["sova:ship"]],
    ],
  );
  assert.deepEqual(pickerSections(pickerProfiles(listing([]))).map((x) => x.id), ["mine"], "an empty section is left out");
});

const COUNTED = [
  { id: "off", name: "Off", footprint: "the agent picks", models: 0 },
  { id: "claude-subs", name: "Claude subs", footprint: "Opus 5.5 · Sonnet 5.5", models: 2 },
];

test("a card's caption parts: only what the profile sets, as glyphs, the words kept as its label", () => {
  const effortOnly = profileCaptionParts({ thinking: "low", description: "ignored" }, COUNTED);
  assert.deepEqual(effortOnly, { kind: "glyphs", label: "low", parts: [{ kind: "model", name: null, level: "low", title: "effort low" }] }, "effort only: the ring alone");
  const modelOnly = profileCaptionParts({ model: "claude-code-cli/claude-opus-5-5", description: "" }, COUNTED);
  assert.deepEqual(modelOnly.kind === "glyphs" && modelOnly.parts, [{ kind: "model", name: "Opus 5.5", level: null, title: "Opus 5.5" }], "model only: the name alone");
  const full = profileCaptionParts(
    { model: "zai/glm-5.3", thinking: "high", subagents: "claude-subs", mode: "delegate", minorModes: ["align", "vis"], description: "ignored" },
    COUNTED,
  );
  assert.equal(full.kind, "glyphs");
  if (full.kind !== "glyphs") return;
  assert.equal(full.label, "glm-5.3 · high · helpers: Opus 5.5 · Sonnet 5.5 · delegate · align, vis");
  assert.deepEqual(
    full.parts.map((p) => p.kind),
    ["model", "subagents", "mode", "mode", "mode"],
    "model and effort, subagents, then the mode icons",
  );
  assert.deepEqual(full.parts[1], { kind: "subagents", text: "2", title: "helpers: Opus 5.5 · Sonnet 5.5" }, "the count of distinct models");
  assert.deepEqual(
    full.parts.slice(2).map((p) => (p.kind === "mode" ? p.glyph : null)),
    [
      { kind: "icon", id: "delegate", icon: "mode-delegate" },
      { kind: "icon", id: "align", icon: "mode-align" },
      { kind: "icon", id: "vis", icon: "mode-vis" },
    ],
  );
  const off = profileCaptionParts({ subagents: "off", description: "" }, COUNTED);
  assert.deepEqual(off.kind === "glyphs" && off.parts, [{ kind: "subagents", text: "off", title: "helpers: off" }]);
  const older = profileCaptionParts({ subagents: "claude-subs", description: "" }, SUBAGENTS);
  assert.deepEqual(older.kind === "glyphs" && older.parts[0], { kind: "subagents", text: "claude-subs", title: "helpers: Opus 5.5 · Sonnet 5.5" }, "an older server sends no count: the id, never a parsed footprint");
});

test("the mode glyphs: the major mode's (normal the sliders), each built-in minor's icon, a project mode's letter", () => {
  assert.deepEqual(modeGlyphs("normal", ["spec", "vis", "memory"], ["deploy-notes", "9lives"]), [
    { kind: "icon", id: "normal", icon: "sliders" },
    { kind: "icon", id: "spec", icon: "mode-spec" },
    { kind: "icon", id: "vis", icon: "mode-vis" },
    { kind: "icon", id: "memory", icon: "mode-memory" },
    { kind: "letter", id: "deploy-notes", letter: "D" },
    { kind: "letter", id: "9lives", letter: "9" },
  ]);
  assert.deepEqual(modeGlyphs("delegate"), [{ kind: "icon", id: "delegate", icon: "mode-delegate" }]);
  assert.deepEqual(modeGlyphs("create"), [{ kind: "icon", id: "create", icon: "mode-create" }]);
  assert.deepEqual(modeGlyphs(null, ["align"]), [{ kind: "icon", id: "align", icon: "mode-align" }]);
});

test("a card's caption stays words when it isn't settings: a description, a disabled reason", () => {
  assert.deepEqual(profileCaptionParts({ description: "Reads sessions; no shell." }, COUNTED), { kind: "words", text: "Reads sessions; no shell." }, "description only");
  assert.deepEqual(
    profileCaptionParts({ thinking: "high", description: "" }, COUNTED, "Provider zai is turned off in Settings → Models."),
    { kind: "words", text: "Provider zai is turned off in Settings → Models.", tone: "warn" },
    "disabled: its reason, in the warn tone, over the settings",
  );
  const none = profileCaptionParts({ minorModes: [], description: "x" });
  assert.deepEqual(none.kind === "glyphs" && none.parts, [{ kind: "words", text: "no minor modes", title: "no minor modes" }], "[] sets something no glyph draws: its words");
});

test("My settings' caption parts: the modes first, then model and effort", () => {
  const mine = mySettingsCaptionParts({ mode: "normal", minorModes: ["spec"], model: "claude-code-cli/claude-opus-5-5", thinking: "max" });
  assert.equal(mine.kind === "glyphs" && mine.label, "Normal · Spec · Opus 5.5 · max");
  assert.deepEqual(mine.kind === "glyphs" && mine.parts.map((p) => (p.kind === "mode" ? p.glyph.id : p.kind)), ["normal", "spec", "model"]);
  assert.deepEqual(mine.kind === "glyphs" && mine.parts[0], { kind: "mode", glyph: { kind: "icon", id: "normal", icon: "sliders" }, title: "mode: normal" }, "normal: the sliders stand for it");
  assert.deepEqual(mySettingsCaptionParts(null), { kind: "words", text: "Your own settings" });
});

test("the picked profile's settings line spells out what the card's glyphs draw", () => {
  assert.equal(
    profileSettingsLine({ model: "claude-code-cli/claude-opus-5-5", thinking: "high", subagents: "claude-subs", mode: "delegate", minorModes: ["align", "spec"] }, COUNTED),
    "Model: Opus 5.5 · Effort: high · Helpers: Claude subs (Opus 5.5, Sonnet 5.5) · Main mode: delegate · Add-on modes: align, spec",
  );
  assert.equal(profileSettingsLine({ thinking: "low", minorModes: [] }), "Effort: low · Add-on modes: none", "what it leaves unset is left out");
  assert.equal(profileSettingsLine({}), null);
});

test("the details line names what the chat is really on, before a Custom edit, during it and after", () => {
  const night = { model: "zai/glm-5.3", thinking: "high" as const, subagents: "claude-subs", mode: "delegate" as const, minorModes: ["align" as const] };
  const edited = { custom: true };
  const NAMED = [{ id: "claude-subs", name: "Claude subs", footprint: "Opus 5.5" }, { id: "solo", name: "Solo", footprint: "glm-5.3" }];
  const on = { model: "zai/glm-5.3", thinking: "high", helpers: "claude-subs", mode: "delegate", minorModes: ["align"] };
  type Sets = Parameters<typeof chatDetailsLine>[1];
  /** Picked or switched back, then while edited: one line, whichever it is. */
  const line = (sets: NonNullable<Sets>, live: Parameters<typeof chatDetailsLine>[2]) => {
    const picked = chatDetailsLine(sets, undefined, live, NAMED);
    assert.equal(chatDetailsLine(edited, sets, live, NAMED), picked, "the same during the edit");
    return picked;
  };
  assert.equal(line(night, on), profileSettingsLine(night, NAMED), "nobody changed it by hand: the profile's settings");
  // Each changed by hand alone, then all.
  assert.equal(line(night, { ...on, model: "claude-code-cli/claude-opus-5-5" }), "Model: Opus 5.5 · Effort: high · Helpers: Claude subs (Opus 5.5) · Main mode: delegate · Add-on modes: align");
  assert.equal(line(night, { ...on, thinking: "low" }), "Model: glm-5.3 · Effort: low · Helpers: Claude subs (Opus 5.5) · Main mode: delegate · Add-on modes: align");
  assert.equal(line(night, { ...on, helpers: "solo" }), "Model: glm-5.3 · Effort: high · Helpers: Solo (glm-5.3) · Main mode: delegate · Add-on modes: align");
  assert.equal(line(night, { ...on, mode: "normal" }), "Model: glm-5.3 · Effort: high · Helpers: Claude subs (Opus 5.5) · Main mode: normal · Add-on modes: align");
  assert.equal(line(night, { ...on, minorModes: [] }), "Model: glm-5.3 · Effort: high · Helpers: Claude subs (Opus 5.5) · Main mode: delegate · Add-on modes: none");
  const hand = { model: "claude-code-cli/claude-opus-5-5", thinking: "low", helpers: "solo", mode: "create", minorModes: ["align", "memory", "db-check"] };
  assert.equal(line(night, hand), "Model: Opus 5.5 · Effort: low · Helpers: Solo (glm-5.3) · Main mode: create · Add-on modes: align, memory, db-check", "what a profile can't hold too, by the menu's names");
  // Only the parts the profile sets, whatever else was set by hand.
  assert.equal(line({ subagents: "claude-subs" }, hand), "Helpers: Solo (glm-5.3)");
  assert.equal(line({ model: night.model, thinking: "high" }, hand), "Model: Opus 5.5 · Effort: low", "a profile that sets no modes shows none");
  assert.equal(line({ minorModes: [] }, { ...on, minorModes: [] }), "Add-on modes: none");
  assert.equal(line({ minorModes: [] }, hand), "Add-on modes: align, memory, db-check");
  assert.equal(line({}, hand), null);
  // Not known (an older server never says the helpers): left out, never the profile's.
  assert.equal(line(night, { thinking: "high" }), "Effort: high");
  // Edited with no profile picked (a refused default, helpers alone), or by an older server: no line before it, none after.
  for (const base of [null, undefined]) assert.equal(chatDetailsLine(edited, base, hand, NAMED), null);
});

test("My settings' caption: the mode, minor modes, model and effort it stands for", () => {
  assert.equal(mySettingsCaption({ mode: "delegate", minorModes: ["align"], model: "claude-code-cli/claude-opus-5-5" }), "Delegate · Align · Opus 5.5");
  assert.equal(mySettingsCaption({ mode: "normal", minorModes: ["align", "spec"], model: "zai/glm-5.3", thinking: "high" }), "Normal · Align, Spec · glm-5.3 · high");
  assert.equal(mySettingsCaption({ mode: "normal", minorModes: [] }), "Normal", "no minor modes: left out");
  assert.equal(mySettingsCaption(null), "Your own settings");
  assert.equal(mySettingsCaption({}), "Your own settings");
});

test("a card is unusable exactly when the listing says why", () => {
  const l = listing([listed("a"), listed("b")], { unusable: { "user:b": "No credentials here for zai/glm-5.3." } });
  assert.equal(cardUnusable(l, { key: "user:a" }), null);
  assert.equal(cardUnusable(l, { key: "user:b" }), "No credentials here for zai/glm-5.3.");
  assert.equal(cardUnusable(undefined, { key: "user:b" }), null);
});

test("the System context fold: closed by default, kept open per session until closed", () => {
  assert.equal(setupContextOpen("/s/a.jsonl"), false);
  setSetupContextOpen("/s/a.jsonl", true);
  assert.equal(setupContextOpen("/s/a.jsonl"), true, "a redraw for the same session opens it again");
  assert.equal(setupContextOpen("/s/b.jsonl"), false, "another session's is its own");
  setSetupContextOpen("/s/a.jsonl", false);
  assert.equal(setupContextOpen("/s/a.jsonl"), false);
});

const session = (id: string, profile?: SessionSummary["profile"]) =>
  ({ id, path: `/s/${id}.jsonl`, title: id, cwd: "/w", createdAt: "2026-10-01T00:00:00Z", lastActiveAt: "2026-10-01T00:00:00Z", origin: "web", ...(profile ? { profile } : {}) }) as unknown as SessionSummary;

test("a profile session is in Recent, capability-neutral or not", () => {
  const neutral = session("n", { id: "claude", label: "Claude session", icon: "wrench", source: "user", neutral: true });
  const reviewer = session("r", { id: "reviewer", label: "Docs reviewer", icon: "eye", source: "user" });
  assert.equal(recentEligible(neutral), true);
  assert.equal(recentEligible(reviewer), true);
});

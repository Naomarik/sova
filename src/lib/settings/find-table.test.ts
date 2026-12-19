// Run: pnpm test src/lib/settings/find-table.test.ts
// The find box's generated table (find-table.generated.ts) against its sources, the declarations and Kit's pages:
// it is what the generator writes now (never hand-edited, never stale), it holds every word, name, condition and
// section a person can find today, read straight from the declarations and the pages rather than through the
// generator, and the find box over it answers exactly as search over the declarations and the pages does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Page } from "../../../shared/settings-kit";
import { action, fact, searchLabelOf, setting, type Decl, type Screen } from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import { PAGES as KIT_PAGES } from "../settings-pages";
import { sectionIds, sectionShape } from "../settings-kit/section";
import { indexOver, normalizeWords, searchSectionOf } from "./find-core";
import { findIn, findSettings } from "./find-index";
import { FIND_CONDITIONS, FIND_ROWS, FIND_SECTIONS } from "./find-table.generated";
import { findTable, placedFacts, renderFindTable } from "./find-table-source";
import { hitDesc } from "./find-label";
import { conditionsNamed, settingsWorld, type SettingsFacts } from "./find-world";
import { kitDraws } from "./kit-drawn";
import { drawsNothing, searchSectionsOfPages } from "./page-sections";
import { PAGES as SCREEN_PAGES } from "./pages";
import { searchSettings } from "./search";

const GENERATED = new URL("./find-table.generated.ts", import.meta.url);

test("the committed table is exactly what the generator writes from today's declarations and pages", () => {
  assert.ok(
    readFileSync(GENERATED, "utf8") === renderFindTable(),
    "src/lib/settings/find-table.generated.ts is stale or was edited by hand: run `node --import tsx scripts/settings-find-table.ts`",
  );
});

test("the table holds every word, name, condition and section a person can find, and no secret", () => {
  const decls = settingsList();
  const rows = new Map(FIND_ROWS.map((r) => [r[0], r]));
  const problems: string[] = [];
  const wordsIn = (text: string, words: string) => ` ${text} `.includes(` ${words} `);
  // Item 134: a condition-only fact (named by some visibleWhen, like MSH-012's mesh.on, and drawn nowhere) has no
  // row and no section; a fact both drawn and used as a condition keeps its row.
  const conditionFacts = new Set(decls.flatMap((d) => (d.visibleWhen ? [d.visibleWhen.setting] : [])));
  const placed = placedFacts(KIT_PAGES);
  for (const d of decls) {
    const row = rows.get(d.id);
    if (d.secret || (d.kind === "fact" && conditionFacts.has(d.id) && !placed.has(d.id))) {
      if (row) problems.push(`${d.id}: a ${d.secret ? "secret" : "condition-only fact"} declaration has a row`);
      continue;
    }
    if (!row) {
      problems.push(`${d.id}: no row`);
      continue;
    }
    const [, kind, label, text, names, setElsewhere, visibleWhen, available] = row;
    if (kind !== d.kind) problems.push(`${d.id}: kind ${kind}, not ${d.kind}`);
    if (label !== searchLabelOf(d)) problems.push(`${d.id}: reads "${label}", not "${searchLabelOf(d)}"`);
    const searchLabel = (d as Decl & { searchLabel?: string }).searchLabel;
    for (const w of [d.label, searchLabel, ...(d.words ?? []), ...(d.aliases ?? [])]) {
      if (w && normalizeWords(w) && !wordsIn(text, normalizeWords(w))) problems.push(`${d.id}: "${w}" isn't among its words`);
    }
    for (const n of [d.label, searchLabel, ...(d.aliases ?? [])]) {
      if (n && normalizeWords(n) && !names.includes(normalizeWords(n))) problems.push(`${d.id}: "${n}" isn't among its names`);
    }
    if (setElsewhere !== ("setElsewhere" in d && d.setElsewhere ? 1 : 0)) problems.push(`${d.id}: set-elsewhere flag wrong`);
    if (visibleWhen !== (d.visibleWhen ? 1 : 0) || available !== (d.available ? 1 : 0)) problems.push(`${d.id}: condition flags wrong`);
    // Item 52: each declared part meant for finding has a row of its own, with its label and its base declaration's
    // kind and flags; a part marked find: false (only while something is in progress) has none.
    for (const p of (d as { parts?: readonly { key: string; label: string; find?: false }[] }).parts ?? []) {
      const partId = `${d.id}#${p.key}`;
      const pr = rows.get(partId);
      if (p.find === false) {
        if (pr) problems.push(`${partId}: marked find: false has a row`);
        continue;
      }
      if (!pr) {
        problems.push(`${partId}: no row`);
        continue;
      }
      const [, pkind, plabel, ptext, pnames, psetElsewhere, pvisibleWhen, pavailable] = pr;
      if (pkind !== d.kind) problems.push(`${partId}: kind ${pkind}, not ${d.kind}`);
      if (plabel !== p.label) problems.push(`${partId}: reads "${plabel}", not "${p.label}"`);
      if (!wordsIn(ptext, normalizeWords(p.label))) problems.push(`${partId}: "${p.label}" isn't among its words`);
      if (!pnames.includes(normalizeWords(p.label))) problems.push(`${partId}: "${p.label}" isn't among its names`);
      if (psetElsewhere !== setElsewhere || pvisibleWhen !== visibleWhen || pavailable !== available) problems.push(`${partId}: flags don't follow its base`);
    }
  }
  const partIds = new Set(decls.flatMap((d) => ((d as { parts?: readonly { key: string; label: string }[] }).parts ?? []).map((p) => `${d.id}#${p.key}`)));
  for (const id of rows.keys()) if (!decls.some((d) => d.id === id) && !partIds.has(id)) problems.push(`${id}: a row for no declaration`);
  // Every declaration's conditions, a secret one's too (a section of secret settings is hidden by theirs).
  for (const d of decls) {
    const want = { ...(d.visibleWhen ? { visibleWhen: d.visibleWhen } : {}), ...(d.available ? { available: d.available } : {}) };
    if (Object.keys(want).length) assert.deepEqual(FIND_CONDITIONS[d.id], want, `${d.id}: its conditions`);
    else if (FIND_CONDITIONS[d.id]) problems.push(`${d.id}: conditions it doesn't have`);
  }
  // Every section of every page the find box counts, with its heading and the ids it holds.
  for (const [screen, page] of Object.entries(KIT_PAGES) as [Screen, Page<Screen>][]) {
    const kit = kitDraws(screen);
    const want = page.sections.filter((s) => kit || drawsNothing(s.items)).map((s) => {
      const shape = sectionShape(s);
      const guarded = shape.when !== undefined || shape.items.some((it) => it.when !== undefined);
      return guarded ? [s.id, s.title ?? "", kit ? 1 : 0, sectionIds(s.items), shape] : [s.id, s.title ?? "", kit ? 1 : 0, sectionIds(s.items)];
    });
    assert.deepEqual(FIND_SECTIONS[screen], want, `${screen}: its sections`);
  }
  assert.deepEqual(problems, []);
  assert.ok(FIND_ROWS.length > 200, "the table has its rows");
});

/** Queries from every declaration's words and names, a few by hand, under three sets of facts. */
function cases(): { queries: string[]; facts: SettingsFacts[] } {
  const decls = settingsList();
  const qs = new Set(["reset alignment", "organizations", "hand off", "model", "key", "secret", "theme", "notif", "a", "mcp", "merge queue"]);
  for (const d of decls) {
    qs.add(d.label);
    qs.add(d.label.split(" ")[0]!);
    for (const w of [...(d.words ?? []), ...(d.aliases ?? [])]) qs.add(w);
    for (const p of (d as { parts?: readonly { key: string; label: string }[] }).parts ?? []) qs.add(p.label);
  }
  const named = conditionsNamed();
  const defaults = Object.fromEntries(decls.map((d) => [d.id, (d as { default?: unknown }).default]));
  return {
    queries: [...qs],
    facts: [
      { values: {}, holds: {} },
      { values: Object.fromEntries(named.values.map((v) => [v, defaults[v]])), holds: Object.fromEntries(named.holds.map((h) => [h, true])) },
      { values: Object.fromEntries(named.values.map((v) => [v, true])), holds: Object.fromEntries(named.holds.map((h, i) => [h, i % 2 === 0])) },
    ],
  };
}

const key = (e: { kind: string; screen: string; id?: string; label: string; section?: string; sectionTitle?: string; group: string; screenTitle: string; item?: string }) =>
  [e.kind, e.screen, e.id ?? "", e.label, e.section ?? "", e.sectionTitle ?? "", e.group, e.screenTitle, e.item ?? ""].join("|");

test("item 115: the find box hides a section whose page condition fails, and the unconditioned rows inside it", () => {
  const fixture = {
    ...KIT_PAGES,
    "public-links": {
      screen: "public-links",
      sections: [
        {
          id: "through",
          title: "Through another computer",
          when: { setting: "public-links.route", equals: "via", variant: true },
          items: [{ view: "through", parts: [], actions: ["public-links.resync"] }],
        },
        {
          id: "free",
          title: "Cloudflare Free",
          when: { setting: "public-links.route", in: ["quick", "account"] },
          items: [{ view: "tunnel", parts: [], actions: ["public-links.turn-on"] }],
        },
      ],
    },
  } as never;
  const table = findTable(settingsList(), fixture, () => true);
  const found = (route: unknown, q: string) => findIn(table)(q, { values: { "public-links.route": route }, holds: {} });
  const via = found({ via: { nodeId: "n" } }, "Resync");
  assert.ok(via.some((e) => e.kind === "section" && e.section === "through" && e.item === "public-links.resync"), `on via the through section and its action are found: ${JSON.stringify(via)}`);
  const quick = found("quick", "Resync");
  assert.ok(!quick.some((e) => e.section === "through" || e.id === "public-links.resync"), `on quick the hidden section's unconditioned action is not found: ${JSON.stringify(quick)}`);
  const freeQuick = found("quick", "Cloudflare Free");
  assert.ok(freeQuick.some((e) => e.kind === "section" && e.section === "free"), "Cloudflare Free's heading is found on quick");
  assert.ok(!found({ via: { nodeId: "n" } }, "Cloudflare Free").some((e) => e.kind === "section" && e.section === "free"), "and not on via");
  assert.ok(!found({ via: { nodeId: "n" } }, "Turn On").some((e) => e.id === "public-links.turn-on" || e.section === "free"), "Turn On is in the hidden free section on via");
});

test("every find entry on a kit-drawn screen carries the section its page places it in", () => {
  const table = findTable(settingsList(), KIT_PAGES, kitDraws);
  const world = { shown: () => true, unavailable: () => null };
  const sections = (screen: Screen) => (table.sections[screen] ?? []).map((row) => searchSectionOf(row, world));
  const entries = indexOver(SCREEN_PAGES, table.rows, { sections, visibility: () => ({ shown: true, available: true }) });
  const problems: string[] = [];
  let checked = 0;
  for (const e of entries) {
    if (!kitDraws(e.screen) || !e.id) continue;
    checked++;
    // Item 52: a declared part's row (`<base id>#<key>`) sits in its base declaration's section.
    const base = e.id.includes("#") ? e.id.slice(0, e.id.indexOf("#")) : e.id;
    const holders = KIT_PAGES[e.screen].sections.filter((s) => sectionIds(s.items).includes(base)).map((s) => s.id);
    if (holders.length === 0) problems.push(`${e.screen}: ${e.id} ("${e.label}") is in no section of its page`);
    else if (holders.length > 1) problems.push(`${e.screen}: ${e.id} is in ${holders.length} sections (${holders.join(", ")})`);
    if (!e.section) problems.push(`${e.screen}: ${e.id} ("${e.label}") carries no section`);
    else if (holders.length === 1 && e.section !== holders[0]) problems.push(`${e.screen}: ${e.id} carries section ${e.section}, its page places it in ${holders[0]}`);
  }
  assert.deepEqual(problems, []);
  assert.ok(checked > 0, "no kit-drawn screen has a find entry");
  const reset = entries.find((e) => e.screen === "alignment" && e.id === "alignment.reset");
  assert.equal(reset?.section, "defaults", "Alignment's Reset Alignment to Defaults is found at its section");
});

test("a setting hit folds into its section hit when it is the section's only item or shares its title; otherwise both stay", () => {
  const vis = () => ({ shown: true, available: true });
  const only = (sections: { id: string; title: string; items: string[] }[]) => (screen: string) => (screen === "notifications" ? sections : []);
  // "Quiet hours" is a section whose only item carries the same label: one hit, opening the section at that row.
  const quiet = [{ id: "quiet-hours", title: "Quiet hours", items: ["notifications.quiet-hours"] }];
  const onNotifications = (q: string) => searchSettings(q, { sections: only(quiet), visibility: vis }).filter((e) => e.screen === "notifications");
  const one = onNotifications("quiet hours");
  assert.deepEqual(one.map((e) => [e.kind, e.label, e.section, e.item]), [["section", "Quiet hours", "quiet-hours", "notifications.quiet-hours"]]);
  // The setting's own words still find it, through the section hit.
  for (const q of ["do not disturb", "from to", "night"])
    assert.deepEqual(onNotifications(q).map((e) => [e.kind, e.label, e.section, e.item]), [["section", "Quiet hours", "quiet-hours", "notifications.quiet-hours"]], q);
  // A section of several rows whose title differs from their labels keeps both: the section and each row of its own.
  const many = [{ id: "phone-alerts", title: "Phone notifications", items: ["notifications.enabled", "notifications.contact"] }];
  const both = searchSettings("phone notifications", { sections: only(many), visibility: vis }).filter((e) => e.screen === "notifications");
  assert.deepEqual(both.map((e) => [e.kind, e.label, e.section, e.item ?? null]), [
    ["section", "Phone notifications", "phone-alerts", null],
    ["switch", "Send phone notifications", "phone-alerts", null],
  ]);
  assert.equal(searchSettings("contact address", { sections: only(many), visibility: vis }).filter((e) => e.screen === "notifications").map((e) => e.id).join(","), "notifications.contact", "the setting stays a hit of its own");
  // Alignment's one-row "Adversarial review" section folds the same way (its row carries that label).
  const review = searchSettings("Adversarial review", { sections: (s) => (s === "alignment" ? [{ id: "review", title: "Adversarial review", items: ["alignment.review"] }] : []), visibility: vis });
  assert.deepEqual(review.map((e) => [e.kind, e.label, e.section, e.item]), [["section", "Adversarial review", "review", "alignment.review"]]);
  // A folded hit reads the setting's own name when it differs from the section's heading (F2 ruling), still opening at its row.
  const plan = (q: string) => searchSettings(q, { sections: (s) => (s === "alignment" ? [{ id: "plan", title: "Plan choices", items: ["alignment.eagerness"] }] : []), visibility: vis }).filter((e) => e.screen === "alignment");
  assert.deepEqual(plan("Plan choices").map((e) => [e.kind, e.label, e.section, e.sectionTitle, e.item]), [["section", "Eagerness", "plan", "Plan choices", "alignment.eagerness"]]);
  for (const q of ["Eagerness", "eager", "careful"])
    assert.ok(plan(q).some((e) => e.kind === "section" && e.label === "Eagerness" && e.section === "plan" && e.item === "alignment.eagerness"), q);
});

test("an item hit in an untitled section carries that section's id, and the table adds no words for the untitled section", () => {
  // A kit-drawn page with an untitled section holding one declared row: it places its row, but names no heading.
  const pages = { ...KIT_PAGES, alignment: { screen: "alignment", sections: [{ id: "untitled-block", items: [{ row: "alignment.eagerness" }] }] } as unknown as Page<"alignment"> };
  const table = findTable(settingsList(), pages, () => true);
  assert.deepEqual(table.sections.alignment, [["untitled-block", "", 1, ["alignment.eagerness"]]]);
  const find = findIn(table);
  const hit = find("Eagerness", { values: {}, holds: {} }).find((e) => e.id === "alignment.eagerness")!;
  assert.equal(hit.section, "untitled-block", "the item hit carries its section's id");
  assert.equal(hit.sectionTitle, undefined, "an untitled section names no title");
  // The untitled section contributes no words of its own: its id finds nothing, and no section hit exists for it.
  const world = { shown: () => true, unavailable: () => null };
  const entries = indexOver(SCREEN_PAGES, table.rows, {
    sections: (screen) => (table.sections[screen] ?? []).map((row) => searchSectionOf(row, world)),
    visibility: () => ({ shown: true, available: true }),
  });
  assert.deepEqual(entries.filter((e) => e.kind === "section" && e.section === "untitled-block"), []);
  assert.deepEqual(find("untitled block", { values: {}, holds: {} }).filter((e) => e.screen === "alignment"), []);
});

test("a folded hit found by its section's heading shows the setting's name and the section's name on its line", () => {
  const sections = (screen: string) => (screen === "public-links" ? [{ id: "through", title: "Through another computer", items: ["public-links.ingress-port"] }] : []);
  const hit = searchSettings("Through another computer", { sections, visibility: () => ({ shown: true, available: true }) }).find((e) => e.section === "through")!;
  assert.equal(hit.label, "Ingress port", "the one hit reads the setting's own name");
  assert.equal(hit.sectionTitle, "Through another computer");
  assert.equal(hitDesc(hit, "Public links", "Projects and sharing"), "In Public links · Through another computer", "the line names the heading too, so why it matched is on the row");
  // A section hit already named by its label doesn't repeat the heading; a normal item hit still names its section.
  assert.equal(hitDesc({ kind: "section", label: "Plan choices", sectionTitle: "Plan choices" }, "Alignment", "Agent behavior"), "In Alignment");
  assert.equal(hitDesc({ kind: "choice", label: "Eagerness", sectionTitle: "Plan choices" }, "Alignment", "Agent behavior"), "In Alignment · Plan choices");
  assert.equal(hitDesc({ kind: "screen", label: "Alignment" }, "Alignment", "Agent behavior"), "Agent behavior");
});

test("item 121: voice.device-settings declares its Apply and Revert buttons as parts with today's words, each with a find row", () => {
  const d = declOf("voice.device-settings")!;
  const parts = (d as { parts?: readonly { key: string; label: string }[] }).parts;
  assert.deepEqual(parts, [
    { key: "entry", label: "Use These Settings" },
    { key: "revert", label: "Revert to Previous" },
  ], "the keys match the parity targets voice.device-settings#entry / #revert, with today's words");
  for (const [id, label] of [
    ["voice.device-settings#entry", "Use These Settings"],
    ["voice.device-settings#revert", "Revert to Previous"],
  ] as const) {
    const row = FIND_ROWS.find((r) => r[0] === id);
    assert.ok(row, `${id}: a find row`);
    assert.equal(row[1], d.kind, `${id}: its base's kind`);
    assert.equal(row[2], label, `${id}: its label`);
    assert.ok(` ${row[3]} `.includes(` ${normalizeWords(label)} `), `${id}: "${label}" among its words`);
    assert.ok(row[4].includes(normalizeWords(label)), `${id}: "${label}" among its names`);
  }
});

test("item 127: accounts.add-login and accounts.openai-sign-in declare their in-flow Cancel buttons as find: false parts with no find row", () => {
  for (const baseId of ["accounts.add-login", "accounts.openai-sign-in"] as const) {
    const d = declOf(baseId)!;
    assert.equal(d.kind, "action", `${baseId}: an action`);
    const parts = (d as { parts?: readonly { key: string; label: string; find?: false }[] }).parts;
    assert.deepEqual(parts, [{ key: "cancel", label: "Cancel", find: false }], `${baseId}: its cancel part with today's label, find: false (only shown while a sign-in is in progress)`);
    const id = `${baseId}#cancel`;
    assert.equal(FIND_ROWS.find((r) => r[0] === id), undefined, `${id}: no find row`);
  }
});

test("item 137: Outreach declares its action parts with today's words: Resume Sender, Use a Pairing Code Instead and Unlink This Number are findable; in-flow parts are find: false; the local or confirm-only Cancels are not parts", () => {
  const parts = (id: string) => (declOf(id) as { parts?: readonly { key: string; label: string; find?: false }[] }).parts ?? [];
  assert.deepEqual(parts("outreach.reconnect"), [{ key: "anyway", label: "Reconnect Anyway", find: false }], "Reconnect Anyway shows only inside the blocked confirm (OutreachSettings.tsx:354-364)");
  assert.deepEqual(parts("outreach.pause-sender"), [{ key: "resume", label: "Resume Sender" }], "Resume Sender shows whenever the sender is paused (OutreachSettings.tsx:381-394)");
  assert.deepEqual(parts("outreach.link-phone"), [
    { key: "pairing-code", label: "Use a Pairing Code Instead" },
    { key: "get-code", label: "Get Pairing Code", find: false },
    { key: "cancel", label: "Cancel", find: false },
    { key: "try-again", label: "Try Again", find: false },
  ]);
  assert.deepEqual(parts("outreach.unlink"), [{ key: "open", label: "Unlink This Number" }], "the opener is visible whenever the sender is linked (item 125's part mark)");
  for (const [id, label] of [
    ["outreach.pause-sender#resume", "Resume Sender"],
    ["outreach.link-phone#pairing-code", "Use a Pairing Code Instead"],
    ["outreach.unlink#open", "Unlink This Number"],
  ] as const) {
    const row = FIND_ROWS.find((r) => r[0] === id);
    assert.ok(row, `${id}: a find row`);
    assert.deepEqual([row[1], row[2]], ["action", label]);
  }
  // The in-flow parts have no find row; the three Cancels that only close a confirm or go back locally are not parts at all.
  for (const id of ["outreach.reconnect#anyway", "outreach.link-phone#get-code", "outreach.link-phone#cancel", "outreach.link-phone#try-again"]) {
    assert.equal(FIND_ROWS.find((r) => r[0] === id), undefined, `${id}: no find row`);
  }
  for (const [base, key] of [["outreach.reconnect", "cancel"], ["outreach.link-phone", "cancel-code"], ["outreach.unlink", "cancel"]] as const) {
    assert.ok(!parts(base).some((p) => p.key === key), `${base}#${key}: not a declared part`);
    assert.equal(FIND_ROWS.find((r) => r[0] === `${base}#${key}`), undefined, `${base}#${key}: no find row`);
  }
});

test("item 52: a declared part gets a find row of its own, placed in its base's section and hidden with its base", () => {
  const base = { ...declOf("accounts.add-login")!, parts: [{ key: "cancel", label: "Cancel" }] } as Decl;
  const sections = { accounts: [["sign-ins", "Sign-ins", 1, ["accounts.add-login"]]] };
  const table = (d: Decl) => ({ ...findTable([d], {} as never, () => true), sections: sections as never });
  // The part's own row: its label, its base's kind and flags.
  assert.deepEqual(findTable([base], {} as never, () => true).rows.find((r) => r[0] === "accounts.add-login#cancel"), [
    "accounts.add-login#cancel",
    "action",
    "Cancel",
    "cancel",
    ["cancel"],
    0,
    0,
    0,
  ]);
  const hits = (d: Decl, facts: SettingsFacts) => findIn(table(d))("cancel", facts).filter((e) => e.screen === "accounts");
  assert.deepEqual(hits(base, { values: {}, holds: {} }).map((e) => [e.kind, e.id, e.label, e.section, e.sectionTitle]), [["action", "accounts.add-login#cancel", "Cancel", "sign-ins", "Sign-ins"]]);
  // Hidden with its base: the part takes its base's visibleWhen.
  const guarded = { ...base, visibleWhen: { setting: "accounts.openai", equals: "signed-in", because: "Not signed in." } } as Decl;
  assert.deepEqual(hits(guarded, { values: {}, holds: {} }), []);
  assert.equal(hits(guarded, { values: { "accounts.openai": "signed-in" }, holds: {} }).length, 1);
});

test("the find box over the table answers as search over the declarations and Kit's pages, today and with every screen kit-drawn", () => {
  const { queries, facts } = cases();
  const everyDrawn = () => true;
  const tables = [
    { name: "today", find: findSettings, drawn: kitDraws },
    { name: "every screen kit-drawn", find: findIn(findTable(settingsList(), KIT_PAGES, everyDrawn)), drawn: everyDrawn },
  ];
  for (const { name, find, drawn } of tables) {
    const differ: string[] = [];
    for (const f of facts) {
      const { visibility, world } = settingsWorld(f);
      const sections = searchSectionsOfPages(KIT_PAGES, world, drawn);
      for (const q of queries) {
        const want = searchSettings(q, { visibility, sections }).map(key);
        const got = find(q, f).map(key);
        if (want.join("\n") !== got.join("\n")) differ.push(`${JSON.stringify(q)}: +${got.filter((x) => !want.includes(x)).join(", ")} -${want.filter((x) => !got.includes(x)).join(", ")}`);
      }
    }
    assert.deepEqual(differ.slice(0, 5), [], `${name}: ${differ.length} of ${queries.length * facts.length} answers differ`);
  }
});

test("item 89: an action's find entry (parts included) follows the setting visibility rule: its own visibleWhen/available, and a section's 115 condition that hides where it is placed", () => {
  const gate = setting<boolean>({
    id: "organizations.r2-gate",
    kind: "switch",
    label: "R2 gate",
    default: false,
    store: "baton",
    key: "r2Gate",
    save: "staged",
    followers: [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }],
  });
  const guarded = action({
    id: "organizations.r2-act",
    label: "R2 act",
    words: ["r2 act"],
    visibleWhen: { setting: "organizations.r2-gate", equals: true, because: "Turn the gate on first." },
    available: { when: "r2-fact", because: "Not on this computer." },
    parts: [{ key: "go", label: "R2 go" }],
    effects: [{ context: "server", when: "at-once", by: ["server/x.ts"] }],
  });
  const placed = action({
    id: "organizations.r2-plain",
    label: "R2 plain",
    words: ["r2 plain"],
    effects: [{ context: "server", when: "at-once", by: ["server/x.ts"] }],
  });
  // The unconditioned action sits in a page section whose own 115 condition fails while the gate is off.
  const page = {
    screen: "organizations",
    sections: [{ id: "acts", title: "Actions", when: { setting: "organizations.r2-gate", equals: true }, items: [{ button: "organizations.r2-plain" }] }],
  } as unknown as Page<Screen>;
  const table = findTable([gate, guarded, placed] as never, { organizations: page } as never, () => true);
  const find = findIn(table);
  const ids = (q: string, values: Record<string, unknown>, holds: Record<string, boolean>) =>
    find(q, { values, holds })
      .filter((e) => e.screen === "organizations" && e.id !== undefined)
      .map((e) => e.id);
  const gateOn = { "organizations.r2-gate": true };
  // (1) The action's own visibleWhen and available: hidden or unavailable means not listed, and its part follows it.
  assert.deepEqual(ids("R2 act", {}, { "r2-fact": true }), [], "hidden by its own visibleWhen: the action is not listed");
  assert.deepEqual(ids("R2 act", gateOn, { "r2-fact": false }), [], "unavailable on this computer: the action is not listed");
  assert.deepEqual(ids("R2 act", gateOn, { "r2-fact": true }), ["organizations.r2-act"], "shown and available: the action is listed");
  assert.deepEqual(ids("R2 go", gateOn, { "r2-fact": true }), ["organizations.r2-act#go"], "its declared part is listed with it");
  assert.deepEqual(ids("R2 go", {}, { "r2-fact": true }), [], "the part is unlisted with its base while hidden");
  assert.deepEqual(ids("R2 go", gateOn, { "r2-fact": false }), [], "the part is unlisted with its base while unavailable");
  // (2) The section's own 115 condition: while it fails, an unconditioned action placed there is not listed either.
  //      It is the section's one item, so the action folds into the section's hit (item = the action's id).
  assert.deepEqual(ids("R2 plain", {}, {}), [], "a page section's failing when hides the unconditioned action placed in it");
  assert.deepEqual(
    find("R2 plain", { values: gateOn, holds: {} })
      .filter((e) => e.screen === "organizations")
      .map((e) => [e.kind, e.section, e.item]),
    [["section", "acts", "organizations.r2-plain"]],
    "the action is found through its section's hit while the section's when holds",
  );
  assert.ok(!find("Actions", { values: {}, holds: {} }).some((e) => e.kind === "section" && e.screen === "organizations"), "the section is not listed while its when fails");
  assert.ok(find("Actions", { values: gateOn, holds: {} }).some((e) => e.kind === "section" && e.screen === "organizations"), "the section is listed while its when holds");
});

test("item 134: a condition-only fact (named by a visibleWhen) has no find row and needs no section", () => {
  const condFact = fact({ id: "organizations.r2-cond-fact", label: "R2 condition fact", words: ["r2 condition"], source: "probe" });
  const guarded = setting<boolean>({
    id: "organizations.r2-guarded",
    kind: "switch",
    label: "R2 guarded",
    default: false,
    visibleWhen: { setting: "organizations.r2-cond-fact", equals: true, because: "Only when the condition holds." },
    store: "baton",
    key: "r2Guarded",
    save: "staged",
    followers: [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }],
  });
  const rows = findTable([condFact, guarded] as never, {} as never, () => true).rows;
  assert.ok(!rows.some((r) => r[0] === "organizations.r2-cond-fact"), "the condition-only fact has no find row");
  assert.ok(rows.some((r) => r[0] === "organizations.r2-guarded"), "its dependents keep their find rows");
  // Narrowing: a fact both drawn (placed by its page) and used as a condition keeps its find row.
  const pageWithFact = { screen: "organizations", sections: [{ id: "s", title: "S", items: [{ fact: "organizations.r2-cond-fact" }] }] };
  const kept = findTable([condFact, guarded] as never, { organizations: pageWithFact } as never, () => true).rows;
  assert.ok(kept.some((r) => r[0] === "organizations.r2-cond-fact"), "a drawn fact used as a condition keeps its find row");
});

// "Find a setting": what search lists, what it leaves out, what a hit names. Expected results are
// written out as literals here (independent of the module's rule), so a wrong rule cannot pass itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCREENS, isSetting, searchLabelOf, setting, type Decl } from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import { PAGES } from "./pages";
import { FIND_LABEL, buildIndex, entryOf, normalizeWords, pageForHit, searchSettings, screenEntry, type SearchSection } from "./search";
import { FIND_ROWS } from "./find-table.generated";

const all = settingsList();

/** Keys and tokens are never listed, whatever a lookup says. */
const SECRET_IDS = ["accounts.api-keys", "decisions.jev-key", "mcp-servers.secrets", "mcp-servers.sign-ins", "public-links.account-token"];
/** Set elsewhere (a chat's menu): not listed until a screen's section places them. */
const SET_ELSEWHERE_IDS = ["general.worker-priority", "memory.new-chats-type", "outreach.org-senders", "overseer.memory", "summaries.line-models"];
/** Conditional declarations: listed while their live state says shown and available. */
const CONDITIONAL_IDS = ["experimental.briefing-mode", "general.agent-cpu", "mesh.subscriptions", "mesh.sync-logins", "public-links.account", "public-links.gateway", "public-links.ingress-port"];
/** Condition-only facts (item 134): named by a visibleWhen, with no drawn row; never listed. */
const CONDITION_FACT_IDS = ["mesh.on"];
/** A live lookup that says every declaration is shown and available on this computer now. */
const ALL_SHOWN = () => ({ shown: true, available: true });
/** A declaration's declared parts (item 52: find lists one row per part, id `<base id>#<key>`, under the base's screen). */
const partsOf = (d: Decl): readonly { key: string; label: string; find?: false }[] => (d as { parts?: readonly { key: string; label: string; find?: false }[] }).parts ?? [];
/** Its findable parts: every declared part not marked find: false (a part shown only in a passing state or as a variant). */
const findablePartsOf = (d: Decl): readonly { key: string; label: string }[] => partsOf(d).filter((p) => p.find !== false);
const partIdsOf = (d: Decl): string[] => findablePartsOf(d).map((p) => `${d.id}#${p.key}`);
/** Strictly a listed id: a real declaration, or a declared part `<base>#<key>` whose base declares that key. */
const declaredPartOf = (id: string): { base: Decl; part: { key: string; label: string } } | undefined => {
  const at = id.indexOf("#");
  if (at <= 0) return undefined;
  const base = declOf(id.slice(0, at));
  const part = base && partsOf(base).find((p) => p.key === id.slice(at + 1));
  return base && part ? { base, part } : undefined;
};
const baseId = (id: string): string => (id.includes("#") ? id.slice(0, id.indexOf("#")) : id);
const LISTED_IDS = all
  .filter((d) => !SECRET_IDS.includes(d.id) && !SET_ELSEWHERE_IDS.includes(d.id) && !CONDITION_FACT_IDS.includes(d.id))
  .flatMap((d) => [d.id, ...partIdsOf(d)])
  .sort();
const UNCONDITIONAL_IDS = LISTED_IDS.filter((id) => !CONDITIONAL_IDS.includes(baseId(id)));
const NO_SECTIONS = () => [];
const sectionsOn = (screen: string, sections: readonly SearchSection[]) => (s: string) => (s === screen ? sections : []);

test("every declared part is either findable with a unique label on its screen, or marked find: false because it shows only in a passing state or as a variant", () => {
  const entries = buildIndex(PAGES, { visibility: ALL_SHOWN }).filter((e) => e.id);
  const problems: string[] = [];
  for (const d of all) {
    const screen = d.id.split(".")[0]!;
    for (const p of partsOf(d)) {
      const id = `${d.id}#${p.key}`;
      const row = FIND_ROWS.find((r) => r[0] === id);
      if (p.find === false) {
        if (row) problems.push(`${id}: marked find: false has a find row`);
        if (entries.some((e) => e.id === id)) problems.push(`${id}: marked find: false is listed`);
        continue;
      }
      if (!row) {
        problems.push(`${id}: a findable part has no find row (a part shown only in a passing state or as a variant is marked find: false)`);
        continue;
      }
      if (!entries.some((e) => e.id === id)) problems.push(`${id}: a findable part is not listed (mark find: false if it shows only in a passing state or as a variant)`);
      const same = entries.filter((e) => e.screen === screen && e.label === p.label);
      if (same.length > 1) problems.push(`${id}: its label "${p.label}" is not unique on ${screen} (${same.map((e) => e.id).join(", ")}): a findable part needs a unique label, or mark find: false when it shows only in a passing state or as a variant`);
    }
  }
  assert.deepEqual(problems, []);
});

test("item 134: a condition-only fact (mesh.on) has no find entry even with a lookup saying everything shows", () => {
  for (const id of CONDITION_FACT_IDS) {
    const d = declOf(id)!;
    assert.ok(all.some((x) => x.visibleWhen?.setting === id), `${id} is named by some visibleWhen`);
    assert.equal(d.kind, "fact", `${id} is a fact`);
  }
  assert.ok(!buildIndex(PAGES, { visibility: ALL_SHOWN }).some((e) => e.id !== undefined && CONDITION_FACT_IDS.includes(e.id)), "a condition-only fact is never listed");
});

test("every listed id exists in the declarations, and every screen has its one destination", () => {
  const entries = buildIndex(PAGES);
  const ids = entries.flatMap((e) => (e.id ? [e.id] : []));
  assert.equal(new Set(ids).size, ids.length, "a declaration is listed twice");
  for (const id of ids) {
    if (declOf(id)) continue;
    const part = declaredPartOf(id);
    assert.ok(part, `${id} is not a declared setting, button, fact or a part its base declaration declares`);
  }
  assert.equal(entries.filter((e) => e.kind === "screen").length, 22, "one destination per screen");
  for (const p of PAGES) {
    const e = screenEntry(p.id);
    assert.ok(e, `${p.id} has a destination`);
    assert.equal(e.screenTitle, p.title);
    assert.equal(e.group, p.group);
    assert.equal(e.label, p.title);
    assert.equal(e.id, undefined, "a destination is not a declaration");
    assert.equal(pageForHit(e), p);
  }
  assert.ok(entries.every((e) => (SCREENS as readonly string[]).includes(e.screen)), "every entry names a screen");
});

test("with no lookup and no screen placing them, only the unconditional declarations are listed", () => {
  // The literal exception lists match the declarations they stand for (a changed list fails here).
  for (const id of SECRET_IDS) assert.equal(declOf(id)?.secret, true, `${id} is a secret`);
  for (const id of SET_ELSEWHERE_IDS) { const d = declOf(id)!; assert.ok(isSetting(d) && d.setElsewhere, `${id} is set elsewhere`); }
  assert.deepEqual(all.filter((d) => d.secret).map((d) => d.id).sort(), SECRET_IDS);
  assert.deepEqual(all.filter((d) => isSetting(d) && d.setElsewhere).map((d) => d.id).sort(), SET_ELSEWHERE_IDS);
  // No lookup: conditional declarations are left out; every unconditional one is listed.
  assert.deepEqual(all.filter((d) => !d.secret && (d.visibleWhen || d.available)).map((d) => d.id).sort(), ["experimental.briefing-mode", "general.agent-cpu", "mesh.subscriptions", "mesh.sync-logins", "public-links.account", "public-links.gateway", "public-links.ingress-port"]);
  assert.deepEqual(buildIndex(PAGES).flatMap((e) => (e.id ? [e.id] : [])).sort(), UNCONDITIONAL_IDS);
  // A lookup saying shown and available includes them; then every non-secret, non-set-elsewhere declaration is listed.
  assert.deepEqual(buildIndex(PAGES, { visibility: ALL_SHOWN }).flatMap((e) => (e.id ? [e.id] : [])).sort(), LISTED_IDS);
});

test("every listed declaration is findable by its label, and by each of its words and aliases", () => {
  assert.ok(LISTED_IDS.length > 230, `${LISTED_IDS.length} listed declarations`);
  for (const id of LISTED_IDS) {
    // A declared part's row carries only its own declared label (item 52); a declaration carries its own words and aliases.
    const part = declaredPartOf(id);
    const d = declOf(id);
    assert.ok(d || part, `${id} is listed`);
    const label = d ? d.label : part!.part.label;
    const words = d ? [...(d.words ?? []), ...(d.aliases ?? [])] : [];
    assert.ok(
      searchSettings(label, { visibility: ALL_SHOWN }).some((h) => h.id === id),
      `${id} is found by its label ${JSON.stringify(label)}`,
    );
    for (const word of words) {
      assert.ok(
        searchSettings(word, { visibility: ALL_SHOWN }).some((h) => h.id === id),
        `${id} is found by ${JSON.stringify(word)}`,
      );
    }
  }
  for (const p of PAGES) {
    assert.ok(searchSettings(p.title).some((h) => h.kind === "screen" && h.screen === p.id), `${p.id} is found by its title`);
    for (const alias of p.aliases ?? []) {
      assert.ok(searchSettings(alias).some((h) => h.kind === "screen" && h.screen === p.id), `${p.id} is found by its old name ${alias}`);
    }
  }
});

test("a secret entry is never listed, whatever the lookup or sections say", () => {
  const sections = () => [{ id: "keys", title: "Keys", items: SECRET_IDS }];
  for (const id of SECRET_IDS) {
    assert.equal(entryOf(id), undefined, `${id} is not listed`);
    assert.equal(entryOf(id, { visibility: () => ({ shown: true, available: true }), sections }), undefined, `${id} stays out however shown`);
    assert.ok(!searchSettings(declOf(id)!.label).some((h) => h.id === id), `${id} is not found by its label`);
  }
  // The section entry itself still exists; only the secret declarations stay out.
  const entries = buildIndex(PAGES, { sections });
  assert.ok(entries.some((e) => e.kind === "section" && e.section === "keys"));
  assert.deepEqual(entries.filter((e) => e.section === "keys" && e.id).map((e) => e.id), []);
});

test("a conditional declaration is left out with no lookup, and listed only while a lookup says shown and available", () => {
  // With no lookup at all, every conditional declaration is absent: Agents' CPU and How the coordinator briefs.
  for (const id of CONDITIONAL_IDS) {
    const d = declOf(id)!;
    assert.ok(d.visibleWhen || d.available, `${id} carries a condition`);
    assert.equal(entryOf(id), undefined, `${id} is absent with no visibility lookup`);
    assert.ok(!searchSettings(d.label).some((h) => h.id === id), `${id} is not found by its label with no lookup`);
    assert.ok(!buildIndex(PAGES).some((e) => e.id === id), `${id} is not in the default index`);
  }
  const hidden = (id: string, state: { shown: boolean; available: boolean }) => ({ visibility: (other: string) => (other === id ? state : { shown: true, available: true }) });
  for (const id of CONDITIONAL_IDS) {
    const d = declOf(id)!;
    const visible = { shown: true, available: true };
    assert.ok(entryOf(id, hidden(id, visible)), `${id} is listed while shown and available`);
    assert.ok(entryOf(id, { visibility: ALL_SHOWN }), `${id} is listed under a lookup that says all shown and available`);
    assert.ok(searchSettings(d.label, hidden(id, visible)).some((h) => h.id === id), `${id} is found by its label while shown`);
    assert.equal(entryOf(id, hidden(id, { shown: false, available: true })), undefined, `${id} is left out while hidden`);
    assert.equal(entryOf(id, hidden(id, { shown: true, available: false })), undefined, `${id} is left out while unavailable`);
    assert.equal(entryOf(id, hidden(id, { shown: false, available: false })), undefined, `${id} is left out while hidden and unavailable`);
  }
  // The lookup decides each declaration: showing only Agents' CPU leaves only that declaration listed.
  const onlyAgentCpu = buildIndex(PAGES, { visibility: (id) => ({ shown: id === "general.agent-cpu", available: true }) });
  assert.deepEqual(onlyAgentCpu.filter((e) => e.id).map((e) => e.id), ["general.agent-cpu"]);
});

test("a declaration set elsewhere is listed only when a screen's section places it", () => {
  const placement: readonly SearchSection[] = [{ id: "memory", title: "Memory", items: ["overseer.memory"] }];
  const sections = sectionsOn("overseer", placement);
  for (const id of SET_ELSEWHERE_IDS) assert.equal(entryOf(id), undefined, `${id} is not listed before a section places it`);
  const listed = entryOf("overseer.memory", { sections });
  assert.ok(listed, "overseer.memory is listed once a section places it");
  assert.equal(listed.section, "memory");
  assert.equal(listed.sectionTitle, "Memory");
  assert.equal(listed.item, "overseer.memory", "its section's single row: one hit, opening the section at that row");
  const hit = searchSettings("Overseer memory", { sections }).find((h) => h.id === "overseer.memory" || h.item === "overseer.memory");
  assert.ok(hit, "placed declaration is found");
  assert.equal(hit.sectionTitle, "Memory");
  // Still out while hidden or unavailable, even when placed.
  assert.equal(entryOf("overseer.memory", { sections, visibility: () => ({ shown: false, available: true }) }), undefined);
  assert.equal(entryOf("overseer.memory", { sections, visibility: () => ({ shown: true, available: false }) }), undefined);
  // The other two stay out: only what a section places is listed.
  for (const id of ["memory.new-chats-type", "outreach.org-senders"]) assert.equal(entryOf(id, { sections }), undefined, id);
});

test("a hit names its screen, its section's name and the declaration; sections are destinations of their own", () => {
  const alignment: readonly SearchSection[] = [
    { id: "plan", title: "Plan choices", items: ["alignment.eagerness", "alignment.style"] },
    { id: "review", title: "Review", items: ["alignment.review"] },
  ];
  const opts = { sections: sectionsOn("alignment", alignment) };
  const sectionHit = searchSettings("Plan choices", opts)[0]!;
  assert.equal(sectionHit.kind, "section");
  assert.equal(sectionHit.screen, "alignment");
  assert.equal(sectionHit.screenTitle, "Alignment");
  assert.equal(sectionHit.label, "Plan choices");
  assert.equal(sectionHit.section, "plan");
  assert.equal(sectionHit.sectionTitle, "Plan choices");
  assert.equal(sectionHit.id, undefined, "a section destination names no declaration");
  const hit = searchSettings("Eagerness", opts).find((h) => h.id === "alignment.eagerness")!;
  assert.equal(hit.screen, "alignment");
  assert.equal(hit.screenTitle, "Alignment");
  assert.equal(hit.label, "Eagerness");
  assert.equal(hit.section, "plan");
  assert.equal(hit.sectionTitle, "Plan choices", "the hit shows its section's name");
  // A section id is searchable too ("overseer-limits" → Overseer limits).
  const byId = sectionsOn("overseer", [{ id: "overseer-limits", title: "Limits", items: [] }]);
  assert.ok(searchSettings("overseer limits", { sections: byId }).some((h) => h.kind === "section" && h.section === "overseer-limits"));
  // Unwired (no sections lookup): declarations carry no section.
  assert.equal(searchSettings("Eagerness").find((h) => h.id === "alignment.eagerness")!.section, undefined);
  assert.equal(searchSettings("Eagerness").find((h) => h.id === "alignment.eagerness")!.sectionTitle, undefined);
});

test("a section is a destination only while it has a heading and is shown and available; untitled, it still places its rows", () => {
  const destinations = (sections: readonly SearchSection[]) =>
    buildIndex(PAGES, { sections: sectionsOn("overseer", sections) }).filter((e) => e.kind === "section").map((e) => e.section);
  assert.deepEqual(destinations([{ id: "overseer-limits", title: "Limits", items: [] }]), ["overseer-limits"]);
  assert.deepEqual(destinations([{ id: "overseer-limits", title: "Limits", items: [], hidden: true }]), [], "hidden");
  assert.deepEqual(destinations([{ id: "overseer-limits", title: "Limits", items: [], unavailable: true }]), [], "unavailable");
  assert.deepEqual(destinations([{ id: "overseer-limits", items: [] }]), [], "a screen's opening section has no heading");
  // Untitled, a section still places a row set elsewhere, which then names its section but no section title.
  const placed = entryOf("overseer.memory", { sections: sectionsOn("overseer", [{ id: "top", items: ["overseer.memory"] }]) })!;
  assert.deepEqual([placed.section, placed.sectionTitle], ["top", undefined]);
});

test("a declaration with a searchLabel shows it as the hit label, and its plain label is still findable", () => {
  // A fixture declaration with the optional searchLabel.
  const fixture = setting<boolean>({
    id: "decisions.fixture-label",
    kind: "switch",
    label: "Plain fixture label",
    searchLabel: "Fixture search label",
    words: ["fixture words"],
    default: false,
    store: "decisions",
    key: "x",
    save: "staged",
    followers: [{ context: "decisions", when: "next-check", by: ["server/x.ts"] }],
  });
  const opts = { declarations: [fixture] };
  const entry = entryOf(fixture.id, opts);
  assert.ok(entry, "the fixture declaration is listed");
  assert.equal(entry.label, "Fixture search label", "the hit shows the search label");
  assert.equal(searchSettings("Fixture search label", opts)[0]?.id, fixture.id, "found by its search label");
  assert.ok(searchSettings("Plain fixture label", opts).some((h) => h.id === fixture.id), "and by its plain label too");
  assert.ok(searchSettings("fixture words", opts).some((h) => h.id === fixture.id), "and by its words");
  // Without a searchLabel the hit shows the plain label.
  const plain = setting<boolean>({
    id: "decisions.plain-label",
    kind: "switch",
    label: "A plain label",
    default: false,
    store: "decisions",
    key: "y",
    save: "staged",
    followers: [{ context: "decisions", when: "next-check", by: ["server/x.ts"] }],
  });
  assert.equal(entryOf(plain.id, { declarations: [plain] })?.label, "A plain label");
});

test("\"Organizations\" finds the organizations screen, titled Hand-off defaults", () => {
  const hits = searchSettings("Organizations");
  const screen = hits.find((h) => h.kind === "screen" && h.screen === "organizations");
  assert.ok(screen, "the screen is found by its old name");
  assert.equal(screen.label, "Hand-off defaults");
  assert.equal(screen.screenTitle, "Hand-off defaults");
  assert.equal(hits[0], screen, "the old name names the screen first");
  assert.equal(searchSettings("Hand-off defaults")[0]?.screen, "organizations");
  // A declaration's old name still finds it: "Hand-off sessions" → organizations.messages-max.
  assert.ok(searchSettings("Hand-off sessions").some((h) => h.id === "organizations.messages-max"));
});

test("every real declaration's hit label is free of placeholders and unique on its screen (search labels in place)", () => {
  const entries = buildIndex(PAGES).filter((e) => e.id);
  const placeholders = entries.filter((e) => /<[^>]+>/.test(e.label)).map((e) => e.id!).sort();
  assert.deepEqual(placeholders, [], "no hit label shows a placeholder");
  const twice = new Map<string, string[]>();
  for (const e of entries) {
    const key = `${e.screen} :: ${e.label}`;
    twice.set(key, [...(twice.get(key) ?? []), e.id!]);
  }
  const groups = [...twice.entries()].filter(([, ids]) => ids.length > 1).map(([k, ids]) => [k, ids.sort()] as const).sort();
  assert.deepEqual(groups, [], "no two hits on one screen share a label");
  // The search label is what the hit shows, wherever one is declared; a part row shows its own declared label.
  for (const e of entries) {
    const d = declOf(e.id!);
    const part = d ? undefined : declaredPartOf(e.id!);
    assert.ok(d || part, `${e.id} is a declaration or declared part`);
    assert.equal(e.label, d ? searchLabelOf(d) : part!.part.label);
  }
});

test("an injected declaration reusing a real id is found by its own words, never the real one's", () => {
  searchSettings("Eagerness"); // the real declaration's words are read first
  const real = declOf("alignment.eagerness")!;
  const twin = { ...real, label: "Twin label", words: ["twin words"], aliases: [] } as typeof real;
  const opts = { declarations: [twin] };
  assert.ok(searchSettings("twin words", opts).some((h) => h.id === twin.id), "found by its own words");
  assert.ok(!searchSettings("align mode", opts).some((h) => h.id === twin.id), "not by the real declaration's");
});

test("the find box's count reads all 22, from the page list, and an empty query matches nothing", () => {
  assert.equal(FIND_LABEL, "Find a setting · all 22");
  assert.deepEqual(searchSettings(""), []);
  assert.deepEqual(searchSettings("   "), []);
  assert.deepEqual(searchSettings("!?"), []);
  // Matching folds case and punctuation: "HAND-OFF" finds the Hand-off sessions declaration.
  assert.ok(searchSettings("HAND-OFF").some((h) => h.id === "organizations.messages-max"));
});

test("no runtime or stray text enters an entry: its words are its own static fields", () => {
  const opts = { sections: sectionsOn("alignment", [{ id: "plan", title: "Plan choices", items: ["alignment.eagerness"] }]) };
  for (const e of buildIndex(PAGES, opts)) {
    if (e.kind === "screen") {
      const p = PAGES.find((x) => x.id === e.screen)!;
      assert.equal(e.text, normalizeWords([p.title, ...(p.aliases ?? [])].join(" ")));
    } else if (e.kind === "section") {
      // A section's words are its own plus the static words of a row folded into it (opened at that row). The hit's
      // label is the setting's own name when it differs from the section's heading, so the heading comes from sectionTitle.
      const row = e.item ? declOf(e.item)! : undefined;
      const folded = row ? [...new Set([row.label, searchLabelOf(row)]), ...(row.words ?? []), ...(row.aliases ?? [])] : [];
      assert.equal(e.text, normalizeWords([e.sectionTitle ?? e.label, e.section!.replace(/-/g, " "), ...folded].join(" ")));
    } else {
      const d = declOf(e.id!);
      if (d) {
        const labels = [...new Set([d.label, searchLabelOf(d)])];
        assert.equal(e.text, normalizeWords([...labels, ...(d.words ?? []), ...(d.aliases ?? [])].join(" ")));
        assert.deepEqual(e.names, [...labels, ...(d.aliases ?? [])].map(normalizeWords));
      } else {
        // Item 52: a declared part's row holds its own declared label and nothing from its base.
        const part = declaredPartOf(e.id!)!;
        assert.equal(e.text, normalizeWords(part.part.label));
        assert.deepEqual(e.names, [normalizeWords(part.part.label)]);
      }
    }
  }
});

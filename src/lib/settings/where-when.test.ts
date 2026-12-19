// Where, how it saves, and when: the fixed word sets over every declaration, and the when-line's gate.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTEXT_IDS,
  MOMENT_IDS,
  SAVE_KINDS,
  action,
  fact,
  setting,
  type Follower,
  type Moment,
  type SaveKind,
} from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import { PLACES, STORES, STORE_IDS, type SyncCategory } from "../../../shared/settings/stores";
import { SAVE_ICONS, SAVE_WORDS, WHEN_CLASSES, saveIcon, saveWord, storeOfDecl, whereOf, whereWord, whenLine } from "./where-when";

const all = settingsList();
const placeWords = new Set<string>(Object.values(PLACES));

test("every where word is one of PLACES, from the store through whereKept", () => {
  const seenPlaces = new Set<string>();
  for (const id of STORE_IDS) {
    for (const syncing of [() => false, () => true]) {
      const w = whereWord(id, syncing);
      assert.ok(placeWords.has(w.word), `${id}: ${w.word} is not one of PLACES`);
      assert.equal(w.word, PLACES[w.place], `${id}: the word is the place's own`);
      assert.equal(w.place, STORES[id].place, `${id}: the place is its store's`);
      seenPlaces.add(w.place);
    }
  }
  assert.deepEqual([...seenPlaces].sort(), Object.keys(PLACES).sort(), "every place of PLACES is exercised by a store");
  for (const d of all) {
    const w = whereOf(d, () => false);
    const store = storeOfDecl(d);
    if (store === undefined) {
      if (d.kind === "fact" && d.source === "probe" && d.where) {
        assert.ok(w, `${d.id} declares its where`);
        assert.equal(w.word, PLACES[d.where], d.id);
        assert.equal(w.place, d.where, d.id);
        assert.equal(w.synced, false, `${d.id}: a probe fact is never synced`);
        assert.ok(placeWords.has(w.word), `${d.id}: ${w.word} is not one of PLACES`);
      } else {
        assert.equal(w, undefined, `${d.id} keeps nothing: no where word`);
        assert.ok(d.kind === "fact" || d.kind === "action", `${d.id}: only a probe fact or a button without a store has none`);
      }
    } else {
      assert.ok(w, `${d.id} has a where word`);
      assert.ok(placeWords.has(w.word), `${d.id}: ${w.word} is not one of PLACES`);
      assert.equal(w.place, STORES[store].place, d.id);
    }
  }
  // The rule isn't vacuous: some declarations have no store (probe facts), some have one.
  assert.ok(all.some((d) => storeOfDecl(d) === undefined));
  assert.ok(all.some((d) => storeOfDecl(d) !== undefined));
});

test("synced comes from the live sync status passed in, never typed", () => {
  // web syncs under category "settings"; auth under "logins"; a store with no sync never does.
  assert.equal(STORES.web.sync?.category, "settings");
  assert.equal(STORES.auth.sync?.category, "logins");
  assert.equal(whereWord("web", () => false).synced, false);
  assert.equal(whereWord("web", () => true).synced, true);
  const asked: SyncCategory[] = [];
  assert.equal(
    whereWord("web", (c) => {
      asked.push(c);
      return c === "settings";
    }).synced,
    true,
  );
  assert.deepEqual(asked, ["settings"], "asks about the store's own sync category");
  // Another category on, this one off: not synced.
  assert.equal(whereWord("web", (c) => c === "logins").synced, false);
  assert.equal(whereWord("auth", (c) => c === "logins").synced, true);
  assert.equal(whereWord("auth", (c) => c === "settings").synced, false);
  // A store with no sync stays unsynced even while every category is on.
  const local = STORE_IDS.find((id) => !STORES[id].sync && STORES[id].place === "host")!;
  assert.ok(local, "a store with no sync exists");
  assert.equal(whereWord(local, () => true).synced, false);
  // The place word never changes with sync status.
  assert.equal(whereWord("web", () => true).word, whereWord("web", () => false).word);
});

test("item 21: a probe fact may declare its where (This host); any other fact refuses one", () => {
  for (const id of ["search.engine", "search.sources", "search.helpers"]) {
    const d = declOf(id)!;
    assert.equal(d.kind, "fact", id);
    assert.deepEqual(whereOf(d, () => true), { word: "This host", place: "host", synced: false }, `${id} says This host, never synced`);
  }
  assert.equal(whereOf(declOf("accounts.claude-cli")!, () => true), undefined, "a probe fact without where keeps no where word");
  assert.throws(() => fact({ id: "search.z", label: "Z", source: "web", where: "host" }), /where is for a probe fact only/);
  assert.doesNotThrow(() => fact({ id: "search.z", label: "Z", source: "probe", where: "host" }));
  // Another place is any of PLACES, never a typed word.
  assert.deepEqual(whereOf(fact({ id: "search.y", label: "Y", source: "probe", where: "computer" }), () => true), { word: "This computer", place: "computer", synced: false });
});

test("every declaration's save word is one of the fixed set, exact for its save kind", () => {
  assert.deepEqual(Object.keys(SAVE_WORDS).sort(), [...SAVE_KINDS].sort(), "one word per save kind");
  assert.equal(SAVE_WORDS.staged, "Applies when you save");
  assert.equal(SAVE_WORDS.immediate, "Saves immediately");
  assert.equal(SAVE_WORDS.action, "Acts immediately");
  assert.equal(SAVE_WORDS["read-only"], "Read-only");
  assert.equal(SAVE_WORDS["own-confirm"], "Applies after you confirm", "Merge Queue's own confirm: proposed words");
  const fixed = new Set<string>(Object.values(SAVE_WORDS));
  for (const d of all) {
    assert.ok(fixed.has(saveWord(d)), `${d.id}: ${saveWord(d)}`);
    assert.equal(saveWord(d), SAVE_WORDS[d.save], `${d.id}: its own save kind's word`);
    if (d.kind === "fact") assert.equal(saveWord(d), "Read-only", d.id);
    if (d.kind === "action") assert.equal(saveWord(d), "Acts immediately", d.id);
  }
  // Each save kind is exercised by real declarations, so the fixed set isn't vacuous.
  for (const kind of SAVE_KINDS) assert.ok(all.some((d) => d.save === kind), `no declaration saves as ${kind}`);
});

/** A real declaration of the given moments, for the class wording. */
function withMoments(id: string, moments: readonly Moment[]) {
  return setting<boolean>({
    id,
    kind: "switch",
    label: "Fixture",
    default: false,
    store: "decisions",
    key: "x",
    save: "staged",
    followers: moments.map((when, i) => ({ context: CONTEXT_IDS[i % CONTEXT_IDS.length]!, when, by: ["server/x.ts"] })) as unknown as [Follower, ...Follower[]],
  });
}

test("the UI's when-line is null for every declaration: no shippable source proves a timing today", () => {
  assert.ok(all.length > 200);
  for (const d of all) assert.equal(whenLine(d), null, `${d.id} prints no when-line`);
  // Not even a bare at-once declaration prints one: the declarations' declared `when` is not proof.
  assert.equal(whenLine(withMoments("decisions.x", ["at-once"])), null);
  assert.equal(whenLine(withMoments("decisions.x", ["next-new-chat", "after-restart"])), null);
});

test("once a proof source exists, the line names the four q12 classes and both times when they differ", () => {
  const proven = () => true;
  const classOf: Record<Moment, keyof typeof WHEN_CLASSES> = {
    "at-once": "next-use",
    "next-turn": "next-use",
    "next-message": "next-use",
    "next-request": "next-use",
    "next-check": "next-use",
    "next-sweep": "next-use",
    "next-send": "next-use",
    "next-notification": "next-use",
    "next-upload": "next-use",
    "next-approval": "next-use",
    "next-page-read": "next-use",
    "next-new-chat": "new-only",
    "first-message": "new-only",
    "next-session": "new-only",
    "next-worker": "new-only",
    "next-process": "new-only",
    "next-proposal": "new-only",
    "next-merge-thread": "new-only",
    "next-landing": "new-only",
    "next-review": "new-only",
    "next-cleanup": "new-only",
    "once-merged": "new-only",
    "next-pass": "pass",
    "next-step": "pass",
    "after-restart": "restart-reload",
    "next-reload": "restart-reload",
  };
  assert.deepEqual([...MOMENT_IDS].sort(), Object.keys(classOf).sort(), "every MOMENTS word has a class");
  for (const m of MOMENT_IDS) {
    assert.equal(whenLine(withMoments("decisions.x", [m]), proven), WHEN_CLASSES[classOf[m]], `${m} reads its class`);
  }
  assert.deepEqual(Object.values(WHEN_CLASSES), ["Follows at next use", "New ones only", "From the next pass", "After a restart or reload"]);
  // Two places at different times: the line names both, in class order; the same class once.
  assert.equal(whenLine(withMoments("decisions.x", ["next-message", "next-new-chat"]), proven), "Follows at next use; new ones only");
  assert.equal(whenLine(withMoments("decisions.x", ["after-restart", "next-step"]), proven), "From the next pass; after a restart or reload");
  assert.equal(
    whenLine(withMoments("decisions.x", ["next-turn", "next-message", "next-check"]), proven),
    "Follows at next use",
    "one class among several places names it once",
  );
  // A fact has no place that follows it, so no when-line even with a source.
  assert.equal(whenLine(fact({ id: "decisions.z", label: "Z", source: "probe" }), proven), null);
  // An action's effects follow it the same way.
  const act = action({ id: "decisions.y", label: "Y", effects: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] });
  assert.equal(whenLine(act, proven), "Follows at next use");
  assert.equal(whenLine(act), null, "and with no proof source it prints none");
});

test("the line prints only when every place's timing is proven", () => {
  const decl = withMoments("decisions.x", ["next-message", "next-new-chat"]);
  assert.equal(whenLine(decl, () => true), "Follows at next use; new ones only");
  // One place unproven: no line at all rather than a line that hides its other time.
  assert.equal(whenLine(decl, (_d, place) => place.when === "next-message"), null);
  assert.equal(whenLine(decl, (_d, place) => place.when === "next-new-chat"), null);
  assert.equal(whenLine(decl, () => false), null);
});

// Save kinds cover the fixed set; every kind used here has a real declaration (above).
test("save kinds are the fixed five", () => {
  const kinds: SaveKind[] = ["staged", "immediate", "own-confirm", "action", "read-only"];
  assert.deepEqual([...SAVE_KINDS], kinds);
});

test("every save word has its icon, one of Sova's icons with its file shipped; a change that waits never shares the at-once bolt", async () => {
  const { existsSync } = await import("node:fs");
  const { ICON_NAMES } = await import("../icon-names");
  assert.deepEqual(Object.keys(SAVE_ICONS).sort(), [...SAVE_KINDS].sort(), "one icon per save kind");
  for (const kind of SAVE_KINDS) {
    const icon = saveIcon(SAVE_WORDS[kind]);
    assert.equal(icon, SAVE_ICONS[kind], `${kind}: its word finds its own kind's icon`);
    assert.ok((ICON_NAMES as readonly string[]).includes(icon), `${kind}: ${icon} is a known icon`);
    assert.ok(existsSync(new URL(`../../../public/icons/${icon}.svg`, import.meta.url)), `${kind}: public/icons/${icon}.svg ships`);
  }
  // At once (saved or acted) is the bolt; a change that waits for Save Changes or its own confirm never is.
  assert.equal(SAVE_ICONS.immediate, "bolt");
  assert.equal(SAVE_ICONS.action, "bolt");
  for (const waits of ["staged", "own-confirm", "read-only"] as const) assert.notEqual(SAVE_ICONS[waits], "bolt", waits);
});

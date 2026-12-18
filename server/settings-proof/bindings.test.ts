// Run: pnpm test -- server/settings-proof/bindings.test.ts
// Every declared setting and button has its proof's binding (al_1 a3), or waits as pending with why (the
// whole setting, or one place of it as "<id> × <context>"). The pending list only shrinks: settings-proof/pending.json names each one allowed to wait, and a binding
// that isn't there yet fails, as does an entry for one that no longer waits. A place whose thing outlives no save
// (`opened: {none}`) is listed with its reason in settings-proof/none.json, so each one is reviewed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CONTEXTS, isFact, settingsList } from "../../shared/settings";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { followersOf, isPending, nonePlaces, ownModules, pendingPlaces, type Bound } from "./engine.test.helper";

const rows = SERVER_BINDINGS as Record<string, Bound | undefined>;
const allowed: string[] = JSON.parse(readFileSync(new URL("./pending.json", import.meta.url), "utf8")).pending;
const reviewedNone: string[] = JSON.parse(readFileSync(new URL("./none.json", import.meta.url), "utf8")).none;

test("every declaration but a read-only fact has a row, and no row names something undeclared", () => {
  const ids = settingsList().filter((d) => !isFact(d)).map((d) => d.id);
  assert.deepEqual(ids.filter((id) => !rows[id]), [], "declared, with no binding and no pending row");
  assert.deepEqual(Object.keys(rows).filter((id) => !ids.includes(id)), [], "a binding for nothing declared");
});

test("the pending list only shrinks", () => {
  const pending = Object.entries(rows).flatMap(([id, b]) => (!b ? [] : isPending(b) ? [id] : pendingPlaces(id, b)));
  assert.deepEqual(pending.filter((id) => !allowed.includes(id)), [], "newly pending: bind it instead");
  assert.deepEqual(allowed.filter((id) => !pending.includes(id)), [], "proven now: take it off settings-proof/pending.json");
});

test("every proven place is a place Sova knows", () => {
  for (const [id, b] of Object.entries(rows)) if (b && !isPending(b)) for (const c of Object.keys(b.places)) assert.ok(c in CONTEXTS, `${id}: ${c}`);
});

test("every place with nothing that outlives a save is a reviewed entry of settings-proof/none.json, word for word", () => {
  const none = Object.entries(rows).flatMap(([id, b]) => (!b || isPending(b) ? [] : nonePlaces(id, b)));
  assert.deepEqual(none.filter((n) => !reviewedNone.includes(n)), [], "a {none} not reviewed: list it in settings-proof/none.json, or drive its handle, or make it {pending}");
  assert.deepEqual(reviewedNone.filter((n) => !none.includes(n)), [], "listed, and no longer a {none}: take it off settings-proof/none.json");
});

test("every follower of every declaration, bound or not, names a module of its own, so a proof can be told to be its", () => {
  // The rule the engine holds a binding to (a module no other follower of the same declaration and context lists),
  // checked at declaring, not only once someone binds it.
  const bad = settingsList().flatMap((d) =>
    followersOf(d)
      .filter((f, _i, all) => !f.by?.length || !ownModules(f, all).length)
      .map((f) => `${d.id} × ${f.context} (${(f.by ?? []).join(", ")})`),
  );
  assert.deepEqual(bad, [], "these followers share every module with another follower in the same place: put each one's call site first");
});

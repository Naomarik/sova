// Run: pnpm test -- server/settings-proof/bindings.test.ts
// Every declared setting and button has its proof's binding (al_1 a3), or waits as pending with why (the
// whole setting, or one place of it as "<id> × <context>"). The pending list only shrinks: settings-proof/pending/<screen>.json names each one allowed to wait, and a binding
// that isn't there yet fails, as does an entry for one that no longer waits. A place whose thing outlives no save
// (`opened: {none}`) is listed with its reason in settings-proof/none/<screen>.json, so each one is reviewed, one proven in a test
// file of its own too (proveOnePlace refuses one not listed).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CONTEXTS, isAction, isFact, settingsList } from "../../shared/settings";
import { ACTION_PARTS, PARTS_OF_ACTIONS } from "../../shared/settings/action-parts.test.helper";
import { readParity } from "../../shared/settings/parity-files.test.helper";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { confirmOf, followersOf, isActionBinding, isPending, nonePlaces, ownModules, partsFailures, pendingPlaces, provenElsewhere, restartEntry, restartPlaces, type Bound } from "./engine.test.helper";
import { readRegistry } from "./registry.test.helper";
import { runtimeProofCalls } from "./proof-registration.test.helper";

const rows = SERVER_BINDINGS as Record<string, Bound | undefined>;
const allowed: string[] = readRegistry("pending", "pending");
const reviewedNone: string[] = readRegistry("none", "none");
const reviewedRestarts: string[] = readRegistry("restart", "restart");

test("every declaration but a read-only fact has a row, and no row names something undeclared", () => {
  const ids = settingsList().filter((d) => !isFact(d)).map((d) => d.id);
  assert.deepEqual(ids.filter((id) => !rows[id]), [], "declared, with no binding and no pending row");
  assert.deepEqual(Object.keys(rows).filter((id) => !ids.includes(id)), [], "a binding for nothing declared");
});

test("the pending list only shrinks", () => {
  const pending = Object.entries(rows).flatMap(([id, b]) => (!b ? [] : isPending(b) ? [id] : pendingPlaces(id, b)));
  assert.deepEqual(pending.filter((id) => !allowed.includes(id)), [], "newly pending: bind it instead");
  assert.deepEqual(allowed.filter((id) => !pending.includes(id)), [], "proven now: take it off settings-proof/pending/<screen>.json");
});

test("every proven place is a place Sova knows", () => {
  for (const [id, b] of Object.entries(rows)) if (b && !isPending(b)) for (const c of Object.keys(b.places)) assert.ok(c in CONTEXTS, `${id}: ${c}`);
});

test("every place with nothing that outlives a save is a reviewed entry of settings-proof/none/<screen>.json, word for word", () => {
  const none = Object.entries(rows).flatMap(([id, b]) => (!b || isPending(b) ? [] : nonePlaces(id, b)));
  assert.deepEqual(none.filter((n) => !reviewedNone.includes(n)), [], "a {none} not reviewed: list it in settings-proof/none/<screen>.json, or drive its handle, or make it {pending}");
  // One proven in a test file of its own is checked there word for word (proveOnePlace refuses one not listed); here it
  // must be a place the binding sends there.
  const elsewhere = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? provenElsewhere(id, b) : []));
  const there = (n: string) => elsewhere.some((e) => n.startsWith(`${e.id} × ${e.context}: `));
  assert.deepEqual(reviewedNone.filter((n) => !none.includes(n) && !there(n)), [], "listed, and no longer a {none}: take it off settings-proof/none/<screen>.json");
});

test("every place restarted before it is looked at with nothing stored is a reviewed entry of settings-proof/restart/<screen>.json, and every entry is used", () => {
  const bound = Object.entries(rows).flatMap(([id, b]) => (!b || isPending(b) ? [] : restartPlaces(id, b)));
  assert.deepEqual(bound.filter((r) => !reviewedRestarts.includes(r)), [], "a restart not reviewed: list it in settings-proof/restart/<screen>.json, or make the place follow what it promises");
  // One proven in a test file of its own is checked there, by proveOnePlace; here it must be a place the binding sends
  // there, whose file restarts with that reason word for word.
  const root = new URL("../../", import.meta.url);
  const elsewhere = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? provenElsewhere(id, b) : []));
  const usedThere = (r: string) =>
    elsewhere.some((e) => {
      const head = restartEntry(e.id, e.context, e.by, "");
      const file = new URL(e.file, root);
      return r.startsWith(head) && existsSync(file) && readFileSync(file, "utf8").includes(`why: ${JSON.stringify(r.slice(head.length))}`);
    });
  assert.deepEqual(reviewedRestarts.filter((r) => !bound.includes(r) && !usedThere(r)), [], "listed, and no place restarts so: take it off settings-proof/restart/<screen>.json");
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

test("a setting or button that asks first has its confirmation in today's Settings and in its proof; one that doesn't has neither", () => {
  // Each declared question is an item of the parity inventory (shared/settings/parity/<screen>.json, kind "confirm"),
  // mapped to "<id>#confirm", on every screen whose items are mapped: the declaration holds today's screen's.
  const parity = readParity();
  const unmapped: string[] = JSON.parse(readFileSync(new URL("../../shared/settings/undeclared.json", import.meta.url), "utf8")).screens;
  const asking = settingsList().filter((d) => confirmOf(d));
  const shown = new Set(Object.values(parity.items).filter((i) => i.kind === "confirm").map((i) => i.to));
  assert.deepEqual(asking.filter((d) => !unmapped.includes(d.id.split(".")[0]!) && !shown.has(`${d.id}#confirm`)).map((d) => d.id), [], "asks first, and no confirm item of today's Settings maps to <id>#confirm");
  // And every confirm item of today's Settings belongs to a declaration that says it asks first.
  const stray = Object.entries(parity.items).filter(([, i]) => i.kind === "confirm" && i.to && !i.to.startsWith("frame:") && !asking.some((d) => d.id === i.to!.split("#")[0]));
  assert.deepEqual(stray.map(([k, i]) => `${k} → ${i.to}`), [], "today's Settings asks first here, and its declaration has no confirm words");
  // A bound setting or button proves its confirmation, or waits for it as pending, exactly when it asks.
  const bad = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) && !!b.confirm !== !!asking.find((d) => d.id === id) ? [id] : []));
  assert.deepEqual(bad, [], "a binding whose confirm doesn't match its declaration's");
});

test("a place proven in a test file of its own is proven there: the file runs proveOnePlace (a button's: proveOneEffect) for exactly that setting, place and module", () => {
  const root = new URL("../../", import.meta.url);
  const elsewhere = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? provenElsewhere(id, b).map((e) => ({ ...e, call: isActionBinding(b) ? "proveOneEffect" : "proveOnePlace" })) : []));
  const missing = elsewhere.filter((e) => {
    const file = new URL(e.file, root);
    if (!e.file.endsWith(".test.ts") || !existsSync(file)) return true;
    return !readFileSync(file, "utf8").includes(`${e.call}(SETTINGS["${e.id}"], "${e.context}", "${e.by}",`);
  });
  assert.deepEqual(missing.map((e) => `${e.id} × ${e.context} × ${e.by}: ${e.file}`), [], "named as proven in a test file that doesn't hold its proveOnePlace (or proveOneEffect) call");
});

test("a bound setting or button proves every button that sits as a part or a step of it and does something, or waits for it as pending", () => {
  // shared/settings/action-parts.test.helper.ts lists them from today's Settings ("<id>#<part>"): a setting's parts
  // (ACTION_PARTS), an action's steps (PARTS_OF_ACTIONS); a wholly pending binding waits for them with the rest of it.
  const bad = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? partsFailures(id, b, isActionBinding(b) ? PARTS_OF_ACTIONS : ACTION_PARTS) : []));
  assert.deepEqual(bad, [], "a binding's parts must be exactly its setting's buttons, or its action's steps, that do something");
});

test("every screen with a bound action registers at least one button proof at run time, and every split part has a live proveScreen call", async () => {
  const { PARTS } = await import("./parts.test.helper");
  const { SETTINGS } = await import("../../shared/settings");
  const calls = await runtimeProofCalls();
  const hasParts = (screen: string) => Object.keys(PARTS).some((id) => id.startsWith(`${screen}.`));
  const badParts = calls
    .filter((c) => c.part !== undefined && c.part > 0 && !hasParts(c.screen))
    .map((c) => `${c.screen}: part ${c.part} in ${c.file} has no PARTS entry for ${c.screen}`);
  assert.deepEqual(badParts, [], "a proveScreen part > 0 call with no PARTS entry for its screen");
  const boundActions = (screen: string): string[] =>
    Object.values(SETTINGS)
      .filter((d) => d.id.startsWith(`${screen}.`) && isAction(d) && rows[d.id] !== undefined && !isPending(rows[d.id]!))
      .map((d) => d.id);
  const registered = new Map<string, number>();
  for (const c of calls) {
    const anyOnly = c.only === undefined || c.only.includes("__proof_registration_unknown__");
    const count = boundActions(c.screen).filter((id) => (c.part === undefined || c.part === 0) && (anyOnly || c.only!.includes(id))).length;
    registered.set(c.screen, (registered.get(c.screen) ?? 0) + count);
  }
  const screens = [...new Set(Object.values(SETTINGS).filter(isAction).map((d) => d.id.split(".")[0]!))].filter((s) => boundActions(s).length > 0);
  const missing = screens
    .filter((s) => (registered.get(s) ?? 0) === 0)
    .map((s) => `${s}: no button proof registered at run time (${boundActions(s).length} bound action${boundActions(s).length === 1 ? "" : "s"}; ${calls.filter((c) => c.screen === s).length} live proveScreen call${calls.filter((c) => c.screen === s).length === 1 ? "" : "s"} for the screen)`);
  assert.deepEqual(missing, [], "screens with bound actions whose proof files register no button proof at run time (a dead call or a comment does not count)");
});

test("a setting proven in parts holds each of its contexts in exactly one part, and each part has a live proveScreen call", async () => {
  const { PARTS } = await import("./parts.test.helper");
  const { SETTINGS } = await import("../../shared/settings");
  // At run time, not by text: the proof files top-level calls executed by proof-registration.test.helper.ts.
  const files = (await runtimeProofCalls()).map((c) => `proveScreen("${c.screen}", ${c.part ?? "undefined"})`);
  for (const [id, parts] of Object.entries(PARTS)) {
    const decl = (SETTINGS as Record<string, Parameters<typeof followersOf>[0]>)[id];
    assert.ok(decl, `${id}: split in parts, and not declared`);
    const held = parts.flat();
    assert.deepEqual([...held].sort(), [...new Set(followersOf(decl).map((f) => f.context))].sort(), `${id}: its parts hold each of its contexts exactly once`);
    const screen = id.split(".")[0];
    // Its call: proveScreen("screen", i) or proveScreen("screen", i, world).
    const namesPart = (t: string, i: number) => t.includes(`proveScreen("${screen}", ${i})`) || t.includes(`proveScreen("${screen}", ${i},`);
    parts.forEach((_, i) => assert.ok(files.some((t) => namesPart(t, i)), `${id}: part ${i} has no test file proving it (proveScreen("${screen}", ${i}))`));
  }
});

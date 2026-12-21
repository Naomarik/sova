// Run: pnpm test -- server/settings-proof/bindings.test.ts
// Every declared setting and button has its proof's binding (al_1 a3), or waits as pending with why (the
// whole setting, or one place of it as "<id> × <context>"). The pending list only shrinks: settings-proof/pending.json names each one allowed to wait, and a binding
// that isn't there yet fails, as does an entry for one that no longer waits. A place whose thing outlives no save
// (`opened: {none}`) is listed with its reason in settings-proof/none.json, so each one is reviewed, one proven in a test
// file of its own too (proveOnePlace refuses one not listed).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { CONTEXTS, isAction, isFact, SCREENS, settingsList } from "../../shared/settings";
import { ACTION_PARTS, PARTS_OF_ACTIONS } from "../../shared/settings/action-parts.test.helper";
import { readParity } from "../../shared/settings/parity-files.test.helper";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { confirmOf, followersOf, isActionBinding, isPending, nonePlaces, ownModules, partsFailures, pendingPlaces, provenElsewhere, restartEntry, restartPlaces, type Bound } from "./engine.test.helper";
import { PARTS, SCREEN_PROOFS } from "./parts.test.helper";
import { readRegistry } from "./registry.test.helper";

const rows = SERVER_BINDINGS as Record<string, Bound | undefined>;
const allowed: string[] = readRegistry("pending");
const reviewedNone: string[] = readRegistry("none");
const reviewedRestarts: string[] = readRegistry("restart");

interface ProveCall {
  call: "proveOnePlace" | "proveOneEffect";
  id: string;
  context: string;
  by: string;
  /** The `why` of the proof's own `restart`, when it gives one. */
  restart?: string;
}

/** Every proveOnePlace / proveOneEffect call a proof test file makes, read from its syntax tree: setting id, place, module, restart reason. */
function proveCalls(file: URL): ProveCall[] {
  const source = ts.createSourceFile(file.pathname, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const consts = new Map<string, ts.ObjectLiteralExpression>();
  for (const st of source.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations)
      if (ts.isIdentifier(d.name) && d.initializer && ts.isObjectLiteralExpression(d.initializer)) consts.set(d.name.text, d.initializer);
  }
  /** A `satisfies` / `as` / parenthesized wrapper stripped. */
  const unwrap = (e: ts.Expression): ts.Expression =>
    ts.isSatisfiesExpression(e) || ts.isAsExpression(e) || ts.isParenthesizedExpression(e) ? unwrap(e.expression) : e;
  /** The `why` a restart object literal gives, following its spread/identifier (e.g. `listenerRestart`). */
  const whyOf = (expr: ts.Expression | undefined): string | undefined => {
    if (!expr) return undefined;
    expr = unwrap(expr);
    if (ts.isIdentifier(expr)) return whyOf(consts.get(expr.text));
    if (!ts.isObjectLiteralExpression(expr)) return undefined;
    for (const p of expr.properties) {
      if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === "why" && ts.isStringLiteralLike(unwrap(p.initializer))) return (unwrap(p.initializer) as ts.StringLiteralLike).text;
      if (ts.isSpreadAssignment(p) && ts.isIdentifier(unwrap(p.expression))) {
        const why = whyOf(consts.get((unwrap(p.expression) as ts.Identifier).text));
        if (why !== undefined) return why;
      }
    }
    return undefined;
  };
  /** The `why` of the `restart` property in the call's proof object argument, if it has one. */
  const restartWhyOf = (call: ts.CallExpression): string | undefined => {
    for (const raw of call.arguments) {
      const arg = unwrap(raw);
      if (!ts.isObjectLiteralExpression(arg)) continue;
      for (const p of arg.properties)
        if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === "restart") return whyOf(p.initializer);
    }
    return undefined;
  };
  const calls: ProveCall[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === "proveOnePlace" || node.expression.text === "proveOneEffect")) {
      const [idArg, contextArg, byArg] = node.arguments;
      const id =
        idArg && ts.isElementAccessExpression(idArg) && ts.isIdentifier(idArg.expression) && idArg.expression.text === "SETTINGS" && idArg.argumentExpression && ts.isStringLiteralLike(idArg.argumentExpression)
          ? idArg.argumentExpression.text
          : undefined;
      const context = contextArg && ts.isStringLiteralLike(contextArg) ? contextArg.text : undefined;
      const by = byArg && ts.isStringLiteralLike(byArg) ? byArg.text : undefined;
      if (id !== undefined && context !== undefined && by !== undefined) {
        const restart = restartWhyOf(node);
        calls.push({ call: node.expression.text, id, context, by, ...(restart !== undefined ? { restart } : {}) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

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
  // One proven in a test file of its own is checked there word for word (proveOnePlace refuses one not listed); here it
  // must be a place the binding sends there.
  const elsewhere = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? provenElsewhere(id, b) : []));
  const there = (n: string) => elsewhere.some((e) => n.startsWith(`${e.id} × ${e.context}: `));
  assert.deepEqual(reviewedNone.filter((n) => !none.includes(n) && !there(n)), [], "listed, and no longer a {none}: take it off settings-proof/none.json");
});

test("every place restarted before it is looked at with nothing stored is a reviewed entry of settings-proof/restart.json, and every entry is used", () => {
  const bound = Object.entries(rows).flatMap(([id, b]) => (!b || isPending(b) ? [] : restartPlaces(id, b)));
  assert.deepEqual(bound.filter((r) => !reviewedRestarts.includes(r)), [], "a restart not reviewed: list it in settings-proof/restart.json, or make the place follow what it promises");
  // One proven in a test file of its own is checked there, by proveOnePlace; here it must be a place the binding sends
  // there, whose own proof call restarts with that reason word for word.
  const root = new URL("../../", import.meta.url);
  const elsewhere = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? provenElsewhere(id, b) : []));
  const parsed = new Map<string, ProveCall[]>();
  const callsOf = (file: string): ProveCall[] => {
    let calls = parsed.get(file);
    if (!calls) parsed.set(file, (calls = proveCalls(new URL(file, root))));
    return calls;
  };
  const usedThere = (r: string) =>
    elsewhere.some((e) => {
      const head = restartEntry(e.id, e.context, e.by, "");
      const file = new URL(e.file, root);
      if (!r.startsWith(head) || !existsSync(file)) return false;
      const why = r.slice(head.length);
      return callsOf(e.file).some((c) => c.id === e.id && c.context === e.context && c.by === e.by && c.restart === why);
    });
  assert.deepEqual(reviewedRestarts.filter((r) => !bound.includes(r) && !usedThere(r)), [], "listed, and no place restarts so: take it off settings-proof/restart.json");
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
  const parsed = new Map<string, ProveCall[]>();
  const callsOf = (e: { file: string }): ProveCall[] => {
    let calls = parsed.get(e.file);
    if (!calls) parsed.set(e.file, (calls = proveCalls(new URL(e.file, root))));
    return calls;
  };
  const missing = elsewhere.filter((e) => {
    const file = new URL(e.file, root);
    if (!e.file.endsWith(".test.ts") || !existsSync(file)) return true;
    return !callsOf(e).some((c) => c.call === e.call && c.id === e.id && c.context === e.context && c.by === e.by);
  });
  assert.deepEqual(missing.map((e) => `${e.id} × ${e.context} × ${e.by}: ${e.file}`), [], "named as proven in a test file that doesn't hold its proveOnePlace (or proveOneEffect) call");
});

test("a bound setting or button proves every button that sits as a part or a step of it and does something, or waits for it as pending", () => {
  // shared/settings/action-parts.test.helper.ts lists them from today's Settings ("<id>#<part>"): a setting's parts
  // (ACTION_PARTS), an action's steps (PARTS_OF_ACTIONS); a wholly pending binding waits for them with the rest of it.
  const bad = Object.entries(rows).flatMap(([id, b]) => (b && !isPending(b) ? partsFailures(id, b, isActionBinding(b) ? PARTS_OF_ACTIONS : ACTION_PARTS) : []));
  assert.deepEqual(bad, [], "a binding's parts must be exactly its setting's buttons, or its action's steps, that do something");
});

test("a setting or button proven in parts holds its contexts in exactly one part, every split screen's bound buttons sit in exactly one part, and every part has proofs", async () => {
  const { SETTINGS } = await import("../../shared/settings");
  for (const screen of SCREENS) {
    const meta = SCREEN_PROOFS[screen]!;
    const ids = Object.keys(PARTS).filter((id) => id.startsWith(`${screen}.`));
    if (meta.parts === "single") assert.deepEqual(ids, [], `${screen}: marked single, so no PARTS entries`);
    else assert.deepEqual(ids.sort(), Object.keys(meta.parts).sort(), `${screen}: its PARTS entries are its metadata's split parts`);
  }
  const byScreen = new Map<string, { id: string; parts: readonly (readonly string[])[] }[]>();
  for (const [id, parts] of Object.entries(PARTS)) {
    const decl = (SETTINGS as Record<string, Parameters<typeof followersOf>[0]>)[id];
    assert.ok(decl, `${id}: split in parts, and not declared`);
    const held = parts.flat();
    assert.deepEqual([...held].sort(), [...new Set(followersOf(decl).map((f) => f.context))].sort(), `${id}: its parts hold each of its contexts exactly once`);
    if (isAction(decl)) {
      const nonEmpty = parts.map((ctxs, i) => (ctxs.length ? i : -1)).filter((i) => i >= 0);
      assert.equal(nonEmpty.length, 1, `${id}: a button must sit in exactly one part (has ${nonEmpty.length} parts naming it)`);
    }
    const screen = id.split(".")[0]!;
    let group = byScreen.get(screen);
    if (!group) {
      group = [];
      byScreen.set(screen, group);
    }
    group.push({ id, parts });
  }
  for (const [screen, entries] of byScreen) {
    const counts = new Set(entries.map((e) => e.parts.length));
    assert.equal(counts.size, 1, `${screen}: its PARTS entries have different part counts`);
    const count = [...counts][0]!;
    for (let i = 0; i < count; i++)
      assert.ok(entries.some((e) => (e.parts[i]?.length ?? 0) > 0), `${screen}: part ${i} names no setting or button to prove`);
    const boundActions = settingsList()
      .filter((d) => d.id.startsWith(`${screen}.`) && isAction(d) && rows[d.id] && !isPending(rows[d.id]!))
      .map((d) => d.id);
    const missing = boundActions.filter((id) => PARTS[id] === undefined);
    assert.deepEqual(missing, [], `${screen}: bound buttons named in no PARTS part (no gaps)`);
  }
});

test("every screen in SCREENS and every part in its PARTS has a generated proof file, checked independently of the generator", async () => {
  const { PROOF_PART_FILES } = await import("./proof-files.test.helper");
  const problems: string[] = [];
  for (const screen of SCREENS) {
    const meta = SCREEN_PROOFS[screen]!;
    const entries = meta.parts === "single" ? [] : Object.entries(meta.parts);
    if (meta.parts !== "single" && entries.length === 0) {
      problems.push(`${screen}: marked split and has no PARTS entries`);
      continue;
    }
    const counts = [...new Set(entries.map(([, parts]) => parts.length))];
    if (counts.length > 1) {
      problems.push(`${screen}: its PARTS entries have different part counts (${counts.join(", ")})`);
      continue;
    }
    const count = meta.parts === "single" ? 1 : counts[0]!;
    const files = count === 1 ? [`${screen}.test.ts`] : (PROOF_PART_FILES[screen] ?? []);
    if (files.length !== count) {
      problems.push(`${screen}: SCREEN_PROOFS has ${count} part${count === 1 ? "" : "s"} and ${files.length} fixed proof file name${files.length === 1 ? "" : "s"} (PROOF_PART_FILES)`);
      continue;
    }
    for (let part = 0; part < count; part++) {
      const file = files[part]!;
      if (!existsSync(join(import.meta.dirname, file))) problems.push(`${screen}: part ${part} has no generated proof file ${file}`);
    }
  }
  assert.deepEqual(problems, [], "every screen and every PARTS part must have its generated proof file (checked from SCREENS and SCREEN_PROOFS, not proofFileSpecs)");
});

test("every required world hook is exported by its screen's world module", async () => {
  const { REQUIRED_WORLD_HOOKS } = await import("./proof-files.test.helper");
  const { pathToFileURL } = await import("node:url");
  const problems: string[] = [];
  for (const screen of SCREENS.filter((s) => SCREEN_PROOFS[s]!.world === "required"))
    if (!existsSync(join(import.meta.dirname, "worlds", `${screen}.test.helper.ts`))) problems.push(`${screen}: marked required world, and no world module worlds/${screen}.test.helper.ts`);
  for (const [screen, required] of Object.entries(REQUIRED_WORLD_HOOKS)) {
    const worldPath = join(import.meta.dirname, "worlds", `${screen}.test.helper.ts`);
    if (!existsSync(worldPath)) {
      problems.push(`${screen}: no world module worlds/${screen}.test.helper.ts`);
      continue;
    }
    let hooks: readonly { part?: unknown; name?: unknown; observe?: unknown }[];
    try {
      const mod = (await import(pathToFileURL(worldPath).href)) as { hooks?: unknown };
      if (!Array.isArray(mod.hooks)) {
        problems.push(`${screen}: worlds/${screen}.test.helper.ts exports no hooks array`);
        continue;
      }
      hooks = mod.hooks as typeof hooks;
    } catch (e) {
      problems.push(`${screen}: its world module could not be loaded: ${(e as Error).message}`);
      continue;
    }
    for (const r of required ?? []) {
      const found = hooks.find((h) => h.name === r.name && h.part === r.part);
      if (!found) problems.push(`${screen}: its world module is missing required hook "${r.name}" (part ${r.part})`);
      else if (typeof found.observe !== "function") problems.push(`${screen}: hook "${r.name}" has no observe function`);
    }
  }
  assert.deepEqual(problems, [], "a required world hook is missing from its world module");
});

test("every screen's proof metadata matches the expected required worlds and setup kinds", () => {
  const expectedWorlds = ["mcp-servers", "merge-queue", "outreach", "public-links"];
  const expectedSetups: Readonly<Record<string, string>> = {
    alignment: "offline-fetch",
    decisions: "jev-stand-in",
    experimental: "antigravity-status",
    general: "offline-fetch",
    memory: "offline-fetch",
    models: "offline-fetch",
    notifications: "push-service",
    profiles: "offline-fetch",
  };
  assert.deepEqual(SCREENS.filter((s) => SCREEN_PROOFS[s]!.world === "required").sort(), [...expectedWorlds].sort(), "the screens whose generated proofs import a world module");
  for (const screen of SCREENS) {
    const meta = SCREEN_PROOFS[screen]!;
    assert.equal(meta.world, expectedWorlds.includes(screen) ? "required" : "none", `${screen}: world marker`);
    assert.equal(meta.setup, expectedSetups[screen] ?? "none", `${screen}: setup kind`);
  }
});

test("every screen proof file is generated from SCREEN_PROOFS byte for byte; an edited file, dead condition, missing file, extra part or hand-written proof file is red", async () => {
  const { proofFileSpecs } = await import("./proof-files.test.helper");
  const specs = proofFileSpecs();
  const expected = new Set(specs.map((s) => s.file));
  const problems: string[] = [];
  for (const s of specs) {
    const path = join(import.meta.dirname, s.file);
    if (!existsSync(path)) {
      problems.push(`${s.screen}: part ${s.part} has no generated proof file ${s.file}`);
      continue;
    }
    if (readFileSync(path, "utf8") !== s.content)
      problems.push(`${s.screen}: ${s.file} (part ${s.part}) is not the generated file (edited, dead condition, extra import or comment); regenerate with server/settings-proof/write-proof-files.test.helper.ts`);
  }
  for (const f of readdirSync(import.meta.dirname).filter((f) => f.endsWith(".test.ts") && f !== "bindings.test.ts")) {
    if (expected.has(f)) continue;
    const text = readFileSync(join(import.meta.dirname, f), "utf8");
    const m = /proveScreen(?:WithHooks)?\s*\(\s*["\x27]([a-z-]+)["\x27]/.exec(text);
    if (/\bproveScreen(?:WithHooks)?\s*\(/.test(text)) problems.push(`${m ? `${m[1]}: ` : ""}unexpected hand-written proof file ${f}: every screen proof file must be generated from SCREEN_PROOFS`);
  }
  assert.deepEqual(problems, [], "generated proof files drifted from SCREEN_PROOFS, or a part has no generated file");
});

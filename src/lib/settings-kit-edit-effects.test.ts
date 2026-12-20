// Run: pnpm test -- src/lib/settings-kit-edit-effects.test.ts
// Item 167: the composite-edit trim — the save-time effect store (filledEffect, the pending list, editEffects,
// clearEditEffects) lives in its own module, loaded through the exact user-action import inside a function; the core
// (button, part lookup, variant labels) stays on open. A press awaits that load and a screen's own stage promise
// before staging, the drawn button stays aria-busy meanwhile and ignores a second press, and the effect runs at save
// exactly once.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setting } from "../../shared/settings/declare";
import type { FormBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { knowDeclarations } from "./settings-kit/declarations";
import { clearEditEffects, createEditPart, editEffects } from "./settings-kit/composite-edit";
import { createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, mouseClick } from "./test-dom-shim.test.helper";
import "./settings-kit/all-declarations.test.helper";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const followers = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
type Doc = { rows: { id: string; name: string }[]; library: Record<string, { id: string }> };
const DOC = "organizations.r2-comp-167" as const;
const COMP = setting<Doc>({
  id: DOC,
  kind: "composite",
  label: "R2 167 comp",
  default: { rows: [], library: {} },
  store: "baton",
  key: "r2Comp167",
  save: "staged",
  followers,
  parts: [
    { key: "new", label: "New Profile", edit: { stages: ["rows", "library"] } },
    {
      key: "reset",
      label: "Reset to Defaults",
      edit: { stages: ["rows"], effect: { route: "/api/r2/167/delete", body: { key: "{key}", reset: true } } },
    },
  ],
});
knowDeclarations({ [COMP.id]: COMP });

const start: Doc = { rows: [{ id: "a", name: "A" }, { id: "b", name: "B" }], library: { b: { id: "b" } } };

const tick = () => new Promise((r) => setTimeout(r, 0));
/** Waits until `ok()` holds (the lazy effect chunk and a screen's stage module load across ticks). */
async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting until ${what}`);
}

interface Request {
  method: string;
  route: string;
  body?: unknown;
}

async function editForm() {
  const state = { doc: start, requests: [] as Request[] };
  const transport: Transport = async (path, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    state.requests.push({ method, route: path, ...(body !== undefined ? { body } : {}) });
    return new Response("{}");
  };
  const spec: FormSpec<any> = {
    screen: "organizations",
    label: "R2 167",
    save: "staged",
    settings: [DOC],
    read: async () => ({ values: { [DOC]: state.doc } as never }),
    async write(t, next) {
      for (const e of editEffects(next as Record<string, unknown>)) {
        await t(e.route, { method: e.method, ...(e.body !== undefined ? { body: JSON.stringify(e.body) } : {}) });
      }
      state.doc = (next as Record<string, Doc>)[DOC]!;
      return { ok: true, read: { values: { [DOC]: state.doc } as never } };
    },
  };
  const form = createForm(spec, transport, plainCells) as unknown as FormBinding<any>;
  await form.load();
  return { form, state, field: form.field(DOC as never) };
}

test("item 167: the effect store is its own module, loaded through the exact user-action import inside a function; labels and variants stay in the core", () => {
  const core = read("src/lib/settings-kit/composite-edit.ts");
  const effects = read("src/lib/settings-kit/composite-edit-effects.ts");
  // The exact block comment between import( and the specifier, inside a function (never module scope).
  assert.match(core, /async function loadEditEffects\(\)[\s\S]{0,200}?import\(\/\* user-action \*\/ "\.\/composite-edit-effects"\)/);
  assert.doesNotMatch(core, /^\s*import\s+(?:type\s+)?[^;"']*from\s*["'][^"']*composite-edit-effects["']/m, "the core never statically imports the effects module");
  // The save-time half lives in the effects module, not the core.
  assert.match(effects, /export function editEffects\(/);
  assert.match(effects, /export function clearEditEffects\(/);
  assert.match(effects, /function filledEffect\(/);
  assert.match(effects, /const pending\b/);
  assert.doesNotMatch(core, /function filledEffect\(/);
  // Variant labels and part lookup stay in the core (on open).
  assert.match(core, /export function editPartLabel\(/);
  assert.match(core, /export function editPartDecl\(/);
  // No source module statically imports the effects module (tests excepted): it loads only on a press.
  const statics: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mjs)$/.test(name) && !/\.test\./.test(name)) {
        const src = readFileSync(p, "utf8");
        if (/^\s*import\s+(?:type\s+)?[^;"']*from\s*["'][^"']*composite-edit-effects["']/m.test(src) || /^\s*import\s+["'][^"']*composite-edit-effects["']/m.test(src)) statics.push(p);
      }
    }
  };
  walk(join(ROOT, "src"));
  assert.deepEqual(statics, [], "no source module imports the effects module statically");
});

test("item 167: a press awaits the loaded effect store and a screen's own stage promise before staging; the effect runs at save once", async () => {
  clearEditEffects();
  const { form, state, field } = await editForm();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let stageCalls = 0;
  const part = createEditPart(field, "reset", {
    values: { key: "user:a" },
    stage: async (whole) => {
      stageCalls++;
      await gate;
      const doc = whole[DOC] as Doc;
      return { [DOC]: { ...doc, rows: doc.rows.filter((r) => r.id !== "a") } };
    },
  });
  const pressed = part.press();
  assert.ok(pressed !== undefined && typeof (pressed as Promise<void>).then === "function", "the press answers a promise while the effect store and the stage load");
  await until(() => stageCalls === 1, "the stage runs after the effect store loads");
  assert.deepEqual(field.value(), start, "nothing is staged while the screen's stage code loads");
  assert.deepEqual(editEffects({ [DOC]: field.value() }), [], "no effect is carried before the press stages");
  assert.equal(state.requests.length, 0, "the press writes nothing before or after it stages");
  release();
  await pressed;
  assert.deepEqual((field.value() as Doc).rows.map((r) => r.id), ["b"], "the stage ran after the load and staged its change");
  assert.equal(state.requests.length, 0, "still nothing sent at the press");
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(
    state.requests.filter((r) => r.route === "/api/r2/167/delete"),
    [{ method: "POST", route: "/api/r2/167/delete", body: { key: "user:a", reset: true } }],
    "the declared effect ran once at save, never before",
  );
});

test("item 167: the drawn button stays aria-busy while a press awaits the load and a screen's stage promise, and ignores a second press", async () => {
  clearEditEffects();
  const { form, field } = await editForm();
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let stageCalls = 0;
  try {
    const fixture = await import(compiler.compile(new URL("./settings-kit-167-fixture.test.helper.tsx", import.meta.url).pathname));
    const shim = await import(compiler.shimUrl);
    const solid = await import(new URL("./solid.js", import.meta.resolve("solid-js")).href);
    const dispose = shim.render(
      () =>
        solid.createComponent(fixture.EditButton, {
          field,
          part: "new",
          stage: async (whole: Readonly<Record<string, unknown>>) => {
            stageCalls++;
            await gate;
            const d = whole[DOC] as Doc;
            return { [DOC]: { ...d, rows: [...d.rows, { id: "c", name: "C" }] } };
          },
        }),
      root,
    );
    await tick();
    const button = findAll(root, (n) => n.tag === "button")[0]!;
    assert.ok(button, "the edit button is drawn");
    assert.equal(button.props?.["aria-busy"], undefined, "quiet before the press");
    mouseClick(doc, button);
    await until(() => stageCalls === 1, "the button's press loads the effect store and calls the stage");
    assert.equal(button.props?.["aria-busy"], "true", "the button stays aria-busy while the press awaits the load and stage");
    assert.equal(button.props?.["aria-disabled"], "true", "and aria-disabled");
    assert.ok(!button.disabled, "not natively disabled: it keeps focus while busy");
    mouseClick(doc, button);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(stageCalls, 1, "a second press while the first waits is ignored");
    assert.deepEqual(field.value(), start, "nothing is staged until the stage resolves");
    release();
    await until(() => (field.value() as Doc).rows.some((r) => r.id === "c"), "the press stages its change once the stage resolves");
    await tick();
    assert.equal(button.props?.["aria-busy"], undefined, "busy ends after the press resolves");
    assert.equal(button.props?.["aria-disabled"], undefined);
    dispose();
  } finally {
    restore();
    compiler.dispose();
  }
});

// Run: pnpm test -- src/lib/general-agent-cpu.browser.test.ts
// G4 / Kit 133 / G8 in Solid's reactive build. No DOM exists here (Bun has no document/DOMParser/HTMLElement; other
// *.browser.test.ts files render no DOM and share no helper), so no real input event can fire on a rendered readOnly
// box. Smallest working proof: the editor's SSR markup (align-card-ssr.mjs), Kit's boxInput (what Box's onInput calls),
// and a mounted TextField in the DOM shim whose input event is undone while readOnly. Time (R6): ~0.5-2.5 s fresh.
import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const server = (p: string) => pathToFileURL(join(ROOT, "node_modules", p)).href;
const resolveBare = (s: string) => (s === "solid-js" ? server("solid-js/dist/server.js") : s === "solid-js/web" ? server("solid-js/web/dist/server.js") : import.meta.resolve(s));
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import(server("solid-js/web/dist/server.js"));
const { createForm } = await import("./settings-kit/form");
const { solidCells } = await import("./settings-kit/solid");
const { AGENT_CPU_FORM, GENERAL_FORM_OPTIONS } = await import("./settings-forms/general");
const { AgentCpuEditor } = await importSsr(new URL("../components/GeneralSettings.tsx", import.meta.url), resolveBare);
const kitForm = await importSsr(new URL("../components/form/index.tsx", import.meta.url), resolveBare);
const CPU = (maxCores: number) => ({ available: true, why: null, cores: 64, maxCores, inForce: maxCores });
const tick = async (n = 20) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
async function editor(put: () => Promise<Response>, initial: number) {
  let puts = 0;
  const t = async (path: string, init?: RequestInit) => {
    if (!path.endsWith("/api/settings/agent-cpu")) return Response.json({ error: "no route" }, { status: 404 });
    if ((init?.method ?? "GET") === "PUT") { puts++; return put(); }
    return Response.json(CPU(initial));
  };
  const form = createForm(AGENT_CPU_FORM, t as never, solidCells, GENERAL_FORM_OPTIONS(AGENT_CPU_FORM, () => []));
  let cores: any = null;
  const props = {
    fields: { "general.agent-cpu": form.field("general.agent-cpu") },
    part: (_id: string, spec: { key: string }) => ((spec.key === "cores" ? (cores = (form as any).part("general.agent-cpu", spec)) : (form as any).part("general.agent-cpu", spec))),
  };
  const draw = () => {
    const html = renderToString((() => AgentCpuEditor(props as never)) as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
    const tag = /<input\b[^>]*id="setting-general\.agent-cpu#cores"[^>]*>/.exec(html)?.[0] ?? "";
    return { value: /value="([^"]*)"/.exec(tag)?.[1], readOnly: /\sreadonly\b/i.test(tag), disabled: /\sdisabled(?:=""|\s|>)/.test(tag) };
  };
  await form.load();
  draw(); // binds the editor's parts
  return { form, cores: () => cores, draw, puts: () => puts };
}
test("normal edit: the box reads 5, typing 7 makes it 57 and the draft takes 57", async () => {
  const ed = await editor(async () => Response.json(CPU(57)), 5);
  assert.deepEqual([ed.draw().value, ed.draw().readOnly], ["5", false], "before any save the box reads 5 and is editable");
  const el = { value: "5" };
  el.value += "7";
  assert.equal(kitForm.boxInput(el, ed.draw().readOnly, "5", (raw: string) => ed.cores().input(raw)), true, "normal typing applies");
  for (let i = 0; i < 80 && ed.form.saving(); i++) await tick(1);
  await tick();
  assert.deepEqual([el.value, ed.cores().value(), ed.draw().value], ["57", 57, "57"], "normal edit: box 57, draft 57, saved 57");
});
test("held save: the box is readOnly, the box and the draft keep 5; after release it reads 5 and is editable", async () => {
  let release!: (r: Response) => void;
  const held = new Promise<Response>((r) => (release = r));
  const ed = await editor(async () => held, 4);
  assert.equal(ed.draw().value, "4");
  ed.cores().input("5"); // a normal edit to 5 starts the immediate save, held at the PUT that saves 5
  for (let i = 0; i < 80 && (!ed.puts() || !ed.form.saving()); i++) await tick(1);
  assert.deepEqual([ed.puts(), ed.form.saving(), ed.draw().value, ed.draw().readOnly, ed.draw().disabled], [1, true, "5", true, false], "PUT held; box reads 5, readOnly, no native disabled");
  assert.equal(typeof kitForm.boxInput, "function", "Kit 133's boxInput exists");
  const el = { value: "5" };
  el.value += "7";
  assert.equal(kitForm.boxInput(el, ed.draw().readOnly, "5", (raw: string) => ed.cores().input(raw)), false, "typing while held applies nothing");
  assert.deepEqual([el.value, ed.cores().value(), ed.draw().value], ["5", 5, "5"], "typing while held: box keeps 5, draft keeps 5");
  release(Response.json(CPU(5)));
  await held;
  for (let i = 0; i < 80 && ed.form.saving(); i++) await tick(1);
  assert.deepEqual([ed.form.saving(), ed.draw().value, ed.draw().readOnly], [false, "5", false], "after release: saved, box reads 5, editable");
});
test("Box's onInput calls boxInput: an input event on a readOnly box is undone and applies nothing; an editable one applies", async () => {
  const { createTestDom, installTestDom, createUniversalCompiler, makeNode, findAll, fireBubble } = await import("./test-dom-shim.test.helper");
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  try {
    const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
    const [formMod, shim, solid] = await Promise.all([
      import(pathToFileURL(compiler.compile(join(ROOT, "src", "components", "form", "index.tsx"))).href),
      import(compiler.shimUrl),
      import(solidUrl) as Promise<typeof import("solid-js")>,
    ]);
    const root = makeNode(doc, "root");
    doc.setRoot(root);
    let value = "5";
    let readOnly = true;
    const applied: string[] = [];
    const props = {
      get label() {
        return "Cores";
      },
      get value() {
        return value;
      },
      get readOnly() {
        return readOnly;
      },
      get onInput() {
        return (raw: string) => void applied.push(raw);
      },
    };
    shim.insert(root, () => shim.createComponent(formMod.TextField as never, props as never));
    const input = findAll(root, (n: { kind?: string; tag?: string }) => n.kind === "el" && n.tag === "input")[0] as unknown as { value: string } | undefined;
    assert.ok(input, "the text box is drawn");
    input.value = "57";
    fireBubble(input as never, ["onInput"], { type: "input", currentTarget: input as never });
    assert.equal(input.value, "5", "typing into the readOnly box is put back to what it held");
    assert.deepEqual(applied, [], "typing while held applies nothing");
    readOnly = false;
    input.value = "57";
    fireBubble(input as never, ["onInput"], { type: "input", currentTarget: input as never });
    assert.equal(input.value, "57", "typing into the editable box keeps what was typed");
    assert.deepEqual(applied, ["57"], "the editable box applies the typed value");
  } finally {
    restore();
    compiler.dispose();
  }
});

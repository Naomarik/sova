// Run: pnpm test -- src/lib/general-agent-cpu.browser.test.ts
// G4 / Kit item 133 in Solid's reactive build: while the Agents' CPU save is held, the cores box is readOnly and typing
// into it leaves it at its saved value (5). The form's cells are Solid's signals (src/lib/settings-kit/solid.ts), the
// editor is the shipped AgentCpuEditor drawn by Solid's renderer, and typing is the box's own input path
// (boxInput: held -> undo the DOM value and apply nothing).
import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// The reactive test runs under browser conditions; the SSR graph it renders resolves Solid's server build explicitly.
const resolveBare = (spec: string): string => {
  if (spec === "solid-js") return pathToFileURL(join(ROOT, "node_modules/solid-js/dist/server.js")).href;
  if (spec === "solid-js/web") return pathToFileURL(join(ROOT, "node_modules/solid-js/web/dist/server.js")).href;
  return import.meta.resolve(spec);
};
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import(pathToFileURL(join(ROOT, "node_modules/solid-js/web/dist/server.js")).href);
const { createForm } = await import("./settings-kit/form");
const { solidCells } = await import("./settings-kit/solid");
const { AGENT_CPU_FORM, GENERAL_FORM_OPTIONS } = await import("./settings-forms/general");
const { AgentCpuEditor } = await importSsr(new URL("../components/GeneralSettings.tsx", import.meta.url), resolveBare);
const kitForm = await importSsr(new URL("../components/form/index.tsx", import.meta.url), resolveBare);

const CPU = { available: true, why: null, cores: 8, maxCores: 4, inForce: 4 };

test("while the Agents' CPU save is held, the cores box is readOnly and typing leaves it at 5", async () => {
  let releasePut!: (r: Response) => void;
  const held = new Promise<Response>((r) => (releasePut = r));
  let puts = 0;
  const transport = async (path: string, init?: RequestInit) => {
    if (!path.endsWith("/api/settings/agent-cpu")) return Response.json({ error: "no route" }, { status: 404 });
    if ((init?.method ?? "GET") === "PUT") {
      puts++;
      return held;
    }
    return Response.json(CPU);
  };
  const form = createForm(AGENT_CPU_FORM, transport as never, solidCells, GENERAL_FORM_OPTIONS(AGENT_CPU_FORM, () => []));
  await form.load();
  let cores: { value(): unknown; input(raw: string): void } | null = null;
  const props = {
    fields: { "general.agent-cpu": form.field("general.agent-cpu") },
    part: (_id: string, spec: { key: string }) => {
      const b = (form as unknown as { part(id: string, spec: unknown): unknown }).part("general.agent-cpu", spec) as { value(): unknown; input(raw: string): void };
      if (spec.key === "cores") cores = b;
      return b;
    },
  };
  // A valid change starts the immediate save, held at the PUT.
  form.field("general.agent-cpu").input("5");
  for (let i = 0; i < 80 && !puts; i++) await Promise.resolve();
  assert.equal(form.saving(), true, "the save is in flight");
  const html = renderToString((() => AgentCpuEditor(props as never)) as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const coresTag = /<input\b[^>]*id="setting-general\.agent-cpu#cores"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(coresTag, /\sreadonly\b/i, "the cores box is readOnly while its own save runs");
  assert.match(coresTag, /\saria-disabled="true"/, "the cores box is aria-disabled while its own save runs");
  assert.equal(/\sdisabled(?:=""|\s|>)/.test(coresTag), false, "no native disabled (focus stays on the box)");
  assert.match(coresTag, /\svalue="5"/, "the box shows the saved value 5");
  // Typing into the held box runs the box's own input path: typing 7 onto 5 makes the DOM value 57, and the held
  // guard puts the DOM value back to 5 and applies nothing.
  assert.equal(typeof kitForm.boxInput, "function", "the box's held-input guard (Kit 133) exists");
  const el = { value: "5" };
  el.value += "7";
  assert.equal(el.value, "57", "the browser typed 7 onto the box's 5");
  let applied = 0;
  const heldNow = /\sreadonly\b/i.test(coresTag);
  assert.equal(heldNow, true, "the box is readOnly while held");
  assert.equal(kitForm.boxInput(el, heldNow, "5", () => applied++), false, "typing while held applies nothing");
  assert.equal(el.value, "5", "typing while held leaves the box at 5");
  assert.equal(applied, 0, "the field is not changed by typing while held");
  assert.equal(cores!.value(), 5, "the ceiling's draft stays 5");
  // Release the save: it lands and the box is editable again.
  releasePut(Response.json({ ...CPU, maxCores: 5, inForce: 5 }));
  await held;
  for (let i = 0; i < 80 && form.saving(); i++) await Promise.resolve();
  const after = renderToString((() => AgentCpuEditor(props as never)) as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const afterTag = /<input\b[^>]*id="setting-general\.agent-cpu#cores"[^>]*>/.exec(after)?.[0] ?? "";
  assert.doesNotMatch(afterTag, /\sreadonly\b/i, "the box is editable again once the save lands");
  assert.doesNotMatch(afterTag, /\saria-disabled="true"/, "the box is not held once the save lands");
  assert.match(afterTag, /\svalue="5"/, "the landed value is shown");
});

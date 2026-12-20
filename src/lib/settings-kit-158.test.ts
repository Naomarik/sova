// Run: pnpm test -- src/lib/settings-kit-158.test.ts
// Items 158/168: the model row's pickers live in their own modules over the shared shell — ModelRefRow (ref, the open
// path), ModelWorkerRow (worker) and ModelPickRow (pick) — with their PageView drawers (MODEL_REF_ROW_DRAWER,
// MODEL_WORKER_ROW_DRAWER, MODEL_PICK_ROW_DRAWER); PageView routes by copy.picker to rowDrawers.modelWorker /
// rowDrawers.modelPick / rowDrawers.model, and a slim drawer asked for another picker throws naming the one to pass.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const refMod = await ssr(new URL("../components/form/model-ref.tsx", import.meta.url));
const workerMod = await ssr(new URL("../components/form/model-worker.tsx", import.meta.url));
const pickMod = await ssr(new URL("../components/form/model-pick.tsx", import.meta.url));
const rowMod = await ssr(new URL("../components/form/model-row.tsx", import.meta.url));
const pageMod = await ssr(new URL("../components/form/page.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});

test("item 158: each picker module draws its own picker over the shared row shell; the combined ModelRow still draws all three", async () => {
  const field = await bindForTest("memory.fallback", { stored: null });
  const ref = html(() => refMod.ModelRefRow({ field, copy: { picker: "ref" } }));
  assert.match(ref, /data-item="memory\.fallback"/);
  assert.match(ref, /id="setting-memory\.fallback-model"/);
  const worker = html(() => workerMod.ModelWorkerRow({ field, copy: { picker: "worker" } }));
  assert.match(worker, /data-item="memory\.fallback"/);
  assert.match(worker, /id="setting-memory\.fallback-backend"/);
  const pick = html(() => pickMod.ModelPickRow({ field, copy: { picker: "pick" } }));
  assert.match(pick, /data-item="memory\.fallback"/);
  assert.match(pick, /id="setting-memory\.fallback-provider"/);
  // The combined entry dispatches to the same three rows.
  assert.match(html(() => rowMod.ModelRow({ field, copy: { picker: "worker" } })), /id="setting-memory\.fallback-backend"/);
  assert.match(html(() => rowMod.ModelRow({ field, copy: { picker: "pick" } })), /id="setting-memory\.fallback-provider"/);
  assert.match(html(() => rowMod.ModelRow({ field, copy: { picker: "ref" } })), /id="setting-memory\.fallback-model"/);
});

test("item 158: a slim row asked for another picker throws naming the drawer to pass", async () => {
  const field = await bindForTest("memory.fallback", { stored: null });
  assert.throws(() => html(() => refMod.ModelRefRow({ field, copy: { picker: "worker" } })), /memory\.fallback is a worker model row: pass MODEL_WORKER_ROW_DRAWER as rowDrawers\.modelWorker/);
  assert.throws(() => html(() => refMod.ModelRefRow({ field, copy: { picker: "pick" } })), /memory\.fallback is a pick model row: pass MODEL_PICK_ROW_DRAWER as rowDrawers\.modelPick/);
  assert.throws(() => html(() => workerMod.ModelWorkerRow({ field, copy: { picker: "ref" } })), /memory\.fallback is a ref model row: pass MODEL_REF_ROW_DRAWER as rowDrawers\.model/);
  assert.throws(() => html(() => pickMod.ModelPickRow({ field, copy: { picker: "worker" } })), /memory\.fallback is a worker model row: pass MODEL_WORKER_ROW_DRAWER as rowDrawers\.modelWorker/);
});

test("items 158/168: PageView routes model rows by copy.picker to modelWorker/modelPick/model drawers, and throws naming rowDrawers.model when none is given", async () => {
  const spec: FormSpec<any> = {
    screen: "memory",
    label: "Memory",
    save: "staged",
    settings: ["memory.fallback"],
    read: async () => ({ values: { "memory.fallback": null } }),
    write: async () => ({ ok: true, read: { values: { "memory.fallback": null } } }),
  };
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  const page = (picker: string) => ({ screen: "memory", sections: [{ id: "s", items: [{ row: "memory.fallback", copy: { picker } }] }] }) as never;
  const words = { readFailed: "Couldn't read." } as never;
  const workerOut = html(() => pageMod.PageView({ page: page("worker"), forms: [form], words, rowDrawers: { modelWorker: workerMod.MODEL_WORKER_ROW_DRAWER, model: refMod.MODEL_REF_ROW_DRAWER } } as never));
  assert.match(workerOut, /id="setting-memory\.fallback-backend"/);
  const pickOut = html(() => pageMod.PageView({ page: page("pick"), forms: [form], words, rowDrawers: { modelPick: pickMod.MODEL_PICK_ROW_DRAWER, model: refMod.MODEL_REF_ROW_DRAWER } } as never));
  assert.match(pickOut, /id="setting-memory\.fallback-provider"/);
  const refOut = html(() => pageMod.PageView({ page: page("ref"), forms: [form], words, rowDrawers: { model: refMod.MODEL_REF_ROW_DRAWER } } as never));
  assert.match(refOut, /id="setting-memory\.fallback-model"/);
  assert.throws(() => html(() => pageMod.PageView({ page: page("worker"), forms: [form], words } as never)), /PageView needs rowDrawers\.model for memory\.fallback/);
  // A ref-only drawer on a worker row throws inside the drawer naming the drawer prop to pass.
  assert.throws(
    () => html(() => pageMod.PageView({ page: page("worker"), forms: [form], words, rowDrawers: { model: refMod.MODEL_REF_ROW_DRAWER } } as never)),
    /memory\.fallback is a worker model row: pass MODEL_WORKER_ROW_DRAWER as rowDrawers\.modelWorker/,
  );
});

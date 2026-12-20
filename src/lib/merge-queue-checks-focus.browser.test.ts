// Run: pnpm test -- src/lib/merge-queue-checks-focus.browser.test.ts (Solid's reactive build).
// Settings → Merge Queue's check rows unit DOM case (Solid's universal renderer over the shared unit DOM shim in
// src/lib/test-dom-shim.test.helper.ts — plain nodes, focus/selection, real mouse order, no browser or layout): this
// is a shim unit test under --conditions=browser, never real-browser or Chrome coverage:
// picking a check's when-it-runs option keeps the chosen radio as the same focused element, and Escape from it
// reaches the dialog's Escape handler (the close prompt), as on master. Before the rows are keyed by check id,
// <For each={visible()}> recreates them on a pick, dropping focus to BODY so Escape never reaches the modal.
// Time (R6): ~2-3 s fresh (babel-preset-solid compiles the editor/kit graph once per run; the test is milliseconds).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import {
  byMark,
  createTestDom,
  createUniversalCompiler,
  findAll,
  fireBubble,
  handlerNames,
  installTestDom,
  keyDown,
  mouseClick,
  type DomNode,
  type TestDom,
} from "./test-dom-shim.test.helper";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const doc: TestDom = createTestDom();
const restoreDom = installTestDom(doc);
const compiler = createUniversalCompiler(ROOT);
after(() => {
  restoreDom();
  compiler.dispose();
});

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { createForm } = await import("./settings-kit/form");
const { MERGE_QUEUE_PROJECT_FORM } = await import("./settings-forms/merge-queue");
const { setMergeQueueOverride, resetMergeQueueState } = await import("./merge-queue-state");
await import("./settings-kit/all-declarations.test.helper");

const shimMod = (await import(compiler.shimUrl)) as {
  insert: (parent: DomNode, accessor: () => unknown) => void;
  createElement: (tag: string) => DomNode;
  createComponent: (comp: (props: Record<string, unknown>) => unknown, props: Record<string, unknown>) => unknown;
};

const CHECK = (id: string, optional: boolean) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
const CHECKS = [CHECK("unit", false), CHECK("e2e", true)];

/** The project form over an in-memory read holding the two checks, with Solid's signals so a pick redraws. */
function projectForm() {
  const values = {
    "merge-queue.land": "local",
    "merge-queue.squash": false,
    "merge-queue.push": false,
    "merge-queue.delete-branches": false,
    "merge-queue.scan": "names-and-secrets",
    "merge-queue.checks": CHECKS,
    "merge-queue.reuse": true,
    "merge-queue.review": true,
  };
  const spec = {
    ...MERGE_QUEUE_PROJECT_FORM,
    read: async () => ({ values: { ...values, "merge-queue.checks": CHECKS } }),
    write: async () => ({ ok: true as const, read: { values: { ...values, "merge-queue.checks": CHECKS } } }),
  };
  return createForm(spec, async () => new Response("{}"), solidCells, { locked: () => null });
}

test("picking a check's when-it-runs option keeps the same radio focused and Escape reaches the close prompt", { timeout: 20_000 }, async () => {
  const editorsMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/components/MergeQueueFieldEditors.tsx"))).href)) as {
    makeFieldEditors: (Save: unknown) => { MergeQueueChecksEditor: (props: unknown) => unknown };
  };
  const form = projectForm();
  await form.load();
  const field = form.field("merge-queue.checks");
  setMergeQueueOverride({ view: {} as never });
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  let escapes = 0;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () => {
      const modal = shimMod.createElement("div");
      modal.props!.class = "settings-modal";
      // The dialog's Escape handler: it raises the unsaved-changes close prompt (SettingsDialog's requestClose).
      modal.props!.onKeyDown = (e: { key?: string }) => {
        if (e.key !== "Escape") return;
        escapes++;
        const prompt = shimMod.createElement("div");
        prompt.props!.class = "settings-close-held";
        prompt.props!["data-item"] = "frame:shell#close";
        shimMod.insert(prompt, () => "Your Merge Queue changes aren't saved.");
        shimMod.insert(modal, () => prompt);
      };
      const Editor = editorsMod.makeFieldEditors(() => null).MergeQueueChecksEditor;
      shimMod.insert(modal, () =>
        shimMod.createComponent(Editor, {
          fields: { "merge-queue.checks": field },
          part: (id: string, spec: unknown) => form.part(id as never, spec as never),
        }),
      );
      return modal;
    });
    return d;
  });
  try {
    const card = byMark(root, "merge-queue.checks#check-unit-when#only-when-picked")[0];
    assert.ok(card, "the unit check draws its Only when picked card");
    const input = findAll(card!, (n) => n.tag === "input")[0];
    assert.ok(input, "the card holds a radio input");
    mouseClick(doc, input!);
    (input as DomNode & { checked?: boolean }).checked = true;
    fireBubble(input!, handlerNames("onChange"), { type: "change" });

    assert.equal((field.value() as { optional: boolean }[])[0]!.optional, true, "the pick stages the check's optional flag");
    assert.equal(doc.activeElement, input, "the chosen radio is still the same focused element after the pick");
    keyDown(doc.activeElement!, "Escape");
    assert.equal(escapes, 1, "Escape from the focused radio reached the dialog's Escape handler");
    assert.equal(byMark(root, "frame:shell#close").length, 1, "Escape raised the close prompt");
  } finally {
    dispose();
    setMergeQueueOverride(null);
    resetMergeQueueState();
  }
});

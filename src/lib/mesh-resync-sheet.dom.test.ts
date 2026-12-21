// Run: pnpm test -- src/lib/mesh-resync-sheet.dom.test.ts
// Kit 161: Public links' MeshResyncSheet places its resync ButtonRow with errorPlacement "slot" and one
// <ActionErrorSlot> for the same binding inside .modal-body, so a refused start shows master's body error banner
// (role=alert, .banner.banner-error) with the action's own words, nothing under the button, and the button keeps focus.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeshResync } from "../../shared/mesh-resync";
import type { Cells } from "./settings-kit/cells";
import { createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, mouseClick, textOf } from "./test-dom-shim.test.helper";

const MSG = "No resync recipe for VPS on Desk.";
const INFO: MeshResync = {
  self: { id: "desk", label: "Desk", commit: "c".repeat(40) },
  hosts: [
    {
      id: "vps",
      label: "VPS",
      state: "skewed",
      commit: "a".repeat(40),
      relation: "behind",
      distance: 12,
      recipe: "vps",
      activity: { turnsRunning: 0, workers: 0 },
    },
  ],
};

const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};
async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting until ${what}`);
}
const hasClass = (n: { props?: Record<string, unknown> }, name: string) => String(n.props?.class ?? "").split(/\s+/).includes(name);

test("a refused resync shows master's body error banner with the action's words, nothing under the button, and the button keeps focus", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (url.startsWith("/api/mesh/resync/")) return Response.json({ error: MSG }, { status: 409 });
    return Response.json({});
  }) as typeof fetch;
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  try {
    const sheetUrl = compiler.compile(new URL("../components/MeshResyncSheet.tsx", import.meta.url).pathname);
    const [sheet, shim, solid] = await Promise.all([import(sheetUrl), import(compiler.shimUrl), import(new URL("./solid.js", import.meta.resolve("solid-js")).href) as Promise<typeof import("solid-js")>]);
    const cells: Cells = {
      cell<T>(initial: T) {
        const [get, set] = solid.createSignal(initial);
        return { get, set: (v: T) => void solid.untrack(() => set(() => v)) };
      },
      untracked: (fn) => solid.untrack(fn),
    };
    const dispose = shim.render(
      () => solid.createComponent(sheet.MeshResyncSheet, { hostId: "vps", info: INFO, onChanged: () => {}, onClose: () => {}, cells }),
      root,
    );
    await until(() => findAll(root, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === "Resync VPS").length === 1, "the resync sheet's Resync button draws");
    const button = findAll(root, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === "Resync VPS")[0]!;
    assert.equal(findAll(root, (n) => n.kind === "el" && n.props?.role === "alert").length, 0, "no error before the press");
    mouseClick(doc, button);
    await until(() => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "public-links.resync#error").length === 1, "the failure draws the one body slot");
    await tick();
    const alerts = findAll(root, (n) => n.kind === "el" && n.props?.role === "alert");
    assert.equal(alerts.length, 1, "exactly one error banner is drawn");
    const alert = alerts[0]!;
    assert.ok(hasClass(alert, "banner") && hasClass(alert, "banner-error"), "the banner is master's .banner.banner-error");
    assert.ok(textOf(alert).includes(MSG), "the banner says the action's own failure words");
    const body = findAll(root, (n) => n.kind === "el" && hasClass(n, "modal-body"))[0]!;
    assert.ok(body, "the sheet has a .modal-body");
    let inside = false;
    for (let cur: typeof alert | null | undefined = alert; cur; cur = cur.parent as typeof alert | null | undefined) if (cur === body) inside = true;
    assert.equal(inside, true, "the error banner sits inside .modal-body");
    const row = findAll(root, (n) => n.kind === "el" && hasClass(n, "row-button"))[0]!;
    assert.equal(textOf(row).includes(MSG), false, "nothing is said under the button row");
    assert.equal(findAll(root, (n) => n.kind === "el" && hasClass(n, "field-error")).length, 0, "no inline error line");
    assert.equal(doc.activeElement, button, "the button keeps focus after the refused press");
    assert.equal(textOf(button).trim(), "Resync VPS", "the button is back to its label after the failure");
    dispose();
  } finally {
    restore();
    compiler.dispose();
    globalThis.fetch = realFetch;
  }
});

// Run: pnpm test src/lib/open-row.test.ts
// The kit's row that opens (src/components/form/open-row.tsx): what stays on its line folded and open, and what its
// button is described by.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderToString } from "solid-js/web";
import { compileSsr } from "./settings-kit/r1.test.helper";

const { OpenRow } = await import(pathToFileURL(compileSsr(fileURLToPath(new URL("../components/form/open-row.tsx", import.meta.url)))).href);
const draw = (props: Record<string, unknown>): string =>
  renderToString(() => OpenRow({ id: "row", label: "Work", onToggle: () => undefined, ...props })).replace(/<!--[\s\S]*?-->/g, "");
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const describedBy = (html: string) => /aria-describedby="([^"]*)"/.exec(html)?.[1] ?? null;

test("chips and end controls stay on the line open or folded; the summary shows only folded, the action only open", () => {
  const row = { tag: "Default", summary: "Opus", action: "Remove", end: "Check Again", children: "inside" };
  assert.equal(words(draw(row)), "Work Default Opus Check Again");
  assert.equal(words(draw({ ...row, open: true })), "Work Default Remove Check Again inside");
});

test("the button is described by the chips, Changed and the summary that are drawn, and by nothing that isn't", () => {
  assert.equal(describedBy(draw({})), null);
  assert.equal(describedBy(draw({ tag: "Default", summary: "Opus", changed: true, describedBy: "reading" })), "reading row-tag row-changed row-value");
  assert.equal(describedBy(draw({ tag: "Default", summary: "Opus", open: true })), "row-tag");
});

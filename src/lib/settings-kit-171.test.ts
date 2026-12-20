// Run: pnpm test -- src/lib/settings-kit-171.test.ts
// Item 171: R1's before-read check over the kit's fold summaries. A plain fold only shows or hides: its summary is
// a registered view-only local button (data-local="Fold", LOCAL_BUTTONS) usable while the form reads. An exclusive
// fold's opening writes its choice field: its summary carries data-fold="exclusive", is NOT local, and stays usable
// while reading like master's Accounts tab strip (src/components/ProviderKeys.tsx:104-128 draw the tabs with no
// disabled; choose() at :69-76 applies at once); a disabled exclusive summary while reading is red.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { plainCells } from "./settings-kit/cells";
import { beforeReadProblems, exclusiveFoldProblems, loadR1Screen, readingLineProblems } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");

const foldAlign = await loadR1Screen("alignment", {
  component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
  helper: new URL("./settings-kit/fold-fixture.test.helper.tsx", import.meta.url),
  words: "FIXTURE_R1_WORDS",
  views: "FIXTURE_R1_VIEWS",
  rowDrawers: "FIXTURE_R1_DRAWERS",
});

test("item 171: while the form reads, a plain fold's summary is a registered view-only local button and an exclusive fold's summary stays usable (master's Accounts tabs), so R1's before-read check passes; a disabled exclusive summary is red", () => {
  // The form has not read: value undefined, every row busy, the page says "Not read yet.".
  const form = createForm(ALIGNMENT_FORM, (async () => new Response("{}")) as never, plainCells);
  const page = {
    screen: "alignment",
    sections: [
      { id: "choices", title: "Plan choices", fold: { summary: "Plan choices" }, items: [{ row: "alignment.eagerness" }, { group: "Style", items: [{ row: "alignment.style" }] }] },
      {
        id: "providers",
        items: [
          { group: "Project manager", fold: { summary: "Project manager", exclusive: { field: "alignment.style", value: "pm" } }, items: [{ row: "alignment.style" }] },
          { group: "Simplified", fold: { summary: "Simplified", exclusive: { field: "alignment.style", value: "simplified" } }, items: [] },
        ],
      },
    ],
  } as unknown as Page<"alignment">;
  const out = html(() => foldAlign.PageView({ page, forms: [form], words: foldAlign.words, views: foldAlign.views, rowDrawers: foldAlign.rowDrawers }));
  const plain = /<button[^>]*class="fold-summary sec-fold"[^>]*>/.exec(out)?.[0] ?? "";
  assert.ok(plain, `the plain fold's summary is drawn while reading: ${out}`);
  assert.match(plain, /\sdata-local="Fold"/, "a plain fold's summary is a view-only local button");
  assert.doesNotMatch(plain, /\sdisabled/, "and usable while reading");
  const exclusive = [...out.matchAll(/<button[^>]*class="fold-summary group-fold"[^>]*>/g)].map((m) => m[0]);
  assert.equal(exclusive.length, 2, "both exclusive fold summaries are drawn while reading");
  for (const tag of exclusive) {
    assert.match(tag, /\sdata-fold="exclusive"/, "an exclusive fold's summary carries its own marker, never data-local");
    assert.doesNotMatch(tag, /\sdata-local=/, "an exclusive fold writes its choice field, so it is not a local button");
    assert.doesNotMatch(tag, /\sdisabled/, "master's Accounts tabs stay usable while loading (ProviderKeys.tsx:104-128)");
  }
  assert.deepEqual(beforeReadProblems(out), [], "R1's before-read check passes: the plain fold is a registered local button, the exclusive summaries the kit's usable fold summaries");
  assert.deepEqual(exclusiveFoldProblems(out), []);
  assert.deepEqual(readingLineProblems(out, "settings-alignment-not-read"), []);
  const off = '<button type="button" class="fold-summary group-fold" aria-expanded="false" aria-controls="fold-alignment-p" data-fold="exclusive" disabled>Providers</button>';
  assert.deepEqual(exclusiveFoldProblems(off), [/<button[^>]*>/.exec(off)![0]], "an exclusive fold summary drawn while reading is red if it is disabled");
});

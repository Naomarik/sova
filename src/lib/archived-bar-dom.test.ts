// An archived chat's place for the composer (components/ArchivedBar, §chat.transcript/instant-open "An archived
// chat"): its one line and Unarchive, nothing else (no message box, attachments, model or mode). Rendered with
// Solid's SSR build, as setup-start-dom.test.ts does.
import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { ArchivedBar, ARCHIVED_WORDS } = await importSsr(new URL("../components/ArchivedBar.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const draw = (busy: boolean): string =>
  renderToString(() => solid.createComponent(ArchivedBar as never, { busy, onUnarchive: () => {} } as never)).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[^>]*-->/g, "");

test("the archived bar is its line and one Unarchive button, and nothing of the composer", () => {
  const html = draw(false);
  assert.ok(html.includes(ARCHIVED_WORDS));
  assert.equal(ARCHIVED_WORDS, "This session is archived. Unarchive it to send.");
  assert.equal(html.match(/<button/g)?.length, 1, "one button");
  assert.match(html, /<button[^>]*class="button button-primary"[^>]*>.*Unarchive<\/span><\/button>/s);
  for (const part of ["<textarea", "<form", "composer-foot", "composer-model", "<input"]) assert.ok(!html.includes(part), part);
  // The line names the button for assistive technology, as the composer's reason does.
  const id = html.match(/<p class="composer-notice archived-bar-note" id="([^"]+)"/)?.[1];
  assert.ok(id && html.includes(`aria-describedby="${id}"`), html);
});

test("while Unarchive runs its button says busy (and ignores presses)", () => {
  assert.match(draw(true), /<button[^>]*aria-disabled="true"/);
  assert.doesNotMatch(draw(false), /aria-disabled/);
});

// Sova's own fonts on a test page built with `setContent` (the vis tests in a real Chrome or Chromium). The app's
// stylesheet names its faces by `/fonts/…` URLs, which a page with no origin can't fetch: the text then falls through
// to whatever sans-serif the computer has, and a test that measures lines measures that font, not the one Sova draws
// with. Here each face is inlined as a data: URL, and the page waits until the faces its text uses have loaded.
// A test helper (*.test.helper.ts): only tests import it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright-core";

const FONTS = join(import.meta.dirname, "../../public/fonts");

/** The app's CSS with every `url("/fonts/<file>.woff2")` turned into the file's data: URL. */
export function withAppFonts(css: string): string {
  let inlined = 0;
  const out = css.replace(/url\((["']?)\/fonts\/([\w.-]+\.woff2)\1\)/g, (_m, _q, name: string) => {
    inlined++;
    return `url("data:font/woff2;base64,${readFileSync(join(FONTS, name)).toString("base64")}")`;
  });
  assert.ok(inlined > 0, "the CSS names Sova's fonts (design/tokens.css)");
  return out;
}

/** Waits until every face the page's text uses has loaded, and fails unless the body's font (Inter) is one of them:
    measured text is then in Sova's own font on every computer. Call it after the page's content is in place. */
export async function appFontsReady(page: Page): Promise<void> {
  const faces = await page.evaluate(async () => {
    // Each font the page's elements are drawn in (family, weight, style, size) is asked for outright, rather than left
    // to start with the first layout; `ready` then settles once every load has.
    const used = new Set([...document.querySelectorAll("body, body *")].map((el) => getComputedStyle(el).font).filter(Boolean));
    // A face that fails is reported below by its status, not by this load's rejection.
    await Promise.all([...used].map((font) => document.fonts.load(font).catch(() => [])));
    await document.fonts.ready;
    return [...document.fonts].map((f) => ({ family: f.family.replace(/^["']|["']$/g, ""), status: f.status }));
  });
  assert.deepEqual(
    faces.filter((f) => f.status === "error" || f.status === "loading"),
    [],
    "every face the page asked for loaded",
  );
  assert.ok(
    faces.some((f) => f.family === "Inter" && f.status === "loaded"),
    `the body's font is Sova's Inter: ${JSON.stringify(faces.filter((f) => f.status === "loaded"))}`,
  );
}

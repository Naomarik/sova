// Run: pnpm test -- src/lib/settings-texts-apart.test.ts
// Two facts on a Settings tab never read as one word. Models drew "Refused Onethis account may not use it" and
// Extensions' review "Adds lines under repliesAdds a tab to New Session": inline elements that only a stylesheet kept
// apart, which lost its rules. Here each such text is a line of its own in the markup, whatever the styles do.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SAMPLE_REVIEW } from "./extensions-states.test.helper";
import { placeLines } from "./extensions-settings";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const load = (name: string) => importSsr(new URL(`../components/${name}.tsx`, import.meta.url), (s: string) => import.meta.resolve(s));

const BLOCK = /<\/?(?:address|article|aside|dd|div|dl|dt|fieldset|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tr|ul)\b[^>]*>/g;
/** The lines a browser draws with no stylesheet at all: a block element starts a new one, an inline element doesn't. */
const linesOf = (html: string): string[] =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(BLOCK, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#39;|&#x27;/g, "'")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

test("Extensions' review: each place it adds to and each thing left out is a line of its own", async () => {
  const { makeExtensionsViews } = await load("ExtensionsSettings");
  const review = { ...SAMPLE_REVIEW, leftOut: ["Network: api.example.com", "Files: /etc"] };
  const action = { decl: { id: "extensions.approve", label: "Approve" }, disabled: () => null, running: () => false, asking: () => null, error: () => null, typed: () => "", press: async () => {}, input: () => {} };
  const source = { add: () => ({ step: "review", mode: "approve", review }), answer: () => ({ home: "/home/me", rows: [] }), flowError: () => null, approveButton: action, installButton: action };
  const lines = linesOf(renderToString(() => makeExtensionsViews(source).add()));
  const places = placeLines(review.asks.screens);
  assert.ok(places.length > 1, "the sample adds to more than one place");
  for (const text of [...places, ...review.leftOut]) assert.ok(lines.includes(text), `"${text}" is a line of its own:\n${lines.join("\n")}`);
});

test("Models: a Fireworks model this key can't use is a line, and why is the next one", async () => {
  const { FireworksUnoffered } = await load("ModelsSettings");
  const model = (name: string, state: "refused" | "unknown", reason: string) => ({ ref: `fireworks/${name}`, name, state, reason });
  const lines = linesOf(renderToString(() => FireworksUnoffered({ refused: [model("Refused One", "refused", "this account may not use it")], unanswered: [model("Unknown One", "unknown", "timed out")] })));
  for (const name of ["Refused One", "Unknown One"]) assert.ok(lines.includes(name), `"${name}" is a line of its own:\n${lines.join("\n")}`);
  assert.equal(lines.length, 6, `two headings, two names, two reasons:\n${lines.join("\n")}`);
});

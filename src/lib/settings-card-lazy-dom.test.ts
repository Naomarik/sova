// The Settings change card in a transcript loads its code only when a row draws one (components/SettingsToolCardLazy.tsx),
// rendered server-side (Solid's SSR build): a placeholder at the card's estimated height while the code loads, a line
// with Try Again when it failed, the card once it came; Try Again imports afresh (the cache forgets a failed load).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SettingsToolDetails } from "../../shared/project-settings";
import { chunkCache } from "./settings/chunk-cache";
import { chunkState } from "./settings/chunk-state";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (fn: () => unknown) => renderToString(fn as never).replace(/ data-hk="[^"]*"/g, "").replaceAll(/<!--[^>]*-->/g, "");
const { SettingsCardSlot, settingsCardEstimate } = await importSsr(new URL("../components/SettingsToolCardLazy.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const details: SettingsToolDetails = { kind: "settings-card", projectId: "p1", card: null, appliedNow: [], create: false };
const withCard = {
  ...details,
  card: { id: "c1", state: "waiting", title: "Turn on X", why: "", by: { kind: "project-overseer" }, createdAt: "", kept: [{}, {}], files: [], grants: [{}], lands: null, diff: "", fingerprint: "" },
} as unknown as SettingsToolDetails;
const fakeCard = { SettingsToolCard: (p: { details: SettingsToolDetails }) => `[card ${p.details.card?.id ?? "now"}]` };
const settle = () => new Promise((r) => setTimeout(r, 0));

test("while the card's code loads, its row holds a placeholder at the card's estimated height", () => {
  const out = html(() => SettingsCardSlot({ details: withCard, state: { kind: "loading" }, retry() {} }));
  const px = settingsCardEstimate(withCard);
  assert.ok(px > 0);
  assert.match(out, new RegExp(`<div class="kind-pending" style="min-height:\\s*${px}px;?" aria-busy="true" data-settings-card-pending(="")?></div>`));
  assert.doesNotMatch(out, /Try Again|\[card/);
  // A row per setting and grant: a card with more rows is estimated taller; nothing to draw is no height.
  assert.ok(settingsCardEstimate({ ...withCard, card: { ...withCard.card!, kept: [{}, {}, {}, {}] as never } }) > px);
  assert.equal(settingsCardEstimate(details), 0);
});

test("a failed load says so with Try Again, and Try Again imports the code afresh and draws the card", async () => {
  let imports = 0;
  const cache = chunkCache({ card: () => (++imports === 1 ? Promise.reject(new Error("offline")) : Promise.resolve(fakeCard)) });
  const chunk = chunkState(() => cache.load("card"));
  await settle();
  const failed = html(() => SettingsCardSlot({ details: withCard, state: chunk.state(), retry: chunk.retry }));
  assert.match(failed, /<div class="banner banner-error card-error" role="status" data-settings-card-failed(="")?>[\s\S]*This settings card couldn't load\.[\s\S]*<button type="button" class="button button-sm" data-settings-card-retry(="")?>Try Again<\/button>/);
  assert.doesNotMatch(failed, /kind-pending|\[card/);
  chunk.retry();
  await settle();
  assert.equal(imports, 2, "Try Again imported the code again");
  const drawn = html(() => SettingsCardSlot({ details: withCard, state: chunk.state(), retry: chunk.retry }));
  assert.equal(drawn, '<div style="display:contents">[card c1]</div>', "the card is drawn in the placeholder's place");
});

test("a Try Again that fails too asks for the newer Sova (Reload Page), as the toolkit's card failure does", async () => {
  const cache = chunkCache({ card: () => Promise.reject(new Error("gone")) });
  const chunk = chunkState(() => cache.load("card"));
  await settle();
  const first = html(() => SettingsCardSlot({ details: withCard, state: chunk.state(), retry: chunk.retry, retried: false }));
  assert.match(first, /This settings card couldn't load\.[\s\S]*Try Again/);
  assert.doesNotMatch(first, /Reload Page/);
  chunk.retry();
  await settle();
  const again = html(() => SettingsCardSlot({ details: withCard, state: chunk.state(), retry: chunk.retry, retried: true }));
  assert.match(again, /This card needs the newer Sova\. Reload the page to draw it\.[\s\S]*Reload Page/);
  assert.doesNotMatch(again, /Try Again|kind-pending/);
});

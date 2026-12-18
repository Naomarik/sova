#!/usr/bin/env node
// Bring the parity inventory of today's Settings into shared/settings/parity.json: one entry per numbered
// item (`- [ ] GEN-001 (control) …`), its kind and wording, and where it maps (`to`). Mappings already made are
// kept while the item's kind and wording stay the same (a changed item is cleared for review);
// a new item arrives unmapped (`to: null`), which the parity gate (shared/settings/parity.test.ts) refuses
// on any screen that has its declarations. An item that is gone from the inventory is kept and reported:
// an item leaves only by a decision the user made, written in `dropped` by hand.
//
// Usage: node scripts/settings-parity-import.mjs <inventory.md>
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "settings", "parity.json");
const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/settings-parity-import.mjs <inventory.md>");
  process.exit(2);
}
const current = JSON.parse(readFileSync(file, "utf8"));
const items = { ...current.items };
const seen = new Set();
let added = 0;
for (const line of readFileSync(src, "utf8").split("\n")) {
  const m = /^- \[[ x]\] ([A-Z]+-\d{3}) \(([a-z-]+)\) (.*)$/.exec(line);
  if (!m) continue;
  const [, id, kind, text] = m;
  seen.add(id);
  if (!items[id]) {
    items[id] = { kind, text, to: null };
    added++;
  } else if (items[id].kind !== kind || items[id].text !== text) {
    // Same id, another thing: its old mapping isn't reviewed for the new one.
    console.log(`${id}: its ${items[id].kind !== kind ? "kind" : "wording"} changed; its mapping is cleared`);
    items[id] = { kind, text, to: null };
  }
}
const gone = Object.keys(items).filter((id) => !seen.has(id) && !(current.dropped ?? {})[id]);
const order = (a, b) => (a.split("-")[0] === b.split("-")[0] ? a.localeCompare(b) : 0);
const sorted = Object.fromEntries(Object.entries(items).sort(([a], [b]) => order(a, b)));
writeFileSync(file, `${JSON.stringify({ ...current, items: sorted }, null, 2)}\n`);
console.log(`${Object.keys(sorted).length} items, ${added} new${gone.length ? `; no longer in the inventory (kept): ${gone.join(", ")}` : ""}`);

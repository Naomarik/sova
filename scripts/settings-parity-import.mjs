#!/usr/bin/env node
// Bring the parity inventory of today's Settings into shared/settings/parity/<screen>.json: one entry per numbered
// item (`- [ ] GEN-001 (control) …`), its kind and wording, and where it maps (`to`). Each screen has its own
// file, naming its prefix; mappings already made are kept while the item's kind and wording stay the same (a changed
// item is cleared for review); a new item arrives unmapped (`to: null`), which the parity gate
// (shared/settings/parity.test.ts) refuses on any screen that has its declarations. An item that is gone from the
// inventory is kept and reported: an item leaves only by a decision the user made, written in `dropped` by hand.
//
// Usage: node scripts/settings-parity-import.mjs <inventory.md>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "settings", "parity");
const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/settings-parity-import.mjs <inventory.md>");
  process.exit(2);
}
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
const docs = files.map((name) => ({ name, doc: JSON.parse(readFileSync(join(dir, name), "utf8")) }));
const byPrefix = new Map(docs.map(({ name, doc }) => [doc.prefix, { name, doc }]));
const all = { items: Object.assign({}, ...docs.map(({ doc }) => doc.items)), dropped: Object.assign({}, ...docs.map(({ doc }) => doc.dropped)) };
const items = { ...all.items };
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
const gone = Object.keys(items).filter((id) => !seen.has(id) && !(all.dropped ?? {})[id]);
const known = new Set(docs.map(({ doc }) => doc.prefix));
const orphan = Object.keys(items).filter((id) => !known.has(id.split("-")[0]));
if (orphan.length) throw new Error(`no parity file for these prefixes: ${[...new Set(orphan.map((id) => id.split("-")[0]))].join(", ")}`);
// One named item (or dropped decision) per line: wording and mapping changes stay one-line diffs.
const inline = (value) => `{ ${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")} }`;
const entries = (record) => {
  const rows = Object.entries(record);
  if (!rows.length) return "{}";
  return `{\n${rows.map(([k, v], i) => `    ${JSON.stringify(k)}: ${typeof v === "object" && v !== null ? inline(v) : JSON.stringify(v)}${i < rows.length - 1 ? "," : ""}`).join("\n")}\n  }`;
};
const render = (doc) => `{\n${Object.entries(doc).map(([k, v]) => `  ${JSON.stringify(k)}: ${k === "items" || k === "dropped" ? entries(v) : JSON.stringify(v)}`).join(",\n")}\n}\n`;
for (const { name, doc } of docs) {
  const mine = Object.fromEntries(Object.entries(items).filter(([id]) => id.startsWith(`${doc.prefix}-`)).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(join(dir, name), render({ ...doc, items: mine }));
}
console.log(`${Object.keys(items).length} items, ${added} new${gone.length ? `; no longer in the inventory (kept): ${gone.join(", ")}` : ""}`);

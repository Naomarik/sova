// Item 181: the Settings kit's row code stays off the app's first load (src/components/form/index.tsx, imported by
// every plain form) and the button/confirm split keeps every export in src/components/form/button-row.tsx, with row
// helpers in rows.tsx (the shared page closure), never the base form kit or a re-export from it.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const ROW_HELPERS = ["checkboxChange", "changedId", "readLineId", "rowReading", "readingId", "rowBusy", "rowWhy", "rowPinned", "rowUnavailable"] as const;

test("item 181: the base form kit on first load carries no Settings row helper or ConfirmOptions; rows.tsx and button-row.tsx own them", () => {
  const index = read("src/components/form/index.tsx");
  for (const name of [...ROW_HELPERS, "ConfirmOptions", "ConfirmOptionsProps"]) {
    assert.doesNotMatch(
      index,
      new RegExp(`\\b(?:export\\s+(?:const|function|interface)\\s+)?${name}\\b`),
      `src/components/form/index.tsx (the app first load) carries ${name}: keep row helpers in rows.tsx and ConfirmOptions in button-row.tsx`,
    );
  }
  assert.doesNotMatch(index, /shared\/settings-kit/, "the base form kit imports nothing from the Settings kit contract");
  const rows = read("src/components/form/rows.tsx");
  for (const name of ROW_HELPERS) assert.match(rows, new RegExp(`export (?:function|const) ${name}\\b`), `rows.tsx defines ${name}`);
  assert.doesNotMatch(
    rows,
    /import \{[^}]*\b(?:changedId|checkboxChange|readLineId|rowReading|readingId|rowBusy|rowWhy|rowPinned|rowUnavailable)\b[^}]*\} from "\.\/index"/,
    "rows.tsx gets its helpers from itself, not from the first-load form kit",
  );
  const buttonRow = read("src/components/form/button-row.tsx");
  assert.match(buttonRow, /export interface ConfirmOptionsProps\b/, "button-row.tsx defines ConfirmOptionsProps");
  assert.match(buttonRow, /export function ConfirmOptions\b/, "button-row.tsx defines ConfirmOptions");
  assert.match(buttonRow, /export function ConfirmBox\b/, "button-row.tsx keeps ConfirmBox");
  assert.match(buttonRow, /export function ButtonRow\b/, "button-row.tsx keeps ButtonRow");
});

test("item 181: no screen or kit file imports ButtonRow, ConfirmBox or ConfirmOptions from rows; rows.tsx defines none of them", () => {
  const offenders: string[] = [];
  const watched = ["ButtonRow", "ConfirmBox", "ConfirmOptions", "ConfirmBoxParts", "ConfirmBoxProps", "ConfirmOptionsProps"];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(tsx?|m?js)$/.test(entry) || /\.test\.(tsx?|m?js)$/.test(entry)) continue;
      const text = readFileSync(full, "utf8");
      for (const m of text.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
        const spec = m[2] ?? "";
        if (!/(^|\/)rows$/.test(spec)) continue;
        const names = (m[1] ?? "")
          .split(",")
          .map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!.trim());
        for (const n of watched) if (names.includes(n)) offenders.push(`${full.slice(ROOT.length).replace(/^\//, "")} imports ${n} from ${spec}`);
      }
      if (full.endsWith("src/components/form/rows.tsx") && /export (?:function|const|interface) (?:ButtonRow|ConfirmBox|ConfirmOptions)\b/.test(text)) {
        offenders.push("rows.tsx still defines ButtonRow/ConfirmBox/ConfirmOptions");
      }
    }
  };
  walk(join(ROOT, "src"));
  assert.deepEqual(offenders, []);
});

test("item 181: DecisionSettings draws its worker picker from model-worker.tsx, never the combined model-row entry", () => {
  const src = read("src/components/DecisionSettings.tsx");
  assert.match(src, /import \{ ModelWorkerRow as ModelRow \} from "\.\/form\/model-worker";/, "DecisionSettings imports only the worker picker row");
  assert.doesNotMatch(src, /from "\.\/form\/model-row"/, "DecisionSettings loads no model-ref or model-pick picker on open");
});

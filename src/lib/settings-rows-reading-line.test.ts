// Run: pnpm test -- src/lib/settings-rows-reading-line.test.ts
// Item 141: while a form reads, every control the page draws off names the page's "Not read yet." line in its
// aria-describedby (`settings-<screen>-not-read`), as the kit's rows do (R1's check). A select choice row was missing
// it (its select took the fieldset's describedBy built with reading:false); every row kind is checked here.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, PartSpec, Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const selectRow = await importSsr(new URL("../components/form/choice-select.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const listRow = await importSsr(new URL("../components/form/list-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const cc = await importSsr(new URL("../components/form/composite-choice.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const modelRow = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const keyRecorder = await importSsr(new URL("../components/form/key-recorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const partPick = await importSsr(new URL("../components/form/part-pick.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const partSave = await importSsr(new URL("../components/form/part-save.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const ok: Transport = async () => Response.json({});

/** Every control drawn off while reading must name the page's "Not read yet." line. */
function assertOffNamed(out: string, line: string, what: string): void {
  const off = [...out.matchAll(/<(input|button|select|textarea)\b[^>]*>/g)].map((m) => m[0]!).filter((tag) => /\sdisabled(?:=""|\s|>|\/)/.test(tag));
  assert.ok(off.length > 0, `${what}: at least one control is off while reading (got: ${out.slice(0, 200)})`);
  for (const tag of off) {
    assert.match(tag, new RegExp(`\\saria-describedby="(?:[^"]*\\s)?${line}(?:\\s[^"]*)?"`), `${what}: ${tag.slice(0, 90)} names the reading line`);
  }
}

test("item 141: a choice row drawn as a select names the page's 'Not read yet.' line while its form reads (and its cards do too)", async () => {
  const field = await bindForTest("memory.size-uniichat", { stored: 128, loaded: false });
  const copy = {
    as: "select" as const,
    choices: { "16": { label: "8–16 KB" }, "32": { label: "16–32 KB" }, "64": { label: "32–64 KB" }, "128": { label: "64–128 KB" }, "256": { label: "128–256 KB" } },
  };
  const out = html(() => selectRow.ChoiceSelectRow({ field: field as never, copy: copy as never }));
  assert.match(out, /<select[^>]*\sdisabled/);
  assertOffNamed(out, "settings-memory-not-read", "select choice row");
  // The radio-card form of the same row names it on every radio.
  const cardField = await bindForTest("alignment.eagerness", { stored: "eager", loaded: false });
  const cards = html(() =>
    rows.ChoiceRow({
      field: cardField as never,
      copy: { choices: { eager: { label: "Eager" }, careful: { label: "Careful" } } } as never,
    }),
  );
  assertOffNamed(cards, "settings-alignment-not-read", "choice cards");
});

test("item 141: switch, number, text and list rows (line inputs and textarea) name the reading line while their forms read", async () => {
  const sw = await bindForTest("general.summary-line", { stored: true, loaded: false });
  assertOffNamed(html(() => rows.SwitchRow({ field: sw as never })), "settings-general-not-read", "switch row");
  const num = await bindForTest("general.recent-count", { stored: 10, loaded: false });
  assertOffNamed(html(() => rows.NumberRow({ field: num as never })), "settings-general-not-read", "number row");
  const text = await bindForTest("decisions.jev-key", { stored: "", loaded: false });
  assertOffNamed(html(() => rows.TextRow({ field: text as never })), "settings-decisions-not-read", "text row");
  const list = await bindForTest("decisions.exclusions", { stored: [], loaded: false });
  assertOffNamed(html(() => listRow.ListRow({ field: list as never })), "settings-decisions-not-read", "list row lines");
  assertOffNamed(
    html(() => listRow.ListRow({ field: list as never, copy: { lines: { rows: 3 } } as never })),
    "settings-decisions-not-read",
    "list row textarea",
  );
});

test("item 141/170b: a composite choice names the reading line on every control off while reading; a model row with none cards draws no control at all while reading", async () => {
  const route = await bindForTest("public-links.route", { stored: "quick", loaded: false });
  const options = [
    { key: "quick", label: "Cloudflare Free", hint: "A tunnel you run.", is: (v: unknown) => v === "quick", value: "quick" },
    { key: "account", label: "Cloudflare Account", is: (v: unknown) => v === "account", value: "account" },
  ];
  assertOffNamed(html(() => cc.CompositeChoice({ field: route as never, options })), "settings-public-links-not-read", "composite choice");
  // Item 170b: until the read lands a row that may hold none draws no none control (cards) and no picker; the row
  // stays drawn, busy, like master's surrounding layout (SummarizerSettings.tsx:139, SessionTitleSettings.tsx:99).
  const model = await bindForTest("organizations.assistant-model", { stored: null, loaded: false });
  const none = { none: { label: "No model" }, some: { label: "A model" } };
  const readingModel = html(() => modelRow.ModelRow({ field: model as never, copy: { picker: "pick", none } as never }));
  assert.match(readingModel, /^<fieldset class="field picker row-model" data-item="organizations\.assistant-model" aria-busy="true"/, "the row stays drawn and busy while its form reads");
  assert.doesNotMatch(readingModel, /<(?:input|select|button)\b/, "item 170b: no none cards and no picker while the form reads");
});

test("item 141: the key-recorder row and the part-pick/part-save buttons name the reading line while their form reads", async () => {
  type Whole = { chord?: string | null } | null;
  const CHORD: PartSpec<Whole, string | null> = {
    key: "session.new",
    label: "New session",
    kind: "text",
    read: (whole) => whole?.chord ?? null,
    toValue: (whole, part) => ({ ...(whole ?? {}), chord: part }),
  };
  const spec: FormSpec<"voice.device-settings"> = {
    screen: "voice",
    label: "This device's settings",
    save: "immediate",
    settings: ["voice.device-settings"],
    read: async () => ({ values: { "voice.device-settings": { chord: null } } }),
    write: async () => ({ ok: true, read: { values: { "voice.device-settings": { chord: null } } } }),
  };
  const rec = createForm(spec as never, ok, plainCells);
  const part = rec.part("voice.device-settings", CHORD as never);
  assertOffNamed(html(() => keyRecorder.KeyRecorderRow({ field: part })), "settings-voice-not-read", "key-recorder row");
  const choiceField = await bindForTest("alignment.eagerness", { stored: "eager", loaded: false });
  assertOffNamed(
    html(() => partPick.PartPickButton({ field: choiceField as never, part: "choose", value: "careful", label: "Use This" })),
    "settings-alignment-not-read",
    "part-pick button",
  );
  const saveField = await bindForTest("alignment.visuals", { stored: false, loaded: false });
  assertOffNamed(html(() => partSave.PartSaveButton({ field: saveField as never, label: "Save Name" })), "settings-alignment-not-read", "part-save button");
});

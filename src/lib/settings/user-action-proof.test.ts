// Run: pnpm test -- src/lib/settings/user-action-proof.test.ts
// The generated user-action proof runner (src/lib/settings/user-action-proof.test.helper.ts) proven on a synthetic
// screen: it mounts the screen at every listed address through the universal renderer with the test-only chunk loader
// hook, checks no user-action chunk loads at an unlisted address or before its click, performs each declared click,
// and rejects a marked import at module scope or one that runs at mount.
// Time: ~2-3 s fresh: each fixture compiles its small Solid .tsx graph once per test (Babel + esbuild).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { proveUserActions } from "./user-action-proof.test.helper";
import type { ProofEntry } from "../../../scripts/user-action-proofs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const NAV = resolve(dirname(fileURLToPath(import.meta.url)), "../settings-nav.ts");
const ADDRESSES = ["#/settings/alignment", "#/settings/alignment/section/review"];

const REVIEW: ProofEntry = {
  key: "screens.tsx:./review-part",
  spec: "./review-part",
  target: "review-part.tsx",
  addresses: ["#/settings/alignment/section/review"],
  click: { text: "Load review part" },
};
const CLICK: ProofEntry = {
  key: "screens.tsx:./click-part",
  spec: "./click-part",
  target: "click-part.tsx",
  addresses: [],
  click: { text: "Load click part" },
};

/** A small screen whose review address mounts review-part in an effect and whose two buttons load each part on click. */
function fixture(opts: { probe?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "ua-proof-"));
  writeFileSync(join(root, "world.test.helper.ts"), "export const WORLD = { fetch: async () => Response.json({}) };\n");
  writeFileSync(join(root, "review-part.tsx"), "export function ReviewPart() { return <p>review part</p>; }\n");
  writeFileSync(join(root, "click-part.tsx"), "export function ClickPart() { return <p>click part</p>; }\n");
  const probe =
    opts.probe ??
    `import { createEffect, Show } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  createEffect(() => { if (settingsSection() === "review") void loadReview(); });
  return <div><Show when={settingsSection() === "review"}><span>review</span></Show><button onClick={() => void loadReview()}>Load review part</button><button onClick={() => void loadClick()}>Load click part</button></div>;
}
`;
  writeFileSync(join(root, "screens.tsx"), probe);
  const entrySource = `export * as nav from ${JSON.stringify(NAV)};\nexport * as screens from "./screens.tsx";\n`;
  return { root, entry: { source: entrySource, path: join(root, "entry.ts") } };
}

test("the proof runner mounts every address, allows the listed address load and proves each declared click loads its part", async () => {
  const f = fixture();
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [REVIEW, CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

test("a part that loads at an address its entry does not list fails the proof", async () => {
  const f = fixture();
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...REVIEW, addresses: [] }, CLICK] }, { sourceRoot: f.root, entry: f.entry }),
    /user-action chunk "screens\.tsx:\.\/review-part" \(review-part\.tsx\) loaded when mounted at #\/settings\/alignment\/section\/review, which is not in its addresses list \(\[\]/,
  );
});

test("a marked import that runs at mount (not inside the click handler) fails the proof", async () => {
  const f = fixture({
    probe: `import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  if (settingsSection() !== "nope") void loadClick();
  return <div><button onClick={() => void loadClick()}>Load click part</button></div>;
}
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry }),
    /user-action chunk "screens\.tsx:\.\/click-part" \(click-part\.tsx\) loaded when mounted at #\/settings\/alignment, which is not in its addresses list \(.*only its click may load it/,
  );
});

test("a marked import at module scope fails the proof when the screen loads", async () => {
  const f = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const early = import(/* user-action */ "./click-part");
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  return <div><button onClick={() => void loadClick()}>Load click part</button></div>;
}
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry }), /loaded when mounted at #\/settings\/alignment, which is not in its addresses list/);
});

test("a declared click target that is not drawn fails the proof, naming the target and screen", async () => {
  const f = fixture();
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...CLICK, click: { text: "Not There" } }] }, { sourceRoot: f.root, entry: f.entry }),
    /user-action proof for alignment failed:[\s\S]*declared click target \{"text":"Not There"\} not usable when mounted at #\/settings\/alignment: no control with accessible name "Not There"/,
  );
});

test("the world module's fetch stub is installed before mounting: a button drawn from its data is clicked and loads the part", async () => {
  const f = fixture();
  writeFileSync(join(f.root, "world.test.helper.ts"), 'export const WORLD = { fetch: async () => Response.json({ label: "Load click part" }) };\n');
  const probe = `import { createEffect, createSignal } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  const [label, setLabel] = createSignal("Wait");
  createEffect(() => { void (async () => { const r = await fetch("/api/hello"); const b = (await r.json()) as { label?: string }; setLabel(b.label ?? "missing"); })(); });
  return <div><button onClick={() => void loadClick()}>{label()}</button></div>;
}
`;
  writeFileSync(join(f.root, "screens.tsx"), probe);
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

test("STATE_LEAK: a stateful screen gets a fresh module graph per mount, so a cached flag cannot hide a load at an unlisted address", async () => {
  const f = fixture({
    probe: `import { createEffect } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
let cached = false;
const loadReview = () => { if (cached) return; cached = true; void import(/* user-action */ "./review-part"); };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  createEffect(() => { if (settingsSection() === "choices" || settingsSection() === "review") void loadReview(); });
  return <div><button onClick={() => void loadReview()}>Load review part</button><button onClick={() => void loadClick()}>Load click part</button></div>;
}
`,
  });
  const addresses = ["#/settings/alignment", "#/settings/alignment/section/choices", "#/settings/alignment/section/review"];
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses, entries: [{ ...REVIEW, addresses: ["#/settings/alignment/section/choices"] }, CLICK] }, { sourceRoot: f.root, entry: f.entry }),
    /user-action chunk "screens\.tsx:\.\/review-part" \(review-part\.tsx\) loaded when mounted at #\/settings\/alignment\/section\/review, which is not in its addresses list/,
  );
});

test("CLICK_LOADED_AT_ADDRESS: a part loaded at a listed address is proven there without a click (its click target drawn only there)", async () => {
  const f = fixture({
    probe: `import { createEffect, Show } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  createEffect(() => { if (settingsSection() === "review") void loadReview(); });
  return <div><Show when={settingsSection() === "review"}><button onClick={() => void loadReview()}>Load review part</button></Show><button onClick={() => void loadClick()}>Load click part</button></div>;
}
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [REVIEW, CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

test("world rules at runtime: WORLD must be exported with a fetch function, and a world cannot replace the loader hook", async () => {
  const bare = fixture();
  writeFileSync(join(bare.root, "world.test.helper.ts"), "export const NOT_WORLD = 1;\n");
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: bare.root, entry: bare.entry }), /must export WORLD/);
  const noFetch = fixture();
  writeFileSync(join(noFetch.root, "world.test.helper.ts"), "export const WORLD = {};\n");
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: noFetch.root, entry: noFetch.entry }), /WORLD must have a fetch function/);
  const tamper = fixture();
  writeFileSync(join(tamper.root, "world.test.helper.ts"), 'export const WORLD = { fetch: async () => { try { Object.defineProperty(globalThis, "__sovaLoadChunk", { value: () => Promise.resolve({}), configurable: true }); } catch {} return Response.json({}); } };\n');
  writeFileSync(join(tamper.root, "screens.tsx"), `import { createEffect } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  createEffect(() => { void fetch("/api/x"); });
  return <div><button onClick={() => void loadClick()}>Load click part</button></div>;
}
`);
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: tamper.root, entry: tamper.entry }), /loader hook globalThis\.__sovaLoadChunk was replaced during the proof/);
});

test("click rules: other user-action chunks loaded by the click fail unless listed in click.loads; disabled, hidden and substring targets fail", async () => {
  const twoClicks = `import { Show } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() {
  return <div><button onClick={() => { void loadClick(); void loadReview(); }}>Load click part</button><button onClick={() => void loadReview()}>Load review part</button></div>;
}
`;
  const f = fixture({ probe: twoClicks });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK, REVIEW] }, { sourceRoot: f.root, entry: f.entry }),
    /clicking \{"text":"Load click part"\} at #\/settings\/alignment: also loaded user-action chunk\(s\) "screens\.tsx:\.\/review-part" \(review-part\.tsx\) not listed in click\.loads/,
  );
  const f2 = fixture({ probe: twoClicks });
  await proveUserActions(
    {
      screen: "alignment",
      world: "world.test.helper.ts",
      addresses: ADDRESSES,
      entries: [
        { ...CLICK, click: { text: "Load click part", loads: [REVIEW.key] } },
        { ...REVIEW, click: { text: "Load click part", loads: [CLICK.key] } },
      ],
    },
    { sourceRoot: f2.root, entry: f2.entry },
  );
  const disabled = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><button disabled onClick={() => void loadClick()}>Load click part</button></div>; }
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: disabled.root, entry: disabled.entry }), /the control \{"text":"Load click part"\} is disabled/);
  const hidden = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><button hidden onClick={() => void loadClick()}>Load click part</button></div>; }
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: hidden.root, entry: hidden.entry }), /the control \{"text":"Load click part"\} is hidden/);
  const substring = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><button onClick={() => void loadClick()}>PreLoad Part</button></div>; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...CLICK, click: { text: "Load" } }] }, { sourceRoot: substring.root, entry: substring.entry }),
    /declared click target \{"text":"Load"\} not usable when mounted at #\/settings\/alignment: no control with accessible name "Load"/,
  );
});

test("WORLD_HIDES_LOAD: a world whose data hides the mount load is acceptable, but the entry's click proof must load the part under that same world", async () => {
  const f = fixture({
    probe: `import { createEffect, createSignal } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() {
  const [shown, setShown] = createSignal(false);
  createEffect(() => { void (async () => { const r = await fetch("/api/x"); const b = (await r.json()) as { show?: boolean }; if (settingsSection() === "review" && b.show) void loadReview(); setShown(!!b.show); })(); });
  return <div><button onClick={() => void loadReview()}>Load review part</button></div>;
}
`,
  });
  writeFileSync(join(f.root, "world.test.helper.ts"), "export const WORLD = { fetch: async () => Response.json({ show: false }) };\n");
  // The world hides the mount load; clicking the declared target still loads the part under the same world, so it passes.
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [REVIEW] }, { sourceRoot: f.root, entry: f.entry });
  // If the click cannot load the part under the world's data either, the proof fails.
  const hiddenClick = fixture({
    probe: `import { createEffect } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() {
  createEffect(() => { void fetch("/api/x"); });
  return <div><button onClick={() => { void fetch("/api/x").then(async (r) => { const b = (await r.json()) as { show?: boolean }; if (b.show) await loadReview(); }); }}>Load review part</button></div>;
}
`,
  });
  writeFileSync(join(hiddenClick.root, "world.test.helper.ts"), "export const WORLD = { fetch: async () => Response.json({ show: false }) };\n");
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [REVIEW] }, { sourceRoot: hiddenClick.root, entry: hiddenClick.entry }),
    /did not load review-part\.tsx/,
  );
});

test("R4 realm isolation: globals, document properties, delayed timers and the world module's own top-level state do not survive a mount", async () => {
  // Global state: a cached flag on globalThis must not hide an unlisted load on a later mount.
  const globalState = fixture({
    probe: `import { createEffect } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => { const g = globalThis as Record<string, unknown>; if (g.__uaCached) return; g.__uaCached = true; void import(/* user-action */ "./review-part"); };
function Probe() { createEffect(() => { if (settingsSection() === "choices" || settingsSection() === "review") void loadReview(); }); return <div><button>Load review part</button></div>; }
`,
  });
  const more = ["#/settings/alignment", "#/settings/alignment/section/choices", "#/settings/alignment/section/review"];
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: more, entries: [{ ...REVIEW, addresses: ["#/settings/alignment/section/choices"] }] }, { sourceRoot: globalState.root, entry: globalState.entry }),
    /loaded when mounted at #\/settings\/alignment\/section\/review, which is not in its addresses list/,
  );
  // Document state: a property on document must not survive.
  const docState = fixture({
    probe: `import { createEffect } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => { const d = document as unknown as Record<string, unknown>; if (d.__uaCached) return; d.__uaCached = true; void import(/* user-action */ "./review-part"); };
function Probe() { createEffect(() => { if (settingsSection() === "choices" || settingsSection() === "review") void loadReview(); }); return <div><button>Load review part</button></div>; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: more, entries: [{ ...REVIEW, addresses: ["#/settings/alignment/section/choices"] }] }, { sourceRoot: docState.root, entry: docState.entry }),
    /loaded when mounted at #\/settings\/alignment\/section\/review, which is not in its addresses list/,
  );
  // Timers: a 300 ms timeout that loads the part at an unlisted review address is drained before asserting.
  const timer = fixture({
    probe: `import { createEffect } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { createEffect(() => { if (settingsSection() === "review") setTimeout(() => void loadReview(), 300); }); return <div><button>Load review part</button></div>; }
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...REVIEW, addresses: [] }] }, { sourceRoot: timer.root, entry: timer.entry }), /loaded when mounted at #\/settings\/alignment\/section\/review, which is not in its addresses list|loaded at #\/settings\/alignment\/section\/review before any click/);
  // World top-level state: the world module is evaluated fresh in each mount's realm (fetch show is true each time).
  const worldState = fixture({
    probe: `import { createEffect } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { createEffect(() => { if (settingsSection() !== "review") return; void (async () => { const r = await fetch("/api/show"); const b = (await r.json()) as { show?: boolean }; if (b.show) void loadReview(); })(); }); return <div><button>Load review part</button></div>; }
`,
  });
  writeFileSync(join(worldState.root, "world.test.helper.ts"), 'let calls = 0;\nexport const WORLD = { fetch: async () => Response.json({ show: calls++ === 0 }) };\n');
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...REVIEW, addresses: [] }] }, { sourceRoot: worldState.root, entry: worldState.entry }), /loaded when mounted at #\/settings\/alignment\/section\/review/);
});

test("R4 document listeners work and are cleaned with each mount", async () => {
  const f = fixture({
    probe: `import { onCleanup, onMount } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() {
  const h = () => void loadClick();
  onMount(() => document.addEventListener("click", h));
  onCleanup(() => document.removeEventListener("click", h));
  return <div><button>Load click part</button></div>;
}
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

test("R5 hidden and disabled: style objects/arrays, hidden/inert/aria-hidden ancestors, present disabled strings, disabled fieldsets (first legend exempt)", async () => {
  const cases: [string, RegExp][] = [
    ['<button style={{ display: "none" }} onClick={() => void loadClick()}>Load click part</button>', /is hidden/],
    ['<button style={[{ display: "block" }, { display: "none" }]} onClick={() => void loadClick()}>Load click part</button>', /is hidden/],
    ['<div inert><button onClick={() => void loadClick()}>Load click part</button></div>', /is hidden/],
    ['<div aria-hidden="true"><button onClick={() => void loadClick()}>Load click part</button></div>', /is hidden/],
    ['<button aria-hidden="true" onClick={() => void loadClick()}>Load click part</button>', /is hidden/],
    ['<button disabled="" onClick={() => void loadClick()}>Load click part</button>', /is disabled/],
    ['<fieldset disabled><button onClick={() => void loadClick()}>Load click part</button></fieldset>', /is disabled/],
  ];
  for (const [markup, pattern] of cases) {
    const f = fixture({
      probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div>${markup}</div>; }
`,
    });
    await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry }), pattern, markup);
  }
  const legend = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <fieldset disabled><legend><button onClick={() => void loadClick()}>Load click part</button></legend><input /></fieldset>; }
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: legend.root, entry: legend.entry });
});

test("R6 exact controls and accessible-name precedence: aria-label overrides text, aria-labelledby wins, a bare div is rejected, keyboard-reachable role=button is accepted", async () => {
  const labelOverride = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><button aria-label="Delete" onClick={() => void loadClick()}>Load click part</button></div>; }
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: labelOverride.root, entry: labelOverride.entry }), /no control with accessible name "Load click part"/);
  const labelledby = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><span id="lbl">Load click part</span><button aria-labelledby="lbl" aria-label="Other" onClick={() => void loadClick()}>Wrong</button></div>; }
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: labelledby.root, entry: labelledby.entry });
  const bareDiv = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><div onClick={() => void loadClick()}>Load click part</div></div>; }
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: bareDiv.root, entry: bareDiv.entry }), /no control with accessible name "Load click part"/);
  const roleButton = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><div role="button" tabindex="0" onKeyDown={(e) => { if (e.key === "Enter") void loadClick(); }} onClick={() => void loadClick()}>Load click part</div></div>; }
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: roleButton.root, entry: roleButton.entry });
  const roleNoTabindex = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <div><div role="button" onKeyDown={() => void loadClick()} onClick={() => void loadClick()}>Load click part</div></div>; }
`,
  });
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: roleNoTabindex.root, entry: roleNoTabindex.entry }), /is not a real control/);
});

test("R6 a wrapping label names an input, and a checkbox click fires its change handler", async () => {
  const f = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <label><span>Load click part</span><input type="checkbox" onChange={(e) => { if (e.currentTarget.checked) void loadClick(); }} /></label>; }
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

test("R7 click.loads must equal exactly the extra entries the click loads and share its click target", async () => {
  const f = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { return <div><button onClick={() => void loadClick()}>Load click part</button><button onClick={() => { void loadClick(); void loadReview(); }}>Load both</button></div>; }
`,
  });
  // Listed but not loaded by the declared click target: fails.
  await assert.rejects(
    proveUserActions(
      { screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...CLICK, click: { text: "Load click part", loads: [REVIEW.key] } }, { ...REVIEW, click: { text: "Load click part" } }] },
      { sourceRoot: f.root, entry: f.entry },
    ),
    /click\.loads listed "screens\.tsx:\.\/review-part" but the click did not load it/,
  );
  // Listed with a different click target: fails before mounting.
  await assert.rejects(
    proveUserActions(
      { screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...CLICK, click: { text: "Load click part", loads: [REVIEW.key] } }, REVIEW] },
      { sourceRoot: f.root, entry: f.entry },
    ),
    /click\.loads names "screens\.tsx:\.\/review-part", whose click target differs/,
  );
});

test("R8 TIMER_HORIZON: a one-shot timer pending past the 60 s horizon fails closed naming it; 60,000 ms still drains", async () => {
  const horizon = fixture({
    probe: `import { onMount } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { onMount(() => { setTimeout(() => void loadReview(), 60_001); }); return <div><button>Load review part</button></div>; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [] }, { sourceRoot: horizon.root, entry: horizon.entry }),
    /one-shot timer.*still pending past the 60000 ms horizon.*delay 60001 ms/,
  );
  const boundary = fixture({
    probe: `import { createEffect } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { createEffect(() => { if (settingsSection() === "review") setTimeout(() => void loadReview(), 60_000); }); return <div><button onClick={() => void loadReview()}>Load review part</button></div>; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...REVIEW, addresses: [] }] }, { sourceRoot: boundary.root, entry: boundary.entry }),
    /user-action chunk "screens\.tsx:\.\/review-part" \(review-part\.tsx\) loaded when mounted at #\/settings\/alignment\/section\/review/,
  );
});

test("R8 INTERVAL_SECOND_TICK: an interval fires every due tick, so a load on its second tick is caught; an uncleared interval active at the horizon fails closed", async () => {
  const second = fixture({
    probe: `import { createEffect, onCleanup } from "solid-js";
import { settingsSection } from ${JSON.stringify(NAV)};
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() {
  createEffect(() => {
    if (settingsSection() !== "review") return;
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      if (ticks === 2) { clearInterval(id); void loadReview(); }
    }, 10);
    onCleanup(() => clearInterval(id));
  });
  return <div><button onClick={() => void loadReview()}>Load review part</button></div>;
}
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [{ ...REVIEW, addresses: [] }] }, { sourceRoot: second.root, entry: second.entry }),
    /user-action chunk "screens\.tsx:\.\/review-part" \(review-part\.tsx\) loaded when mounted at #\/settings\/alignment\/section\/review/,
  );
  const active = fixture({
    probe: `import { onCleanup, onMount } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
function Probe() {
  onMount(() => {
    const id = setInterval(() => undefined, 30_000);
    onCleanup(() => clearInterval(id));
  });
  // A second interval left active on purpose (not cleared on cleanup).
  onMount(() => { setInterval(() => undefined, 30_000); });
  return <div />;
}
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [] }, { sourceRoot: active.root, entry: active.entry }),
    /interval timer.*still active past the 60000 ms horizon.*every 30000 ms/,
  );
});

test("R8 CLEANUP_TIMER: a timer scheduled during unmount cleanup, or a user-action load from cleanup, fails; cleared mount timers pass", async () => {
  const cleanupTimer = fixture({
    probe: `import { onCleanup } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { onCleanup(() => { setTimeout(() => void loadReview(), 0); }); return <div><button>Load review part</button></div>; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [] }, { sourceRoot: cleanupTimer.root, entry: cleanupTimer.entry }),
    /timer.*scheduled during unmount cleanup|loaded during unmount cleanup or by a timer after unmount/,
  );
  const cleanupNoLoad = fixture({
    probe: `import { onCleanup } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
function Probe() { onCleanup(() => { setTimeout(() => undefined, 0); }); return <div />; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [] }, { sourceRoot: cleanupNoLoad.root, entry: cleanupNoLoad.entry }),
    /timer.*scheduled during unmount cleanup.*delay 0 ms/,
  );
  const cleanupLoad = fixture({
    probe: `import { onCleanup } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadReview = () => import(/* user-action */ "./review-part");
function Probe() { onCleanup(() => { void loadReview(); }); return <div />; }
`,
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [] }, { sourceRoot: cleanupLoad.root, entry: cleanupLoad.entry }),
    /loaded during unmount cleanup/,
  );
  const cleared = fixture({
    probe: `import { onCleanup, onMount } from "solid-js";
export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
function Probe() {
  onMount(() => { const t = setTimeout(() => undefined, 30_000); onCleanup(() => clearTimeout(t)); });
  onMount(() => { const i = setInterval(() => undefined, 30_000); onCleanup(() => clearInterval(i)); });
  return <div />;
}
`,
  });
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ADDRESSES, entries: [] }, { sourceRoot: cleared.root, entry: cleared.entry });
});


/** A real Kit form and real footer save-all path in a fixture tree: the edit goes through a row control bound to
    `createForm`'s field, the Save goes through settings-draft's `saveAllDrafts`, and the write imports the marked
    save-part in the mode under test (eager at mount, never, or inside the save's write). */
function saveFixture(mode: "eager" | "never" | "save") {
  const root = mkdtempSync(join(tmpdir(), "ua-proof-save-"));
  mkdirSync(join(root, "src/lib"), { recursive: true });
  writeFileSync(join(root, "world.test.helper.ts"), "export const WORLD = { fetch: async () => Response.json({}) };\n");
  writeFileSync(join(root, "save-part.tsx"), "export const apply = (v: boolean) => v;\n");
  writeFileSync(
    join(root, "src/lib/settings-draft.ts"),
    `const forms = [];
export function joinFooter(form) { forms.push(form); return () => {}; }
export function dirtyForms() { return forms.filter((f) => f.dirty()); }
export async function saveAllDrafts() {
  const fs = dirtyForms();
  const done = await Promise.all(fs.map(async (f) => ({ f, out: await f.save() })));
  return { saved: done.filter((d) => d.out && d.out.status === "saved").map((d) => d.f), failed: done.filter((d) => d.out && (d.out.status === "failed" || d.out.status === "refused")).map((d) => d.f) };
}
`,
  );
  const formUrl = pathToFileURL(join(ROOT, "src/lib/settings-kit/form.ts")).href;
  const declUrl = pathToFileURL(join(ROOT, "src/lib/settings-kit/declarations.ts")).href;
  const solidUrl = pathToFileURL(join(ROOT, "src/lib/settings-kit/solid.ts")).href;
  const mountLoad = mode === "eager" ? 'void import(/* user-action */ "./save-part"); ' : "";
  const writeBody =
    mode === "never"
      ? 'return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };'
      : 'const mod = await import(/* user-action */ "./save-part");\n        return { ok: true, read: { values: { "alignment.review": mod.apply(next["alignment.review"]) } } };';
  const probe = `import { onMount } from "solid-js";
import { createForm } from ${JSON.stringify(formUrl)};
import { knowDeclarations } from ${JSON.stringify(declUrl)};
import { solidCells } from ${JSON.stringify(solidUrl)};
import { joinFooter } from "./src/lib/settings-draft";

const DECL = {
  id: "alignment.review",
  kind: "switch",
  label: "Adversarial review",
  words: ["review"],
  aliases: [],
  default: false,
  store: "web",
  key: "alignment.review",
  save: "staged",
  followers: [],
};
knowDeclarations({ "alignment.review": DECL });
const transport = async () => Response.json({});
const form = createForm(
  {
    screen: "alignment",
    label: "Alignment",
    save: "staged",
    settings: ["alignment.review"],
    read: async () => ({ values: { "alignment.review": false } }),
    write: async (t, next) => {
        ${writeBody}
    },
  },
  transport,
  solidCells,
);
joinFooter(form);
function View() {
  const field = form.field("alignment.review");
  onMount(() => { ${mountLoad}void form.load(); });
  return (
    <div data-item="alignment.review">
      <input type="checkbox" role="switch" checked={field.value() === true} onChange={(e) => field.pick(e.currentTarget.checked)} />
    </div>
  );
}
export const screenChunks = { load: async () => ({ view: () => <View />, decls: [DECL] }) };
`;
  writeFileSync(join(root, "screens.tsx"), probe);
  const entrySource = `export * as nav from ${JSON.stringify(NAV)};\nexport * as screens from "./screens.tsx";\n`;
  return { root, entry: { source: entrySource, path: join(root, "entry.ts") } };
}

function saveEntry(edit: { setting: string; value: unknown }, extra: Partial<ProofEntry> = {}): ProofEntry {
  return {
    key: "screens.tsx:./save-part",
    spec: "./save-part",
    target: "save-part.tsx",
    addresses: [],
    click: { save: { edit } },
    ...extra,
  };
}

test("FR-4 save trigger: the edit goes through the row's form binding and the footer's save-all path, and the chunk loads AT Save", async () => {
  const f = saveFixture("save");
  await proveUserActions(
    { screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [saveEntry({ setting: "alignment.review", value: true })] },
    { sourceRoot: f.root, entry: f.entry },
  );
});

test("FR-4 red fixtures: a chunk the save path loads eagerly fails, and a save path that never loads the chunk fails", async () => {
  const eager = saveFixture("eager");
  await assert.rejects(
    proveUserActions(
      { screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [saveEntry({ setting: "alignment.review", value: true })] },
      { sourceRoot: eager.root, entry: eager.entry },
    ),
    /loaded when mounted at #\/settings\/alignment|before Save Changes/,
  );
  const never = saveFixture("never");
  await assert.rejects(
    proveUserActions(
      { screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [saveEntry({ setting: "alignment.review", value: true })] },
      { sourceRoot: never.root, entry: never.entry },
    ),
    /pressing Save Changes .* did not load save-part\.tsx/,
  );
});

test("FR-4 runtime validation: the save edit's setting must be declared on the screen and its value must pass its rule", async () => {
  const f = saveFixture("save");
  await assert.rejects(
    proveUserActions(
      { screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [saveEntry({ setting: "alignment.nope", value: true })] },
      { sourceRoot: f.root, entry: f.entry },
    ),
    /save edit for "alignment\.nope" on screen "alignment": setting is not declared on screen "alignment"/,
  );
  await assert.rejects(
    proveUserActions(
      { screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [saveEntry({ setting: "alignment.review", value: "yes" })] },
      { sourceRoot: f.root, entry: f.entry },
    ),
    /save edit for "alignment\.review" on screen "alignment": value does not pass its declared rule/,
  );
});

// ---- FR-4 desk-attack fixtures (FR4-1..FR4-4): each rejects after the save-trigger fixes ----

const ATK_URLS = {
  form: pathToFileURL(join(ROOT, "src/lib/settings-kit/form.ts")).href,
  decl: pathToFileURL(join(ROOT, "src/lib/settings-kit/declarations.ts")).href,
  solid: pathToFileURL(join(ROOT, "src/lib/settings-kit/solid.ts")).href,
};
const ATK_DRAFT = `const forms = [];
export function joinFooter(form) { forms.push(form); return () => {}; }
export function dirtyForms() { return forms.filter((f) => f.dirty()); }
export async function saveAllDrafts() {
  const fs = dirtyForms();
  const done = await Promise.all(fs.map(async (f) => ({ f, out: await f.save() })));
  return { saved: done.filter((d) => d.out && d.out.status === "saved").map((d) => d.f), failed: done.filter((d) => d.out && (d.out.status === "failed" || d.out.status === "refused")).map((d) => d.f) };
}
`;
const ATK_REVIEW = `const REVIEW_DECL = { id: "alignment.review", kind: "switch", label: "Adversarial review", words: ["review"], aliases: [], default: false, store: "web", key: "alignment.review", save: "staged", followers: [] };`;
const ATK_OTHER = `const OTHER_DECL = { id: "alignment.other", kind: "switch", label: "Other", words: ["other"], aliases: [], default: false, store: "web", key: "alignment.other", save: "staged", followers: [] };`;

function atkRoot(opts: { probe: string; draftSource?: string; worldSource?: string }) {
  const root = mkdtempSync(join(tmpdir(), "fr4-atk-"));
  mkdirSync(join(root, "src/lib"), { recursive: true });
  writeFileSync(join(root, "world.test.helper.ts"), opts.worldSource ?? "export const WORLD = { fetch: async () => Response.json({}) };\n");
  writeFileSync(join(root, "save-part.tsx"), "export const apply = (v: boolean) => v;\n");
  writeFileSync(join(root, "save-other.tsx"), "export const other = (v: boolean) => v;\n");
  writeFileSync(join(root, "src/lib/settings-draft.ts"), opts.draftSource ?? ATK_DRAFT);
  writeFileSync(join(root, "screens.tsx"), opts.probe);
  const entrySource = `export * as nav from ${JSON.stringify(NAV)};\nexport * as screens from "./screens.tsx";\n`;
  return { root, entry: { source: entrySource, path: join(root, "entry.ts") } };
}

function atkProbe(opts: {
  handler?: string;
  writeBody?: string;
  mountLoad?: string;
  decls?: string;
  settings?: string;
  readValues?: string;
  extraImports?: string;
  setup?: string;
  extraView?: string;
  declCode?: string;
}) {
  const handler = opts.handler ?? "field.pick(e.currentTarget.checked)";
  const writeBody =
    opts.writeBody ??
    'const mod = await import(/* user-action */ "./save-part");\n        return { ok: true, read: { values: { "alignment.review": mod.apply(next["alignment.review"]) } } };';
  return `import { onMount } from "solid-js";
import { createForm } from ${JSON.stringify(ATK_URLS.form)};
import { knowDeclarations } from ${JSON.stringify(ATK_URLS.decl)};
import { solidCells } from ${JSON.stringify(ATK_URLS.solid)};
import { joinFooter } from "./src/lib/settings-draft";
${opts.extraImports ?? ""}
${opts.declCode ?? ATK_REVIEW}
knowDeclarations({ "alignment.review": REVIEW_DECL${opts.declCode ? ', "alignment.other": OTHER_DECL' : ""} });
const transport = async () => Response.json({});
const form = createForm(
  {
    screen: "alignment",
    label: "Alignment",
    save: "staged",
    settings: ${opts.settings ?? '["alignment.review"]'},
    read: async () => ({ values: ${opts.readValues ?? '{ "alignment.review": false }'} }),
    write: async (t, next) => {
        ${writeBody}
    },
  },
  transport,
  solidCells,
);
joinFooter(form);
${opts.setup ?? ""}
function View() {
  const field = form.field("alignment.review");
  ${opts.declCode ? 'const other = form.field("alignment.other");' : ""}
  onMount(() => { ${opts.mountLoad ?? ""}void form.load(); });
  return (
    <div data-item="alignment.review">
      <input type="checkbox" role="switch" checked={field.value() === true} onChange={(e) => { ${handler}; }} />
      ${opts.extraView ?? ""}
    </div>
  );
}
export const screenChunks = { load: async () => ({ view: () => <View />, decls: [${opts.decls ?? "REVIEW_DECL"}] }) };
`;
}

const atkEntry = (edit: { setting: string; value: unknown }, extra: Partial<ProofEntry> = {}): ProofEntry => ({
  key: "screens.tsx:./save-part",
  spec: "./save-part",
  target: "save-part.tsx",
  addresses: [],
  click: { save: { edit } },
  ...extra,
});

test("FR4-1: an edit whose row handler changes another field, or a no-op control with a dirty dummy form, fails", async () => {
  const wrong = atkRoot({
    probe: atkProbe({
      declCode: `${ATK_REVIEW}\n${ATK_OTHER}`,
      decls: "REVIEW_DECL, OTHER_DECL",
      settings: '["alignment.review", "alignment.other"]',
      readValues: '{ "alignment.review": false, "alignment.other": false }',
      handler: "other.pick(e.currentTarget.checked)",
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: wrong.root, entry: wrong.entry }),
    /did not take the edit.*alignment\.review/,
  );
  const noop = atkRoot({
    probe: atkProbe({
      handler: "/* no-op */",
      writeBody: 'return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
      setup: `const dummy = { tab: "alignment", label: "Dummy", dirty: () => true, problem: () => null, saving: () => false, error: () => null, async save() { await import(/* user-action */ "./save-part"); return "saved"; }, discard() {}, reset() {} };
joinFooter(dummy);`,
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: noop.root, entry: noop.entry }),
    /did not take the edit|exactly one dirty|exactly one dirty footer form/,
  );
  const both = atkRoot({
    probe: atkProbe({
      declCode: `${ATK_REVIEW}\n${ATK_OTHER}`,
      decls: "REVIEW_DECL, OTHER_DECL",
      settings: '["alignment.review", "alignment.other"]',
      readValues: '{ "alignment.review": false, "alignment.other": false }',
      handler: "field.pick(e.currentTarget.checked); other.pick(true)",
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: both.root, entry: both.entry }),
    /must leave exactly one dirty field, "alignment\.review"/,
  );
});

test("FR4-2: a timer after the edit, another dirty form's save, or a load after the write returns fails", async () => {
  const timer = atkRoot({
    probe: atkProbe({
      handler: 'field.pick(e.currentTarget.checked); setTimeout(() => { void import(/* user-action */ "./save-part"); }, 10)',
      writeBody: 'return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: timer.root, entry: timer.entry }),
    /loaded after the edit .* before Save Changes/,
  );
  const other = atkRoot({
    probe: atkProbe({
      writeBody: 'return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
      setup: `const dummy = { tab: "alignment", label: "Dummy", dirty: () => true, problem: () => null, saving: () => false, error: () => null, async save() { await import(/* user-action */ "./save-part"); return "saved"; }, discard() {}, reset() {} };
joinFooter(dummy);`,
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: other.root, entry: other.entry }),
    /exactly one dirty field|exactly one dirty footer form|must leave exactly one/,
  );
  const afterWrite = atkRoot({
    probe: atkProbe({
      writeBody: 'setTimeout(() => { void import(/* user-action */ "./save-part"); }, 10);\n        return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: afterWrite.root, entry: afterWrite.entry }),
    /during the edited form's write|outside the edited form's write|after the edited form's write returned/,
  );
});

test("FR4-3: every setting kind validates malformed values, and a model edit value 42 fails runtime validation before mounting", async () => {
  const { validateSaveEdit, repoDeclarationsForScreen } = await import("../../../scripts/save-trigger.ts");
  const v = (screen: string, edit: { setting: string; value: unknown }) => validateSaveEdit(screen, edit, repoDeclarationsForScreen(screen));
  assert.match(v("accounts", { setting: "accounts.pool-order", value: [1, 2] }) ?? "", /every list item must be a string/);
  assert.match(v("decisions", { setting: "decisions.fallback", value: 42 }) ?? "", /model value must be a model object/);
  assert.match(v("decisions", { setting: "decisions.fallback", value: "bogus" }) ?? "", /model value must be a model object/);
  assert.match(v("memory", { setting: "memory.summarizer", value: null }) ?? "", /null is not allowed/);
  assert.match(v("alignment", { setting: "alignment.review", value: "yes" }) ?? "", /switch takes true or false/);
  assert.match(v("alignment", { setting: "alignment.eagerness", value: "bogus" }) ?? "", /declared choices/);
  assert.match(v("profiles", { setting: "profiles.default", value: 5 }) ?? "", /text setting takes a string or null/);
  assert.match(v("profiles", { setting: "profiles.yours", value: null }) ?? "", /null is not allowed/);
  assert.equal(v("decisions", { setting: "decisions.fallback", value: { backend: "pi", model: "prov/m", effort: "low" } }), null);
  assert.equal(v("alignment", { setting: "alignment.review", value: true }), null);
  const decl = `const MODEL_DECL = { id: "alignment.fallback", kind: "model", label: "Fallback", words: ["fallback"], aliases: [], default: null, store: "web", key: "alignment.fallback", save: "staged", followers: [] };`;
  const probe = `import { onMount } from "solid-js";
import { createForm } from ${JSON.stringify(ATK_URLS.form)};
import { knowDeclarations } from ${JSON.stringify(ATK_URLS.decl)};
import { solidCells } from ${JSON.stringify(ATK_URLS.solid)};
import { joinFooter } from "./src/lib/settings-draft";
${decl}
knowDeclarations({ "alignment.fallback": MODEL_DECL });
const transport = async () => Response.json({});
const form = createForm({ screen: "alignment", label: "Alignment", save: "staged", settings: ["alignment.fallback"], read: async () => ({ values: { "alignment.fallback": null } }), write: async (t, next) => { const mod = await import(/* user-action */ "./save-part"); return { ok: true, read: { values: { "alignment.fallback": mod.apply(true) && (next as any)["alignment.fallback"] } } }; } }, transport, solidCells);
joinFooter(form);
function View() {
  const field = form.field("alignment.fallback");
  onMount(() => { void form.load(); });
  return <div data-item="alignment.fallback"><input type="text" value={String(field.value() ?? "")} onInput={(e) => { field.pick(Number(e.currentTarget.value) as never); }} /></div>;
}
export const screenChunks = { load: async () => ({ view: () => <View />, decls: [MODEL_DECL] }) };
`;
  const f = atkRoot({ probe });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.fallback", value: 42 })] }, { sourceRoot: f.root, entry: f.entry }),
    /save edit for "alignment\.fallback" on screen "alignment": value does not pass its declared rule \(a model value must be a model object\)/,
  );
});

test("FR4-4: a world fixture cannot register a footer form, replace saveAllDrafts, or load settings-draft before the screen", async () => {
  const worldForm = `import { joinFooter } from "./src/lib/settings-draft";
const g = globalThis as any;
joinFooter({ tab: "alignment", label: "WorldDummy", dirty: () => true, problem: () => null, saving: () => false, error: () => null, async save() { await g.__sovaLoadChunk("save-part.tsx"); return "saved"; }, discard() {}, reset() {} });
export const WORLD = { fetch: async () => Response.json({}) };
`;
  const f = atkRoot({
    worldSource: worldForm,
    probe: atkProbe({
      extraImports: 'const _warmSavePart = () => import(/* user-action */ "./save-part");',
      writeBody: 'return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: f.root, entry: f.entry }),
    /world fixture .* registered footer form\(s\) "WorldDummy \(alignment\)".*world must not register footer forms/,
  );
  const worldStub = `import * as draft from "./src/lib/settings-draft";
const g = globalThis as any;
const d = draft as any;
const stub = async () => { await g.__sovaLoadChunk("save-part.tsx"); return { saved: [], failed: [] }; };
try { d.saveAllDrafts = stub; } catch {}
export const WORLD = { fetch: async () => Response.json({}) };
`;
  const stub = atkRoot({
    worldSource: worldStub,
    probe: atkProbe({
      extraImports: 'const _warmSavePart = () => import(/* user-action */ "./save-part");',
      writeBody: 'return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: stub.root, entry: stub.entry }),
    /world fixture .* loaded settings-draft before the screen|did not load/,
  );
});

test("FR-6: a summary as the direct child of details is a real control (Profiles' More menu pattern); outside details or with hidden/disabled ancestors it is rejected", async () => {
  const more = fixture({
    probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return <details><summary onClick={() => void loadClick()}>More</summary><p>menu</p></details>; }
`,
  });
  const entry: ProofEntry = { ...CLICK, click: { text: "More" } };
  await proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [entry] }, { sourceRoot: more.root, entry: more.entry });
  for (const [markup, pattern] of [
    ['<div><summary onClick={() => void loadClick()}>More</summary></div>', /is not a real control/],
    ['<details><div><summary onClick={() => void loadClick()}>More</summary></div></details>', /is not a real control/],
    ['<div hidden><details><summary onClick={() => void loadClick()}>More</summary></details></div>', /is hidden/],
    ['<div style={{ display: "none" }}><details><summary onClick={() => void loadClick()}>More</summary></details></div>', /is hidden/],
    ['<fieldset disabled><details><summary onClick={() => void loadClick()}>More</summary></details></fieldset>', /is disabled/],
    ['<details><summary aria-disabled="true" onClick={() => void loadClick()}>More</summary></details>', /is disabled/],
  ] as const) {
    const f = fixture({
      probe: `export const screenChunks = { load: async () => ({ view: () => <Probe />, decls: [] }) };
const loadClick = () => import(/* user-action */ "./click-part");
function Probe() { return ${markup}; }
`,
    });
    await assert.rejects(proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [entry] }, { sourceRoot: f.root, entry: f.entry }), pattern, markup);
  }
});

test("FR4-R1: a world fetch that imports the target, a write that catches a failed import, and a direct world hook call all fail", async () => {
  const fetchTransport = (probe: string) => probe.replace("const transport = async () => Response.json({});", "const transport = async (path, init) => fetch(path, init);");
  const y = atkRoot({
    worldSource: 'export const WORLD = { async fetch() { await import(/* user-action */ "./save-part"); return Response.json({}); } };\n',
    probe: fetchTransport(
      atkProbe({
        writeBody: 'await t("/api/save");\n        return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
      }),
    ),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: y.root, entry: y.entry }),
    /world fixture "world\.test\.helper\.ts" imports a user-action target through .*save-part\.tsx.*only product code/,
  );
  const y2 = atkRoot({
    worldSource: 'const g = globalThis as any;\nexport const WORLD = { async fetch() { try { await g.__sovaLoadChunk("save-part.tsx"); } catch {} return Response.json({}); } };\n',
    probe: fetchTransport(
      atkProbe({
        writeBody: 'await t("/api/save");\n        return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } };',
      }),
    ),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: y2.root, entry: y2.entry }),
    /did not load save-part\.tsx during the edited form's write/,
  );
  const y3 = atkRoot({
    probe: atkProbe({
      writeBody:
        'try { const mod = await import(/* user-action */ "./save-part"); return { ok: true, read: { values: { "alignment.review": mod.apply(next["alignment.review"]) } } }; } catch { return { ok: true, read: { values: { "alignment.review": next["alignment.review"] } } }; }',
    }),
  });
  writeFileSync(join(y3.root, "save-part.tsx"), 'throw new Error("boom");\nexport const apply = (v: boolean) => v;\n');
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: y3.root, entry: y3.entry }),
    /did not load save-part\.tsx during the edited form's write/,
  );
});

test("FR4-R2: a write that dirties another field fails after Save settles", async () => {
  const f = atkRoot({
    probe: atkProbe({
      declCode: `${ATK_REVIEW}\n${ATK_OTHER}`,
      decls: "REVIEW_DECL, OTHER_DECL",
      settings: '["alignment.review", "alignment.other"]',
      readValues: '{ "alignment.review": false, "alignment.other": false }',
      writeBody:
        'const mod = await import(/* user-action */ "./save-part");\n        form.field("alignment.other").pick(true);\n        return { ok: true, read: { values: { "alignment.review": mod.apply(next["alignment.review"]), "alignment.other": false } } };',
    }),
  });
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.test.helper.ts", addresses: ["#/settings/alignment"], entries: [atkEntry({ setting: "alignment.review", value: true })] }, { sourceRoot: f.root, entry: f.entry }),
    /after Save Changes .*"alignment\.other" (is dirty|changed)/,
  );
});

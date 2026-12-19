// Run: pnpm test -- src/lib/settings/user-action-proof.test.ts
// The generated user-action proof runner (src/lib/settings/user-action-proof.test.helper.ts) proven on a synthetic
// screen: it mounts the screen at every listed address through the universal renderer with the test-only chunk loader
// hook, checks no user-action chunk loads at an unlisted address or before its click, performs each declared click,
// and rejects a marked import at module scope or one that runs at mount.
// Time: ~2-3 s fresh: each fixture compiles its small Solid .tsx graph once per test (Babel + esbuild).
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { proveUserActions } from "./user-action-proof.test.helper";
import type { ProofEntry } from "../../../scripts/user-action-proofs";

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
  writeFileSync(join(root, "world.ts"), "export const WORLD = { fetch: async () => Response.json({}) };\n");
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
  await proveUserActions({ screen: "alignment", world: "world.ts", addresses: ADDRESSES, entries: [REVIEW, CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

test("a part that loads at an address its entry does not list fails the proof", async () => {
  const f = fixture();
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.ts", addresses: ADDRESSES, entries: [{ ...REVIEW, addresses: [] }, CLICK] }, { sourceRoot: f.root, entry: f.entry }),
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
    proveUserActions({ screen: "alignment", world: "world.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry }),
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
  await assert.rejects(proveUserActions({ screen: "alignment", world: "world.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry }), /loaded at module load when the screen's graph was imported: a marked import at module scope must not run until its click or a listed address/);
});

test("a declared click target that is not drawn fails the proof, naming the target and screen", async () => {
  const f = fixture();
  await assert.rejects(
    proveUserActions({ screen: "alignment", world: "world.ts", addresses: ADDRESSES, entries: [{ ...CLICK, click: { text: "Not There" } }] }, { sourceRoot: f.root, entry: f.entry }),
    /user-action proof for alignment failed:[\s\S]*declared click target \{"text":"Not There"\} was not found when mounted at #\/settings\/alignment/,
  );
});

test("the world module's fetch stub is installed before mounting: a button drawn from its data is clicked and loads the part", async () => {
  const f = fixture();
  writeFileSync(join(f.root, "world.ts"), 'export const WORLD = { fetch: async () => Response.json({ label: "Load click part" }) };\n');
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
  await proveUserActions({ screen: "alignment", world: "world.ts", addresses: ADDRESSES, entries: [CLICK] }, { sourceRoot: f.root, entry: f.entry });
});

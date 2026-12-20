/**
 * The settings proof's screens, one exhaustive entry per Screen in SCREENS: whether its places are proven in one
 * file (`parts: "single"`) or split across several files (`parts`: the screen's PARTS map, by setting id, each one
 * group of its contexts; a file per group keeps each file in the unit tier's time), whether its generated files
 * import a world module of its own (`world: "required"`: worlds/<screen>.test.helper.ts exports world and hooks) or
 * none (`world: "none"`: they pass undefined and []), and any side-effect setup its proof needs before it runs
 * (`setup`, run by proof-setup.test.helper.ts; "none" for none). buildScreenProofs fails closed on a missing, unknown
 * or duplicate screen, a PARTS id outside its screen, a setting split twice, a split screen with no parts, or an
 * unknown world or setup marker. settings-proof/bindings.test.ts checks that a setting's parts hold each of its
 * contexts once, and that each part has its generated file.
 */
import type { Context, Screen } from "../../shared/settings";
import { SCREENS } from "../../shared/settings";
import { PARTS as accountsParts } from "./parts/accounts.test.helper";
import { PARTS as generalParts } from "./parts/general.test.helper";
import { PARTS as memoryParts } from "./parts/memory.test.helper";
import { PARTS as mergeQueueParts } from "./parts/merge-queue.test.helper";
import { PARTS as outreachParts } from "./parts/outreach.test.helper";
import { PARTS as profilesParts } from "./parts/profiles.test.helper";
import { PROOF_SETUPS, type ProofSetup } from "./proof-setup.test.helper";

export type ScreenParts = Readonly<Record<string, readonly (readonly Context[])[]>>;
export const PROOF_WORLDS = ["none", "required"] as const;
export type ProofWorld = (typeof PROOF_WORLDS)[number];

export interface ScreenProof {
  parts: "single" | ScreenParts;
  world: ProofWorld;
  setup: ProofSetup;
}

export type ScreenProofEntry = readonly [Screen, ScreenProof];

/** Build the screen metadata and the flattened PARTS map, failing closed on a missing, unknown or duplicate entry and a malformed part. */
export function buildScreenProofs(entries: readonly ScreenProofEntry[]): { screenProofs: Readonly<Record<Screen, ScreenProof>>; parts: Readonly<Record<string, readonly (readonly Context[])[]>> } {
  const screenProofs = {} as Record<Screen, ScreenProof>;
  for (const [screen, meta] of entries) {
    if (!(SCREENS as readonly string[]).includes(screen)) throw new Error(`proof-files: unknown screen ${JSON.stringify(screen)}`);
    if (screen in screenProofs) throw new Error(`proof-files: screen ${JSON.stringify(screen)} listed twice`);
    if (!(PROOF_WORLDS as readonly string[]).includes(meta.world)) throw new Error(`proof-files: ${screen}: unknown world marker ${JSON.stringify(meta.world)}`);
    if (!(PROOF_SETUPS as readonly string[]).includes(meta.setup)) throw new Error(`proof-files: ${screen}: unknown setup ${JSON.stringify(meta.setup)}`);
    screenProofs[screen] = meta;
  }
  for (const screen of SCREENS) if (!(screen in screenProofs)) throw new Error(`proof-files: screen ${JSON.stringify(screen)} has no metadata`);
  const parts: Record<string, readonly (readonly Context[])[]> = {};
  for (const screen of SCREENS) {
    const screenParts = screenProofs[screen]!.parts;
    if (screenParts === "single") continue;
    const entries = Object.entries(screenParts);
    if (entries.length === 0) throw new Error(`proof-files: ${screen}: split screen has no PARTS entries`);
    for (const [id, groups] of entries) {
      if (!id.startsWith(`${screen}.`)) throw new Error(`proof-files: ${screen}: part ${JSON.stringify(id)} does not name one of its settings`);
      if (id in parts) throw new Error(`proof-files: ${JSON.stringify(id)} is split twice (${screen})`);
      parts[id] = groups;
    }
  }
  return { screenProofs, parts };
}

const built = buildScreenProofs([
  ["general", { parts: generalParts, world: "none", setup: "offline-fetch" }],
  ["models", { parts: "single", world: "none", setup: "offline-fetch" }],
  ["accounts", { parts: accountsParts, world: "none", setup: "none" }],
  ["mcp-servers", { parts: "single", world: "required", setup: "none" }],
  ["search", { parts: "single", world: "none", setup: "none" }],
  ["extensions", { parts: "single", world: "none", setup: "none" }],
  ["alignment", { parts: "single", world: "none", setup: "offline-fetch" }],
  ["profiles", { parts: profilesParts, world: "none", setup: "offline-fetch" }],
  ["overseer", { parts: "single", world: "none", setup: "none" }],
  ["notifications", { parts: "single", world: "none", setup: "push-service" }],
  ["decisions", { parts: "single", world: "none", setup: "jev-stand-in" }],
  ["summaries", { parts: "single", world: "none", setup: "none" }],
  ["memory", { parts: memoryParts, world: "none", setup: "offline-fetch" }],
  ["organizations", { parts: "single", world: "none", setup: "none" }],
  ["merge-queue", { parts: mergeQueueParts, world: "required", setup: "none" }],
  ["themes", { parts: "single", world: "none", setup: "none" }],
  ["keyboard", { parts: "single", world: "none", setup: "none" }],
  ["mesh", { parts: "single", world: "none", setup: "none" }],
  ["public-links", { parts: "single", world: "required", setup: "none" }],
  ["outreach", { parts: outreachParts, world: "required", setup: "none" }],
  ["voice", { parts: "single", world: "none", setup: "none" }],
  ["experimental", { parts: "single", world: "none", setup: "antigravity-status" }],
]);

/** The exhaustive screen metadata, in SCREENS order. */
export const SCREEN_PROOFS: Readonly<Record<Screen, ScreenProof>> = built.screenProofs;
/** Every split setting's parts by setting id, as `proveScreen(screen, i)` proves part i. */
export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = built.parts;

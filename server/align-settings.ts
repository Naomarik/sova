import { readFileSync } from "node:fs";
import { join } from "node:path";
import { agentRoot } from "./state-root";
import {
  ALIGN_SETTINGS_FILE,
  alignSettingsDefaults,
  parseAlignSettings,
  saveAlignSettings,
  type AlignEagerness,
  type AlignStyle,
} from "../pi-config/extensions/mode/align-settings.ts";
import { loadSubagentProfiles, readProfilesDefault, resolveSubagents, type ResolvedSubagents } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import type { AlignSettingsInfo } from "../shared/protocol";
import { ALIGNMENT } from "../shared/settings/alignment";
import { inForce, type InForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";

// The align mode's Eagerness, writing style and Visuals (§chat.alignment/settings-file): Settings → Alignment's
// part that is not Sova's own. The file (~/.pi/agent/mode-align.json) and its rules are the mode
// extension's (pi-config/extensions/mode/align-settings.ts): every session re-reads the style and Eagerness at its
// next turn boundary, Visuals at its start; Sova also reads Visuals at a chat's first start, for the
// chat's launch record (chat-manager.ts). Adversarial review stays in Sova's settings (web-settings.ts).
//
// This module is the store's one read point: alignInForce answers each setting's value in force, what is
// stored and why, read afresh from the file at every call. The row's GET, the align mode (modes/engine.ts) and a
// chat's launch record (chat-manager.ts) all read through it; nothing else opens the file.

export const alignSettingsFile = (dir = agentRoot()) => join(dir, ALIGN_SETTINGS_FILE);

// Compile-time: the extension's shape is the wire shape.
const _wire: AlignSettingsInfo["settings"] = alignSettingsDefaults();
void _wire;

/** The profile a chat follows (its own pick's, else this computer's default helper profile); null: none. */
export type AlignProfile = Pick<ResolvedSubagents, "alignment" | "name">;

/** Each Alignment setting of the file: its value in force, what is stored and why (the kit's read point shape). */
export type AlignInForce = InForceOf<"alignment.eagerness" | "alignment.style" | "alignment.visuals">;

/** The file's document as stored (parsed JSON), or undefined when there is none or it isn't JSON. */
function alignDoc(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The one read point of Settings → Alignment's file: for each of its settings the value in force, by the shared
 * in-force rule (shared/settings/in-force.ts) over the declaration. The extension's strict parse reads the whole
 * document, so one field it refuses makes every field its default; a field the profile sets wins over the file
 * (`overridden`, from the profile), the file's own value kept as `stored`. Read afresh at every call: no cache.
 */
export function alignInForce(profile?: AlignProfile | null, dir = agentRoot()): AlignInForce {
  const doc = alignDoc(alignSettingsFile(dir));
  const strict = parseAlignSettings(doc);
  const valid = "error" in strict ? undefined : strict;
  const from = profile ? `profile "${profile.name}"` : "";
  const over = <T>(v: T | undefined) => (v === undefined ? undefined : { value: v, from });
  return {
    "alignment.eagerness": inForce(ALIGNMENT["alignment.eagerness"], {
      doc,
      // An Eager file stores no field: a valid file without one holds Eager.
      parse: () => (valid ? (valid.eagerness ?? "eager") : undefined),
      override: over(profile?.alignment?.eagerness),
    }),
    "alignment.style": inForce(ALIGNMENT["alignment.style"], { doc, parse: () => valid?.style, override: over(profile?.alignment?.style) }),
    "alignment.visuals": inForce(ALIGNMENT["alignment.visuals"], { doc, parse: () => valid?.visuals, override: over(profile?.alignment?.visuals) }),
  };
}

/** What a chat on this pick follows (undefined: no pick, this computer's default profile), through alignInForce. */
export function alignInForcePick(pick: string | undefined, dir = agentRoot()): AlignInForce {
  return alignInForce(resolveSubagents(dir, pick, loadSubagentProfiles(dir), readProfilesDefault(dir)), dir);
}

/** The three values in force, as the align mode and a launch record use them. */
export const alignValues = (a: AlignInForce): { eagerness: AlignEagerness; style: AlignStyle; visuals: boolean } => ({
  eagerness: a["alignment.eagerness"].value,
  style: a["alignment.style"].value,
  visuals: a["alignment.visuals"].value,
});

/** Settings → Alignment's read (GET): the file's values in force with no profile, in the file's canonical shape. */
export function alignSettingsInfo(dir = agentRoot()): AlignSettingsInfo {
  const { eagerness, style, visuals } = alignValues(alignInForce(null, dir));
  return { settings: { version: 1, style, visuals, ...(eagerness === "careful" ? { eagerness } : {}) }, file: alignSettingsFile(dir) };
}

/** Replace the file (PUT): the extension's strict parse, then its atomic write. */
export function saveAlignSettingsBody(body: unknown, dir = agentRoot()): AlignSettingsInfo | { error: string } {
  const parsed = parseAlignSettings(body);
  if ("error" in parsed) return parsed;
  saveAlignSettings(alignSettingsFile(dir), parsed);
  return alignSettingsInfo(dir);
}

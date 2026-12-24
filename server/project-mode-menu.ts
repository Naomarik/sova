// A chat's project minor modes as the mode menu sees them (§chat.mode-menu/project-modes): the modes its
// checkout offers now (pi-config's discovery, node builtins only), the ones it has on (its mode entry's
// `projectModes`) with the version it turned on (its snapshots), and which turn-ons need the user's approval.
// Pure apart from the discovery read; no pi.
import { discoverProjectModes } from "../pi-config/extensions/mode/project-discovery.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { approvedElsewhere, isProjectModeId, PROJECT_MODE_ENTRY, type ProjectModeListing, type ProjectModeRef, type ProjectModeSnapshot } from "../shared/project-modes";
import type { ChatProjectModes, ProjectMinorHook, ProjectMinorInfo, ProjectModeApproval, ProjectModeShown, ShadowedMinorInfo } from "../shared/protocol";
import { extensionApprovalRoot, extensionMarkOf, ownerState, type ListingWithExtensions, type OwnerState } from "./modes/extension-modes";
import { approvalRootFor, isPersonalDir, isPersonalId, replacesProjectMode, type MergedModeListing } from "./modes/personal";
import { listingFor as registryListingFor } from "./modes/registry";

/** Whether the user (or the Overseer) approved exactly this tool set of this mode in this checkout. */
export type ApprovedFn = (root: string, id: string, toolsHash: string) => boolean;

const NO_LISTING: ProjectModeListing = { root: null, name: "", modes: [], problems: [] };

/**
 * The project modes `cwd`'s checkout offers now, with the user's own modes merged in, yours winning on an id
 * (§chat.mode-menu/personal-modes); none for a remote cwd (`remote`) or a relative one.
 */
export function listingFor(cwd: string | undefined, remote: boolean): ProjectModeListing | MergedModeListing {
  if (!cwd || remote) return NO_LISTING;
  // The engine's own merge (registry.ts), so the menu and the chat read one listing. A chat with no checkout
  // offers no project modes, so none of yours either.
  const merged = registryListingFor(cwd);
  return merged.root !== null ? merged : discoverProjectModes(cwd);
}

const toolsOf = (s: Pick<ProjectModeSnapshot, "tools">) => s.tools.map((t) => ({ name: t.name, description: t.description, command: [...t.command] }));

/** What the menu needs beyond `approved` to show a mode's commands and hooks (§chat.mode-menu/project-mode-hooks). */
export interface ActionsInfo {
  /** Whether YOU approved this exact version (hooks need it; an Overseer approval doesn't count). */
  approvedByUser?: ApprovedFn;
  /** Per mode id, the note of hooks over their budget now. */
  hookNotes?: ReadonlyMap<string, string>;
}

/** A version's commands and hooks, and whether its hooks wait for your approval: each key only when it applies. */
const NO_ACTIONS: Partial<ProjectMinorInfo> = Object.freeze({});

function actionsOf(mode: Pick<ProjectModeSnapshot, "id" | "commands" | "hooks" | "toolsHash">, root: string | null, approved: ApprovedFn, extra: ActionsInfo | undefined): Partial<ProjectMinorInfo> {
  // Today's modes (neither key) take nothing here: the menu's read costs what it did.
  if (!mode.commands?.length && !mode.hooks?.length) return NO_ACTIONS;
  const hooks: ProjectMinorHook[] = (mode.hooks ?? []).map((h) => ({ on: h.on, command: [...h.command] }));
  const waiting =
    hooks.length > 0 && root !== null && extra?.approvedByUser !== undefined && approved(root, mode.id, mode.toolsHash) && !extra.approvedByUser(root, mode.id, mode.toolsHash);
  const note = hooks.length > 0 ? extra?.hookNotes?.get(mode.id) : undefined;
  return {
    ...(mode.commands?.length ? { commands: toolsOf({ tools: mode.commands }) } : {}),
    ...(hooks.length > 0 ? { hooks } : {}),
    ...(waiting ? { hooksNeedApproval: true as const } : {}),
    ...(note ? { hookNote: note } : {}),
  };
}

function infoOf(mode: ProjectModeSnapshot, listing: ProjectModeListing, approved: ApprovedFn, extra?: ActionsInfo): ProjectMinorInfo {
  // A personal mode's approvals are kept for the user's folder, a project mode's for its checkout.
  const root = approvalRootFor(listing, mode.id);
  const needs = mode.toolsHash !== "" && !(root !== null && approved(root, mode.id, mode.toolsHash));
  const info: ProjectMinorInfo = {
    ...personalMarks(listing, mode.id, mode.dir),
    id: mode.id,
    description: mode.description,
    workers: mode.workers,
    tools: toolsOf(mode),
    dir: mode.dir,
    ...(needs ? { needsApproval: true as const } : {}),
    ...(mode.toolsHash !== "" ? { toolsHash: mode.toolsHash } : {}),
  };
  return mode.commands?.length || mode.hooks?.length ? Object.assign(info, actionsOf(mode, root, approved, extra)) : info;
}

/** `extension` for a mode one brings; `personal` (and `replaces`) for one from the user's own folder: by the listing, else by its saved copy's folder. */
function personalMarks(listing: ProjectModeListing, id: string, dir: string | undefined): Partial<ProjectMinorInfo> {
  const brought = extensionMarkOf(listing, id);
  if (brought) return { extension: { id: brought.ext, title: brought.title }, ...(brought.changed ? { paused: "changed" as const } : {}) };
  if (isPersonalId(listing, id)) return { personal: true, ...(replacesProjectMode(listing, id) ? { replaces: true as const } : {}) };
  return dir && isPersonalDir(dir) ? { personal: true } : {};
}

/** What the menu says is on: a mode the chat has or moves to, and one it keeps, paused, until you approve or turn it off.
    In every other state (settle, extension-modes.ts) nothing of it applies, and it comes back by itself where it was on. */
const isWithheld = (at: OwnerState): boolean => !["on", "replaced", "changed", "gone"].includes(at.state);

/** The ids of a chat's on set that are withheld: the menu doesn't say they are on, and no switch of another mode there
    turns them off (§chat.mode-menu/extension-mode-updates). */
export function withheldOn(on: readonly ProjectModeRef[], snapshots: ReadonlyMap<string, ProjectModeSnapshot>, look: OwnerLook = ownerNow): Set<string> {
  return new Set(on.filter((ref) => snapshots.get(ref.sha)?.owner && isWithheld(look(snapshots.get(ref.sha)!))).map((ref) => ref.id));
}

type OwnerLook = (copy: ProjectModeSnapshot) => OwnerState;
/** Where an owned copy stands; one that can't be looked up is off. */
const ownerNow: OwnerLook = (copy) => {
  try {
    return ownerState(copy);
  } catch {
    return { title: copy.owner!.ext, state: "off" };
  }
};

/** The row of an extension's mode on in this chat: what the chat runs or moves to at its next turn, and why it runs nothing when it doesn't. */
function ownedRow(kept: ProjectModeSnapshot, at: OwnerState, approved: ApprovedFn, extra: ActionsInfo | undefined): ProjectMinorInfo {
  const shown = at.state === "on" || at.state === "replaced" ? at.copy : kept;
  return {
    extension: { id: kept.owner!.ext, title: at.title },
    id: shown.id,
    description: shown.description,
    workers: shown.workers,
    tools: toolsOf(shown),
    dir: shown.dir,
    toolsHash: shown.toolsHash,
    ...(at.state === "changed" || at.state === "gone" ? { paused: at.state } : {}),
    ...actionsOf(shown, extensionApprovalRoot(kept.owner!.ext), approved, extra),
  };
}

/** Drop the actions keys an info got from the folder's version (a kept copy then sets its own). */
function withoutActions(info: ProjectMinorInfo): ProjectMinorInfo {
  const { commands: _c, hooks: _h, hooksNeedApproval: _w, hookNote: _n, ...rest } = info;
  return rest;
}

/**
 * The menu's view of a chat's project modes. `on` is the chat's on set (turn-on order), `snapshots` the
 * versions it keeps (newest per id). A mode on whose folder is gone is `removed`; one on whose files differ
 * from what it turned on is `changed`; a broken folder carries `problem`. A mode that is on shows the version
 * the chat runs (its snapshot's words and tools), never the files. `snapshots` is keyed by snapshot sha.
 * Each field is absent when it would be empty (nothing on, no rows), so a chat with no project modes gets {}.
 */
export function projectModesInfo(
  listing: ProjectModeListing,
  on: readonly ProjectModeRef[],
  snapshots: ReadonlyMap<string, ProjectModeSnapshot>,
  approved: ApprovedFn,
  extra?: ActionsInfo,
): ChatProjectModes {
  if (listing.modes.length === 0 && listing.problems.length === 0 && on.length === 0) return {};
  const minors: ProjectMinorInfo[] = [];
  const seen = new Set<string>();
  const shadowed: ShadowedMinorInfo[] = ("shadowed" in listing ? (listing as ListingWithExtensions).shadowed : []).map(({ id, description, mark }) => ({ id, description, extension: { id: mark.ext, title: mark.title } }));
  // The modes extensions bring that are on here follow their extension, not the listing: another mode of the same id
  // never takes the place of one (§chat.mode-menu/extension-mode-owner).
  const withheld = new Set<string>();
  /** Those that wait for your approval, by the extension: the row the listing offers says they were on. */
  const waiting = new Map<string, string>();
  const ownedOn = new Map<string, string>();
  for (const ref of on) {
    const kept = snapshots.get(ref.sha);
    if (!kept?.owner) continue;
    const at = ownerNow(kept);
    if (isWithheld(at)) {
      withheld.add(ref.id);
      if (at.state === "unapproved") waiting.set(ref.id, kept.owner.ext);
      continue;
    }
    ownedOn.set(ref.id, kept.owner.ext);
    minors.push(ownedRow(kept, at, approved, extra));
  }
  on = on.filter((ref) => !withheld.has(ref.id));
  const onById = new Map(on.map((r) => [r.id, r]));
  for (const mode of listing.modes) {
    const brought = extensionMarkOf(listing, mode.id);
    const ref0 = onById.get(mode.id);
    const mine = ownedOn.get(mode.id);
    // On here from somewhere else: this one isn't offered until that is off.
    if (ref0 && brought?.ext !== mine) {
      const { extension, personal } = personalMarks(listing, mode.id, mode.dir);
      shadowed.push({ id: mode.id, description: mode.description, ...(extension ? { extension } : {}), ...(personal ? { personal } : {}) });
      if (mine !== undefined) seen.add(mode.id);
      continue;
    }
    seen.add(mode.id);
    if (mine !== undefined) continue;
    let info = infoOf(mode, listing, approved, extra);
    if (brought && waiting.get(mode.id) === brought.ext) info.wasOn = true;
    const ref = onById.get(mode.id);
    const kept = ref ? snapshots.get(ref.sha) : undefined;
    // A mode on shows the version the chat runs: its words, tools, commands and hooks.
    if (kept) {
      if (info.commands || info.hooks || kept.commands?.length || kept.hooks?.length) info = Object.assign(withoutActions(info), actionsOf(kept, approvalRootFor(listing, mode.id), approved, extra));
      Object.assign(info, { description: kept.description, workers: kept.workers, tools: toolsOf(kept), dir: kept.dir });
    }
    if (ref && (ref.sha !== mode.sha || (kept && kept.toolsHash !== mode.toolsHash))) info.changed = true;
    minors.push(info);
  }
  for (const p of listing.problems) {
    seen.add(p.id);
    if (ownedOn.has(p.id)) continue;
    const ref = onById.get(p.id);
    const kept = ref ? snapshots.get(ref.sha) : undefined;
    minors.push({
      ...personalMarks(listing, p.id, kept?.dir),
      id: p.id,
      description: kept?.description ?? "",
      workers: kept?.workers ?? false,
      tools: kept ? toolsOf(kept) : [],
      dir: kept?.dir ?? p.path,
      problem: `${p.path}: ${p.error}`,
      ...(kept ? { changed: true as const } : {}),
    });
  }
  for (const ref of on) {
    if (seen.has(ref.id) || ownedOn.has(ref.id)) continue;
    const kept = snapshots.get(ref.sha);
    const marks: Partial<ProjectMinorInfo> = extensionMarkOf(listing, ref.id) ? {} : personalMarks(listing, ref.id, kept?.dir);
    // One of yours on while this chat isn't offered personal modes (Sova doesn't run its modes): it stays on from
    // its copy and turns off like any row; it was removed only when its folder is gone.
    const stillThere = marks.personal === true && kept !== undefined && existsSync(join(kept.dir, PROJECT_MODE_ENTRY));
    minors.push({
      ...marks,
      id: ref.id,
      description: kept?.description ?? "",
      workers: kept?.workers ?? false,
      tools: kept ? toolsOf(kept) : [],
      dir: kept?.dir ?? "",
      ...(stillThere ? {} : { removed: true as const }),
    });
  }
  // The one a chat has on is its row, whatever its listing would offer instead.
  const hidden = shadowed.filter((m) => !m.extension || ownedOn.get(m.id) !== m.extension.id);
  // Absent rather than empty, so a chat with no project modes sends the frame it always did.
  return {
    ...(on.length > 0 ? { projectModes: on.map((r) => r.id) } : {}),
    ...(minors.length > 0 && listing.root !== null ? { project: { root: listing.root, name: listing.name } } : {}),
    ...(minors.length > 0 ? { projectMinors: minors } : {}),
    ...(hidden.length > 0 ? { shadowedMinors: hidden } : {}),
  };
}

/** What a switch to the on set `wanted` asks for, checked before anything is applied. */
export type ProjectSwitchCheck =
  | { error: string }
  | { needsApproval: ProjectMinorInfo[]; stale: string[] }
  | { ok: true; ids: string[]; record: { id: string; hash: string; root: string }[]; offered: Map<string, string> };

/**
 * Check a switch of a chat's project modes to `wanted` (its whole on set). Modes staying on and modes turned
 * off are never checked (off is always allowed, removed ones too). A mode turned on must be offered here and
 * not broken; one with tools needs its exact tool set (toolsHash) approved already, or approved now: by the
 * Overseer (`overseer`, q7), or by an `approve` entry carrying the hash the user saw. `record` lists the
 * approvals to store BEFORE the switch is applied (the chat's turn-on asks the store); `offered` is the exact version
 * (sha) checked of each one turned on, the only one that switch may turn on. `shown`: the rows the page's menu showed,
 * so one that has given its place to another of the same name since is refused.
 */
export function checkProjectSwitch(
  listing: ProjectModeListing,
  currentOn: readonly string[],
  wanted: readonly string[],
  approve: readonly ProjectModeApproval[],
  overseer: boolean,
  approved: ApprovedFn,
  shown: readonly ProjectModeShown[] = [],
): ProjectSwitchCheck {
  const offered = new Map<string, string>();
  const ids = [...new Set(wanted)];
  const needs: ProjectMinorInfo[] = [];
  const record: { id: string; hash: string; root: string }[] = [];
  const stale: string[] = [];
  for (const id of ids) {
    if (currentOn.includes(id)) continue;
    const problem = listing.problems.find((p) => p.id === id);
    if (problem) return { error: `Project mode "${id}" can't be turned on: ${problem.error} (${problem.path})` };
    const mode = listing.modes.find((m) => m.id === id);
    if (!mode) return { error: `No project mode "${id}" in this chat's project` };
    const row = shown.find((s) => s.id === id);
    if (row && row.dir !== mode.dir) return { error: `"${id}" is another mode than the one the menu showed. Open the menu again and check it` };
    offered.set(id, mode.sha);
    const brought = extensionMarkOf(listing, id);
    if (brought?.changed) return { error: `"${id}" can't be turned on: ${brought.title} changed. Approve it in Settings → Extensions first` };
    const root = approvalRootFor(listing, id)!;
    if (mode.toolsHash === "" || approved(root, id, mode.toolsHash)) continue;
    if (overseer || approve.some((a) => a.id === id && a.hash === mode.toolsHash)) record.push({ id, hash: mode.toolsHash, root });
    else {
      if (approve.some((a) => a.id === id)) stale.push(id);
      needs.push(infoOf(mode, listing, approved));
    }
  }
  if (needs.length > 0) return { needsApproval: needs, stale };
  return { ok: true, ids, record, offered };
}

/** Validate a body's `projectModes` (ids only; whether they exist is the chat's to check). */
/** The 409's sentence: tools changed since the user looked (an approve with an old hash), else not approved yet. */
export function approvalNeededText(check: { needsApproval: ProjectMinorInfo[]; stale: string[] }): string {
  const fresh = check.needsApproval.map((m) => m.id).filter((id) => !check.stale.includes(id));
  const parts: string[] = [];
  if (check.stale.length > 0) parts.push(`The tools of ${check.stale.join(", ")} changed since you looked; check them again.`);
  if (fresh.length > 0) parts.push(`Approve the tools of ${fresh.join(", ")} to turn ${fresh.length === 1 ? "it" : "them"} on.`);
  for (const m of check.needsApproval) if (m.extension) parts.push(approvedElsewhere(m.id));
  return parts.join(" ");
}

export function parseProjectModes(value: unknown): string[] | { error: string } {
  if (!Array.isArray(value)) return { error: "projectModes must be an array" };
  const bad = value.filter((v) => !isProjectModeId(v));
  if (bad.length > 0) return { error: `Not a project mode name: ${bad.map(String).join(", ")}` };
  return [...new Set(value as string[])];
}

/** Validate a body's `shown`: [{ id, dir }]. */
export function parseShown(value: unknown): ProjectModeShown[] | { error: string } {
  if (!Array.isArray(value) || value.some((s) => !s || typeof s !== "object" || !isProjectModeId(s.id) || typeof s.dir !== "string")) return { error: "shown must be an array of { id, dir }" };
  return (value as ProjectModeShown[]).map(({ id, dir }) => ({ id, dir }));
}

/** Validate a body's `approve`: [{ id, hash }]. */
export function parseApprovals(value: unknown): ProjectModeApproval[] | { error: string } {
  if (!Array.isArray(value)) return { error: "approve must be an array of { id, hash }" };
  const out: ProjectModeApproval[] = [];
  for (const a of value) {
    const r = a as Record<string, unknown> | null;
    if (!r || typeof r !== "object" || !isProjectModeId(r.id) || typeof r.hash !== "string" || !/^[0-9a-f]{64}$/.test(r.hash))
      return { error: "approve must be an array of { id, hash } (hash: the mode's toolsHash)" };
    out.push({ id: r.id, hash: r.hash });
  }
  return out;
}

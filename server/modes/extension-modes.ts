// The minor modes an extension brings (§chat.mode-menu/extension-modes): `modes` in its description names folders
// inside the extension, each a mode in a project mode's own format (project-format.ts). A chat's saved copy of one
// names its owner, the extension's id, never a folder (§chat.mode-menu/extension-mode-owner). So nothing here trusts a
// copy: who the owner is now, whether it is active, whether its code as it stands is what you approved and whether this
// version of the mode is approved are read from the list, the trust file and the folder every time.
//
// It runs in the server, in a chat's own process and in a worker's, so it reads files only: the background pass's
// last reading (extension-gate.ts codeReadingOf) lives in the server's memory and is not consulted. When any of it
// can't be read, the answer is that nothing runs.
//
// What it costs: each look reads every file's size and times, and bytes only of a folder where one of those moved (the
// change time among them, which an edit can't put back). A look on behalf of a call, and every look in the server, goes in
// steps; the ones a chat makes between them are whole, and happen once in each synchronous step (`once`).
import { statSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { ProjectModeListing, ProjectModeProblem, ProjectModeSnapshot, ProjectModeTool } from "../../pi-config/extensions/mode/project-format.ts";
import { EXTENSION_KEY_PREFIX, isApproved } from "../../pi-config/extensions/mode/project-tools-approval.ts";
import { sameToolForm, type OwnedCopy, type OwnedToolRun } from "../../pi-config/extensions/mode/project-tools.ts";
import { approvalOf, changeSaid, OWN_FILES } from "../extension-gate";
import { codeFoldersOf, codeRead, codeReadNow, codeSig, codeSigNow, sameSizesAndTimes, sizesAndTimes, steps, whole, type CodeFiles, type CodeFolders } from "../extension-fingerprint";
import { declaredMode, EXTENSION_MODES_MAX, modeFolderIn, modeFoldersOf, modeSteps } from "../extension-folder";
import { devModeOn, devRecordOf } from "../extension-dev";
import { extensionDataDir } from "../extension-keys";
import { listedExtension, listedExtensions, type ListedExtension } from "../extensions";

export { declaredMode, EXTENSION_MODES_MAX, modeFolderIn, modeFoldersOf };

/** The key an extension's modes are approved under: its name, so one approval holds in every project and every folder. */
export const extensionApprovalRoot = (ext: string): string => `${EXTENSION_KEY_PREFIX}${ext}`;

/** What this synchronous step has read already: a chat asks the same several times in one (a switch, a turn's start). */
const thisStep = new Map<string, unknown>();
function once<T>(key: string, read: () => T): T {
  if (thisStep.has(key)) return thisStep.get(key) as T;
  const value = read();
  if (thisStep.size === 0) queueMicrotask(() => thisStep.clear());
  thisStep.set(key, value);
  return value;
}

/** modeSteps whole: a chat's own process only. */
export const readExtensionMode = (ext: string, folder: string, rel: string): ProjectModeSnapshot | ProjectModeProblem =>
  once(`mode\0${ext}\0${folder}\0${rel}`, () => whole(modeSteps(ext, folder, rel, extensionDataDir(ext))));
/** modeSteps between other work: the server, and a call. */
export const readExtensionModeInSteps = (ext: string, folder: string, rel: string): Promise<ProjectModeSnapshot | ProjectModeProblem> => steps(modeSteps(ext, folder, rel, extensionDataDir(ext)));

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** The entry on the list while it is active, its folder there (the server's own memory of a folder gone isn't here). */
function activeEntry(ext: string): { l: ListedExtension; folder: string } | null {
  const l = listedExtension(ext);
  return l && l.active && typeof l.raw.folder === "string" && isDir(l.raw.folder) ? { l, folder: l.raw.folder } : null;
}

/** A named list counts as approved as it appears (stateOf, server/extensions.ts). */
const named = (): boolean => !!process.env.SOVA_EXTENSIONS_FILE;

/** The last hash of each extension's code by its sizes and times, so unchanged bytes under new times hash once. */
const hashed = new Map<string, { sig: string; code: string; files: CodeFiles }>();

function foldersFor(ext: string, raw: Record<string, unknown>): CodeFolders {
  return codeFoldersOf(raw, extensionDataDir(ext));
}

/** Whether the extension's code as it stands is the code you approved. Reads every file's size and times, and bytes only when those moved. */
export function codeApprovedNow(ext: string, raw: Record<string, unknown>): boolean {
  if (named()) return true;
  if (!approvalOf(ext)) return false;
  const folders = foldersFor(ext, raw);
  const sig = once(`sig\0${ext}\0${JSON.stringify(folders)}`, () => codeSigNow(folders));
  if (sig === approvalOf(ext)?.sig) return true;
  if (hashed.get(ext)?.sig !== sig) hashed.set(ext, { sig, ...codeReadNow(folders) });
  return hashed.get(ext)!.code === approvalOf(ext)?.code;
}

/** codeApprovedNow in steps, for a call: it never holds the process for a large extension. `sig`: what it judged. */
async function codeApprovedInSteps(ext: string, raw: Record<string, unknown>): Promise<{ ok: boolean; sig?: string; said?: ReturnType<typeof changeSaid> }> {
  if (named()) return { ok: true };
  if (!approvalOf(ext)) return { ok: false };
  const folders = foldersFor(ext, raw);
  const sig = await codeSig(folders);
  if (sig === approvalOf(ext)?.sig) return { ok: true, sig };
  let read = hashed.get(ext);
  if (read?.sig !== sig) hashed.set(ext, (read = { sig, ...(await codeRead(folders)) }));
  return read.code === approvalOf(ext)?.code ? { ok: true, sig } : { ok: false, sig, said: changeSaid(ext, read) };
}

/**
 * Where one saved copy of a mode an extension brings stands now. This is the one decision (`settle`), and it starts from
 * the copy's own hash: only while your present approvals hold that very copy can anything of it apply. Remove forgets the
 * approvals, so a copy from before one never reads `on`, `changed` or `gone` again without a new approval of it.
 * - `on`: the mode as it is now, `copy`, is approved, and so is the saved one: the chat follows it, moving to `copy` between runs;
 * - `replaced`: `copy` is approved and the saved one isn't: a chat has the mode from `copy` alone, once it moved to it; a helper, which can't, has nothing;
 * - `changed`: the saved copy is approved and the extension's code now isn't: nothing runs, the approved instructions stay; `said`: what changed, for a call;
 *   `dev`: it is in Development mode, so the edit is accepted by itself within seconds, when it can be;
 * - `gone`: the saved copy is approved and the extension no longer has the mode (or its folder no longer reads as one): nothing applies, and the chat says so;
 * - `off`: the extension is off, removed, waiting, its folder gone or for a newer Sova: nothing applies;
 * - `unapproved`: you haven't approved the mode as it is now: nothing applies;
 * - `absent`: neither is the saved copy approved nor does the extension have the mode: nothing applies.
 */
export type OwnerState = { title: string } & ({ state: "off" | "gone" | "absent" | "unapproved" } | { state: "changed"; dev?: true; said?: ReturnType<typeof changeSaid> } | { state: "on" | "replaced"; copy: ProjectModeSnapshot });

const titleOf = (ext: string): string => listedExtension(ext)?.valid?.entry.title ?? ext;
/** The extension's title as listed, else its id. */
export const extensionTitle = titleOf;

const relOf = (id: string, active: { l: ListedExtension; folder: string }): string | undefined => modeFoldersOf(active.l.raw).find((m) => basename(resolve(active.folder, m)) === id);
const usable = (read: ProjectModeSnapshot | ProjectModeProblem | undefined): ProjectModeSnapshot | null => (read && !("kind" in read) ? read : null);

/** Whether your present approvals hold this very version of a mode an extension brings. */
const approvedCopy = (ext: string, copy: Pick<ProjectModeSnapshot, "id" | "toolsHash">): boolean => copy.toolsHash !== "" && isApproved(extensionApprovalRoot(ext), copy.id, copy.toolsHash);

const inDev = (ext: string): { dev?: true } => (devModeOn(ext) ? { dev: true } : {});

/** The one decision (OwnerState). `brought`: its approved description names the mode; `now`: the mode as it reads now; `codeOk`: the extension's code is what you approved. */
function settle(saved: OwnedCopy, title: string, { brought, now, codeOk }: { brought: boolean; now: ProjectModeSnapshot | null; codeOk: boolean }): OwnerState {
  const ext = saved.owner!.ext;
  const held = approvedCopy(ext, saved);
  if (now && codeOk && approvedCopy(ext, now)) return { title, state: held ? "on" : "replaced", copy: now };
  if (!held) return { title, state: now ? "unapproved" : "absent" };
  if (brought && !codeOk) return { title, state: "changed", ...inDev(ext) };
  return { title, state: now ? "unapproved" : "gone" };
}

/** The mode as it reads now, and then whether its extension's code is approved: in this order a file swapped between the two reads Changed. */
function readNow(ext: string, id: string): { title: string; off: true } | { title: string; off?: undefined; brought: boolean; now: ProjectModeSnapshot | null; codeOk: boolean } {
  const active = activeEntry(ext);
  if (!active) return { title: titleOf(ext), off: true };
  const rel = relOf(id, active);
  const now = usable(rel === undefined ? undefined : readExtensionMode(ext, active.folder, rel));
  return { title: active.l.valid!.entry.title, brought: rel !== undefined, now, codeOk: codeApprovedNow(ext, active.l.raw) };
}

/** Where a saved copy stands now (OwnerState). */
export function ownerState(saved: OwnedCopy): OwnerState {
  const read = readNow(saved.owner!.ext, saved.id);
  return read.off ? { title: read.title, state: "off" } : settle(saved, read.title, read);
}

/** The version of a mode an extension offers now, for a turn-on, or why none; whether you approved it is asked next, as of any mode. */
export function offeredNow(ext: string, id: string): { copy: ProjectModeSnapshot } | { refusal: string } {
  const read = readNow(ext, id);
  if (!read.off && read.codeOk && read.now) return { copy: read.now };
  const at: OwnerState = read.off ? { title: read.title, state: "off" } : read.codeOk ? { title: read.title, state: "gone" } : { title: read.title, state: "changed", ...inDev(ext) };
  return { refusal: ownerRefusal(id, id, at)!.replace(`${id} wasn't run: `, "") };
}

/** Whether your approvals still hold a saved copy of an active extension that brings the mode: from the list and the approvals alone, no folder read. */
export function copyHeld(saved: OwnedCopy): boolean {
  const active = activeEntry(saved.owner!.ext);
  return !!active && relOf(saved.id, active) !== undefined && approvedCopy(saved.owner!.ext, saved);
}

/** How long a call waits for Development mode to accept an edit just made: the server looks about every 3 s. */
const ACCEPT_WAIT_MS = 8_000;

/**
 * One call's state (stateForCall). In Development mode an edit made a moment ago is accepted by itself, so a call that comes
 * before that waits for it: an agent that edits a mode's tool and then calls it isn't sent to the user for an approval
 * nobody will be asked for. `signal`: the call was stopped, so nothing is waited for.
 */
export async function ownerStateForCall(saved: OwnedCopy, waitMs = ACCEPT_WAIT_MS, signal?: AbortSignal): Promise<OwnerState & { moved?: () => string | null }> {
  const ext = saved.owner!.ext;
  const until = Date.now() + waitMs;
  for (;;) {
    const at = await stateForCall(saved);
    const comes = (at.state === "changed" && !at.said?.cant) || (at.state === "unapproved" && approvedCopy(ext, saved));
    if (!comes || signal?.aborted || Date.now() >= until || !devModeOn(ext)) return at;
    await new Promise((done) => setTimeout(done, 200));
  }
}

/**
 * ownerState for one call, read afresh and in steps; the entry is read again after it, so an extension turned off meanwhile
 * runs nothing. A file already looked at can change before the last one is, so what starts the program asks `moved` right
 * before it does: every size and time once more, in one go, and why it mustn't start when one moved.
 */
async function stateForCall(saved: OwnedCopy): Promise<OwnerState & { moved?: () => string | null }> {
  const { id } = saved;
  const ext = saved.owner!.ext;
  const active = activeEntry(ext);
  if (!active) return { title: titleOf(ext), state: "off" };
  const rel = relOf(id, active);
  const copy = usable(rel === undefined ? undefined : await readExtensionModeInSteps(ext, active.folder, rel));
  const { ok, sig, said } = await codeApprovedInSteps(ext, active.l.raw);
  const title = active.l.valid!.entry.title;
  const still = activeEntry(ext);
  if (!still) return { title, state: "off" };
  // Approved again (a move, an update) while its code was read: what was read isn't what is approved now.
  if (still.folder !== active.folder) return stateForCall(saved);
  const at = settle(saved, title, { brought: rel !== undefined, now: copy, codeOk: ok });
  if (at.state === "changed") {
    // Tried already and not taken, with the files as they are now: the server's reason, which nothing here would wait out.
    const refused = at.dev && sig !== undefined ? devRecordOf(ext)?.refused : undefined;
    return refused?.sig === sizesAndTimes(sig ?? "") ? { ...at, said: { cant: refused.why } } : { ...at, ...(said ? { said } : {}) };
  }
  if (at.state !== "on" && at.state !== "replaced") return at;
  const moved = (): string | null => {
    const now = usable(whole(modeSteps(ext, active.folder, rel!, extensionDataDir(ext))));
    const same = now?.toolsHash === at.copy.toolsHash && (sig === undefined || sameSizesAndTimes(codeSigNow(foldersFor(ext, active.l.raw)), sig));
    return same ? null : `a file of the extension ${title} changed while this call was being checked`;
  };
  return { ...at, moved };
}

/**
 * Where the copy a running helper holds stands, asked at its every step. While the helper follows it (`told` it stopped: no)
 * and it is held, no folder is read: `on` then means only that nothing has taken the mode away, and whether a tool may run
 * is ownerStateForCall's question.
 */
export async function ownerStanding(saved: OwnedCopy, told: boolean): Promise<{ title: string; state: OwnerState["state"] }> {
  const ext = saved.owner!.ext;
  try {
    if (!told && copyHeld(saved)) return { title: titleOf(ext), state: "on" };
    const { title, state } = await ownerStateForCall(saved);
    return { title, state };
  } catch {
    return { title: ext, state: "off" };
  }
}

/** Why `what` (a tool, command or hook of the mode) runs nothing in this state, or null when the owner lets it run. */
export function ownerRefusal(what: string, id: string, at: OwnerState): string | null {
  switch (at.state) {
    case "off":
      return `${what} wasn't run: the extension ${at.title} is off, so its mode ${id} no longer applies.`;
    case "changed":
      if (at.dev)
        return at.said?.cant
          ? `${what} wasn't run: development mode can't take what the extension ${at.title} holds now. ${at.said.cant}`
          : `${what} wasn't run: the extension ${at.title} was edited a moment ago and Sova hasn't taken the edit yet. Try again in a few seconds.`;
      return `${what} wasn't run: the extension ${at.title} changed and waits for the user's approval in Settings → Extensions.${at.said?.cant ? ` ${at.said.cant}` : at.said?.files ? ` What changed: ${at.said.files}. ${OWN_FILES}` : ""}`;
    case "gone":
    case "absent":
      return `${what} wasn't run: the extension ${at.title} no longer has the mode ${id}.`;
    case "unapproved":
      return `${what} wasn't run: this version of ${id} isn't approved. Ask the user to approve it in this chat's mode menu.`;
    case "on":
    case "replaced":
      return null;
  }
}

/** One call of an owned mode's tool (project-tools.ts ProjectToolOptions.owned): the current folder and declaration, or the refusal. */
export async function ownedToolRun(copy: OwnedCopy, tool: ProjectModeTool, toolName: string, helper: boolean, signal?: AbortSignal): Promise<OwnedToolRun> {
  const at = await ownerStateForCall(copy, undefined, signal);
  // Approved again since, as another version than the one this model reads: nothing of its own runs.
  if (at.state === "replaced") return { refusal: `${toolName} wasn't run: the version of ${copy.id} you have isn't approved any more. ${helper ? "Start a new helper to use the one that is." : "The one that is applies from the next turn."}` };
  if (at.state !== "on") return { refusal: ownerRefusal(toolName, copy.id, at)! };
  const now = at.copy.tools.find((t) => t.name === tool.name);
  if (now && sameToolForm(now, tool)) return { dir: at.copy.dir, tool: now, ...(at.moved ? { moved: at.moved } : {}) };
  return { refusal: `${toolName} wasn't run: ${at.title} was updated and this tool changed. ${helper ? "Start a new helper to use it." : "Its new form is offered from the next turn."}` };
}

/** What every active extension brings, in list order. */
export interface ExtensionModes {
  ext: string;
  title: string;
  /** Its code isn't what you approved, so none of its modes runs or turns on. */
  changed: boolean;
  modes: ProjectModeSnapshot[];
  problems: ProjectModeProblem[];
}

/** Every active extension's modes read now; [] when the list can't be read. */
export function discoverExtensionModes(): ExtensionModes[] {
  const out: ExtensionModes[] = [];
  for (const l of listedExtensions() ?? []) {
    if (!l.valid || !l.active || typeof l.raw.folder !== "string" || !isDir(l.raw.folder)) continue;
    const rels = modeFoldersOf(l.raw);
    if (rels.length === 0) continue;
    const { id: ext, title } = l.valid.entry;
    const found: ExtensionModes = { ext, title, changed: false, modes: [], problems: [] };
    for (const rel of rels) {
      const read = readExtensionMode(ext, l.raw.folder, rel);
      if (found.modes.some((m) => m.id === read.id)) continue;
      if ("kind" in read) found.problems.push(read);
      else found.modes.push(read);
    }
    found.changed = !codeApprovedNow(ext, l.raw);
    out.push(found);
  }
  return out;
}

/** Which extension brings a mode of a listing, and whether it changed since you approved it. */
export interface ExtensionMark {
  ext: string;
  title: string;
  changed?: true;
}

/** A chat's listing with the extensions' modes after the project's and the user's own (registry.ts). */
export interface ListingWithExtensions extends ProjectModeListing {
  /** The offered ids an extension brings. */
  extensionModes: ReadonlyMap<string, ExtensionMark>;
  /** Modes an extension brings that aren't offered here, because another of the same id is. */
  shadowed: readonly { id: string; description: string; mark: ExtensionMark }[];
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * One entry per id (§chat.mode-menu/extension-modes): any mode or broken folder already on the listing (a project's or
 * the user's) keeps its id, and between extensions the first on the list has it; the others are kept apart, to be said.
 */
export function withExtensionModes<L extends ProjectModeListing>(listing: L, brought: readonly ExtensionModes[]): L & ListingWithExtensions {
  const taken = new Set([...listing.modes, ...listing.problems].map((m) => m.id));
  const offered: ProjectModeSnapshot[] = [];
  const extensionModes = new Map<string, ExtensionMark>();
  const shadowed: { id: string; description: string; mark: ExtensionMark }[] = [];
  for (const e of brought) {
    const mark: ExtensionMark = { ext: e.ext, title: e.title, ...(e.changed ? { changed: true as const } : {}) };
    for (const mode of e.modes) {
      if (taken.has(mode.id)) {
        shadowed.push({ id: mode.id, description: mode.description, mark });
        continue;
      }
      taken.add(mode.id);
      offered.push(mode);
      extensionModes.set(mode.id, mark);
    }
  }
  return { ...listing, modes: offered.length > 0 ? [...listing.modes, ...offered].sort(byId) : listing.modes, extensionModes, shadowed };
}

/** The extension that brings `id` on this listing, if one does. */
export const extensionMarkOf = (listing: ProjectModeListing, id: string): ExtensionMark | undefined =>
  "extensionModes" in listing ? (listing as ListingWithExtensions).extensionModes.get(id) : undefined;

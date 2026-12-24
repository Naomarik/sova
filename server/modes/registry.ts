// The one registry of a chat's minor modes (§chat.mode-menu/sova-runs-modes, §chat.mode-menu/personal-modes):
// the built-ins are minor.ts's closed table; beside them, one listing of the chat's checkout's project modes
// with the user's personal modes merged in ("yours wins", personal.ts), and after both the modes the user's
// extensions bring (extension-modes.ts), each id once. The engine (engine.ts) turns modes on
// from it; the mode menu (project-mode-menu.ts) and the mode commands read the same merge.
import { join } from "node:path";
import { discoverProjectModes, readProjectMode } from "../../pi-config/extensions/mode/project-discovery.ts";
import { PROJECT_MODES_DIR, type ProjectModeListing } from "../../pi-config/extensions/mode/project-format.ts";
import { isApproved } from "../../pi-config/extensions/mode/project-tools-approval.ts";
import type { ModeSource } from "./engine";
import { copyHeld, discoverExtensionModes, extensionMarkOf, extensionTitle, offeredNow, ownedToolRun, ownerState, withExtensionModes, type ListingWithExtensions } from "./extension-modes";
import { approvalRootFor, approvalRootOfCopy, discoverPersonalModes, isPersonalDir, isPersonalId, mergeModeListings, personalModesDir, projectRootForCopy, type MergedModeListing } from "./personal";

/** A chat's listing now: its checkout's project modes with the personal ones merged in, then the extensions'. */
export function listingFor(cwd: string): MergedModeListing & ListingWithExtensions {
  const project = discoverProjectModes(cwd);
  // A chat with no checkout gets no personal modes, as its menu offers none (project-mode-menu.ts).
  return withExtensionModes(mergeModeListings(project, project.root === null ? null : discoverPersonalModes()), project.root === null ? [] : discoverExtensionModes());
}

/** The source the engine reads: project modes, personal modes and the ones extensions bring, on one listing. */
export const PERSONAL_AND_PROJECT: ModeSource = {
  listing: (cwd) => listingFor(cwd),
  read: (listing, id) => {
    const brought = extensionMarkOf(listing, id);
    if (brought) {
      const now = offeredNow(brought.ext, id);
      // Whether you approved it, `approved` asks next, as for any mode.
      return "copy" in now ? now.copy : { id, kind: "parse", path: brought.title, error: now.refusal };
    }
    return isPersonalId(listing, id) ? readProjectMode((listing as MergedModeListing).personalRoot ?? personalModesDir(), id) : readProjectMode(join(listing.root!, PROJECT_MODES_DIR), id);
  },
  approved: (listing: ProjectModeListing, copy) => {
    const root = copy.owner || isPersonalDir(copy.dir) ? approvalRootOfCopy(copy) : approvalRootFor(listing, copy.id);
    return root !== null && isApproved(root, copy.id, copy.toolsHash);
  },
  projectRoot: (copy, cwd) => (copy.owner || isPersonalDir(copy.dir) ? projectRootForCopy(copy, cwd) : undefined),
  owner: ownerState,
  held: copyHeld,
  ownedCall: (copy, tool, name, signal) => ownedToolRun(copy, tool, name, false, signal),
  ownerTitle: extensionTitle,
};

/** modes-entry.ts's source: every chat the engine runs gets personal modes. */
export const personalModesSource = (): ModeSource => PERSONAL_AND_PROJECT;

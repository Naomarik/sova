// The approvals of the modes an extension brings, as the extension's own approval moves them
// (§chat.mode-menu/extension-mode-updates): approving an update carries each mode you had approved to its new version,
// one never approved still asks, and Remove forgets them all. The store is the project modes' own
// (project-mode-approvals.ts), under the extension's name, never its folder.
import { forgetApprovals, putBackApprovals, readApprovals } from "../pi-config/extensions/mode/project-tools-approval.ts";
import { extensionApprovalRoot, modeFoldersOf, readExtensionModeInSteps } from "./modes/extension-modes";
import { approvalsFile, recordApproval, type ApprovalRecord } from "./project-mode-approvals";

/** Each mode's id and approval hash in the entry about to be approved (a broken one has none). */
export async function modeVersions(ext: string, raw: Record<string, unknown>): Promise<{ id: string; hash: string }[]> {
  const folder = raw.folder;
  if (typeof folder !== "string") return [];
  const out: { id: string; hash: string }[] = [];
  for (const rel of modeFoldersOf(raw)) {
    const read = await readExtensionModeInSteps(ext, folder, rel);
    if (!("kind" in read)) out.push({ id: read.id, hash: read.toolsHash });
  }
  return out;
}

/**
 * What an approval of the extension does to its modes'. `carries`: the new version of each mode approved before is
 * approved, as whoever approved it, so hooks that waited for you still wait; without it all are forgotten. Returns what
 * undoes just that; when it throws, it has undone it.
 */
export function moveModeApprovals(ext: string, versions: readonly { id: string; hash: string }[], carries: boolean): () => void {
  const root = extensionApprovalRoot(ext);
  const was = readApprovals(approvalsFile()).approvals[root] ?? {};
  const ours: ApprovalRecord[] = [];
  let moved = false;
  const back = (): void => {
    if (moved) putBackApprovals(root, was, ours, approvalsFile());
  };
  if (!carries) {
    moved = forgetApprovals(root, approvalsFile());
    return back;
  }
  try {
    for (const { id, hash } of versions) {
      const last = was[id]?.[0];
      const mine = last && last.hash !== hash ? recordApproval(root, id, hash, last.by) : undefined;
      if (mine) moved = ours.push(mine) > 0;
    }
  } catch (err) {
    back();
    throw err;
  }
  return back;
}

/** Remove's. Throws when it can't be written: Remove goes on, and what it leaves is asked again at the next add. */
export function forgetModeApprovals(ext: string): void {
  forgetApprovals(extensionApprovalRoot(ext), approvalsFile());
}

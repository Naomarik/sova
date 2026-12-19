/**
 * Settings → Extensions' questions, pure and shared: the screen asks them, and the declarations name these as their
 * `confirmBy` builders (shared/settings/extensions.ts), so the proof sees the words asked are these functions' own
 * output, never a literal. One source for the screen and the proof.
 */

/** The review's title: adding one, approving one on the list, or an installed one's new folder. */
export function reviewTitle(mode: "install" | "approve" | "folder", title: string): string {
  return mode === "approve" ? `Approve ${title}?` : mode === "folder" ? `Use this folder for ${title}?` : `Add ${title}?`;
}

/** Remove's question, for an extension by its title. */
export function removeQuestion(title: string): string {
  return `Remove ${title}? Its program stops and its key stops working. Old cards say it's no longer installed. Your folder stays.`;
}

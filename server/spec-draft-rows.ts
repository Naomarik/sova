// Which promises a draft changes from its base, read from the draft itself: whoever changed them and however, a shell
// script included, where the chat's record knows only its own recorded edits. For the Spec tab's rows
// (§app.subagents-pane/spec-tab-work). Reads only.
import { changedPromises } from "../pi-config/extensions/spec/core/agreed.mjs";
import { ROOT_FILE } from "../pi-config/extensions/spec/core/layout.mjs";
import { join } from "node:path";
import { compareVersion, specFile, wordsPin, type SpecMemo } from "./spec-comparison";

export interface DraftRow {
  id: string;
  title: string;
  /** unknown: it differs, but its baseline can't be trusted; always with a problem. */
  change: "added" | "rewritten" | "removed" | "details" | "unknown";
  before?: string;
  after?: string;
  /** The version and its baseline, as a landing's receipt names them. Absent when they can't be told. */
  pin?: string;
  /** The same of its words alone (wordsPin). */
  words?: string;
  /** The differences its record lists now. Absent: none. */
  lists?: string[];
  /** Its file in the spec, "claims/tools/spec.md". */
  file: string;
}
export interface DraftRows {
  /** In the order of the draft's files. A promise put back isn't one. */
  rows: DraftRow[];
  /** What couldn't be read: the promises in it may be missing above, and none of them counts as unchanged. */
  problems: { file: string; why: string }[];
}

/**
 * The files of base/ and spec/ are compared byte by byte, so an edit that keeps a file's size is found, and only those
 * that differ are parsed. A promise is known by its id, in whichever file it stands.
 */
export function draftRows(root: string, draft: string, memo: SpecMemo = new Map()): DraftRows {
  try {
    const lost = (file: string, why: string): DraftRows => ({ rows: [], problems: [{ file, why }] });
    const at = `drafts/${draft}/`;
    // Without its base every promise would read as new, and without its manifest every one as removed.
    const json = JSON.parse(specFile(root, `${at}draft.json`) ?? "null");
    if (!json?.base?.files || typeof json.base.files !== "object") return lost("draft.json", "it doesn't say what the draft began from");
    if (json.base.specExisted !== false && specFile(root, `${at}base/${ROOT_FILE}`) === undefined) return lost("base", "what the draft began from is gone");
    if (specFile(root, `${at}spec/${ROOT_FILE}`) === undefined) return lost("spec", "it isn't there");
    const { promises, problems } = changedPromises(join(root, ".sova/spec/drafts", draft));
    const rows = promises.map((p): DraftRow => {
      const version = compareVersion(root, draft, p.id, undefined, memo);
      const lostBase = version?.change === "unknown";
      if (lostBase && !problems.some(x => x.file === p.file)) problems.push({ file: p.file, why: "what the draft began from was changed" });
      // Where only its record's file differs its words weren't read: they are the same on both sides.
      const words = p.prose || !!p.text;
      const change = lostBase ? "unknown" : words ? p.state === "changed" ? (p.prose ? "rewritten" : "details") : p.state
        : version && version.change !== "unknown" && version.change !== "reverted" ? version.change : "details";
      const before = change === "added" ? undefined : version?.before, after = change === "removed" ? undefined : words ? p.text || undefined : version?.after;
      return {
        id: p.id, title: p.title || version?.title || "", change, before, after, file: p.file,
        ...(version?.pin ? { pin: version.pin, words: wordsPin(p.id, version.before, version.after) } : {}),
        ...(version?.lists ? { lists: version.lists } : {}),
      };
    });
    return { rows, problems };
  } catch (e) {
    return { rows: [], problems: [{ file: "spec", why: `it can't be read (${(e as NodeJS.ErrnoException)?.code ?? "error"})` }] };
  }
}

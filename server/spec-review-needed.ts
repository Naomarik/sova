// Whether a piece of work's done mark needs its review (§tools.spec-agreed/check): End review on, the chat's spec mode
// on, and a draft not official yet that holds both an agreed list and its first wording.
import { statSync } from "node:fs";
import { checkRequiredDrafts } from "../pi-config/extensions/spec/core/agreed.mjs";
import { endReviewOn } from "../pi-config/extensions/mode/end-review.ts";
import { stateViewOf } from "./harness/pi/state";
import { chatModeOf } from "./mode-state";

const KEPT = 64;
const read = new Map<string, { stamp: string; on: boolean }>();

/** Whether the chat at `path` has spec mode on; `why` when its conversation can't be read. Kept while the file stands. */
export async function specModeOn(path: string): Promise<boolean | { why: string }> {
  try {
    const s = statSync(path), stamp = `${s.ino} ${s.size} ${s.mtimeMs}`, had = read.get(path);
    if (had?.stamp === stamp) return had.on;
    const { readBranch } = await import("./harness/pi/reader");
    const on = chatModeOf(stateViewOf(await readBranch(path))).minorModes.includes("spec");
    read.delete(path);
    read.set(path, { stamp, on });
    if (read.size > KEPT) read.delete(read.keys().next().value!);
    return on;
  } catch { return { why: "Sova can't read whether this chat has Spec on" }; }
}

/** The drafts in `root` that need their review before the chat at `chatPath` may mark the branch done. */
export async function draftsToReview(chatPath: string, root: string): Promise<string[] | { why: string }> {
  const drafts = endReviewOn() ? checkRequiredDrafts(root) : [];
  if (!drafts.length) return [];
  const on = await specModeOn(chatPath);
  return typeof on === "object" ? on : on ? drafts : [];
}

/** `chat`: its session id. `why` when it can't be told: the mark is then refused, never guessed. */
export async function reviewNeeded(chat: string, root: string, draft: string): Promise<boolean | { why: string }> {
  if (!endReviewOn() || !checkRequiredDrafts(root).includes(draft)) return false;
  const { indexedSessionPaths } = await import("./sessions-index"), path = indexedSessionPaths().get(chat);
  return path ? specModeOn(path) : { why: "Sova can't find this chat's conversation, so it can't tell whether it has Spec on" };
}

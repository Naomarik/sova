// Whether a piece of work's done mark needs its review (§tools.spec-agreed/check): End review on, the chat's spec mode
// on, and a draft not official yet that holds both an agreed list and its first wording.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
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

/** The drafts folder of `root`, or one draft's in it, that is there and can't be opened: only one that isn't there is none. */
function unopened(root: string): string | undefined {
  const opens = (rel: string) => {
    try { return readdirSync(join(root, rel), { withFileTypes: true }); } catch (e) { return ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "") ? [] : undefined; }
  };
  const drafts = ".sova/spec/drafts", all = opens(drafts);
  if (!all) return drafts;
  const shut = all.find((e) => e.isDirectory() && !e.name.startsWith(".") && !opens(`${drafts}/${e.name}`));
  return shut && `${drafts}/${shut.name}`;
}

/** The drafts in `root` that need their review before the chat at `chatPath` may mark the branch done. */
export async function draftsToReview(chatPath: string, root: string): Promise<string[] | { why: string }> {
  if (!endReviewOn()) return [];
  const drafts = checkRequiredDrafts(root), shut = unopened(root);
  if (!drafts.length && !shut) return [];
  const on = await specModeOn(chatPath);
  return typeof on === "object" ? on : !on ? [] : shut ? { why: `Sova can't open ${shut}, so it can't tell whether its work was reviewed` } : drafts;
}

/** `chat`: its session id. `why` when it can't be told: the mark is then refused, never guessed. */
export async function reviewNeeded(chat: string, root: string, draft: string): Promise<boolean | { why: string }> {
  if (!endReviewOn() || !checkRequiredDrafts(root).includes(draft)) return false;
  const { indexedSessionPaths } = await import("./sessions-index"), path = indexedSessionPaths().get(chat);
  return path ? specModeOn(path) : { why: "Sova can't find this chat's conversation, so it can't tell whether it has Spec on" };
}

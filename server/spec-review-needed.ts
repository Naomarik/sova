// Whether a piece of work's done mark needs its review (§tools.spec-agreed/check): End review on, the chat's spec mode
// on, and a draft not official yet that holds both an agreed list and its first wording, or held them by its work's record.
import { lstatSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AGREED_FILE, checkRequiredDrafts, FIRST_WORDING_DIR } from "../pi-config/extensions/spec/core/agreed.mjs";
import { endReviewOn } from "../pi-config/extensions/mode/end-review.ts";
import { canonical } from "../pi-config/extensions/worktrees/state.ts";
import type { KeptDraft } from "../shared/spec-ledger";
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

/** The drafts of `root` whose work needs its review where both settings are on. A file the work's record saw and that is
 * gone since counts as there; `why` where that record can't be read, or a draft can't be told from its folder. */
export async function requiredDrafts(root: string): Promise<string[] | { why: string }> {
  const at = join(root, ".sova/spec/drafts"), there = (path: string) => { try { return !!lstatSync(path, { throwIfNoEntry: false }); } catch { return true; } };
  let names: string[] = [];
  try { names = readdirSync(at); } catch { /* none, or said by `unopened` */ }
  for (const name of names.filter((n) => there(join(at, n, "spec")) && !there(join(at, n, "draft.json")))) {
    // Without it nobody can say which work this is: the records of this folder and name speak for what it held.
    const { keptDraft, worksOf } = await import("./spec-work/index"), here = canonical(root);
    const seen = await Promise.all((await worksOf("", [here])).filter((w) => w.draft === name && w.root === here).map((w) => keptDraft(w.work, here)));
    const held = (on: string, was: (k: KeptDraft) => boolean) => there(join(at, name, on)) || seen.some((k) => !!k && ("read" in k || was(k)));
    if (held(AGREED_FILE, (k) => !!k.list) && held(FIRST_WORDING_DIR, (k) => k.was.firstWording)) return { why: `The draft ${name} has lost its draft.json, so Sova can't tell whether its work was reviewed: put it back` };
  }
  const lacks = names.filter((n) => there(join(at, n, "draft.json")) && !(there(join(at, n, AGREED_FILE)) && there(join(at, n, FIRST_WORDING_DIR))));
  if (!lacks.length) return checkRequiredDrafts(root);
  // Only one that would need it: what landed or is documentation alone isn't asked about.
  const would = checkRequiredDrafts(root, Object.fromEntries(lacks.map((n) => [n, { list: true, firstWording: true }])));
  const { draftIdentity, keptDraft } = await import("./spec-work/index"), had: Record<string, { list: boolean; firstWording: boolean }> = {};
  for (const name of lacks.filter((n) => would.includes(n))) {
    const who = draftIdentity(root, name), kept = who && "work" in who && who.work ? await keptDraft(who.work, canonical(root)) : null;
    if (!kept) continue;
    if ("read" in kept) return { why: `Sova can't read the record of the draft ${name}'s work (${kept.why}), so it can't tell whether it was reviewed` };
    had[name] = { list: !!kept.list, firstWording: kept.was.firstWording };
  }
  return checkRequiredDrafts(root, had);
}

/** The drafts in `root` that need their review before the chat at `chatPath` may mark the branch done. */
export async function draftsToReview(chatPath: string, root: string): Promise<string[] | { why: string }> {
  if (!endReviewOn()) return [];
  const drafts = await requiredDrafts(root), shut = unopened(root);
  if (!("why" in drafts) && !drafts.length && !shut) return [];
  const on = await specModeOn(chatPath);
  return typeof on === "object" ? on : !on ? [] : shut ? { why: `Sova can't open ${shut}, so it can't tell whether its work was reviewed` } : drafts;
}

/** `chat`: its session id. `why` when it can't be told: the mark is then refused, never guessed. */
export async function reviewNeeded(chat: string, root: string, draft: string): Promise<boolean | { why: string }> {
  if (!endReviewOn()) return false;
  const drafts = await requiredDrafts(root);
  if (!("why" in drafts) && !drafts.includes(draft)) return false;
  const { indexedSessionPaths } = await import("./sessions-index"), path = indexedSessionPaths().get(chat);
  return path ? specModeOn(path) : { why: "Sova can't find this chat's conversation, so it can't tell whether it has Spec on" };
}

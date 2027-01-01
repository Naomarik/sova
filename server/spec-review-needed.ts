// Whether a piece of work's done mark needs its review (§tools.spec-agreed/check): End review on, the chat's spec mode on,
// and a draft that hasn't landed and holds both an agreed list and its first wording. What can't be told is refused by name.
import { lstatSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR } from "../pi-config/extensions/spec/core/agreed.mjs";
import { endReviewOn } from "../pi-config/extensions/mode/end-review.ts";
import { canonical } from "../pi-config/extensions/worktrees/state.ts";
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

const DRAFTS = ".sova/spec/drafts", DRAFT = /^[a-z0-9][a-z0-9_-]*$/;
/** What a draft's folder holds, each of its kind. */
const PARTS = { [AGREED_FILE]: "file", "draft.json": "file", [FIRST_WORDING_DIR]: "folder", [REPORTS_DIR]: "folder", base: "folder", spec: "folder" } as const;
type Part = keyof typeof PARTS;
/** A piece of work as a done mark names it: a draft by its folder's name and its work together, so that a copy is another one. */
export interface Covered { draft: string; work: string }

/** Whether the work of one draft needs its review where both settings are on. Its list or its first wording counts as there
 * when its work's record saw it. `why`: nobody can say, so the mark waits until it is put right. */
export async function draftNeed(root: string, draft: string, main?: ReturnType<typeof import("./spec-work/index").mainOf>): Promise<boolean | { why: string }> {
  const at = `${DRAFTS}/${draft}`, kinds = new Map<string, string>();
  try {
    if (!lstatSync(join(root, at), { throwIfNoEntry: false })) return false;
    for (const e of readdirSync(join(root, at), { withFileTypes: true })) kinds.set(e.name, e.isDirectory() ? "folder" : e.isFile() ? "file" : "neither");
  } catch (e) { return { why: (e as NodeJS.ErrnoException).code === "ENOTDIR" ? `${at} isn't a folder` : `Sova can't open ${at}, so it can't tell whether its work was reviewed` }; }
  const has = (part: Part) => kinds.has(part), odd = (Object.keys(PARTS) as Part[]).find((p) => has(p) && kinds.get(p) !== PARTS[p]);
  if (odd) return { why: `${at}/${odd} isn't a ${PARTS[odd]}` };
  if (!has("draft.json")) return has("spec") ? { why: `The draft ${draft} has lost its draft.json, so Sova can't tell whether its work was reviewed: put it back` } : false;
  const { draftIdentity, hasLanded, keptDraft } = await import("./spec-work/index"), who = draftIdentity(root, draft);
  if (!who || "why" in who) return { why: `The draft ${draft} can't be told from others: ${who?.why ?? "its draft.json is gone"}` };
  const list = has(AGREED_FILE);
  const open = async () => !(await hasLanded(root, draft, who.work, main));
  let first = has(FIRST_WORDING_DIR), lost = !list && (first || has(REPORTS_DIR));
  if (who.work && !lost && !(list && first)) {
    const kept = await keptDraft(who.work, canonical(root));
    if (kept && "read" in kept) return await open() && { why: `Sova can't read the record of the draft ${draft}'s work (${kept.why}), so it can't tell whether it was reviewed` };
    lost = !list && !!kept?.list;
    first ||= !!kept?.was.firstWording;
  }
  if (!lost && !(list && first)) return false;
  return await open() && (!lost || { why: `The draft ${draft}: its agreed list is gone: put ${AGREED_FILE} back` });
}

/** The drafts of `root` whose work needs its review where both settings are on, but for those `named` already. */
async function needing(root: string, named: readonly Covered[]): Promise<{ drafts: string[]; whys: string[] }> {
  const drafts: string[] = [], whys: string[] = [];
  let names: string[] = [];
  try { names = readdirSync(join(root, DRAFTS)).filter((n) => DRAFT.test(n)).sort(); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") whys.push(`Sova can't open ${DRAFTS}, so it can't tell whether its work was reviewed`);
  }
  const { draftIdentity, mainOf } = await import("./spec-work/index"), main = mainOf(root);
  for (const draft of names) {
    const mine = named.filter((c) => c.draft === draft), who = mine.length ? draftIdentity(root, draft) : null;
    if (who && !("why" in who) && mine.some((c) => c.work === who.work)) continue;
    const need = await draftNeed(root, draft, main);
    if (typeof need === "object") whys.push(need.why); else if (need) drafts.push(draft);
  }
  return { drafts, whys };
}

/** `off`: End review or Spec is, so no mark asks for a review. Else the drafts in `root` that need theirs, or `why` nobody can say. */
export type ReviewAsked = { off: true } | { off?: undefined; drafts: string[] } | { off?: undefined; why: string };
/** What the done mark of the chat at `chatPath` has to wait for. With no path, Spec is taken as on. `named`: what a mark covers. */
export async function draftsToReview(chatPath: string | undefined, root: string, named: readonly Covered[] = []): Promise<ReviewAsked> {
  if (!endReviewOn()) return { off: true };
  const on = chatPath === undefined || await specModeOn(chatPath);
  if (typeof on === "object") return on;
  if (!on) return { off: true };
  const { drafts, whys } = await needing(root, named);
  return whys.length ? { why: whys.join(". ") } : { drafts };
}

/** `chat`: its session id. `why` when it can't be told: the mark is then refused, never guessed. */
export async function reviewNeeded(chat: string, root: string, draft: string): Promise<boolean | { why: string }> {
  if (!endReviewOn()) return false;
  const need = await draftNeed(root, draft);
  if (!need) return false;
  const { indexedSessionPaths } = await import("./sessions-index"), path = indexedSessionPaths().get(chat);
  return path ? specModeOn(path) : { why: "Sova can't find this chat's conversation, so it can't tell whether it has Spec on" };
}

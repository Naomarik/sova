// The records nobody can come back to: work that never landed, whose draft is in none of its folders and none of whose
// chats exist. Each of these is seen to be so, or the record stays.
import { lstatSync, readdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { storeFile } from "../archive-compress/store";
import { homesPointerProblem, homesRoot } from "../chat-homes/root";
import { extraSessionRoots, LIVE_DIR, SESSIONS_DIR } from "../paths";
import { execGit } from "../worktrees";
import { lexists, realOr } from "../worktree-remove";
import { draftFolder, draftIdentity } from "./held";
import { isUnread, type LedgerEntry } from "./store";
import { store } from "./works";

/** Whether a path isn't there. Any other trouble looking is no answer, and throws. */
function missing(path: string): boolean {
  try { return !lstatSync(path, { throwIfNoEntry: false }); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOTDIR") return true; throw e; }
}

/** The chat a conversation's file is of, packed or not: its name ends with the chat's id. */
const CONVERSATION = /(?:^|_)([^_]+)\.jsonl(?:\.gz)?$/;
/** Every chat on this computer, archived and compressed ones included, by what its files are called. Throws where any place
 * a chat can be in can't be looked at: a list with a gap says of no chat that it is gone. */
async function everyChat(): Promise<ReadonlySet<string>> {
  const out = new Set<string>(), conversations = async (dir: string) => {
    for (const f of await readdir(dir)) { const id = CONVERSATION.exec(f)?.[1]; if (id) out.add(id); }
  };
  const problem = homesPointerProblem();
  if (problem) throw Error(problem);
  for (const d of await readdir(SESSIONS_DIR, { withFileTypes: true })) {
    const at = join(SESSIONS_DIR, d.name);
    if (d.isDirectory() && at !== LIVE_DIR) await conversations(at);
  }
  await conversations(SESSIONS_DIR);
  // A project gets its folder for chats with its first one: with the project there and that folder not, it has had none.
  for (const dir of extraSessionRoots()) if (!missing(dir) || missing(dirname(dir))) await conversations(dir);
  // A chat's home has the chat's own name, and so has the file it is packed into.
  for (const name of await readdir(homesRoot())) out.add(name.replace(/\.tar\.gz$/, ""));
  // Packed somewhere else since, as after the folder was moved.
  if (!missing(storeFile())) for (const id of Object.keys((JSON.parse(await readFile(storeFile(), "utf8")) as { chats: object }).chats)) out.add(id);
  if (!out.size) throw Error("no chat can be listed");
  return out;
}

/** Whether this work's draft is seen to be gone from a checkout: the folder drafts are in there has it no more, or Sova removed
 * that worktree, its project is there, and git doesn't have the worktree again. Anything else, a disk that is away with it, says nothing. */
async function goneFrom(e: LedgerEntry, root: string): Promise<boolean> {
  try {
    return readdirSync(dirname(draftFolder(root, e.header.draft)), { withFileTypes: true }).every((d) => {
      // It may have another name by now. One with no draft.json, or whose own can't be read, may be this one.
      const who = d.isDirectory() ? draftIdentity(root, d.name) : {};
      return !!who && !("why" in who) && who.work !== e.work;
    });
  } catch { /* not there, or not to be looked into */ }
  const was = e.removed.get(root);
  if (!was || lexists(root)) return false;
  const git = await execGit(["worktree", "list", "--porcelain"], { cwd: was.main }), trees = git.stdout.split("\n").flatMap((l) => (l.startsWith("worktree ") ? [realOr(l.slice(9))] : []));
  return git.code === 0 && trees[0] === realOr(was.main) && !trees.includes(realOr(was.folder));
}

/** Answers what went. */
export async function forget(): Promise<string[]> {
  const there = await everyChat().catch(() => undefined);
  if (!there) return [];
  const out: string[] = [];
  for (const e of [...(await store.index()).values()]) try {
    const is = store.read(e.work);
    if (e.landed || !is || isUnread(is) || is.newer) continue;
    if (!e.header.draft || !e.roots.size || [...e.sessions].some((s) => there.has(s))) continue;
    const gone = async () => { for (const root of e.roots) if (!(await goneFrom(e, root))) return false; return true; };
    // Seen twice: a draft can be back, and the record written to, before its turn comes.
    if (await gone() && await store.remove(e.work, async () => store.read(e.work) === is && await gone())) out.push(e.work);
  } catch { /* it couldn't be looked at: it stays */ }
  return out;
}

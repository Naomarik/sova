// The records nobody can come back to: work that never landed, whose draft is in none of its folders and none of whose
// chats exist. Each of these is seen to be so, or the record stays.
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { draftFolder, draftIdentity } from "./held";
import { store } from "./works";

/** Whether a path isn't there. Any other trouble looking is no answer, and throws. */
function missing(path: string): boolean {
  try { return !lstatSync(path, { throwIfNoEntry: false }); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOTDIR") return true; throw e; }
}

async function onDisk(session: string): Promise<boolean> {
  const { listSessionFiles, sessionPathOfId } = await import("../sessions-index");
  if (await sessionPathOfId(session)) return true;
  // A listing that finds no chat at all says nothing about one.
  if (!(await listSessionFiles()).length) throw Error("no chat can be listed");
  return false;
}

/** `exists`: whether a chat's conversation is on this computer; it throws where that can't be told. Answers what went. */
export async function forget(exists: (session: string) => Promise<boolean> = onDisk): Promise<string[]> {
  const out: string[] = [];
  for (const e of [...(await store.index()).values()]) try {
    if (e.landed || e.unread) continue;
    const draftThere = [...e.roots].some((root) => {
      if (missing(join(draftFolder(root, e.header.draft), "draft.json"))) return false;
      const who = draftIdentity(root, e.header.draft);
      // One that can't be read may be this one.
      return !who || "why" in who || who.work === e.work;
    });
    if (draftThere) continue;
    let chat = false;
    for (const s of e.sessions) if (await exists(s)) { chat = true; break; }
    if (chat) continue;
    await store.remove(e.work);
    out.push(e.work);
  } catch { /* it couldn't be looked at: it stays */ }
  return out;
}

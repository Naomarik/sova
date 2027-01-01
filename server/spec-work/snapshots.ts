// When what a draft holds is saved though nothing else is recorded: at the end of a chat's turn, and before its worktree goes.
import { join } from "node:path";
import { isWithin } from "../../pi-config/extensions/worktrees/state.ts";
import { listedDrafts, parseAgreed, readAgreed } from "../../pi-config/extensions/spec/core/agreed.mjs";
import type { LedgerCaller } from "../../shared/spec-ledger";
import { ownDraft } from "../spec-kept";
import { execGit } from "../worktrees";
import { Desk, withList } from "./desk";
import { draftFolder, draftIdentity, rootAt } from "./held";
import { store } from "./works";

/** A draft the chat's own record says it changed, and when. */
export interface Touched { root: string; draft?: string; at: number }

const isTracked = async (root: string, draft: string) => (await execGit(["ls-files", "--error-unmatch", join(draftFolder(root, draft), "draft.json")], { cwd: root })).code === 0;

/** The drafts of this chat, each as it holds now. Never another chat's: its user's words don't go into this one's record. */
export async function saveSnapshot(chat: LedgerCaller, _why: "turn-end" | "removal", touched: readonly Touched[] = []): Promise<void> {
  const index = await store.index(), mine = chat.roots.map(rootAt);
  // One this chat made official itself is listed no more, and its landing may not be on record yet.
  const justOfficial = (root: string) => withList(root).filter(({ work }) => index.get(work)?.chats.get(chat.chat) === "chat" && !index.get(work)!.landed).map(({ draft }) => ({ name: draft, agreed: readAgreed(draftFolder(root, draft)) }));
  // A spec can stand below the chat's folder: where its own record says it worked, never by a search.
  const roots = new Set([...mine, ...touched.map((t) => t.root).filter((r) => chat.roots.some((m) => isWithin(r, m)))]);
  for (const root of roots) for (const { name, agreed } of [...listedDrafts(root), ...justOfficial(root)]) {
    const who = draftIdentity(root, name);
    if (!who || "why" in who) continue;
    const wrote = who.work !== undefined && index.get(who.work)?.chats.get(chat.chat) === "chat", made = Date.parse(who.made ?? "");
    const chats = agreed.state === "ok" ? parseAgreed(agreed.text).sections.map((s) => s.chat) : [];
    if (!wrote && !ownDraft({ tracked: mine.indexOf(root) > 0, chats, session: chat.chat, made: Number.isFinite(made) ? made : undefined, touches: touched.filter((t) => t.root === root && t.draft === name).map((t) => t.at), copy: false })) continue;
    // An older draft Git has would show as an uncommitted change if it got its identity for this alone.
    if (who.work === undefined && await isTracked(root, name)) continue;
    await Desk.at(chat, { root, draft: name }, async () => {}).catch(() => { /* a record that can't take it is said where it is read */ });
  }
}

/** Every work under a folder that is about to go. Answers what couldn't be saved, and why: that never keeps a folder. */
export async function beforeRemoval(folder: string): Promise<string[]> {
  const failed: string[] = [];
  for (const e of (await store.index()).values()) for (const root of e.roots) {
    if (!isWithin(root, folder)) continue;
    const who = draftIdentity(root, e.header.draft);
    if (who && !("why" in who) && who.work === e.work) await Desk.at({ kind: "chat", session: "", chat: "", name: "Sova", roots: [root] }, { root, draft: e.header.draft, work: e.work }, async () => {}).catch((err: unknown) => { failed.push(`${e.header.draft}: ${err instanceof Error ? err.message : String(err)}`); });
  }
  return failed;
}

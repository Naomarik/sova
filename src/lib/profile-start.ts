import { singletonRunningText, titleCase, type ProfileSource } from "../../shared/profiles";
import type { SessionSummary } from "../../shared/protocol";
import { startProfileSession } from "./api";
import { startBeside } from "./scratch";
import { toast } from "./ui-state";

/**
 * Run Again (§chat.profiles/after-first-message): a new session in the chat's folder with the profile picked (from a
 * scratch session, a new scratch session),
 * opened on its empty screen, where the picker (and a linked playbook's card) show it. Nothing is
 * sent.
 */

/** What opens a session made here (App's adopt: route, list refresh, composer focus). */
let adopt: ((s: SessionSummary) => void) | null = null;
export function setProfileStartAdopt(fn: (s: SessionSummary) => void): void {
  adopt = fn;
}

export async function runProfile(p: { source: ProfileSource; id: string; label: string }, from: Partial<Pick<SessionSummary, "cwd" | "scratch">> | undefined): Promise<void> {
  // From a scratch session: a new scratch session in a folder of its own, never an ordinary chat in its folder.
  const where = startBeside(from);
  if (!where) {
    toast(`No folder to start ${p.label} in. Open a session in the folder you want, then try again.`);
    return;
  }
  try {
    const s = await startProfileSession(where, { source: p.source, id: p.id });
    adopt?.(s);
  } catch (err) {
    const body = (err as { body?: { running?: { id: string; title: string } } }).body;
    const running = body?.running;
    if (running)
      toast(singletonRunningText(p.label), {
        action: { label: `Open the Running ${titleCase(p.label)}`, run: () => void (location.hash = `#/sid/${encodeURIComponent(running.id)}`) },
      });
    else toast(`Couldn't start ${p.label}. ${err instanceof Error ? err.message : String(err)}`);
  }
}

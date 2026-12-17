import { createSignal } from "solid-js";
import type { HandedOverLogin, TakenBack } from "../../shared/protocol";
import { shortDate } from "./format";

// Logins this computer moved to a linked Sova (§app.claude-logins/move-to-linked), as Settings → Accounts lists them:
// a row's words, and the take-backs under way. Those live here, not in the section: one may take 3 minutes, and
// closing Settings meanwhile neither ends it nor offers the button again.

/** A moved login's row: its name, its facts, where it stands, and whether Take Back can do anything. */
export function movedLoginRow(l: HandedOverLogin, now = Date.now()): { name: string; facts: string; sova: string; state: string; offer: boolean } {
  const sova = l.peerLabel?.trim() || l.peer;
  const name = l.label ?? l.email ?? l.id;
  const facts = [l.label && l.email, l.plan, `moved ${shortDate(l.at, now)}`].filter(Boolean).join(" · ");
  const state = l.releasePending
    ? l.unlinked
      ? `Already back on this computer. The copy on ${sova} stays unused, but this computer is no longer linked to it. Link this same computer to it again to finish removing that copy.`
      : `Already back on this computer. ${sova} hasn't confirmed deleting its copy yet. Take Back asks it again.`
    : l.unlinked
      ? `On ${sova}. This computer is no longer linked to it. Link this same computer to it again, then take the login back.`
      : `On ${sova}`;
  return { name, facts, sova, state, offer: !l.unlinked };
}

/** One move of one login: a later move of the same login starts clean. */
const keyOf = (l: Pick<HandedOverLogin, "id" | "at">): string => `${l.id}:${l.at}`;
type Take = { working: true } | { error: string };
const [takes, setTakes] = createSignal<Readonly<Record<string, Take>>>({});
const [ended, setEnded] = createSignal(0);

/** How many take-backs have ended, either way: the lists are read again on each. */
export const takeBacksEnded = ended;
export const takingBack = (l: HandedOverLogin): boolean => "working" in (takes()[keyOf(l)] ?? {});
/** Why the last press on this row didn't work, until the next one. */
export const takeBackError = (l: HandedOverLogin): string | undefined => {
  const t = takes()[keyOf(l)];
  return t && "error" in t ? t.error : undefined;
};

/** Take `l` back through `send`; a press while one is under way does nothing. Resolves to whether it worked. */
export async function takeBackLogin(l: HandedOverLogin, send: (id: string) => Promise<TakenBack>): Promise<boolean> {
  if (takingBack(l)) return false;
  const key = keyOf(l);
  setTakes((t) => ({ ...t, [key]: { working: true } }));
  let error: string | undefined;
  try {
    const done = await send(l.id);
    // Asked again for the release alone, and it is owed still: the row would read as before, as if nothing was pressed.
    if (done.releasePending && l.releasePending) error = `${movedLoginRow(l).sova} didn't confirm it. Try again later.`;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  setTakes(({ [key]: _done, ...rest }) => (error === undefined ? rest : { ...rest, [key]: { error } }));
  setEnded((n) => n + 1);
  return error === undefined;
}

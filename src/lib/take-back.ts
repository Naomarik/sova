import type { HandedOverLogin, TakenBack } from "../../shared/protocol";
export { movedLoginRow, takingBack, takeBackError, takeBacksEnded } from "./take-back-state";
import { keyOf, movedLoginRow, setEnded, setTakes, takingBack } from "./take-back-state";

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

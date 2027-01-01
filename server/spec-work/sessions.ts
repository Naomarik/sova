// What the server knows of the chats and workers a record names. Filled once by what runs them.
export interface Sessions {
  /** Its turn is running. */
  working(session: string): boolean;
  /** A worker that is over: it takes no more turns. */
  ended(session: string): boolean;
  /** A chat whose file is missing, or that is archived. */
  gone(session: string): boolean | Promise<boolean>;
  /** A worker of a chat, by its ag_NN or a name only one of them has. */
  workerOf(chat: string, who: string): { session: string; worker: string; name: string } | { refused: string };
}
/** Until it is filled nobody works, nobody is gone and nobody is known: nothing is taken from anyone on a guess. */
let known: Sessions = { working: () => true, ended: () => false, gone: () => false, workerOf: () => ({ refused: "Sova doesn't know this chat's workers yet." }) };
export function setSessions(s: Sessions): void { known = s; }
export const sessions = (): Sessions => known;

import type { Unsent } from "./hand-back";

/** A thread row as the hello keep-rule reads it (a LiveEntry: lib/live). */
export interface HelloRow {
  kind: string;
  id?: string;
  text?: string;
  state?: string;
  started?: boolean;
}

/**
 * The Sending… rows a chat's `hello` keeps (its hello resets the live rows). One stays when it is a user row the
 * chat hasn't started or delivered and either
 * - it was written on this connection before its hello (held while the chat started, given to the chat after the
 *   hello, so its acknowledgement can come first: kept acknowledged or not), or
 * - it is still unacknowledged on this connection: the server sends it again after the chat's link dropped
 *   (§chat.transcript/instant-open), and the row reads Sending… until the chat answers.
 * One the hello already lists, by its words, is that row now and doesn't stay (each listed message accounts for one
 * row, so two sends of the same words are two rows). Oldest first, as on screen.
 */
export function keptAtHello<R extends HelloRow>(rows: readonly R[], o: { listed: readonly string[]; beforeHello: ReadonlySet<string>; unacked: ReadonlyMap<string, unknown> }): R[] {
  const listed = [...o.listed];
  return rows.filter((e) => {
    if (e.kind !== "user" || e.started || e.state === "delivered" || !e.id) return false;
    if (!o.beforeHello.has(e.id) && !o.unacked.has(e.id)) return false;
    const i = listed.indexOf(e.text ?? "");
    if (i === -1) return true;
    listed.splice(i, 1);
    return false;
  });
}

/**
 * The sends a pane made that the server has not acknowledged yet: prompts, steers and commands, by
 * client id. A chat that reloads or stops tells the pane to reconnect (`error` code reloaded), and
 * the pane reconnects at once under a new client id, so a refusal of a send the closing chat never
 * took can't reach it any more. What was never acknowledged goes back to the draft then, once (a
 * command makes no user row, and an acknowledged direct prompt still reads "sending", so the rows
 * can't tell). A command the chat took is acknowledged before it runs, so it never comes back.
 * Each comes back with its client id, so a card click goes to its card, never the draft (lib/hand-back).
 */
export class UnackedSends {
  private readonly texts = new Map<string, string>();
  /** The connection each send went out on (lib/chat-wait `conn`). */
  private readonly conns = new Map<string, number>();

  sent(clientId: string, text: string, conn = 0): void {
    this.texts.set(clientId, text);
    this.conns.set(clientId, conn);
  }

  /** Acknowledged, refused or gone from the queue: no longer this pane's to hand back. */
  settled(clientId: string | undefined): void {
    if (!clientId) return;
    this.texts.delete(clientId);
    this.conns.delete(clientId);
  }

  /** A refusal naming it: the send, once (`handedBack` remembers it), else null. */
  take(clientId: string | undefined, handedBack: Set<string>): Unsent | null {
    const text = clientId ? this.texts.get(clientId) : undefined;
    if (!clientId || text === undefined) return null;
    this.texts.delete(clientId);
    this.conns.delete(clientId);
    if (handedBack.has(clientId)) return null;
    handedBack.add(clientId);
    return { id: clientId, text };
  }

  /** The chat is gone from under the pane: every send never acknowledged, oldest first, each once; then none. */
  takeAll(handedBack: Set<string>): Unsent[] {
    const out: Unsent[] = [];
    for (const [id, text] of this.texts) {
      if (handedBack.has(id)) continue;
      handedBack.add(id);
      out.push({ id, text });
    }
    this.texts.clear();
    this.conns.clear();
    return out;
  }

  /** The sends made on connection `conn` still unanswered, by client id, oldest first; kept here. */
  of(conn: number): Map<string, string> {
    const out = new Map<string, string>();
    for (const [id, text] of this.texts) if (this.conns.get(id) === conn) out.set(id, text);
    return out;
  }

  /** Connection `conn` ended before its chat's hello: the sends made on it alone, oldest first, each
      once. Sends made on an earlier connection stay: that chat may have taken them. */
  takeFrom(conn: number, handedBack: Set<string>): Unsent[] {
    const out: Unsent[] = [];
    for (const [id, text] of [...this.texts]) {
      if (this.conns.get(id) !== conn) continue;
      this.texts.delete(id);
      this.conns.delete(id);
      if (handedBack.has(id)) continue;
      handedBack.add(id);
      out.push({ id, text });
    }
    return out;
  }
}

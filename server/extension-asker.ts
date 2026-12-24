// Who is asking an extension's program (§app.extensions/asker): the one `x-sova-asker` header Sova puts on every
// request and socket it passes on, after dropping whatever the caller sent under that name. Worked out from what the
// request shows of itself, never from what it says it is; what can't be placed is `script`, never `you`. It tells the
// user from ordinary agents and from mistakes, not from a program under the user's account that poses as their browser.
import type { IncomingMessage } from "node:http";
import type { Context } from "hono";
import { extensionCaller, fromTourRecorder, passHolder, TOKEN_HEADER } from "./auth";
import { CALLER_HEADER, callerKeys } from "./caller-keys";
import { cardExtension, isCardRun, pageExtension } from "./extension-sender";
import { RELAYED_HEADER } from "./mesh/proxy";
import { OVERSEER_SENDER_HEADER, overseerSender } from "./overseer-sender";
import { type NotPage, notPage, notPageSocket } from "./page-only";
import { isHelperChat } from "./session-senders";

export type ExtensionAsker = "you" | `chat:${string}` | `helper:${string}` | `ext:${string}` | "sova" | "script";

type Header = (name: string) => string | undefined;

const chatOrHelper = (id: string): ExtensionAsker => (isHelperChat(id) ? `helper:${id}` : `chat:${id}`);
const chatAsker = (key: string | undefined): ExtensionAsker => {
  const caller = callerKeys.callerOf(key);
  return caller.startsWith("chat:") ? chatOrHelper(caller.slice("chat:".length)) : "script";
};

/** `who`: what page-only.ts says of the request (null: the user's page); `target`: the extension being asked. */
function askerFrom(header: Header, who: NotPage | null, target: string): ExtensionAsker {
  switch (who) {
    case "overseer": {
      const id = overseerSender(header(OVERSEER_SENDER_HEADER));
      return id ? `chat:${id}` : "sova";
    }
    case "extension": {
      const bearer = /^Bearer\s+(.+)$/i.exec(header("authorization") ?? "")?.[1];
      const id = extensionCaller(header(TOKEN_HEADER)) ?? extensionCaller(bearer);
      return id ? `ext:${id}` : "script";
    }
    case "chat":
      return chatAsker(header(CALLER_HEADER));
    case "local":
      return "script";
    case "script": {
      // A card's button or view, run in-process: its extension's act, never the user's own.
      const id = isCardRun(header) ? cardExtension(header) : null;
      return id ? `ext:${id}` : "script";
    }
    case null: {
      // A relay's or a tour recorder's mark is only ever a reason not to be the user at this page.
      if (header(RELAYED_HEADER) !== undefined || fromTourRecorder(header)) return "script";
      const page = pageExtension(header);
      if (page === null || page.id === target) return "you";
      return page.installed ? `ext:${page.id}` : "script";
    }
  }
}

export function askerOf(c: Context, target: string): ExtensionAsker {
  // A mode tool's pass names its chat, whatever else the tool sends (§app.extensions/tool-address).
  const holder = passHolder(c.req.header(TOKEN_HEADER), new URL(c.req.url).pathname);
  return holder ? chatOrHelper(holder.chat) : askerFrom((n) => c.req.header(n), notPage(c), target);
}

/** The same, for a socket the main listener's gate let in. */
export function askerOfSocket(req: IncomingMessage, target: string): ExtensionAsker {
  const header: Header = (n) => {
    const v = req.headers[n.toLowerCase()];
    return Array.isArray(v) ? v[0] : v;
  };
  return askerFrom(header, notPageSocket(header), target);
}

import type { Context } from "hono";
import { CALLER_HEADER, extensionCaller, isExtensionKey, presentsPageCookie, serverAuthEnabled, TOKEN_HEADER } from "./auth";
import { isSenderSecret, OVERSEER_SENDER_HEADER } from "./overseer-sender";
import { SANDBOX_LOWER_REFUSAL } from "./sandbox-state";
import { RELAYED_HEADER } from "./mesh/proxy";

/** The refusals of an act only the operator's own page on this machine may take, one per kind of caller. */
export interface PageOnlyWords {
  overseer: string;
  local: string;
  chat: string;
  script: string;
  extension: string;
}

export type NotPage = keyof PageOnlyWords;

/** What a request says of itself, from Hono or a raw socket upgrade alike. */
interface Shown {
  header: (name: string) => string | undefined;
  /** It came over a socket of the main listener (no socket: an in-process dispatch). */
  socket: boolean;
  /** It came over the peer listener. */
  peer: boolean;
}

/**
 * Who this is, or null when it is the operator's own page on this machine. The page has to show itself: the
 * install's cookie, on the main listener (with SOVA_AUTH=off, a test rig's cookieless socket). So a call with no
 * mark at all is no page: an in-process dispatch (a transcript card's or an offer's button, a schedule) has no
 * socket and no cookie, and any new caller is refused until it is shown to be the page. A program holding the
 * token can still send it as that cookie: this is a heuristic (§app.access/your-click).
 */
function notPageOf(r: Shown): NotPage | null {
  if (isSenderSecret(r.header(OVERSEER_SENDER_HEADER))) return "overseer";
  // Only the peer listener says so: the relay's header is one any caller of the main listener can send.
  if (r.peer) return "local";
  const token = r.header(TOKEN_HEADER);
  const bearer = /^Bearer\s+(.+)$/i.exec(r.header("authorization") ?? "")?.[1];
  // Asked before a chat's mark: anyone can send that header, and a key beside it is still the key (§app.extensions/not-you).
  if (extensionCaller(token) !== null || (bearer !== undefined && isExtensionKey(bearer.trim()))) return "extension";
  if (r.header(CALLER_HEADER) !== undefined) return "chat";
  if (token !== undefined) return "script";
  return (serverAuthEnabled() ? presentsPageCookie(r.header("cookie")) : r.socket) ? null : "script";
}

/** The same, for a Hono request. */
export function notPage(c: Context): NotPage | null {
  const env = c.env as { incoming?: unknown; meshPeer?: unknown } | undefined;
  return notPageOf({ header: (n) => c.req.header(n), socket: !!env?.incoming, peer: !!env?.meshPeer });
}

/** A person is watching: the operator's page here, or theirs on another computer, relayed through that computer's
    /peer/<id>/ proxy (it marks what it relays). A direct call between computers (the Overseer starting a chat on another)
    is a program. A held first send waits for a person (§chat.context-approval/held-send); a program is never held, and a
    forged relay mark only gets a call held. */
export function personWatching(c: Context): boolean {
  const who = notPage(c);
  return who === null || (who === "local" && !!c.req.header(RELAYED_HEADER));
}

/** The same, for a socket the main listener's gate let in (server/ws.ts). The peer listener's are never the page. */
export function notPageSocket(header: (name: string) => string | undefined): NotPage | null {
  return notPageOf({ header, socket: true, peer: false });
}

/**
 * Why this request isn't the operator's own page on this machine, or null when it is: the Overseer's sender mark,
 * a peer's, a chat's key, the token in a header (a script, a chat's terminal, a tool), an extension's key, or
 * nothing that shows the page (§chat.mode-menu/project-mode-hooks).
 */
export function pageOnlyRefusal(c: Context, words: PageOnlyWords): string | null {
  const who = notPage(c);
  return who === null ? null : words[who];
}

// ---- the approvals only your own click passes (§app.access/your-click, §design.copy-deck/your-click) ------------

const DOORS = {
  runButtons: "Only the user approves a project's run buttons. Ask them to press Approve Run Buttons on the project page's Offers list. Nothing was approved.",
  profile: "Only the user approves a profile's powers. Ask them to press Approve in Settings → Profiles or on the profile picker. Nothing was approved.",
  schedule: "Only the user approves a schedule. Ask them to press Approve in the Playbooks dialog or the Overseer's Approvals & Schedules. Nothing was approved.",
  power: "Turning on a Project Overseer power needs the user's own click. Ask them to turn it on in the project page's Settings tab. Nothing was changed.",
  sandbox: SANDBOX_LOWER_REFUSAL,
  rewind: "Only the user lowers a chat's sandbox. Ask them to rewind this chat in the page. Nothing was changed.",
  restart: "Only the user restarts Sova. Ask them to press Restart Sova in Settings → General. Nothing was restarted.",
  update: "Only the user updates Sova. Ask them to do it in Settings → General. Nothing was changed.",
  cardClick: "Only the user answers a card. Ask them to click it in that chat. Nothing was sent.",
  cardAnswer: "Only the user's own click answers a card as the user. Ask them to click it in that chat. Nothing was answered.",
  cardAnswerSent: "Only the user's own click answers a card as the user. Ask them to click it in that chat. The card is still open.",
  playbookStart: "Only the user starts a playbook run. Ask them to press Start on its card in Sova's page. Nothing was started.",
  playbookDefaults: "Only the user saves a playbook's defaults. Ask them to press Save as My Defaults on its card in Sova's page. Nothing was saved.",
  editAllow: "Only the user allows an edit an extension refused. Ask them to press Allow Once on it in that chat. Nothing was allowed.",
  extensionEdits: "Only the user changes whether an extension can refuse edits. Ask them to do it in Settings → Extensions. Nothing was changed.",
  extensions: "Only the user changes extensions. Ask them to do it in Settings → Extensions. Nothing was changed.",
  agentCpu: "Only the user changes how much CPU agents may use. Ask them to do it in Settings → General. Nothing was changed.",
  chatsFolder: "Only the user moves the chats folder. Ask them to do it in Settings → General. Nothing was moved.",
  accountToken: "Only the user saves or removes the Cloudflare token. Ask them to do it in Settings → Public links. Nothing was changed.",
  setupChat: "Only the user starts a setup chat. Ask them to press Set Up With a Chat in Settings → Public links. Nothing was started.",
  cloudflared: "Only the user downloads programs. Ask them to press Download in Settings → Public links. Nothing was downloaded.",
  turnOn: "Only the user turns on public links. Ask them to press Turn On in Settings → Public links. Nothing was turned on.",
  publicLinks: "Only the user changes where links open. Ask them to pick it in Settings → Public links. Nothing was changed.",
  trustNetwork: "Only the user trusts a network. Ask them to press Trust on the Access page. Nothing was trusted.",
  meshProposal: "Only the user links a computer or gives it more access. Ask them to answer the dialog Sova shows in its page. Nothing changed.",
  linkTrust: "Only the user lets an extension link computers without asking. Ask them to turn it on in Settings → Extensions. Nothing changed.",
  devMode: "Only the user turns development mode on or off. Ask them to do it in Settings → Extensions. Nothing was changed.",
  shareLink: "Only the user shares a session by public link. Ask them to do it from the Sharing section in that chat's Session detail. Nothing was shared.",
  previewLink: "Only the user makes or extends a preview link. Ask them to do it on the project page's Previews card. Nothing was changed.",
  openLink: "Only the user's own click on a link in Sova's page opens it in their browser. Nothing was opened.",
  reachLink: "Only the user's own click on a link in Sova's page opens a copy on another network. Nothing was changed.",
} as const;
export type YourClickDoor = keyof typeof DOORS | { projectTool: string } | { cardsOf: string } | { drawingOf: string };

const THROUGH_A_PEER = "Only the user approves this, on the page of the computer it belongs to. Open Sova on that computer. Nothing changed.";

const SCHEDULE_THROUGH_A_PEER = "This computer couldn't confirm your click with the one the schedule is on. Try Approve again, or approve it on that computer's page. Nothing was approved.";

const SHARE_THROUGH_A_PEER = "This computer couldn't confirm your click with the one the chat is on. Try again, or share it on that computer's page. Nothing was shared.";

const CARD_THROUGH_A_PEER = "This computer couldn't confirm your click with the one the chat is on. Try again, or answer it on that computer's page. Nothing was answered.";
/** A gathered pick's: the message that carried it is already in the chat. */
const SENT_CARD_THROUGH_A_PEER = "This computer couldn't confirm your click with the one the chat is on. Your message was sent, but the card is still open: answer it again, or on that computer's page.";

/** The doors a click on another computer's page can pass (a proven click, server/mesh/click-proof.ts), with their own words for a failed proof. */
const PEER_PROVEN: Partial<Record<keyof typeof DOORS, string>> = { schedule: SCHEDULE_THROUGH_A_PEER, shareLink: SHARE_THROUGH_A_PEER, cardAnswer: CARD_THROUGH_A_PEER, cardAnswerSent: SENT_CARD_THROUGH_A_PEER };

const doorWords = (door: YourClickDoor): string =>
  typeof door === "object" && "drawingOf" in door
    ? `Only the user lets a drawing run an extension's actions. Ask them to press Allow under ${door.drawingOf}'s drawing in the session list. Nothing was allowed.`
    : typeof door === "object" && "cardsOf" in door
    ? `Only the user trusts a project's or an extension's cards. Ask them to press Trust ${door.cardsOf}'s Cards on the card. Nothing was trusted.`
    : typeof door === "object" ? `Approving a project mode's tools needs the user's own click. Ask them to turn ${door.projectTool} on in that chat's mode menu. Nothing was turned on.` : DOORS[door];

/** A refusal's words and body, for whoever isn't the page. */
export function yourClickBody(door: YourClickDoor, who: NotPage): { error: string; yourClick: true; peer?: true } {
  // A door a click on another computer's page can pass never says that page can't.
  const peerWords = typeof door === "string" ? PEER_PROVEN[door] : undefined;
  return who === "local" ? { error: peerWords ?? THROUGH_A_PEER, yourClick: true, peer: true } : { error: doorWords(door), yourClick: true };
}

/** The 403 of a door, or null when this is the page. `overseerKeeps`: what the Overseer can do stays its own.
    `tokenScriptPasses`: a program that shows only the install's token (the operator's own terminal, a headless
    gateway's setup over ssh) passes too; a chat's key, the Overseer, an extension and a peer are still refused. */
export function yourClickRefusal(c: Context, door: YourClickDoor, opts: { overseerKeeps?: boolean; tokenScriptPasses?: boolean } = {}): Response | null {
  const who = notPage(c);
  if (who === null || (who === "overseer" && opts.overseerKeeps)) return null;
  if (who === "script" && opts.tokenScriptPasses && c.req.header(TOKEN_HEADER) !== undefined) return null;
  return c.json(yourClickBody(door, who), 403);
}

/**
 * The extension door's one addition: a request from a page under `/ext/`, or from
 * a frame. An extension's page runs on Sova's address with the page's own cookie, so this is an accident guard:
 * a hostile page can leave the `Referer` off, as the screen says.
 */
export function extensionPageRefusal(c: Context): Response | null {
  return pageFrameRefusal(c, "An extension's page can't change extensions. Open Settings → Extensions in Sova itself. Nothing was changed.");
}

/** The same guard with a door's own words (an extension's mesh proposal, §mesh.lan/proposals). */
export function pageFrameRefusal(c: Context, error: string): Response | null {
  const referer = c.req.header("referer");
  let path = "";
  try {
    path = referer ? new URL(referer).pathname : "";
  } catch {
    path = "";
  }
  const dest = c.req.header("sec-fetch-dest");
  if (path.startsWith("/ext/") || dest === "iframe" || dest === "frame" || dest === "embed" || dest === "object") {
    return c.json({ error, yourClick: true }, 403);
  }
  return null;
}

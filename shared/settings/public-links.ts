/**
 * Settings → Public links: where the links this computer gives open, saved with the form.
 * - Sova's public-links.json: the route (Cloudflare Free or Account, a tunnel you run, Tailscale Funnel, your own web
 *   server, through another computer, or off), this host as a gateway, the Cloudflare Account's address and the ingress
 *   port. Every reader reads the effective setting: no file is Free (implicit), a file that can't be read is off (no
 *   tunnel starts) with sharing still on, and an address pinned in the environment wins.
 * - The Account's connector token, a file of its own (a secret), saved and removed at once.
 * - Visitor logging (visitor-logging.json): its two switches, read whole (one unusable value and both are off).
 */
import { SHARE_PORT_DEFAULT } from "../public-links";
import { INGRESS_PORT_RULE } from "../public-links-limits";
import { action, screen, setting } from "./decl-runtime";
import type { Follower } from "./declare";

/** Where a link minted here points, read from the effective setting at each mint. */
const LINKS: Follower = { context: "public-links", when: "at-once", note: "where a link minted here points", by: ["server/share/share-state.ts"] };
/** The share listener: bound on 127.0.0.1:<sharePort> while this host is the gateway (or a tunnel asks for it), rebound on a save; the addresses its Host gate admits. */
const LISTENER: Follower = { context: "public-links", when: "at-once", note: "the share listener binds while this host is the gateway, at its port, and admits the address in force", by: ["server/share/listener.ts"] };
/** A routed host's ingress: bound while routed through a gateway among its peers, followed on a save and on a write by hand. */
const INGRESS: Follower = { context: "public-links", when: "at-once", note: "a routed host's ingress binds while routed through a gateway among its peers", by: ["server/share/ingress.ts"] };
/** The share tunnel: Account's starts on the save, leaving Free and Account stops it. */
const TUNNEL: Follower = { context: "public-links", when: "at-once", note: "the share tunnel starts on Account and stops when the route leaves Free and Account", by: ["server/share/tunnel/wiring.ts"] };
/** Try Again (and Turn On's start, Copy Link's note) acts only under Free or Account, read at each press. */
const TRY_AGAIN: Follower = { context: "public-links", when: "at-once", note: "Try Again starts the share tunnel only under Free (after Turn On) or Account", by: ["server/share/tunnel/routes.ts"] };
/** The Account tunnel runs for the Account's address (the tunnel manager's Account dep). */
const ACCOUNT_TUNNEL: Follower = { context: "public-links", when: "at-once", note: "the Account tunnel runs for the Account's address", by: ["server/share/tunnel/account-token.ts"] };
/** Off picked turns sharing off: only the route says it. */
const SHARING_OFF: Follower = { context: "public-links", when: "at-once", note: "Share buttons and agents' sharing are refused while sharing is off", by: ["server/share/sharing-off.ts"] };
/** This host as a gateway (route and gateway), or routed through one (route). */
const MESH: Follower = { context: "mesh", when: "at-once", note: "a routed host pushes its links to its gateway; a gateway takes them from the hosts it accepts", by: ["server/share/registry.ts", "server/share/gateway-client.ts"] };
const PREVIEWS: Follower = { context: "project-sessions", when: "at-once", note: "a project's preview links and their addresses", by: ["server/project-previews.ts", "server/share/preview-address.ts", "server/share/preview-link.ts"] };
/** A setup chat's brief names this host's gateway and Account address; the route it never reads. */
const SETUP: Follower = { context: "new-chats", when: "next-new-chat", note: "a setup chat is told what is set now", by: ["server/share/setup-chat.ts"] };

export const PUBLIC_LINKS = screen("public-links", {
  "public-links.route": setting<unknown>({
    id: "public-links.route",
    kind: "composite",
    label: "Where links open",
    words: ["Cloudflare", "Free", "Account", "You run it", "Tailscale", "Funnel", "Through another computer", "Your own web server", "Off", "address"],
    // No file: Cloudflare Free, until the first Turn On. A file that can't be read: off, no tunnel, sharing still on.
    default: "quick",
    failsClosed: "off",
    ownerParse: true,
    resolves: { overridden: "SOVA_SHARE_PUBLIC_URL pins the address; SOVA_QUICK_TUNNEL=off keeps Free off" },
    store: "public-links",
    key: "route",
    save: "staged",
    followers: [LINKS, LISTENER, INGRESS, TUNNEL, TRY_AGAIN, SHARING_OFF, MESH, PREVIEWS, { context: "public-links", when: "at-once", note: "a tour link through a gateway too old for tour links is refused", by: ["server/tour-routes.ts"] }],
  }),
  "public-links.gateway": setting<Record<string, unknown> | null>({
    id: "public-links.gateway",
    kind: "composite",
    label: "Gateway on this host",
    words: ["Public address", "Preview address", "Front", "Caddy", "Your web server", "Local port", "Accept links from", "All hosts", "These hosts"],
    default: null,
    ownerParse: true,
    // Only on the route that runs this host as the gateway; a hidden row draws no because words.
    visibleWhen: { setting: "public-links.route", equals: "self", because: "Choose Your own web server to set the gateway on this host." },
    resolves: { overridden: "SOVA_SHARE_PUBLIC_URL, SOVA_SHARE_PREVIEW_URL, SOVA_SHARE_HOST and SOVA_SHARE_PORT pin their fields" },
    store: "public-links",
    key: "gateway",
    save: "staged",
    followers: [
      LINKS,
      LISTENER,
      MESH,
      PREVIEWS,
      SETUP,
      { context: "mesh", when: "at-once", note: "the gateway's router serves visitors the links of the hosts it accepts", by: ["server/share/router.ts"] },
      { context: "mesh", when: "at-once", note: "the gateway's routes take hosts' links only while this host is a gateway", by: ["server/share/gateway-routes.ts"] },
    ],
  }),
  "public-links.account": setting<Record<string, unknown> | null>({
    id: "public-links.account",
    kind: "composite",
    label: "Cloudflare Account",
    words: ["Public address", "Preview address", "tunnel", "your own address"],
    default: null,
    ownerParse: true,
    // Only on the Account route; a hidden row draws no because words.
    visibleWhen: { setting: "public-links.route", equals: "account", because: "Choose Cloudflare Account to set its address and token." },
    store: "public-links",
    key: "account",
    save: "staged",
    followers: [LINKS, LISTENER, ACCOUNT_TUNNEL, PREVIEWS, SETUP],
  }),
  "public-links.ingress-port": setting<number>({
    id: "public-links.ingress-port",
    kind: "number",
    label: "Ingress port",
    words: ["Through another computer", "port", "tailnet"],
    // The form's own rule (PublicLinksSettings.tsx), the one the PUT refuses in.
    rule: INGRESS_PORT_RULE,
    default: SHARE_PORT_DEFAULT,
    ownerParse: true,
    // Only on Through another computer ({ via: { nodeId } } is the "via" variant); a hidden row draws no because words.
    visibleWhen: { setting: "public-links.route", equals: "via", variant: true, because: "Choose Through another computer to set the ingress port." },
    store: "public-links",
    key: "ingressPort",
    save: "staged",
    followers: [
      { context: "public-links", when: "at-once", note: "the port this routed host takes its gateway's visitors on", by: ["server/share/ingress.ts"] },
      { context: "mesh", when: "at-once", note: "the port a routed host tells its gateway it takes visitors on", by: ["server/share/registry-push.ts"] },
      { context: "project-sessions", when: "at-once", note: "a preview never takes the ingress port", by: ["server/project-previews.ts"] },
    ],
  }),
  "public-links.account-token": setting<string>({
    id: "public-links.account-token",
    kind: "text",
    label: "Connector token",
    words: ["Cloudflare", "token", "Token saved", "Remove Token"],
    secret: true,
    default: "",
    store: "share-account-token",
    key: "",
    // Only on the Account route, as today's screen hides the token box otherwise; a hidden row draws no because words.
    visibleWhen: { setting: "public-links.route", equals: "account", because: "Choose Cloudflare Account to use a connector token." },
    // Pasted, it is staged with the panel's other fields and written by Save Changes (src/lib/public-links.ts, the
    // draft's save); Remove Token is its own button, acting at once (public-links.remove-token).
    save: "staged",
    followers: [{ context: "public-links", when: "at-once", note: "the Cloudflare Account tunnel runs with it", by: ["server/share/tunnel/account-token.ts"] }],
  }),
  "public-links.log-visitors": setting<boolean>({
    id: "public-links.log-visitors",
    kind: "switch",
    label: "Log visitors",
    words: ["IP address", "browser", "language", "pages"],
    default: false,
    ownerParse: true,
    store: "visitor-logging",
    key: "logVisitors",
    save: "staged",
    followers: [{ context: "public-links", when: "at-once", note: "each visit to a link is recorded on this host", by: ["server/visitor-identity.ts", "server/share/tour-routes.ts"] }],
  }),
  "public-links.forward-ip": setting<boolean>({
    id: "public-links.forward-ip",
    kind: "switch",
    label: "Send the visitor's address to preview apps",
    words: ["X-Forwarded-For", "preview"],
    default: false,
    ownerParse: true,
    store: "visitor-logging",
    key: "forwardIp",
    save: "staged",
    followers: [{ context: "project-sessions", when: "at-once", note: "the preview proxy forwards a visitor's address to the app", by: ["server/share/preview-proxy.ts"] }],
  }),
  "public-links.turn-on": action({
    id: "public-links.turn-on",
    label: "Turn On",
    words: ["Turn on public links?", "consent", "Cloudflare Free"],
    // No confirm step: the banner above Turn On states the question (src/lib/opens-at.ts TURN_ON_QUESTION) and the
    // press acts once (item 1).
    effects: [{ context: "public-links", when: "at-once", note: "a Free tunnel may start: links open anywhere", by: ["server/public-links-routes.ts", "server/share/tunnel/manager.ts"] }],
  }),
  "public-links.download": action({
    id: "public-links.download",
    label: "Download",
    words: ["cloudflared", "Copy Command"],
    effects: [{ context: "public-links", when: "at-once", note: "cloudflared is downloaded, checked and put in place", by: ["server/share/tunnel/download.ts"] }],
  }),
  "public-links.remove-token": action({
    id: "public-links.remove-token",
    label: "Remove Token",
    words: ["token"],
    store: "share-account-token",
    effects: [{ context: "public-links", when: "at-once", note: "the Account tunnel has no token to run with", by: ["server/share/tunnel/account-token.ts"] }],
  }),
  "public-links.setup-chat": action({
    id: "public-links.setup-chat",
    label: "Set Up With a Chat",
    words: ["Starting Chat"],
    effects: [{ context: "new-chats", when: "at-once", note: "a new chat seeded with the route's setup steps; it saves no setting", by: ["server/share/setup-chat.ts"] }],
  }),
  "public-links.verify": action({
    id: "public-links.verify",
    label: "Verify Address",
    words: ["Verifying", "Verified", "Cancel", "candidate"],
    store: "public-links",
    effects: [{ context: "public-links", when: "at-once", note: "a new address waiting is checked and, if it reaches here, put in use; Verified is recorded", by: ["server/public-links-routes.ts", "server/share/candidate.ts"] }],
  }),
  "public-links.resync": action({
    id: "public-links.resync",
    label: "Resync",
    words: ["gateway", "older version", "build"],
    effects: [{ context: "mesh", when: "at-once", note: "a gateway behind this host's build is brought to it (its own confirm sheet)", by: ["server/mesh/build-id.ts"] }],
  }),
});

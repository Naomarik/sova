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
import { action, screen, setting, type Follower } from "./declare";

/** A link's address and what carries it, read from the effective setting at each use: the share listener, the tunnels, the ingress. */
const ADDRESS: Follower = {
  context: "public-links",
  when: "at-once",
  note: "a link's address and what carries it: the share listener, the Cloudflare tunnel, the ingress",
  by: ["server/share/listener.ts", "server/share/share-state.ts", "server/share/ingress.ts", "server/share/tunnel/wiring.ts", "server/share/tunnel/manager.ts", "server/share/tunnel/routes.ts", "server/share/tunnel/account-token.ts"],
};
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
    followers: [ADDRESS, SHARING_OFF, MESH, PREVIEWS],
  }),
  "public-links.gateway": setting<Record<string, unknown> | null>({
    id: "public-links.gateway",
    kind: "composite",
    label: "Gateway on this host",
    words: ["Public address", "Preview address", "Front", "Caddy", "Your web server", "Local port", "Accept links from", "All hosts", "These hosts"],
    default: null,
    ownerParse: true,
    resolves: { overridden: "SOVA_SHARE_PUBLIC_URL, SOVA_SHARE_PREVIEW_URL, SOVA_SHARE_HOST and SOVA_SHARE_PORT pin their fields" },
    store: "public-links",
    key: "gateway",
    save: "staged",
    followers: [ADDRESS, MESH, PREVIEWS, SETUP],
  }),
  "public-links.account": setting<Record<string, unknown> | null>({
    id: "public-links.account",
    kind: "composite",
    label: "Cloudflare Account",
    words: ["Public address", "Preview address", "tunnel", "your own address"],
    default: null,
    ownerParse: true,
    store: "public-links",
    key: "account",
    save: "staged",
    followers: [ADDRESS, PREVIEWS, SETUP],
  }),
  "public-links.ingress-port": setting<number>({
    id: "public-links.ingress-port",
    kind: "number",
    label: "Ingress port",
    words: ["Through another computer", "port", "tailnet"],
    rule: { kind: "whole", label: "Ingress port", min: 1, max: 65535 },
    default: SHARE_PORT_DEFAULT,
    ownerParse: true,
    store: "public-links",
    key: "ingressPort",
    save: "staged",
    followers: [{ context: "public-links", when: "at-once", note: "the port this routed host takes its gateway's visitors on", by: ["server/share/ingress.ts"] }],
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
    save: "immediate",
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
    confirm: "Turn on public links?",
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

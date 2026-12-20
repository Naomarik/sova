import type { PublicLinksInfo, ShareGatewaySetting, TunnelStatus } from "../../shared/public-links";
import type { ActionBinding, FormBinding } from "../../shared/settings-kit";
import { PUBLIC_LINKS } from "../../shared/settings/public-links";
import { notePublicLinksInfo } from "../lib/public-links";
import { pageTransport } from "../lib/settings-kit/solid";
import { GATEWAY_PREVIEW, GATEWAY_URL } from "../lib/public-links-parts";
import { screenOver, type ScreenOverrides } from "./PublicLinksSettings";

/**
 * Settings → Public links' named states for rule R1's render check (src/lib/settings-kit-r1-public-links.test.ts):
 * the parts the kit's own states don't reach, each drawn from what the server answers in that state (the address and
 * its state, the tunnel and its prompts, a gateway's steps and hosts, a candidate, a routed host's gateway), the
 * draft's route as the form holds it, and a button's failure.
 */
const T0 = Date.UTC(2026, 11, 1);
const tunnel = (s: Partial<TunnelStatus>): TunnelStatus => ({ key: { kind: "share" }, mode: "quick", state: "stopped", origin: null, epoch: null, ...s });
const cloudflared = { found: true, source: "path" as const, version: "2026.1.0", canDownload: false, install: "" };
const GATEWAY: ShareGatewaySetting = { publicUrl: "https://share.example.com", front: "caddy", sharePort: 4802, acceptFrom: ["nLaptop", "nGone"] };

function info(p: Partial<PublicLinksInfo>): PublicLinksInfo {
  return {
    file: { version: 1, route: "quick" },
    share: { state: "off", source: "quick", publicUrl: null },
    pinnedByEnv: [],
    consentAt: T0,
    account: { hasToken: false },
    tunnel: { share: tunnel({}), previews: [], cloudflared },
    ...p,
  };
}

/** A button's binding that has failed in these words. */
const failedAction = (id: keyof typeof PUBLIC_LINKS, message: string): ActionBinding => ({
  decl: PUBLIC_LINKS[id] as ActionBinding["decl"],
  press: async () => ({ status: "skipped", why: "busy" }),
  running: () => false,
  error: () => ({ message, partial: false }),
  disabled: () => null,
  asking: () => null,
  typed: () => "",
  input: () => {},
});
/** A button the host menu offers (Resync): pressable. */
const readyAction = (id: keyof typeof PUBLIC_LINKS): ActionBinding => ({ ...failedAction(id, ""), error: () => null });

type Edit = (links: FormBinding<any>) => void;
/** A state: the server's answer, the draft's edits, the screen's own overrides. */
function state(shows: readonly string[], answer: Partial<PublicLinksInfo>, edit?: Edit, o?: ScreenOverrides) {
  return {
    shows,
    enter({ forms }: { forms: readonly FormBinding<any>[] }) {
      notePublicLinksInfo(info(answer));
      const links = forms.find((f) => f.label === "Public links")!;
      edit?.(links);
      return { views: screenOver(forms, pageTransport, o).views };
    },
  };
}
const routeTo =
  (r: unknown, extra?: (links: FormBinding<any>) => void): Edit =>
  (links) => {
    links.field("public-links.route").pick(r as never);
    extra?.(links);
  };
const gatewayTo = (g: Partial<ShareGatewaySetting>): Edit => routeTo("self", (l) => l.field("public-links.gateway").pick({ ...GATEWAY, ...g } as never));
/** This host as the gateway, with one of its addresses typed. */
const typed =
  (part: typeof GATEWAY_URL, raw: string): Edit =>
  (links) => {
    gatewayTo({})(links);
    links.part("public-links.gateway" as never, part as never).input(raw);
  };
const SELF_FILE = { version: 1 as const, route: "self" as const, gateway: GATEWAY };
const VIA = { via: { nodeId: "nVps" } };
const VIA_ANSWER: Partial<PublicLinksInfo> = {
  file: { version: 1, route: VIA },
  gateways: [{ nodeId: "nVps", peer: "vps", publicUrl: "https://vps.example.com" }],
  share: { state: "configured", source: "gateway", via: "vps", publicUrl: "https://vps.example.com", warningCode: "unreachable", warning: "vps isn't answering on the tailnet." },
  gatewayProtocol: { theirs: null, ours: 2 },
};

export const PUBLIC_LINKS_STATES = {
  "free, not turned on": state(
    [
      "public-links.route",
      "public-links.route#address",
      "public-links.route#not-turned-on",
      "public-links.route#free",
      "public-links.route#account",
      "public-links.route#funnel",
      "public-links.route#through-another",
      "public-links.route#own-web-server",
      "public-links.route#off",
      "public-links.route#tunnel",
      "public-links.route#tunnel-state",
      "public-links.route#tunnel-prompts",
      "public-links.turn-on#confirm",
      "public-links.turn-on",
    ],
    { consentAt: null, share: { state: "off", source: "quick", publicUrl: null, warningCode: "quick-turn-on" }, implicit: true },
  ),
  "setting up Cloudflare Account": state(["public-links.route#setup-account", "public-links.route#setup-not-save", "public-links.route#until-saved", "public-links.setup-chat"], {}, undefined, { setup: "account" }),
  "setting up Tailscale Funnel": state(["public-links.route#setup-funnel", "public-links.setup-chat"], {}, undefined, { setup: "funnel" }),
  "setting up your own web server": state(["public-links.route#setup-web-server", "public-links.setup-chat"], {}, undefined, { setup: "web-server" }),
  "setting up through another computer": state(["public-links.route#setup-through-another"], {}, undefined, { setup: "through" }),
  "free, starting": state(["public-links.route#starting"], {
    share: { state: "off", source: "quick", publicUrl: null, warningCode: "quick-starting" },
    tunnel: { share: tunnel({ state: "starting" }), previews: [], cloudflared },
  }),
  "free, no cloudflared": state(["public-links.route#needs-cloudflared", "public-links.download#missing", "public-links.download#by-hand"], {
    share: { state: "off", source: "quick", publicUrl: null, warningCode: "quick-setup" },
    tunnel: { share: tunnel({ state: "needs-cloudflared" }), previews: [], cloudflared: { ...cloudflared, found: false, reason: "No cloudflared on this computer's PATH", install: "brew install cloudflared" } },
  }),
  "free, can download": state(["public-links.download", "public-links.download#copy-command"], {
    share: { state: "off", source: "quick", publicUrl: null, warningCode: "quick-setup" },
    tunnel: { share: tunnel({ state: "needs-cloudflared" }), previews: [], cloudflared: { ...cloudflared, found: false, canDownload: true, install: "brew install cloudflared" } },
  }),
  "free, tunnel down": state(["public-links.route#tunnel-down"], {
    share: { state: "off", source: "quick", publicUrl: null, warningCode: "tunnel-down" },
    tunnel: { share: tunnel({ state: "failed", reason: "cloudflared exited" }), previews: [], cloudflared },
  }),
  "free, up": state(["public-links.route#verified", "public-links.route#address-source"], {
    share: { state: "verified", source: "quick", publicUrl: "https://calm-river.trycloudflare.com" },
    tunnel: { share: tunnel({ state: "up", origin: "https://calm-river.trycloudflare.com", epoch: T0 }), previews: [], cloudflared },
  }),
  "share port closed": state(["public-links.route#not-listening", "public-links.route#port-closed"], {
    share: { state: "configured", source: "bound", publicUrl: "http://100.64.0.7:4802", listener: { host: "0.0.0.0", port: 4802, reason: "Port 4802 is in use." } },
  }),
  "setup can't be read": {
    ...state(["public-links.route#unreadable", "public-links.route#unreadable-save"], { broken: true, file: { version: 1, route: "off" } }),
    reads: { "Public links": { needsWrite: "Your public links setup can't be read." } },
  },
  off: state(["public-links.route#off"], { file: { version: 1, route: "off" }, share: { state: "off", source: "bound", publicUrl: null } }, routeTo("off")),
  "this host as the gateway, unreachable": state(
    [
      "public-links.route#unreachable",
      "public-links.route#through-gateway",
      "public-links.gateway",
      "public-links.gateway#front#front-web-server",
      "public-links.gateway#front#front-caddy",
      "public-links.gateway#accept#accept-all",
      "public-links.gateway#accept#accept-these",
      "public-links.gateway#accept-host",
      "public-links.gateway#setup-steps",
      "public-links.gateway#needs-root",
      "public-links.gateway#copy-step",
      "public-links.gateway#hosts-sending",
      "public-links.gateway#host-links",
      "public-links.gateway#host-state",
      "public-links.verify",
      "public-links.verify#unreachable",
      "public-links.verify#preview-not-reaching",
    ],
    {
      file: SELF_FILE,
      share: { state: "unreachable", source: "setting", publicUrl: "https://share.example.com" },
      gateways: [{ nodeId: "nVps", peer: "vps", publicUrl: "https://vps.example.com" }],
      front: { front: "caddy", steps: [{ label: "Add the site to Caddy", text: "share.example.com {\n  reverse_proxy 127.0.0.1:4802\n}", root: true }] },
      routed: [
        { nodeId: "nLaptop", peer: "laptop", links: 2, up: true, lastPushAt: T0, accepted: true },
        { nodeId: "nGone", peer: null, links: 1, up: false, lastPushAt: null, accepted: false },
        { nodeId: "nVps", peer: "vps", links: 0, up: false, lastPushAt: T0, accepted: true },
      ],
    },
    gatewayTo({}),
    { verify: { ok: false, status: 502, url: "https://share.example.com", preview: { ok: false, status: 404 } } },
  ),
  "this host as the gateway, verified": state(
    ["public-links.route#verified", "public-links.verify#verified", "public-links.verify#preview-reaching"],
    {
      file: { ...SELF_FILE, verifiedAt: T0 },
      share: { state: "verified", source: "setting", publicUrl: "https://share.example.com" },
      front: { front: "caddy", steps: [] },
    },
    gatewayTo({}),
    { verify: { ok: true, url: "https://share.example.com", preview: { ok: true } } },
  ),
  "this host as the gateway, edited, pinned": state(
    ["public-links.route#not-verified", "public-links.gateway#setup-after-save", "public-links.gateway#hosts-sending-empty", "public-links.gateway#public-url#pinned"],
    {
      file: SELF_FILE,
      share: { state: "configured", source: "env", publicUrl: "https://pinned.example.com" },
      pinnedByEnv: ["SOVA_SHARE_PUBLIC_URL"],
      routed: [],
    },
    gatewayTo({ front: "vhost" }),
  ),
  "this host as the gateway, its address edited": state(["public-links.verify#save-address-first"], { file: SELF_FILE, share: { state: "configured", source: "setting", publicUrl: "https://share.example.com" } }, gatewayTo({ publicUrl: "https://new.example.com" })),
  "a Cloudflare tunnel you run": state(
    ["public-links.route#you-run-it"],
    { file: { ...SELF_FILE, gateway: { ...GATEWAY, front: "cloudflared" } }, share: { state: "configured", source: "setting", publicUrl: "https://share.example.com" } },
    gatewayTo({ front: "cloudflared" }),
  ),
  "the gateway's public address left empty": state(["public-links.gateway#public-url#problems", "public-links.verify#save-gateway-first"], {}, typed(GATEWAY_URL, "")),
  "the gateway's public address over http": state(["public-links.gateway#public-url#problems"], {}, typed(GATEWAY_URL, "http://share.example.com")),
  "the gateway's public address with a path": state(["public-links.gateway#public-url#problems"], {}, typed(GATEWAY_URL, "https://share.example.com/links")),
  "the gateway's public address not an address": state(["public-links.gateway#public-url#problems"], {}, typed(GATEWAY_URL, "https://share example.com")),
  "the gateway's preview address not a wildcard": state(["public-links.gateway#preview-url#problems"], {}, typed(GATEWAY_PREVIEW, "https://preview.example.com")),
  "a new Cloudflare Account": state(
    ["public-links.account", "public-links.account-token", "public-links.account-token#needed", "public-links.verify#save-account-first"],
    {},
    routeTo("account", (l) => l.field("public-links.account").pick({ publicUrl: "https://share.example.com" } as never)),
  ),
  "a saved Cloudflare Account, its token failing to go": {
    ...state(
      ["public-links.account-token", "public-links.remove-token", "public-links.remove-token#failed"],
      { file: { version: 1, route: "account", account: { publicUrl: "https://share.example.com" } }, account: { hasToken: true }, share: { state: "configured", source: "account", publicUrl: "https://share.example.com" } },
      routeTo("account", (l) => l.field("public-links.account").pick({ publicUrl: "https://share.example.com" } as never)),
      { actions: { "public-links.remove-token": failedAction("public-links.remove-token", "The token file is read-only. The token is unchanged.") } },
    ),
    reads: { "Public links": { stored: ["public-links.account-token"] } },
  },
  "an address waiting for its Verify": state(["public-links.verify#waiting", "public-links.verify#failed", "public-links.verify#cancel"], {
    candidate: { route: "account", publicUrl: "https://share.example.com", savedAt: T0, failure: { reason: "It answered 502", at: T0 } },
  }),
  "through another computer, its gateway unreachable and older": state(
    ["public-links.route#gateway-must-be-on", "public-links.route#gateway-unreachable", "public-links.route#gateway-older", "public-links.route#older-gateway", "public-links.resync"],
    VIA_ANSWER,
    routeTo(VIA),
    { actions: { "public-links.resync": readyAction("public-links.resync") } },
  ),
  "through another computer, its gateway asleep": state(
    ["public-links.route#gateway-sleeping"],
    { ...VIA_ANSWER, share: { ...VIA_ANSWER.share!, warningCode: "sleeps", warning: "vps sleeps; links open once it wakes." }, gatewayProtocol: { theirs: 2, ours: 2 } },
    routeTo(VIA),
  ),
  "through a saved gateway that no longer offers": state(
    ["public-links.route#through-gateway"],
    { file: { version: 1, route: { via: { nodeId: "nOld" } } }, gateways: [], share: { state: "configured", source: "gateway", via: "old-mini", publicUrl: null } },
    routeTo({ via: { nodeId: "nOld" } }),
  ),
  "two gateways offered": state(["public-links.route#through-gateway"], {
    gateways: [
      { nodeId: "nVps", peer: "vps", publicUrl: "https://vps.example.com" },
      { nodeId: "nHome", peer: "home", publicUrl: "https://home.example.com" },
    ],
  }),
  "through another computer, no gateway picked": state(["public-links.route#pick-gateway"], {}, routeTo({ via: { nodeId: "" } })),
  "a setup chat that failed": state(["public-links.setup-chat#failed"], {}, undefined, {
    actions: { "public-links.setup-chat": failedAction("public-links.setup-chat", "The chat couldn't start. Nothing was set up.") },
    setup: "account",
  }),
};

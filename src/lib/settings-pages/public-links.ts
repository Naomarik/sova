import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Public links' page (shared/settings-kit/page.ts; tab id `public-links`), as its brief places the 110
 * inventory items (settings-parallel/briefs/public-links.md), in design J's order: the address first (read-only, with
 * Verify Address), then where links open (the route chooser), the chosen route's own fields (Cloudflare Free's tunnel,
 * Cloudflare Account, this host as a gateway, through another computer), the hosts sending links here, and the visitor
 * switches. Labels, rules and defaults are the declarations' (shared/settings/public-links.ts); every hint and warning is
 * today's wording (the old PublicLinksSettings.tsx); J gives the section order and the Address and Visitor logging
 * headings. "Where links open" keeps today's heading (ruling 2, J-197 verdict b).
 *
 * Not drawn, by verdict: J-196's blanket read warning, J-198's sample commands, J-200's "Account" field, J-202's "open
 * now", J-204's keeping time, J-205's log path. The when-line prints nothing (ruling 8).
 */
export const PAGE = {
  screen: "public-links",
  intro: "People you send a link to open it at this address.",
  sections: [
    {
      id: "address",
      title: "Address",
      items: [
        { view: "address", parts: ["public-links.route#address", "public-links.route#address-source", "public-links.route#port-closed", "public-links.route#unreadable"] },
        { view: "candidate", parts: ["public-links.verify#waiting", "public-links.verify#failed", "public-links.verify#cancel"] },
        { view: "verify", parts: ["public-links.verify", "public-links.verify#verified", "public-links.verify#unreachable"] },
      ],
    },
    {
      id: "where",
      title: "Where links open",
      items: [{ editor: "route", settings: ["public-links.route"] }],
    },
    {
      id: "free",
      title: "Cloudflare Free",
      items: [{ view: "tunnel", parts: ["public-links.route#tunnel", "public-links.route#tunnel-state", "public-links.route#tunnel-prompts"] }],
    },
    {
      id: "account",
      title: "Cloudflare Account",
      items: [
        { editor: "account", settings: ["public-links.account"] },
        { row: "public-links.account-token", copy: { placeholder: "Paste the token from the Cloudflare dashboard" } },
        { view: "account-token", parts: ["public-links.account-token#needed", "public-links.remove-token", "public-links.remove-token#failed"] },
      ],
    },
    {
      id: "gateway",
      title: "Gateway on this host",
      items: [
        { editor: "gateway", settings: ["public-links.gateway"] },
        { view: "front-steps", parts: ["public-links.gateway#setup-after-save", "public-links.gateway#setup-steps"] },
      ],
    },
    {
      id: "hosts-sending",
      title: "Hosts sending links here",
      items: [{ view: "hosts-sending", parts: ["public-links.gateway#hosts-sending", "public-links.gateway#hosts-sending-empty"] }],
    },
    {
      id: "through",
      title: "Through another computer",
      items: [
        { view: "through", parts: ["public-links.route#gateway-must-be-on", "public-links.route#pick-gateway"] },
        { row: "public-links.ingress-port" },
        { view: "gateway-state", parts: ["public-links.route#gateway-unreachable", "public-links.route#gateway-sleeping", "public-links.route#gateway-older", "public-links.resync"] },
      ],
    },
    {
      id: "visitors",
      title: "Visitor logging",
      items: [
        { row: "public-links.log-visitors", copy: { hint: "Records each visitor's IP address, browser, language and pages opened on this host's links." } },
        { row: "public-links.forward-ip", copy: { hint: "Preview apps get X-Forwarded-For." } },
      ],
    },
  ],
} as const satisfies Page<"public-links">;

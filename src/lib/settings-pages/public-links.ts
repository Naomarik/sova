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
        {
          view: "address",
          parts: [
            "public-links.route#address",
            "public-links.route#address-source",
            "public-links.route#not-listening",
            "public-links.route#unreadable",
            "public-links.route#starting",
            "public-links.route#not-turned-on",
            "public-links.route#needs-cloudflared",
            "public-links.route#tunnel-down",
            "public-links.route#off",
            "public-links.route#not-verified",
            "public-links.route#verified",
            "public-links.route#unreachable",
            "public-links.route#port-closed",
            "public-links.route#unreadable-save",
          ],
        },
        { view: "candidate", parts: ["public-links.verify#waiting", "public-links.verify#failed", "public-links.verify#cancel"], actions: ["public-links.verify"] },
        {
          view: "verify",
          actions: ["public-links.verify"],
          parts: [
            "public-links.verify#save-account-first",
            "public-links.verify#save-gateway-first",
            "public-links.verify#save-address-first",
            "public-links.verify#verified",
            "public-links.verify#preview-not-reaching",
            "public-links.verify#preview-reaching",
            "public-links.verify#unreachable",
          ],
        },
      ],
    },
    {
      id: "where",
      title: "Where links open",
      items: [
        { editor: "route", settings: ["public-links.route"] },
        {
          view: "route-setup",
          parts: [
            "public-links.route#setup-not-save",
            "public-links.route#setup-account",
            "public-links.route#setup-funnel",
            "public-links.route#setup-web-server",
            "public-links.route#setup-through-another",
            "public-links.route#until-saved",
          ],
          actions: ["public-links.setup-chat"],
        },
      ],
    },
    {
      id: "free",
      title: "Cloudflare Free",
      // The tunnel shows for draft quick or account (the view hides its body until the saved route matches).
      when: { setting: "public-links.route", in: ["quick", "account"] },
      items: [
        {
          view: "tunnel",
          actions: ["public-links.turn-on", "public-links.download"],
          parts: [
            "public-links.route#tunnel",
            "public-links.route#tunnel-state",
            "public-links.route#tunnel-prompts",
            "public-links.turn-on#confirm",
            "public-links.download#missing",
            "public-links.download#by-hand",
            "public-links.download#copy-command",
          ],
        },
      ],
    },
    {
      id: "account",
      title: "Cloudflare Account",
      when: { setting: "public-links.route", equals: "account" },
      items: [
        { editor: "account", settings: ["public-links.account"] },
        { row: "public-links.account-token", copy: { placeholder: "Paste the token from the Cloudflare dashboard", stored: "Token saved." } },
        { view: "account-token", parts: ["public-links.account-token#needed", "public-links.remove-token#failed"], actions: ["public-links.remove-token"] },
      ],
    },
    {
      id: "gateway",
      title: "Gateway on this host",
      items: [
        { editor: "gateway", settings: ["public-links.gateway"] },
        { view: "front-steps", parts: ["public-links.gateway#setup-after-save", "public-links.gateway#setup-steps", "public-links.gateway#needs-root", "public-links.gateway#copy-step"] },
      ],
    },
    {
      id: "hosts-sending",
      title: "Hosts sending links here",
      when: { setting: "public-links.route", equals: "self" },
      items: [{ view: "hosts-sending", parts: ["public-links.gateway#hosts-sending", "public-links.gateway#hosts-sending-empty", "public-links.gateway#host-links", "public-links.gateway#host-state"] }],
    },
    {
      id: "through",
      title: "Through another computer",
      // Through another computer ({ via: { nodeId } } is the "via" variant), as the ingress port's declaration.
      when: { setting: "public-links.route", equals: "via", variant: true },
      items: [
        { view: "through", parts: ["public-links.route#gateway-must-be-on", "public-links.route#pick-gateway"] },
        { row: "public-links.ingress-port" },
        { view: "gateway-state", parts: ["public-links.route#gateway-unreachable", "public-links.route#gateway-sleeping", "public-links.route#gateway-older"], actions: ["public-links.resync"] },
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

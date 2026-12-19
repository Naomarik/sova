// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/share/tunnel/manager.ts": {
    why: "reads only Turn On's consent (quickTunnelAllowed: its own file and SOVA_QUICK_TUNNEL), the place of public-links.turn-on's effect; the route reaches it through the wiring's shareMode, declared",
    only: ["quickAllowed: () => quickTunnelAllowed(env),"],
  },
  "server/share/share-state.ts": { why: "reads the linked computers' list for a via gateway's name, never this host's settings", only: ["const r = readPeers();"] },
  "server/public-links-routes.ts": { why: "Settings → Public links' own GET and PUT, its visitor switches, and its Turn On, Verify and Cancel" },
  "shared/settings/public-links.ts": { why: "the declarations themselves: a setting's id is no read", only: ['"public-links.gateway"'] },
  "src/components/PublicLinksSettings.tsx": { why: "Settings → Public links' own form: shows and saves the route, the gateway and the ingress port" },
  "src/lib/public-links.ts": { why: "Settings → Public links' API and words, and what the app knows of the setting now" },
  "src/lib/public-links-draft.ts": { why: "Settings → Public links' form's draft: stages the route, the gateway and the ingress port for Save Changes" },
  "src/lib/opens-at.ts": { why: "Settings → Public links' Opens at picker: the choices the form offers and the patch it saves" },
  "server/share/candidate.ts": { why: "Settings → Public links' save (server/public-links-routes.ts) checks a new address it hands in before keeping it" },
  "server/share/router.ts": {
    why: "the ports it reads are the registry's rows, the ingress port each routed host stated in its snapshot, never this host's setting (its gateway block is gatewaySetting's, declared)",
    only: ["hit.ingressPort", "s.ingressPort"],
  },
  "server/share/registry.ts": {
    why: "the ports it reads are the hosts' snapshot rows it keeps, never this host's setting",
    only: ["snap.ingressPort", "row.host.ingressPort", "h.ingressPort"],
  },
};

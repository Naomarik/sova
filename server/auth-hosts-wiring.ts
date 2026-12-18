import type { AuthNames } from "./auth";
import { meshApi } from "./mesh";

/**
 * What the gate knows from the mesh (server/auth.ts setAuthHosts), as the server wires it: this host's MagicDNS name,
 * its front door and serve URL (names it answers to, and pages it is served from), and the peers' serve URLs. Read per
 * request. Its own module so the settings proof (server/settings-proof/) drives this very wiring, rather than a copy of it.
 */
export const meshAuthNames = (): AuthNames => {
  const config = meshApi.config();
  return { magicDns: meshApi.selfNode().dnsName, own: [config?.self.serveUrl, config?.frontDoor], peers: config?.peers.map((p) => p.serveUrl) ?? [] };
};

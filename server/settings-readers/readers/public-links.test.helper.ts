import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "public-links", names: ["readPublicLinksSetting", "readPublicLinks", "readStoredPublicLinks", "effectivePublicLinks", "quickTunnelAllowed", "publicLinksFile"] },
    // The gateway block and the route as the share code hands them on, read afresh at each call.
    { module: "share/registry", names: ["gatewaySetting"] },
    { module: "share/gateway-client", names: ["routeSetting"] },
    // Read off the file a reader handed on (a dependency's `file`, a route setting's).
    { access: /\.ingressPort\b/, key: "ingressPort" },
    { access: /\.gateway\b/, key: "gateway" },
  ];

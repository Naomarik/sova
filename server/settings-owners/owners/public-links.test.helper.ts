// The owners' readers for this screen's settings.
import { SHARE_PORT_DEFAULT, linked, visitors } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "public-links.route": { store: "public-links", pick: (s) => s.route, samples: ["off", "self", { via: { nodeId: "n1" } }, "nope"], parse: linked((f) => f.route) },
  "public-links.gateway": { store: "public-links", pick: (s) => s.gateway ?? null, samples: [{ publicUrl: "https://gw.example.com", front: "caddy", sharePort: 4802, acceptFrom: "all" }, { publicUrl: "x" }], parse: linked((f) => f.gateway ?? null) },
  "public-links.account": { store: "public-links", pick: (s) => s.account ?? null, samples: [{ publicUrl: "https://share.example.com" }, { publicUrl: "x" }], parse: linked((f) => f.account ?? null) },
  "public-links.ingress-port": { store: "public-links", pick: (s) => s.ingressPort ?? SHARE_PORT_DEFAULT, parse: linked((f) => f.ingressPort ?? SHARE_PORT_DEFAULT) },
  "public-links.log-visitors": { store: "visitor-logging", pick: (s) => s.logVisitors, parse: visitors("logVisitors") },
  "public-links.forward-ip": { store: "visitor-logging", pick: (s) => s.forwardIp, parse: visitors("forwardIp") },
};

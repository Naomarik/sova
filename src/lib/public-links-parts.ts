import { SHARE_PORT_DEFAULT, type CloudflareAccountSetting, type PublicLinksInfo, type ShareGatewaySetting } from "../../shared/public-links";
import { PREVIEW_URL_RULE, PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../shared/public-links-limits";
import type { InForce, PartSpec } from "../../shared/settings-kit";
import { PIN_OF, publicLinksInfo } from "./public-links";

/**
 * Settings → Public links' parts of its two composites (shared/settings-kit/field.ts `PartSpec`): Cloudflare Account's
 * addresses, and this host as a gateway (its addresses, front, local port, who may send links, one switch per host).
 * Each typed part has the server's own rule (shared/public-links-limits.ts); a part an environment variable pins is
 * read-only in today's words (PUB-078), from the last answer's pins. Made once, so the form binds each part once.
 */
type Gateway = ShareGatewaySetting | null;
type Account = CloudflareAccountSetting | null;
const gatewayOf = (w: Gateway | undefined): ShareGatewaySetting => w ?? { publicUrl: "", front: "vhost", sharePort: SHARE_PORT_DEFAULT, acceptFrom: "all" };
/** A part the environment pins (SOVA_SHARE_*): its value in force and today's words (PUB-078), from the last answer. */
const pinnedBy =
  <P,>(field: keyof typeof PIN_OF, value: (i: PublicLinksInfo) => P) =>
  (): InForce<P> | undefined => {
    const i = publicLinksInfo();
    const name = PIN_OF[field];
    if (!i?.pinnedByEnv.includes(name)) return undefined;
    return { value: value(i), why: "overridden", stored: undefined, from: `Set by environment (${name}). Change it there, then restart Sova.` };
  };
export const ACCOUNT_URL: PartSpec<Account, string> = {
  key: "public-url",
  label: "Public address",
  kind: "text",
  rule: PUBLIC_URL_RULE,
  read: (w) => w?.publicUrl ?? "",
  toValue: (w, v) => ({ ...(w ?? {}), publicUrl: v }),
};
export const ACCOUNT_PREVIEW: PartSpec<Account, string> = {
  key: "preview-url",
  label: "Preview address (optional)",
  kind: "text",
  rule: PREVIEW_URL_RULE,
  read: (w) => w?.previewUrl ?? "",
  toValue: (w, v) => ({ publicUrl: w?.publicUrl ?? "", ...(v ? { previewUrl: v } : {}) }),
};
export const GATEWAY_URL: PartSpec<Gateway, string> = {
  key: "public-url",
  label: "Public address",
  kind: "text",
  rule: PUBLIC_URL_RULE,
  read: (w) => w?.publicUrl ?? "",
  toValue: (w, v) => ({ ...gatewayOf(w), publicUrl: v }),
  inForce: pinnedBy("publicUrl", (i) => i.share.publicUrl ?? ""),
};
export const GATEWAY_PREVIEW: PartSpec<Gateway, string> = {
  key: "preview-url",
  label: "Preview address",
  kind: "text",
  rule: PREVIEW_URL_RULE,
  read: (w) => w?.previewUrl ?? "",
  toValue: (w, v) => {
    const { previewUrl: _, ...rest } = gatewayOf(w);
    return v ? { ...rest, previewUrl: v } : rest;
  },
  inForce: pinnedBy("previewUrl", (i) => i.preview?.url ?? ""),
};
export const GATEWAY_PORT: PartSpec<Gateway, number> = {
  key: "local-port",
  label: "Local port",
  kind: "number",
  rule: SHARE_PORT_RULE,
  read: (w) => w?.sharePort ?? SHARE_PORT_DEFAULT,
  toValue: (w, v) => ({ ...gatewayOf(w), sharePort: v }),
  inForce: pinnedBy("sharePort", (i) => i.file.gateway?.sharePort ?? SHARE_PORT_DEFAULT),
};
export const GATEWAY_FRONT: PartSpec<Gateway, "vhost" | "caddy"> = {
  key: "front",
  label: "Front",
  kind: "choice",
  choices: ["vhost", "caddy"],
  read: (w) => (w?.front === "caddy" ? "caddy" : "vhost"),
  toValue: (w, v) => ({ ...gatewayOf(w), front: v }),
};
export const GATEWAY_ACCEPT: PartSpec<Gateway, "all" | "some"> = {
  key: "accept",
  label: "Accept links from",
  kind: "choice",
  choices: ["all", "some"],
  read: (w) => (!w || w.acceptFrom === "all" ? "all" : "some"),
  // These hosts starts from the saved list (or none); All hosts drops it.
  toValue: (w, v) => ({ ...gatewayOf(w), acceptFrom: v === "all" ? "all" : Array.isArray(w?.acceptFrom) ? w.acceptFrom : [] }),
};
/** One host's switch under These hosts (PUB-086), one spec per host, made once. */
const HOSTS = new Map<string, PartSpec<Gateway, boolean>>();
export function hostPart(nodeId: string, name: string): PartSpec<Gateway, boolean> {
  const key = nodeId;
  let spec = HOSTS.get(key);
  if (!spec) {
    spec = {
      key: `host-${nodeId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`,
      label: name,
      kind: "switch",
      read: (w) => Array.isArray(w?.acceptFrom) && w.acceptFrom.includes(nodeId),
      toValue: (w, on) => {
        const list = Array.isArray(w?.acceptFrom) ? w.acceptFrom.filter((x) => x !== nodeId) : [];
        return { ...gatewayOf(w), acceptFrom: on ? [...list, nodeId] : list };
      },
    };
    HOSTS.set(key, spec);
  }
  return spec;
}

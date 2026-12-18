/**
 * Settings → Public links, proven (shared/settings/public-links.ts). The visitor switches are saved as the screen saves
 * them: PUT /api/visitor-logging with both, the other as it stands. The place proven is a visit to a shared link as the
 * share listener records it (server/visitor-identity.ts noteShareVisit, which the share routes call with the visitor's
 * request): recorded on this host while the switch is on. Product modules are imported when a place first acts, after
 * the test file set the scratch agent dir.
 */
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

type Logging = { logVisitors: boolean; forwardIp: boolean };
/** Save one switch as the screen does: both sent, the other as it stands. */
async function saveLogging(env: ProofEnv, change: Partial<Record<keyof Logging, unknown>>): Promise<Response> {
  const now = (await (await env.request("/api/visitor-logging")).json()) as Logging;
  return env.request("/api/visitor-logging", json("PUT", { ...now, ...change }));
}

let visits = 0;
/** One visit to a shared link, from a visitor's browser: is it recorded here? */
async function visitRecorded(): Promise<boolean> {
  const { noteShareVisit, readIdentity } = await import("../../visitor-identity");
  const id = `proof-visit-${++visits}`;
  const incoming = { headers: { "user-agent": "Proof Browser", "accept-language": "en" }, socket: { remoteAddress: "203.0.113.7" } };
  noteShareVisit(id, { incoming });
  return readIdentity().has(id);
}

export const PUBLIC_LINKS_BINDINGS = {
  "public-links.log-visitors": {
    save: (v: boolean, env) => saveLogging(env, { logVisitors: v }),
    places: {
      "public-links": {
        seam: "server/visitor-identity.ts noteShareVisit (a visit to a shared link, as the share routes record it): the visit's line on this host",
        observe: visitRecorded,
        expect: (v: boolean) => v,
        opened: { none: "each visit reads the switch as it arrives; no visit made before the save is recorded after it" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

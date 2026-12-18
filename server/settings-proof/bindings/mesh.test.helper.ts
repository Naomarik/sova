/**
 * Settings → Mesh, proven (shared/settings/mesh.ts). Saved the way the screen's footer saves it: PUT /api/mesh/settings
 * with the field changed (`hostLabel`). The place proven is the hello this host answers a peer's probe with (GET
 * /api/mesh/hello, the same ownHello the peer listener's /api/peer/hello answers, server/mesh/hello.ts ownHello over server/mesh/index.ts meshSelf): the name peers show beside this
 * host's sessions and in New Session's Host field. Product modules are imported when a place first acts, after the
 * test file set the scratch agent dir.
 */
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

/** The name a peer's probe is told. */
async function helloName(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/mesh/hello");
  if (!res.ok) throw new Error(`the hello answered ${res.status}`);
  return ((await res.json()) as { label: string }).label;
}
/** This host's id: the name with none saved. */
let hostId = "";

export const MESH_BINDINGS = {
  "mesh.host-name": {
    values: ["proof-host-a", "proof-host-b"],
    prepare: async () => void (hostId = (await import("../../mesh/index")).meshSelf().id),
    save: (v: string | null, env) => env.request("/api/mesh/settings", json("PUT", { hostLabel: v })),
    // Its rule's own words (shared/mesh-limits.ts HOST_LABEL_RULE), which the form shows too.
    malformed: [
      { body: { hostLabel: "  " }, error: "This host needs a name.", send: (b, env) => env.request("/api/mesh/settings", json("PUT", b)) },
      { body: { hostLabel: "x".repeat(81) }, error: "80", send: (b, env) => env.request("/api/mesh/settings", json("PUT", b)) },
    ],
    places: {
      mesh: {
        seam: "server/mesh/hello.ts ownHello (GET /api/mesh/hello, as the peer listener answers a probe): the name this host is told by",
        observe: helloName,
        expect: (v: string | null) => v ?? hostId,
        opened: { none: "a peer probes this host afresh for each hello; nothing it holds from before the save answers it" },
      },
      "open-chats": { pending: "the host a refusal to write here names (server/wire-gate.ts)" },
      server: { pending: "the Transport agent names this device by it (server/transport/agent-wire.ts)" },
    },
  },
} satisfies Record<string, SettingBinding>;

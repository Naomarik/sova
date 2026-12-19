// Run: pnpm test -- src/lib/settings-r2-mcp-servers.test.ts
// Rule R2's per-setting tests for Settings → MCP Servers: generated from its five declarations
// (shared/settings/mcp-servers.ts) and run through the screen's own immediate forms
// (src/lib/settings-forms/mcp-servers.ts). Exempt from the generator: `mcp-servers.servers` (composite editor),
// `mcp-servers.tools` (list: G2 row), `mcp-servers.secrets` and `mcp-servers.sign-ins` (secrets: never read back).
// `mcp-servers.new-chats` is the one generated setting (switch); its per-server record value and the hand-written
// proof over the same form are in src/lib/settings-kit-mcp-servers.test.ts.
// KNOWN RED until Kit item 84 (R2 learns per-row stores: a store path with a row placeholder; it seeds one sample
// row key, generates the normal edges for that row — default true, pick false, read back false — through this form,
// plus a second-row-untouched case): the generated new-chats cases today expect the declaration's single boolean
// (`true`/`false`) in the form, while the screen holds one per-row record keyed by row id (the shape item 84
// addresses). The world below is a minimal stand-in for those cases (a list answer with no servers and the
// declaration's default owner read), so this file imports no server app and stays fast.
// Time (R6): 0.2-0.4 s fresh (coverage + the new-chats cases; no server module loads).
import type { R2World } from "./settings-kit/r2.test.helper";
import { r2Suite } from "./settings-kit/r2.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { FORMS } from "./settings-forms/index";

const transport = async (path: string, init?: RequestInit): Promise<Response> => {
  if ((init?.method ?? "GET") === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [] });
  return new Response("no route", { status: 404 });
};

const world: R2World = {
  makeForm: (spec) => createForm(spec, transport, plainCells),
  transport,
  // The generated settings are new-chats and tools; with nothing stored their owner reads each declaration's default.
  readOwner: (id) => (id === "mcp-servers.new-chats" ? true : id === "mcp-servers.tools" ? [] : undefined),
  remove: () => {},
};

await r2Suite("mcp-servers", FORMS["mcp-servers"], { world });

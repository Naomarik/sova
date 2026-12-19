// Run: pnpm test -- src/lib/settings-r2-mcp-servers.test.ts
// Rule R2's per-setting tests for Settings → MCP Servers: generated from its five declarations
// (shared/settings/mcp-servers.ts) and run through the screen's own immediate forms
// (src/lib/settings-forms/mcp-servers.ts). Exempt from the generator: `mcp-servers.servers` (composite editor),
// `mcp-servers.tools` (list: G2 row), `mcp-servers.secrets` and `mcp-servers.sign-ins` (secrets: never read back).
// `mcp-servers.new-chats` is the one generated setting (switch); its per-server record value and the hand-written
// proof over the same form are in src/lib/settings-kit-mcp-servers.test.ts.
// KNOWN RED until Kit adds a derived per-row-store exemption (coordinator i_2z1): the generated new-chats cases
// expect the declaration's single boolean (`true`/`false`) in the form, while the screen holds one value per server
// row as a record keyed by row id.
// Time (R6): the generated cases for new-chats fail at the first read; the file's cost is the generator's default
// world importing server/app.ts (named in the header of Alignment's R2 suite too).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("mcp-servers", FORMS["mcp-servers"]);

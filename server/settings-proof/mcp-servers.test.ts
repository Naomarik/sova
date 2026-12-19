// Run: pnpm test -- server/settings-proof/mcp-servers.test.ts
// Settings → MCP Servers, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/mcp-servers.test.helper.ts): this computer's
// servers saved through the screen's own routes, then a new chat's list, a Check (its child a recording stand-in) and a
// chat's start's own check looked at.
// Time (R6): about 4.5 s fresh (measured alone); the harness's module graph plus the settings' save/check cycles
// through the MCP routes and the Check stand-in (10 tests).
import "../testing/scratch-agent-dir";
import { after } from "node:test";

const { mcpWorld, stopMcpWorld } = await import("./bindings/mcp-servers.test.helper");
after(stopMcpWorld);
await (await import("./screen-proof.test.helper")).proveScreen("mcp-servers", undefined, mcpWorld);

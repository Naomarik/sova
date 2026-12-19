import type { ProofHook } from "../proof-files.test.helper";
import { after } from "node:test";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { mcpWorld, stopMcpWorld } from "../bindings/mcp-servers.test.helper";

after(stopMcpWorld);
export const world: (env: ProofEnv) => Promise<Partial<StoreFiles>> = mcpWorld;
export const hooks: readonly ProofHook[] = [];

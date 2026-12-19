import type { ProofHook } from "../proof-files.test.helper";
import { after } from "node:test";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { outreachWorld, stopOutreachWorld } from "../bindings/outreach.test.helper";

after(stopOutreachWorld);
export const world: (env: ProofEnv) => Promise<Partial<StoreFiles>> = outreachWorld;
export const hooks: readonly ProofHook[] = [];

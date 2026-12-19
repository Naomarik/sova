import type { ProofHook } from "../proof-files.test.helper";
import { after } from "node:test";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { publicLinksWorld, stopPublicLinksWorld } from "../bindings/public-links.test.helper";

after(stopPublicLinksWorld);
export const world: (env: ProofEnv) => Promise<Partial<StoreFiles>> = publicLinksWorld;
export const hooks: readonly ProofHook[] = [];

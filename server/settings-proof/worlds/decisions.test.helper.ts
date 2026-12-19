import type { ProofHook } from "../proof-files.test.helper";
import "../jev-stand-in.test.helper";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";

export const world: ((env: ProofEnv) => Promise<Partial<StoreFiles>>) | undefined = undefined;
export const hooks: readonly ProofHook[] = [];

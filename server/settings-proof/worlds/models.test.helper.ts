import type { ProofHook } from "../proof-files.test.helper";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
export const world: ((env: ProofEnv) => Promise<Partial<StoreFiles>>) | undefined = undefined;
export const hooks: readonly ProofHook[] = [];

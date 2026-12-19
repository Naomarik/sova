import type { ProofHook } from "../proof-files.test.helper";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";

// The push service sends through the app in test: no outside request leaves this process.
globalThis.fetch = (await import("../bindings/notifications.test.helper")).pushService;
export const world: ((env: ProofEnv) => Promise<Partial<StoreFiles>>) | undefined = undefined;
export const hooks: readonly ProofHook[] = [];

import { after } from "node:test";
import type { ProofEnv } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { mergeQueueWorld, stopMergeQueueWorld } from "../bindings/merge-queue.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
after(stopMergeQueueWorld);
export const world: (env: ProofEnv) => Promise<Partial<StoreFiles>> = mergeQueueWorld;

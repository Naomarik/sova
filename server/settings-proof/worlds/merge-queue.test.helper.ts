import assert from "node:assert/strict";
import { after } from "node:test";
import type { ProofEnv } from "../engine.test.helper";
import type { ProofHook } from "../proof-files.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { mergeQueueWorld, realLanding, setLandingNonce, stopMergeQueueWorld } from "../bindings/merge-queue.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
after(stopMergeQueueWorld);
export const world: (env: ProofEnv) => Promise<Partial<StoreFiles>> = mergeQueueWorld;
/** One real landing, the run doing what the queue planned, proven in part 2's generated file. */
export const hooks: readonly ProofHook[] = [
  {
    part: 2,
    name: "a landing's run does what the queue planned from the project file: one commit, secrets only, pushed",
    observe: async (nonce) => {
      setLandingNonce(nonce);
      const landed = await realLanding();
      assert.deepEqual(
        { state: landed.state, oneCommit: landed.oneCommit, scan: landed.scan, pushed: landed.pushed },
        { state: "landed", oneCommit: true, scan: "secrets only", pushed: true },
      );
      return landed.workMore?.match(/proof-nonce:([^\s]+)/)?.[1];
    },
  },
];

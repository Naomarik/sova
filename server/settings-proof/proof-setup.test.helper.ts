/**
 * The side-effect setup a screen's proof needs before its places run when the screen has no world module of its own
 * (screens whose SCREEN_PROOFS entry marks a setup). Generated proof files import this helper only for those
 * screens and await setUpProof before their proof; each setup imports its module lazily, so no screen's proof sees
 * another's stand-ins. Never runs at import. Test code only.
 */
export const PROOF_SETUPS = ["none", "offline-fetch", "jev-stand-in", "antigravity-status", "push-service"] as const;
export type ProofSetup = (typeof PROOF_SETUPS)[number];

const offlineFetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

/** Run a screen's proof setup before it proves its places: no request leaves this process unless the screen's world proves one. */
export async function setUpProof(setup: ProofSetup): Promise<void> {
  switch (setup) {
    case "none":
      return;
    case "offline-fetch":
      globalThis.fetch = offlineFetch;
      return;
    case "jev-stand-in":
      await import("./jev-stand-in.test.helper");
      return;
    case "antigravity-status":
      globalThis.fetch = offlineFetch;
      (await import("../antigravity/status")).setAntigravityStatusDepsForTest({ probe: async () => ({ status: { state: "not-installed" } }), runUsage: async () => "{}" });
      return;
    case "push-service":
      // The push service sends through the app in test: no outside request leaves this process.
      globalThis.fetch = (await import("./bindings/notifications.test.helper")).pushService;
      return;
    default: {
      const unknown: never = setup;
      throw new Error(`proof-setup: unknown setup ${JSON.stringify(unknown)}`);
    }
  }
}

/**
 * The pi piece the Antigravity refresh proof observes through (bindings/experimental.test.helper.ts
 * ANTIGRAVITY_REFRESH_PLACE): a real pi ModelRuntime made without a refresh on create, one recorded Antigravity model
 * kept, the provider synced and refreshed with no network, and its Antigravity models read back. A stand-in pi piece,
 * kept in a `tests/` folder so the harness boundary ratchet counts it as test code, and loaded through the adapter's
 * test handle (server/harness/pi/testing/load-pi.ts), never a direct pi import. Test code only: no network, no model.
 */
import { loadPi } from "../../harness/pi/testing/load-pi";

export async function refreshedAntigravityModels(recordedModelId: string): Promise<string[]> {
  const { ModelRuntime } = (await loadPi()).agent;
  const { keepRecordedAntigravityModel, syncAntigravityProvider } = await import("../../../server/harness/pi/antigravity");
  const { ANTIGRAVITY_PROVIDER } = await import("../../../shared/antigravity");
  const runtime = await ModelRuntime.create({ refreshOnCreate: false });
  keepRecordedAntigravityModel(runtime, { provider: ANTIGRAVITY_PROVIDER, modelId: recordedModelId });
  syncAntigravityProvider(runtime);
  await runtime.refresh({ allowNetwork: false, providers: [ANTIGRAVITY_PROVIDER] });
  return (await runtime.getAvailable()).filter((m) => m.provider === ANTIGRAVITY_PROVIDER).map((m) => m.id).sort();
}

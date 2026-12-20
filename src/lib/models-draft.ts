import { createModelsLive } from "./models-live";
import { openSettings } from "./settings-nav";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Models' live screen and its two staged forms (src/lib/models-live.ts createModelsLive): "Models" (the
 * four policy lists) and "Request limits" (the At once record), each joined to Settings' footer and close-hold once,
 * here. Only the screen and the registry test import it; the tests call the factory with stand-ins.
 */
export const modelsLive = createModelsLive({
  transport: pageTransport,
  cells: solidCells,
  openAccounts: () => openSettings("accounts", null, { account: "fireworks" }),
});

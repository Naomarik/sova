// The check of Fireworks' models as Settings reads and runs it (§app.fireworks-provider/settings-group). Under
// /api/settings, an area left out of the command catalogue by choice, like the key routes.
import type { Hono } from "hono";
import type { FireworksCheckStatus } from "../../shared/protocol";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { fireworksCheck, fireworksKeyKind, fireworksList } from "../harness/pi/fireworks";
import type { ProviderKeysService } from "../provider-keys";
import { fireworksCheckStatus } from "./status";

const PATH = "/api/settings/models/check/fireworks";
const NO_STORE = { "Cache-Control": "no-store" };

export function registerFireworksRoutes(app: Hono, keys: ProviderKeysService): void {
  const status = async (): Promise<FireworksCheckStatus> => {
    const [kind, list] = await Promise.all([fireworksKeyKind(), fireworksList()]);
    const check = fireworksCheck();
    return fireworksCheckStatus({
      enabled: check.enabled,
      checking: check.checking(),
      hasKey: kind !== "none",
      // The key's own chip and this line say one thing: both read the newest word Fireworks gave on this key.
      keyRefused: keys.statusOf(FIREWORKS_PROVIDER) === "refused",
      list,
    });
  };
  app.get(PATH, async (c) => c.json(await status(), 200, NO_STORE));
  app.post(PATH, async (c) => {
    const check = fireworksCheck();
    if (!check.enabled) return c.json({ error: "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)." }, 409, NO_STORE);
    const kind = await fireworksKeyKind();
    if (kind !== "key") return c.json({ error: kind === "command" ? "A command key isn't checked." : "No Fireworks key is in use here." }, 409, NO_STORE);
    await check.checkNow();
    return c.json(await status(), 200, NO_STORE);
  });
}

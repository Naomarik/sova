// Run: pnpm test -- src/lib/settings-r2-search.test.ts
// Rule R2's per-setting tests for Settings → Search: generated from its one declaration (shared/settings/search.ts)
// and run through Search's own immediate form (src/lib/settings-forms/search.ts).
// World: an in-process Hono app carrying Search's real routes (registerSearchSettingsRoutes over the real
// LocalService and the real webHelpersFound probe: PATH lookup for the helper programs and Claude, with only the
// OpenAI sign-in probe stood in false through helpers.ts's test seam so an unrelated probe never loads
// chat-manager), the page's own GET/PUT paths, the scratch store under the scratch agent dir, and the owner read
// straight from readSearchSettings() (the store's owner). No other stand-in; only the routes outside Search aren't
// loaded. The full server app's route mounting and auth gate are covered by
// server/web/search-settings.integration.test.ts and the proof's places (server/settings-proof/search.test.ts).
// Time (R6): measured 0.4-1.3 s fresh at load 17-63 (local-service import ~0.6 s); without the probe stand-in the
// first GET loads chat-manager, 2.3 s measured alone at load 87 and 2.6 s total at load 63. The Kit's default
// in-process app imports server/app.ts (testApp alone 4.9 s here) and measured 5.2-7.8 s fresh, over the 5 s
// ceiling; this world keeps the same real route and owner without that graph, under the 2 s target.
import { after } from "node:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Setting } from "../../shared/settings/declare";
import { declOf } from "../../shared/settings/index";
import type { Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { r2RemoveStored, r2Suite, type R2World } from "./settings-kit/r2.test.helper";
import { SEARCH_FORM } from "./settings-forms/search";

/** Search's real routes and owner over a scratch store, without the whole server app's module graph. */
async function searchWorld(): Promise<R2World> {
  const { scratchRoot } = await import("../../server/test-scratch");
  const agentDir = scratchRoot("sova-settings-r2-search-");
  process.env.PI_CODING_AGENT_DIR = agentDir;
  mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
  const { Hono } = await import("hono");
  const { readSearchSettings } = await import("../../server/web/local-service");
  const { registerSearchSettingsRoutes } = await import("../../server/web/search-settings-routes");
  const { webHelpersFound, resetWebHelpersForTest } = await import("../../server/web/helpers");
  resetWebHelpersForTest({ openai: async () => false });
  const app = new Hono();
  registerSearchSettingsRoutes(app, { found: () => webHelpersFound() });
  const transport: Transport = async (path, init) => app.request(path, init);
  after(() => rmSync(agentDir, { recursive: true, force: true }));
  const declOfSetting = (id: string): Setting<any> => {
    const d = declOf(id);
    if (!d || d.kind === "action" || d.kind === "fact") throw new Error(`r2: ${id} is no declared setting`);
    return d;
  };
  return {
    makeForm: (spec) => createForm(spec, transport, plainCells),
    transport,
    readOwner: (id) => {
      if (id !== "search.local-service") throw new Error(`r2: unexpected setting ${id}`);
      return readSearchSettings().localService;
    },
    remove: (id) => r2RemoveStored(agentDir, declOfSetting(id)),
  };
}

await r2Suite("search", SEARCH_FORM, { world: await searchWorld() });

// Run: pnpm test -- src/lib/settings-r2-outreach.test.ts
// Rule R2's per-setting tests for Settings → Outreach (tab id outreach): generated from its declarations
// (shared/settings/outreach.ts) and run through its own two forms (src/lib/settings-forms/outreach.ts) over the in-process
// app, with the owner re-read from the scratch stores, not the GET route. Generated: outreach.paused (the one immediate
// switch). Exempt by its declaration: the four composites (sender, numbers, labels, accept-from; G3 editors, saved
// through the same form in settings-kit-outreach) and org-senders (set elsewhere).
// Time (R6): 1.6 s fresh and alone at load 47 (the former suite: 2.8 s at load 52, 4.8 s at load 78). Its world is
// Outreach's own light one: only its own forms (not every screen's index), its routes on one Hono app (not the whole
// server app), and the owner's read point (outreachInForce) for the re-read; the fixed cost is those imports.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import { Hono } from "hono";
import type { Transport } from "../../shared/settings-kit";
import { declOf, isSetting } from "../../shared/settings/index";
import { r2RemoveStored, r2Suite, type R2World } from "./settings-kit/r2.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { FORMS } from "./settings-forms/outreach";

const { scratchRoot } = await import("../../server/test-scratch");
const agentDir = scratchRoot("sova-settings-r2-outreach-");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const { mountOutreach } = await import("../../server/outreach/routes");
const { outreachInForce } = await import("../../server/outreach/settings");
const { setSenderClientOptionsForTest } = await import("../../server/outreach/whatsapp");
setSenderClientOptionsForTest({ connect: () => { throw new Error("no sender here"); }, retryMs: 0 });

const app = new Hono();
mountOutreach(app);
const transport: Transport = async (path, init) => {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  return app.request(path, { ...init, headers });
};
after(() => {
  setSenderClientOptionsForTest({});
  rmSync(agentDir, { recursive: true, force: true });
});

const world: R2World = {
  makeForm: (spec) => createForm(spec, transport, plainCells),
  transport,
  // The owner's read point (server/outreach/settings.ts): every outreach setting's value in force, from a fresh read.
  readOwner: (id) => {
    const inForce = outreachInForce() as unknown as Record<string, { value: unknown } | undefined>;
    const held = inForce[id];
    assert.ok(held, `r2 outreach: the owner answers no value for ${id}`);
    return held.value;
  },
  remove: (id) => {
    const d = declOf(id);
    assert.ok(d && isSetting(d), `r2 outreach: ${id} is no declared setting`);
    r2RemoveStored(agentDir, d);
  },
};

await r2Suite("outreach", FORMS, { world });

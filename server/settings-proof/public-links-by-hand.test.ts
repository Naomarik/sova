// Run: pnpm test -- server/settings-proof/public-links-by-hand.test.ts
// Settings → Public links' route, saved without the screen (05c15fd13's case): public-links.json already saved when
// Sova starts, and written by hand while it runs (no route, no change event). Every place the route binding proves
// that reads the file at each use (settings-proof/bindings/public-links.test.helper.ts: where a link points, the
// sharing-off refusal, this host as a gateway, a preview's address) follows it as it follows a save; the file is
// written here before any product module loads. The share listener's bind, the tunnel wiring and the ingress follow a
// change event, the ingress also a folder watch: settings-proof/public-links.integration.test.ts proves each, the
// ingress by hand and at boot too.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import type { PlaceProof } from "./engine.test.helper";

process.env.SOVA_QUICK_TUNNEL = "on";
for (const k of ["SOVA_SHARE_PUBLIC_URL", "SOVA_SHARE_HOST", "SOVA_SHARE_PORT", "SOVA_SHARE_PREVIEW_URL"]) delete process.env[k];
const stateDir = join(scratchAgentDir, "sova");
const { writeRouteByHand, PUBLIC_LINKS_BINDINGS } = await import("./bindings/public-links.test.helper");
// Saved before Sova starts: nothing has read it yet.
writeRouteByHand(stateDir, "self");
after(dropScratchAgentDir);

const binding = PUBLIC_LINKS_BINDINGS["public-links.route"];
// The places proven here (the integration file's, each binding a socket, are its own: the ingress by hand there).
const paths = Object.entries(binding.places).flatMap(([c, e]) => (Array.isArray(e) ? e : [e]).filter((p) => "observe" in p).map((p) => [c, p as PlaceProof<string>] as const));
async function followed(v: string): Promise<string[]> {
  const fails: string[] = [];
  for (const [c, p] of paths) {
    const got = await p.observe(undefined as never);
    try {
      assert.deepEqual(got, p.expect(v));
    } catch {
      fails.push(`${c} (${p.seam}) with ${v} written by hand: expected ${JSON.stringify(p.expect(v))}, got ${JSON.stringify(got)}`);
    }
  }
  return fails;
}

test("a route saved before Sova starts is followed from the first read by every place that reads it at each use", async () => {
  assert.ok(paths.length >= 4, "the route binding's places");
  assert.deepEqual(await followed("self"), []);
});

test("a route written by hand is followed at once by every place that reads it at each use, each value and back", async () => {
  for (const v of ["off", "account", "quick", "self", "off"]) {
    writeRouteByHand(stateDir, v);
    assert.deepEqual(await followed(v), []);
  }
});

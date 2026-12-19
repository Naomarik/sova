import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicLinksFile, PublicLinksInfo, ShareState } from "../../shared/public-links";
import {
  meshChipText,
  candidateOf,
  sourceLabel,
  stateChip,
} from "./public-links";

const off: PublicLinksFile = { version: 1, route: "off" };
const gw: PublicLinksFile = {
  version: 1,
  route: "self",
  gateway: { publicUrl: "https://share.example.com", front: "caddy", sharePort: 4802, acceptFrom: ["n1"] },
};
const share = (s: Partial<ShareState>): ShareState => ({ state: "off", source: "bound", publicUrl: null, ...s });

test("the words: state chip, source, Mesh card chip", () => {
  assert.deepEqual(stateChip(share({ state: "off" })), { word: "Off" });
  assert.deepEqual(stateChip(share({ state: "configured" })), { word: "Not verified", tone: "warn" });
  assert.deepEqual(stateChip(share({ state: "verified" })), { word: "Verified", tone: "success" });
  assert.deepEqual(stateChip(share({ state: "unreachable" })), { word: "Unreachable", tone: "error" });
  const down = { host: "127.0.0.1", port: 4802, reason: "Another program is already using 127.0.0.1:4802." };
  for (const state of ["off", "configured", "verified", "unreachable"] as const)
    assert.deepEqual(stateChip(share({ state, listener: down })), { word: "Not listening", tone: "error" }, `a share port that won't open wins over ${state}`);
  assert.equal(sourceLabel(share({ source: "env" }), ["SOVA_SHARE_PUBLIC_URL"]), "Set by environment (SOVA_SHARE_PUBLIC_URL)");
  assert.equal(sourceLabel(share({ source: "setting" }), []), "From this setting");
  assert.equal(sourceLabel(share({ source: "gateway", via: "vps" }), []), "From vps");
  assert.equal(sourceLabel(share({ source: "bound" }), []), "Bound address");
  const info = (file: PublicLinksFile, s: Partial<ShareState> = {}): PublicLinksInfo => ({ file, share: share(s), pinnedByEnv: [] });
  assert.equal(meshChipText(null), null);
  assert.equal(meshChipText(info(off)), null);
  assert.equal(meshChipText(info(gw)), "Public links: gateway");
  assert.equal(meshChipText(info({ version: 1, route: { via: { nodeId: "n9" } } }, { via: "vps" })), "Public links: through vps");
});

test("gateway behind: only once the via gateway answered, and only when it states no number or a lower one", async () => {
  const { gatewayBehind, gatewayBehindText, gatewayResync } = await import("./public-links");
  assert.equal(gatewayBehind(undefined), false);
  assert.equal(gatewayBehind({}), false);
  assert.equal(gatewayBehind({ gatewayProtocol: { theirs: null, ours: 2 } }), true);
  assert.equal(gatewayBehind({ gatewayProtocol: { theirs: 1, ours: 2 } }), true);
  assert.equal(gatewayBehind({ gatewayProtocol: { theirs: 2, ours: 2 } }), false);
  assert.equal(gatewayBehind({ gatewayProtocol: { theirs: 3, ours: 2 } }), false);
  assert.deepEqual(gatewayBehindText("VPS"), {
    title: "VPS runs an older version of public links.",
    body: "Some pages of this host's links may not open until VPS is updated.",
  });
  // Resync: the host menu's button and reason; its line as the reason when it has no button; nothing without a word.
  assert.equal(gatewayResync(null), null);
  assert.equal(gatewayResync({ line: null, button: null }), null);
  assert.deepEqual(gatewayResync({ line: "3 commits behind laptop", button: {} }), {});
  assert.deepEqual(gatewayResync({ line: "x", button: { reason: "No recipe." } }), { reason: "No recipe." });
  assert.deepEqual(gatewayResync({ line: "Same commit as laptop", button: null }), { reason: "Same commit as laptop" });
});

test("Free's chip words and the Mesh card's Cloudflare chip", () => {
  assert.deepEqual(stateChip(share({ state: "configured", warningCode: "quick-starting" })), { word: "Starting", tone: "info" });
  assert.deepEqual(stateChip(share({ state: "off", warningCode: "quick-turn-on" })), { word: "Not turned on", tone: "warn" });
  assert.deepEqual(stateChip(share({ state: "off", warningCode: "quick-setup" })), { word: "Needs cloudflared", tone: "warn" });
  assert.deepEqual(stateChip(share({ state: "unreachable", warningCode: "tunnel-down" })), { word: "Tunnel down", tone: "error" });
  assert.deepEqual(stateChip(share({ state: "off" }), { broken: true }), { word: "Can't read setting", tone: "error" });
  assert.deepEqual(stateChip(share({ state: "verified", warningCode: "quick" })), { word: "Verified", tone: "success" });
  const i = (route: PublicLinksFile["route"]) => ({ file: { version: 1 as const, route }, share: share({}), pinnedByEnv: [] }) as PublicLinksInfo;
  assert.equal(meshChipText(i("quick")), "Public links: Cloudflare");
  assert.equal(meshChipText(i("account")), "Public links: Cloudflare");
  assert.equal(meshChipText(i("off")), null);
});

test("a pending candidate is read from the answer, absent on an older server", () => {
  const i = { file: { version: 1, route: "quick" }, share: share({}), pinnedByEnv: [] } as PublicLinksInfo;
  assert.equal(candidateOf(i), null);
  assert.equal(candidateOf(null), null);
  const c = { route: "account" as const, publicUrl: "https://share.example.com", savedAt: 1 };
  assert.deepEqual(candidateOf({ ...i, candidate: c } as PublicLinksInfo), c);
});

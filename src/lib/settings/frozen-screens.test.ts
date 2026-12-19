// Run: pnpm test -- src/lib/settings/frozen-screens.test.ts
// The hand-drawn screens not yet rebuilt are frozen (decision §3): their old component takes no edit until its
// screen is rebuilt by the kit (KIT_DRAWN, src/lib/settings/kit-drawn.ts). This keeps a content hash per frozen
// file; a change fails until the screen is in KIT_DRAWN, or the change restores a save/reload value test (the
// retired Chrome case) and updates the hash here in the same commit. One exception: an import-only move (the same
// names from another module, no behaviour change) is restamped in a commit of its own that names the move, as
// e0317cb8e restamped PublicLinksSettings.tsx after b66c163f7 moved its draft imports to lib/public-links-draft.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { kitDraws } from "./kit-drawn";

/** Each frozen file, its screen and the sha256 of its bytes when frozen. */
const FROZEN = [
  { file: "src/components/UpdatesSettings.tsx", screen: "general", hash: "9d4289ca3f993f2d4b2a471feceed21f945ef05a150eb2199b37c809e8b00625" },
  { file: "src/components/PushSettings.tsx", screen: "notifications", hash: "9c8fa68e5d33196bcf3701c1039fb61ca4d4b06447abade7f83eb9338b7a6961" },
  { file: "src/components/PublicLinksSettings.tsx", screen: "public-links", hash: "2ea59db4084a5c59d0cd29c6b8b14afe481c0e00c8f9735d6f4bde6046d59c23" },
] as const;

const ROOT = new URL("../../../", import.meta.url);
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

test("the hand-drawn screens awaiting their rebuild are frozen: an edit fails until the screen is rebuilt or its save/reload value test is restored", () => {
  const changed: string[] = [];
  for (const f of FROZEN) {
    // Rebuilt by the kit: the old hand-drawn file is free to change or go.
    if (kitDraws(f.screen)) continue;
    const now = sha256(readFileSync(new URL(f.file, ROOT)));
    if (now !== f.hash) {
      changed.push(`${f.file} (${f.screen}): this screen is frozen until it is rebuilt: rebuild it, or restore a save/reload test and update the hash (frozen at ${f.hash}, now ${now})`);
    }
  }
  assert.deepEqual(changed, []);
  // Not vacuous: at least one frozen file is still hand-drawn (not in KIT_DRAWN), so the hashes are checked.
  assert.ok(FROZEN.some((f) => !kitDraws(f.screen)), "no frozen screen is still hand-drawn: the guard's list is stale");
});

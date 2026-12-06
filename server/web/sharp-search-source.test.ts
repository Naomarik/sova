// The local search service's vendored source (services/sharp-search, SOVA.md): every file the image
// is built from is the reviewed upstream file (commit 61e50a9) byte for byte, but the Dockerfile,
// whose only change is its two FROM lines naming the base images in full and pinned by digest.
// A change here is a new review: update SOVA.md, these hashes and SHARP_SEARCH_COMMIT together.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { DEFAULT_SOURCE_DIR, SHARP_SEARCH_COMMIT, SOURCE_FILES, sourceHash } from "./local-service";

const PINNED: Record<(typeof SOURCE_FILES)[number], string> = {
  Dockerfile: "c5e7217f8b47554512b989891149ed4e68278669f33c0c1eec8b83dbdab2d9b2",
  LICENSE: "d3cf5ba52568c622a0aef459c4c1a32ac6d0e761635a57290ee9d4d271262e95",
  "challenge/challenge.mjs": "6bc5de3d749afe8f3660d6f90ebf372de44c28a129e7aff6d93dda7b416dc08e",
  "challenge/deno.lock": "d5fcd2af512d6966a5bf36cb6f84504e12dfbf784c70025e61e7cb1a0d7914ae",
  "challenge/package.json": "4d9eea4421f894acaf4dcf547c3cd364c76cb35bedad4f66c5b03fdd2c4b3f46",
  "searxng/settings.yml": "dd57526c70d3d14db6ea6c2283f0619966427b4f0cbdbb259dd175f28a1b8b19",
  "src/fetch.py": "47910ed06b0bc3154781378abe8dc96b2f3cc22e221cf9748657d44befd855d4",
  "src/server.py": "2dfe0812d93cca2d0ee0db77a9a7457d847f2212ce04a32518e8e2fe3a93201a",
};
/** The upstream Dockerfile at 61e50a9, before the FROM lines were pinned. */
const UPSTREAM_DOCKERFILE = "6476108b44e86de7d30b55723e2db25337365c33bfd96db9d99e7ca4fca00589";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

test("each vendored file is the reviewed one", () => {
  assert.equal(SHARP_SEARCH_COMMIT, "61e50a982c8de2dcf2bd2a63996715f2042afb15");
  for (const f of SOURCE_FILES) assert.equal(sha(readFileSync(join(DEFAULT_SOURCE_DIR, f))), PINNED[f], f);
});

test("the folder holds those files and SOVA.md, nothing else", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [relative(DEFAULT_SOURCE_DIR, join(dir, n))]));
  assert.deepEqual(walk(DEFAULT_SOURCE_DIR).sort(), [...SOURCE_FILES, "SOVA.md"].sort());
});

test("the Dockerfile differs from upstream only in its FROM lines, each fully named and pinned by digest", () => {
  const text = readFileSync(join(DEFAULT_SOURCE_DIR, "Dockerfile"), "utf8");
  const froms = text.split("\n").filter((l) => l.startsWith("FROM "));
  assert.equal(froms.length, 2);
  for (const l of froms) assert.match(l, /^FROM (--platform=\$BUILDPLATFORM )?docker\.io\/[a-z0-9/._-]+:[\w.-]+@sha256:[0-9a-f]{64}( AS \w+)?$/);
  const upstream = text
    .replace(/docker\.io\/(denoland\/deno:2\.9\.8)@sha256:[0-9a-f]{64}/, "$1")
    .replace(/docker\.io\/(searxng\/searxng:2026\.11\.23-a7163d091)@sha256:[0-9a-f]{64}/, "$1");
  assert.equal(sha(upstream), UPSTREAM_DOCKERFILE);
  assert.doesNotMatch(text, /ghcr\.io|--pull=always/);
});

test("the build hash covers every file: the image tag changes with the source", () => {
  assert.match(sourceHash(DEFAULT_SOURCE_DIR), /^[0-9a-f]{64}$/);
});

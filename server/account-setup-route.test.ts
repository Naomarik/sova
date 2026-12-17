// GET /api/settings/accounts/setup, in process (buildApp), on a throwaway agent dir with no account at all and no Claude
// program on PATH: the page reads "no", and the answer is never cached. How each source decides is account-setup.test.ts.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir"; // first: the agent dir before product modules load
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { AccountSetup } from "../shared/account-setup";

await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { buildApp } = await import("./app");
const { pageHeaders } = await import("./testing/page");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const emptyPath = mkdtempSync(join(tmpdir(), "sova-setup-route-path-"));
after(() => {
  rmSync(emptyPath, { recursive: true, force: true });
  dropScratchAgentDir();
});

test("with nothing connected and no Claude program, the setup read says no, uncached", async () => {
  const path = process.env.PATH;
  process.env.PATH = emptyPath; // the runner's stand-in `claude` is on the real PATH; here there is none
  try {
    const res = await app.request("/api/settings/accounts/setup", { headers: pageHeaders() });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual((await res.json()) as AccountSetup, { connected: "no", claude: { program: false, signedIn: false } });
  } finally {
    process.env.PATH = path;
  }
});

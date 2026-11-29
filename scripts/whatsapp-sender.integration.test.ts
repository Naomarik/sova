// The WhatsApp sender's own suite (services/whatsapp/test, plain node:test), the files that run without
// @whiskeysockets/baileys installed (Sova's tree never installs services/whatsapp's dependencies). The ones
// that need it are on the run-by-hand list (scripts/run-by-hand-tests.json) with that reason.
import { test } from "node:test";
import { runNodeTests } from "./node-test-suite.test.helper.ts";

const FILES = [
  "services/whatsapp/test/cli.test.mjs",
  "services/whatsapp/test/config.test.mjs",
  "services/whatsapp/test/core.test.mjs",
  "services/whatsapp/test/fake.test.mjs",
  "services/whatsapp/test/ipc.test.mjs",
  "services/whatsapp/test/lock.test.mjs",
  "services/whatsapp/test/log.test.mjs",
];
/**
 * Tests in FILES that load the Baileys driver: `sova-whatsapp run` starts the real sender; `check-config` and `status`
 * read whether the device is paired through it. Each is on the run-by-hand list.
 */
const NEEDS_BAILEYS = [
  "check-config prints the resolved values and exits non-zero on a problem",
  "status without a running sender reads the files; unlink without --yes does nothing",
  "sova-whatsapp run: a second start refuses (exit 3); after a SIGKILL the next start takes over"];

test("services/whatsapp tests that need no baileys pass", { timeout: 300_000 }, () => {
  runNodeTests(FILES, { skip: NEEDS_BAILEYS });
});

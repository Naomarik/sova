// agy's environment (hard line 1): no API key or cloud credential reaches Google's program, so it never bills a key
// instead of the user's plan; nothing that moves its sign-in out of the keyring (an SSH marker, AGY_ACP_*); none of
// Sova's or pi's own variables. Everything else passes, and the launch's own variables are set last.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agyBinary, agyEnv } from "./launch";

const WITHHELD = [
  "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION",
  "AGY_ACP_FORCE_FILE_STORAGE", "AGY_ACP_ANYTHING", "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY",
  "SOVA_CALLER_KEY", "SOVA_CHAT_ID", "PI_CODING_AGENT_DIR",
];
const KEPT = ["HOME", "PATH", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR", "LANG", "GEMINI_THEME_LIKE_NAME"];

test("agy's environment drops every key, credential, sign-in mover and Sova/pi variable, and keeps the rest", () => {
  const base = Object.fromEntries([...WITHHELD, ...KEPT].map((k) => [k, `v-${k.toLowerCase()}`]));
  const env = agyEnv({ SOVA_AGY_RELAY_SOCKET: "/run/s.sock", TMPDIR: "/disk/tmp" }, base);
  for (const k of WITHHELD) assert.equal(env[k], undefined, `${k} reached agy`);
  for (const k of KEPT) assert.equal(env[k], base[k], `${k} was dropped`);
  // The launch's own variables are set last, whatever their name.
  assert.equal(env.SOVA_AGY_RELAY_SOCKET, "/run/s.sock");
  assert.equal(env.TMPDIR, "/disk/tmp");
});

test("the program is `agy` from PATH unless the user named one; Sova never names a downloaded copy", () => {
  assert.equal(agyBinary({}), "agy");
  assert.equal(agyBinary({ SOVA_AGY_BIN: "  " }), "agy");
  assert.equal(agyBinary({ SOVA_AGY_BIN: "/opt/agy/bin/agy" }), "/opt/agy/bin/agy");
});

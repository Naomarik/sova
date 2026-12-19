// The model list right after a key is saved or removed (§app.provider-keys/effects), read as Settings → Accounts reads
// it: every read made after the change answers the new list, two of them at the same moment, and the model list beside
// the "an account is connected" status. In process (buildApp) on a throwaway agent dir, through the ordinary routes
// only. Groq has no key check, so a save calls no one. Where a refresh overtakes a read is server/harness/pi/fireworks.test.ts.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir"; // first: the agent dir before product modules load
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { AccountSetup } from "../shared/account-setup";
import { pathWithoutClaude } from "./testing/path-without-claude";

process.env.PATH = pathWithoutClaude(); // "connected" then rests on the key alone
await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { buildApp } = await import("./app");
const { pageHeaders } = await import("./testing/page");
const { disposeAllChats } = await import("./chat-handle");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});

const PROVIDER = "groq";
const ROUNDS = 40;
const KEY_ROUTE = `/api/settings/accounts/keys/${PROVIDER}`;

const call = async (path: string, init: RequestInit = {}) => {
  const res = await app.request(path, { ...init, headers: { ...pageHeaders(), ...(init.body ? { "content-type": "application/json" } : {}) } });
  assert.equal(res.status, 200, `${init.method ?? "GET"} ${path}: ${res.status}`);
  return res.json() as Promise<unknown>;
};
const save = (i: number) => call(KEY_ROUTE, { method: "PUT", body: JSON.stringify({ key: `gsk-round-${i}` }) });
const remove = () => call(KEY_ROUTE, { method: "DELETE" });
/** Whether the model list offers the provider's models. */
const listed = async () => ((await call("/api/models")) as { provider: string }[]).some((m) => m.provider === PROVIDER);
/** Whether the account setup reads as connected (it is the provider's key or nothing here). */
const connected = async () => ((await call("/api/settings/accounts/setup")) as AccountSetup).connected === "yes";

/** Each change, then `reads` all at once: every answer must be the list after the change. The failures, by round. */
const rounds = async (reads: () => Promise<boolean>[]) => {
  const wrong: string[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    for (const [change, signedIn] of [[() => save(i), true], [remove, false]] as const) {
      await change();
      const answers = await Promise.all(reads());
      if (answers.some((a) => a !== signedIn)) wrong.push(`round ${i}, key ${signedIn ? "saved" : "removed"}: [${answers.join(", ")}]`);
    }
  }
  return wrong;
};

test("after each save or removal of a key, two model list reads at the same moment both have the new list", async () => {
  const wrong = await rounds(() => [listed(), listed()]);
  assert.deepEqual(wrong, [], `${wrong.length} of ${ROUNDS * 2} changes answered the old list`);
});

test("after each save or removal of a key, the model list and the account setup read at the same moment both follow it", async () => {
  const wrong = await rounds(() => [listed(), connected()]);
  assert.deepEqual(wrong, [], `${wrong.length} of ${ROUNDS * 2} changes answered the old list`);
});

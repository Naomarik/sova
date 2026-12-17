// The page's copy of whether an account here works (src/lib/account-setup.ts): when it asks the server again, and that
// of reads that cross, the newest one's answer stands while a failed one changes nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AccountSetup } from "../../shared/account-setup";
import { accountSetup, readAccountSetup, SETUP_POLL_MS, SETUP_RETRY_MS, setupPollMs } from "./account-setup";

const setup = (connected: AccountSetup["connected"]): AccountSetup => ({ connected, claude: { program: false, signedIn: false } });

test("asked again soon while a change would show, calmly while nobody knows, never once an account works and nothing waits", () => {
  // [the last answer, a place on screen waits for a change, when to ask again]
  const cases: [AccountSetup | null, boolean, number | null][] = [
    [setup("no"), false, SETUP_POLL_MS],
    [setup("no"), true, SETUP_POLL_MS],
    [setup("yes"), true, SETUP_POLL_MS],
    [setup("unknown"), true, SETUP_POLL_MS],
    [null, true, SETUP_POLL_MS],
    [setup("unknown"), false, SETUP_RETRY_MS],
    [null, false, SETUP_RETRY_MS],
    [setup("yes"), false, null],
  ];
  for (const [now, followed, ms] of cases) assert.equal(setupPollMs(now, followed), ms, `${now?.connected ?? "not read"}, followed: ${followed}`);
});

/** A read the test answers when it chooses. */
function held() {
  let answer!: (s: AccountSetup) => void;
  let fail!: () => void;
  const read = new Promise<AccountSetup>((res, rej) => ((answer = res), (fail = () => rej(new Error("offline")))));
  return { read: () => read, answer, fail };
}

test("of reads that cross, the newest one's answer stands, whichever comes back first; a failed one changes nothing", async () => {
  // In order: older first, then the newest.
  let older = held();
  let newest = held();
  const both = [readAccountSetup(older.read), readAccountSetup(newest.read)];
  older.answer(setup("no"));
  newest.answer(setup("yes"));
  await Promise.all(both);
  assert.equal(accountSetup()?.connected, "yes");

  // The newest comes back first: the older one, later, is dropped.
  older = held();
  newest = held();
  const crossed = [readAccountSetup(older.read), readAccountSetup(newest.read)];
  newest.answer(setup("no"));
  await crossed[1];
  older.answer(setup("yes"));
  await crossed[0];
  assert.equal(accountSetup()?.connected, "no");

  // The newest fails: the last answer stays, and an older one still coming back doesn't replace it.
  older = held();
  newest = held();
  const failed = [readAccountSetup(older.read), readAccountSetup(newest.read)];
  newest.fail();
  older.answer(setup("yes"));
  await Promise.all(failed);
  assert.equal(accountSetup()?.connected, "no");
});

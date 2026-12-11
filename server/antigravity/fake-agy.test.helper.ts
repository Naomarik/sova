// Test-only: reading what the stand-in agy (scripts/fake-agy.mjs, first on every test's PATH as `agy`) was started
// with and sent. Set FAKE_AGY_RECORD=<file> in the environment the code under test hands agy.
import { existsSync, readFileSync } from "node:fs";

export interface FakeAgyEvent {
  at: string;
  pid: number;
  kind: "start" | "request" | "mcp" | "builtin-ran" | "builtin-denied" | "prompt-rejected" | "exit";
  argv?: string[];
  cwd?: string;
  envKeys?: string[];
  tmpdir?: string | null;
  method?: string;
  params?: Record<string, unknown>;
  server?: string;
  name?: string;
  why?: string;
}

/** Every event recorded so far, in order (none when the file isn't there yet). */
export function fakeAgyEvents(file: string): FakeAgyEvent[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as FakeAgyEvent);
}

/** Polls `cond` until it holds, or fails naming `what` after `ms`. */
export async function until(cond: () => boolean, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

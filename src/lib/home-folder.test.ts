// This computer's home folder, learnt from the server's answer (lib/home-folder.ts). Run: pnpm test src/lib/home-folder.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionsDirInfo } from "../../shared/protocol";
import { tildePath } from "./format";
import { ensureHome } from "./home-folder";
import { home, setHome } from "./ui-state";

const HOME = "/home/someone";
const answer = (h = HOME): SessionsDirInfo => ({ sessionsDir: `${h}/.pi/agent/sessions`, home: h });

/** A fetcher held open until released, counting its calls. */
function held() {
  let calls = 0;
  const pending: { resolve(d: SessionsDirInfo): void; reject(e: Error): void }[] = [];
  const fetcher = () => {
    calls++;
    return new Promise<SessionsDirInfo>((resolve, reject) => pending.push({ resolve, reject }));
  };
  return { fetcher, calls: () => calls, pending };
}

test("concurrent callers share one request, and all see home once it answers", async () => {
  setHome(null);
  const f = held();
  const waits = [ensureHome(f.fetcher), ensureHome(f.fetcher), ensureHome(f.fetcher)];
  assert.equal(f.calls(), 1);
  f.pending[0]!.resolve(answer());
  await Promise.all(waits);
  assert.equal(home(), HOME);
  await ensureHome(f.fetcher);
  assert.equal(f.calls(), 1, "known: asks nothing more");
});

test("a failure never rejects and leaves home unknown; the next call asks again", async () => {
  setHome(null);
  const f = held();
  const first = ensureHome(f.fetcher);
  f.pending[0]!.reject(new Error("offline"));
  await first; // resolves
  assert.equal(home(), null);
  const second = ensureHome(f.fetcher);
  assert.equal(f.calls(), 2);
  f.pending[1]!.resolve(answer());
  await second;
  assert.equal(home(), HOME);
});

test("a known home is never cleared by a later failure or an empty answer", async () => {
  setHome(HOME);
  await ensureHome(() => Promise.reject(new Error("offline")));
  await ensureHome(() => Promise.resolve({ sessionsDir: "", home: "" }));
  assert.equal(home(), HOME);
});

test("the list's first paint shows ~ for a chat whose sessions live in a chat home", async () => {
  // The regression: home was guessed from the newest row's file path, which a chat home's
  // `<homes root>/<chat id>/sessions/` never matched, so every folder showed in full.
  setHome(null);
  const rows = [{ path: "/data/sova-homes/c1/sessions/2026-x.jsonl", cwd: `${HOME}/webapps/sova` }];
  const [list] = await Promise.all([Promise.resolve(rows), ensureHome(() => Promise.resolve(answer()))]);
  assert.equal(tildePath(list[0]!.cwd, home()), "~/webapps/sova");
});

// Run: pnpm test -- src/lib/ext-follow.browser.test.ts (Solid's reactive build)
// An open extension page in Development mode (src/lib/ext-follow.ts with src/lib/ext-frame.ts, wired by ExtensionView):
// refreshed at the same place for every reload after its frame loaded, whenever the page learns of it, and for nothing
// else; one wait at a time, none while the page isn't looked at or after it is left, ever slower while Sova is away.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { RevAnswer } from "./ext-follow";

const { createEffect, createRoot } = await import("solid-js");
const { followReloads, REV_WAIT_MS } = await import("./ext-follow");
const { createExtFrame } = await import("./ext-frame");

const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A page over a server whose reloads the test makes: each ask waits until answered, the clock is the test's. */
function page(first: string | null = null) {
  let now = 1000;
  const timers = new Set<{ at: number; fn: () => void }>();
  const asks: { have: number | undefined; wait: number; signal: AbortSignal; answer(a: RevAnswer): Promise<void>; fail(): Promise<void> }[] = [];
  const heard: RevAnswer[] = [];
  const docs: string[] = [];
  const place = createExtFrame("notes", first, () => now);
  /** The frame as a browser keeps it: a reload loads the address it is at, its hash with it. */
  const draw = () => {
    const el = { src: place.src(), contentWindow: { location: { reload: () => void docs.push(`/ext/notes/${place.sub() ? `#/${place.sub()}` : ""}`) } } };
    docs.push(el.src);
    place.attach(el);
    return el;
  };
  const el = draw();
  const follow = followReloads({
    ask: (have, wait, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
        asks.push({ have, wait, signal, answer: (a) => (resolve(a), tick()), fail: () => (reject(new Error("down")), tick()) });
      }),
    loadedAt: place.loadedAt,
    refresh: place.refresh,
    heard: (a) => heard.push(a),
    now: () => now,
    after: (ms, fn) => {
      const t = { at: now + ms, fn };
      timers.add(t);
      return () => void timers.delete(t);
    },
  });
  return {
    place, follow, asks, heard, docs, draw, el, timers,
    last: () => asks.at(-1)!,
    open: () => asks.filter((a) => !a.signal.aborted).length,
    pass(ms: number) {
      now += ms;
      for (const t of [...timers].filter((t) => t.at <= now)) {
        timers.delete(t);
        t.fn();
      }
    },
  };
}

test("each reload refreshes the frame once, where the extension is by then; a wait that ends with no reload does nothing", async () => {
  const p = page("row/1");
  p.follow.look(true);
  assert.deepEqual([p.last().have, p.last().wait], [undefined, 0], "where it stands, at once");
  await p.last().answer({ rev: 7, ago: 60_000 });
  assert.deepEqual([p.last().have, p.last().wait], [7, REV_WAIT_MS]);
  p.pass(REV_WAIT_MS);
  await p.last().answer({ rev: 7, ago: 85_000 });
  assert.deepEqual(p.docs, ["/ext/notes/#/row/1"], "a save, or nothing at all, leaves the page alone");
  p.place.setSub("row/2");
  p.pass(500);
  await p.last().answer({ rev: 9, ago: 3 });
  assert.deepEqual(p.docs, ["/ext/notes/#/row/1", "/ext/notes/#/row/2"]);
  assert.deepEqual(p.heard.map((a) => a.rev), [7, 9]);
  assert.equal(p.asks.length, 4, "and waits again");
});

test("a frame drawn again opens where the extension was, not where the page was opened", () => {
  const p = page("first");
  p.place.setSub("row/2");
  p.draw();
  p.place.setSub(null);
  p.draw();
  assert.deepEqual(p.docs, ["/ext/notes/#/first", "/ext/notes/#/row/2", "/ext/notes/"]);
});

test("a frame that loaded Sova's words for missing files is no page, each time it does; a page, or a frame drawn again, is", () => {
  const p = page();
  const loads = (contentType: string) => {
    p.place.attach({ src: "", contentWindow: null, contentDocument: { contentType } });
    p.place.loaded();
    return p.place.missing();
  };
  assert.deepEqual([loads("text/plain"), loads("text/html")], [true, false]);
  loads("text/plain");
  let told = -1;
  createRoot((dispose) => {
    createEffect(() => void (p.place.missing(), told++));
    queueMicrotask(dispose);
  });
  p.place.loaded();
  assert.equal(told, 1, "still missing is said again, so it is tried again");
  p.draw();
  assert.equal(p.place.missing(), false);
});

test("a reload the page learns of late counts by when it was: after the frame loaded refreshes it, before does not", async () => {
  for (const [ago, refreshed] of [[9_000, 0], [1_000, 1], [undefined, 0]] as const) {
    const p = page();
    p.pass(5_000);
    p.follow.look(true);
    await p.last().answer({ rev: 4, ...(ago === undefined ? {} : { ago }) });
    assert.equal(p.docs.length - 1, refreshed, `reloaded ${ago} ms ago, the frame loaded 5000 ms ago`);
  }
});

test("one reload refreshes the page once, however slow each later answer about it is", async () => {
  const p = page();
  p.follow.look(true);
  // The frame loaded 1000 ms ago; a reload 5 ms before this answer left, 5 ms on its way.
  p.pass(1_000);
  await p.last().answer({ rev: 2, ago: 5 });
  assert.equal(p.docs.length, 2);
  // Each answer is later than the last by the clock's own reckoning: the wait ran out, a line came, the tab was looked at again.
  for (const slower of [6, 7, 500, 5_000]) {
    p.pass(REV_WAIT_MS);
    await p.last().answer({ rev: 2, ago: REV_WAIT_MS - slower, line: `after ${slower}` });
    p.follow.look(false);
    p.follow.look(true);
  }
  assert.equal(p.docs.length, 2, "what is typed in the page stays");
});

test("the page's own reload refreshes it once, whether its wait or its asking hears of it first", async () => {
  for (const waitFirst of [true, false]) {
    const p = page();
    p.follow.look(true);
    await p.last().answer({ rev: 1 });
    if (waitFirst) await p.last().answer({ rev: 2, ago: 3 });
    p.follow.now();
    assert.deepEqual([p.last().have, p.last().wait, p.asks.at(-2)!.signal.aborted], [waitFirst ? 2 : 1, 0, true]);
    await p.last().answer({ rev: 2, ago: 40 });
    assert.equal(p.docs.length, 2, `the wait first: ${waitFirst}`);
  }
});

test("why its description can't be used is news, and refreshes nothing", async () => {
  const p = page();
  p.follow.look(true);
  await p.last().answer({ rev: 1 });
  await p.last().answer({ rev: 1, line: "no title" });
  p.pass(1000);
  await p.last().answer({ rev: 1 });
  assert.deepEqual(p.heard.map((a) => a.line), [undefined, "no title", undefined]);
  assert.equal(p.docs.length, 1);
});

test("one wait at a time, none out of sight, none once left; back in sight it catches up", async () => {
  const p = page();
  assert.equal(p.asks.length, 0, "nothing before the page is looked at");
  p.follow.look(true);
  p.follow.look(true);
  assert.equal(p.open(), 1);
  await p.last().answer({ rev: 1 });
  p.follow.look(false);
  await tick();
  p.pass(60_000);
  assert.deepEqual([p.open(), p.timers.size], [1, 0], "only the answered one was never let go of");
  p.follow.look(true);
  assert.equal(p.last().have, 1);
  await p.last().answer({ rev: 2, ago: 30_000 });
  assert.equal(p.docs.length, 2, "the reload it missed");
  p.follow.stop();
  await tick();
  const asked = p.asks.length;
  p.pass(60_000);
  p.follow.look(false);
  p.follow.look(true);
  assert.deepEqual([p.last().signal.aborted, p.asks.length, p.timers.size], [true, asked, 0]);
});

test("Sova away: asked again after 1, 2, 4, 8 and then every 15 s, and at once a wait again; no refresh for a restart", async () => {
  const p = page();
  p.follow.look(true);
  await p.last().answer({ rev: 3, ago: 90_000 });
  for (const s of [1, 2, 4, 8, 15, 15]) {
    await p.last().fail();
    const asked = p.asks.length;
    p.pass(s * 1000 - 1);
    assert.equal(p.asks.length, asked, `not before ${s} s`);
    p.pass(1);
    assert.equal(p.asks.length, asked + 1, `after ${s} s`);
  }
  p.pass(REV_WAIT_MS);
  await p.last().answer({ rev: 3, ago: 200_000 });
  assert.equal(p.last().have, 3);
  assert.equal(p.docs.length, 1);
});

test("waits the server lets go of early aren't asked again in a tight loop", async () => {
  const p = page();
  p.follow.look(true);
  await p.last().answer({ rev: 1 });
  await p.last().answer({ rev: 1 });
  assert.equal(p.asks.length, 2);
  p.pass(1000);
  assert.equal(p.asks.length, 3);
});

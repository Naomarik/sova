// The door to the top of the session list (src/lib/list-top-door.ts): its code is loaded only for an extension that names the
// place or for what this browser kept of one, and the list waits for it only with an answer kept, never for good.
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";

const solid = await import("solid-js");
const { createListTopDoor, LIST_TOP_HOLD_MS, LIST_TOP_KEY, NO_LIST_TOP } = await import("./list-top-door");
const { LABELS_READ_TOP_KEY } = await import("./labels-ask");
const { NO_LIST_PLACE } = await import("./list-place");

const NAMES_IT = [{ id: "desk", title: "Desk", status: "ok", offers: { screens: ["list-top"] } }] as ExtensionInfo[];
const tick = () => new Promise((r) => setTimeout(r, 0));
const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
let dispose = () => {};
afterEach(() => {
  dispose();
  if (had) Object.defineProperty(globalThis, "localStorage", had);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

/** The door on a page that kept `keys`; `come`/`fail` settle its code. */
function door(keys: string[]) {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => (keys.includes(k) ? "[]" : null) } });
  const [extensions, setExtensions] = solid.createSignal<ExtensionInfo[] | undefined>();
  const [sessions, setSessions] = solid.createSignal<SessionSummary[]>();
  let loads = 0;
  let come!: () => void;
  let fail!: () => void;
  const top = solid.createRoot((d) => {
    dispose = d;
    return createListTopDoor({ sessions, extensions, listPlace: NO_LIST_PLACE }, () => {
      loads++;
      return new Promise((ok, no) => {
        come = () => ok(() => ({ ...NO_LIST_TOP, active: () => true }));
        fail = () => no(new Error("gone"));
      });
    });
  });
  return { top, setExtensions, setSessions, loads: () => loads, come: () => (come(), tick()), fail: () => (fail(), tick()) };
}

test("nothing named and nothing kept: never loaded, the list never waits; loaded once when an extension names the place", async () => {
  const d = door([]);
  d.setExtensions([{ ...NAMES_IT[0]!, offers: { screens: ["list"] } }]);
  assert.deepEqual([d.loads(), d.top.holding(), d.top.active()], [0, false, false]);
  d.setExtensions(NAMES_IT);
  d.setExtensions([...NAMES_IT]);
  assert.deepEqual([d.loads(), d.top.holding()], [1, false], "a list already drawn isn't taken away");
  await d.come();
  assert.equal(d.top.active(), true);
});

test("an answer kept: loaded at once, and the list waits until it is there, or can't be loaded; a label pair kept alone loads but holds nothing", async () => {
  const d = door([LIST_TOP_KEY]);
  assert.deepEqual([d.loads(), d.top.holding()], [1, true]);
  await d.come();
  assert.deepEqual([d.top.holding(), d.top.active()], [false, true]);
  dispose();
  const gone = door([LIST_TOP_KEY]);
  await gone.fail();
  assert.deepEqual([gone.top.holding(), gone.top.active()], [false, false]);
  dispose();
  const pair = door([LABELS_READ_TOP_KEY]);
  assert.deepEqual([pair.loads(), pair.top.holding()], [1, false]);
});

test("code that never comes: the list waits LIST_TOP_HOLD_MS from its first rows, however often they change", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const d = door([LIST_TOP_KEY]);
    mock.timers.tick(LIST_TOP_HOLD_MS);
    assert.equal(d.top.holding(), true, "there are no rows to show yet");
    for (let i = 0; i < 4; i++) {
      d.setSessions([]);
      assert.equal(d.top.holding(), true);
      mock.timers.tick(LIST_TOP_HOLD_MS / 4);
    }
    assert.equal(d.top.holding(), false);
  } finally {
    mock.timers.reset();
  }
});

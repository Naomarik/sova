// Run: pnpm test -- src/lib/outreach-reads.test.ts
// Settings → Outreach's requests and live wiring (desk 3 O5-O7): the two forms share one read as the screen opens
// (3 requests: the settings, the roster, the link; never 7), 1 every 5 s, the roster only when the saved file really
// changed (on open, after a save, on Check Again) and the link only when the managed number really changed; the 5 s
// read keeps going while a link runs, and the state is read at once after Link a Phone and after Cancel; a failed read
// is shared (one failure) and after Try Again lands no banner stays.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OutreachFile, OutreachInfo, SenderLinkView, SenderStatus } from "../../shared/outreach";
import type { Transport } from "../../shared/settings-kit";
import { OUTREACH_FORM, OUTREACH_PAUSED_FORM } from "./settings-forms/outreach";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { createOutreachLive, createOutreachScreen, openOutreach } from "./outreach-screen";
import { linkView as linkViewSignal, noteOutreachInfo, noteOutreachSenders, outreachInfo, setOutreachInfo } from "./outreach";

export {};

const OPEN: SenderStatus = { state: "open", me: "…400" };

interface World {
  t: Transport;
  calls: string[];
  setSender(s: SenderStatus): void;
  setFile(f: OutreachFile): void;
  failFirstGets(n: number, error: string): void;
  file(): OutreachFile;
}

function world(init: { sender?: SenderStatus; failGets?: string; failTimes?: number } = {}): World {
  let file: OutreachFile = { version: 1, sender: { local: {} }, acceptFrom: [], paused: false };
  let sender: SenderStatus = init.sender ?? OPEN;
  let failures = init.failTimes ?? 0;
  const failText = init.failGets;
  const calls: string[] = [];
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    calls.push(`${method} ${path}`);
    const url = new URL(path, "http://x");
    if (url.pathname === "/api/outreach" && method === "GET" && failText && failures > 0) {
      failures--;
      return Response.json({ error: failText }, { status: 500 });
    }
    if (url.pathname === "/api/outreach/senders") return Response.json({ senders: [] });
    if (url.pathname === "/api/outreach/sender/link" && method === "GET") return Response.json({ phase: "idle" });
    if (url.pathname === "/api/outreach/sender/link" && method === "POST") return Response.json({ phase: "waiting", mode: "qr", qr: "2@abcdefghijklmnop" });
    if (url.pathname === "/api/outreach/sender/link/cancel") return Response.json({ phase: "idle" });
    if (url.pathname === "/api/outreach" && method === "PUT") {
      const body = JSON.parse(String(req?.body)) as Partial<OutreachFile>;
      file = { ...file, ...body };
      return Response.json({ file, selected: "local", sender, protected: [], sandboxWarning: null, peers: [] });
    }
    if (url.pathname === "/api/outreach") {
      const sel = url.searchParams.get("sender") ?? "local";
      return Response.json({ file, selected: sel, sender, protected: [], sandboxWarning: null, peers: [] } satisfies OutreachInfo);
    }
    return Response.json({ error: "no route" }, { status: 404 });
  };
  return {
    t,
    calls,
    setSender: (s) => (sender = s),
    setFile: (f) => (file = f),
    failFirstGets: (n, e) => {
      failures = n;
      init.failGets = e;
    },
    file: () => file,
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const count = (w: World, prefix: string) => w.calls.filter((c) => c === prefix).length;

/** Open a staged screen as the component's onMount does, through the same DOM-free live wiring the screen calls. */
async function mounted(w: World) {
  openOutreach();
  setOutreachInfo(null);
  noteOutreachSenders({ list: [], loading: false, error: null });
  const staged = createForm(OUTREACH_FORM, w.t, plainCells);
  const paused = createForm(OUTREACH_PAUSED_FORM, w.t, plainCells);
  const sc = createOutreachScreen([staged, paused], w.t, plainCells);
  const handle = createOutreachLive(sc, { pollMs: 1e9 });
  await handle.open();
  await tick();
  return { staged, paused, sc, handle, dispose: () => handle.close() };
}

test("the two forms share one read as the screen opens: 3 requests (settings, roster, link), never 7", async () => {
  const w = world({});
  const { dispose } = await mounted(w);
  assert.equal(count(w, "GET /api/outreach"), 1, "the two forms read the route once");
  assert.equal(count(w, "GET /api/outreach/senders"), 1, "the roster is read once on open");
  assert.equal(w.calls.filter((c) => c.startsWith("GET /api/outreach/sender/link")).length, 1, "the link is read once on open");
  assert.equal(w.calls.length, 3, `opening reads 3 things, not 7: ${w.calls.join(" | ")}`);
  dispose();
});

test("the 5-second read is one settings read; it never re-reads the roster or the link; a real saved-file change re-reads the roster once", async () => {
  const w = world({});
  const { dispose, handle } = await mounted(w);
  const base = w.calls.length;
  handle.live();
  await tick();
  assert.deepEqual(w.calls.slice(base), ["GET /api/outreach"], "one settings read, nothing else");
  handle.live();
  await tick();
  assert.deepEqual(w.calls.slice(base), ["GET /api/outreach", "GET /api/outreach"], "same file: no roster read");
  // A save landed: the saved file changed (the component's saved-file memo calls watchFile) -> one roster read.
  const next = { ...outreachInfo()!, file: { ...outreachInfo()!.file, paused: true } };
  const text = JSON.stringify(next.file);
  handle.watchFile(text);
  handle.watchFile(text);
  await tick();
  assert.equal(count(w, "GET /api/outreach/senders"), 2, "the roster is read again once after the saved file changed");
  const afterSave = w.calls.length;
  handle.live();
  await tick();
  assert.equal(count(w, "GET /api/outreach/senders"), 2, "a live read of the same new file never re-reads the roster");
  assert.equal(w.calls.length, afterSave + 1);
  dispose();
});

test("while a link runs the 5-second read keeps going; the state is read at once after Link a Phone and after Cancel", async () => {
  const w = world({ sender: { state: "unpaired" } });
  const { dispose, sc, handle } = await mounted(w);
  w.setSender({ state: "linking" });
  const before = w.calls.length;
  await sc.actions["outreach.link-phone"]!.press(() => Promise.resolve(true));
  assert.deepEqual(
    w.calls.slice(before),
    ["POST /api/outreach/sender/link", "GET /api/outreach?sender=local"],
    "Link a Phone reads the state at once",
  );
  assert.equal(linkViewSignal()?.phase, "waiting");
  assert.equal(outreachInfo()?.sender.state, "linking");
  const n = w.calls.length;
  handle.live();
  await tick();
  assert.deepEqual(w.calls.slice(n), ["GET /api/outreach"], "the 5-second read goes on while a link runs");
  w.setSender({ state: "unpaired" });
  const m = w.calls.length;
  await sc.actions["outreach.link-phone#cancel"]!.press(() => Promise.resolve(true));
  assert.deepEqual(w.calls.slice(m), ["POST /api/outreach/sender/link/cancel", "GET /api/outreach?sender=local"], "Cancel reads the state at once");
  assert.equal(outreachInfo()?.sender.state, "unpaired");
  dispose();
});

test("a failed read is one failure for the two forms; after Try Again lands no banner stays and the paused form is read", async () => {
  const w = world({ failGets: "The outreach file isn't readable.", failTimes: 1 });
  const { staged, paused, handle, dispose } = await mounted(w);
  assert.equal(w.calls.filter((c) => c === "GET /api/outreach").length, 1, "one read, one failure");
  assert.equal(staged.loadError(), "The outreach file isn't readable.");
  assert.equal(paused.loadError(), staged.loadError(), "both forms know the same failure");
  // Kit item 85: PageView draws one banner for the failed forms and its one Try Again reads every failed form again,
  // sharing one read while it is on its way.
  const before = w.calls.filter((c) => c === "GET /api/outreach").length;
  await Promise.all([staged.load(), paused.load()]);
  await tick();
  assert.equal(w.calls.filter((c) => c === "GET /api/outreach").length, before + 1, "Try Again reads the two forms once, shared");
  assert.equal(staged.loadError(), null);
  assert.equal(paused.loadError(), null, "after Try Again no banner stays");
  assert.equal(paused.loaded(), true);
  assert.equal(paused.field("outreach.paused" as never).disabled(), null, "the paused switch is usable after one Try Again");
  dispose();
});

test("a write reads afresh, never the answer the open shared", async () => {
  const w = world({});
  const { staged, paused, dispose } = await mounted(w);
  assert.equal(count(w, "GET /api/outreach"), 1);
  // Change the file behind the screen, then save the paused switch: its pre-save read is a fresh GET and the PUT lands.
  w.setFile({ ...w.file(), paused: false });
  const before = w.calls.length;
  paused.field("outreach.paused" as never).pick(true);
  await paused.save();
  await tick();
  const added = w.calls.slice(before);
  assert.equal(added.filter((c) => c === "GET /api/outreach").length, 1, "the save reads the route afresh");
  assert.equal(added.filter((c) => c.startsWith("PUT /api/outreach")).length, 1);
  assert.equal(staged.loaded(), true);
  dispose();
});

test("the link read happens once per real managed-number change", async () => {
  const w = world({});
  const { dispose, sc, handle } = await mounted(w);
  assert.equal(w.calls.filter((c) => c.startsWith("GET /api/outreach/sender/link")).length, 1);
  const before = w.calls.length;
  await sc.manageButton("local:office").press();
  await handle.watchSelected(outreachInfo()?.selected ?? null);
  await tick();
  const added = w.calls.slice(before);
  assert.equal(added.filter((c) => c.startsWith("GET /api/outreach/sender/link")).length, 1, "one link read after Manage");
  await handle.watchSelected("local:office");
  assert.equal(w.calls.filter((c) => c.startsWith("GET /api/outreach/sender/link")).length, 2, "the same number again reads the link not again");
  dispose();
});

test("a real managed-number change clears the per-number visit state: the open confirms and the typed word", async () => {
  const w = world({});
  const { dispose, handle, sc } = await mounted(w);
  const unlink = sc.actions["outreach.unlink"]!;
  void unlink.press(() => new Promise<never>(() => {}));
  unlink.input("UNLINK");
  assert.ok(unlink.asking() !== null);
  assert.equal(unlink.typed(), "UNLINK");
  await handle.watchSelected("local:office");
  assert.equal(unlink.asking(), null, "the unlink confirm closes on a number change");
  assert.equal(unlink.typed(), "", "its typed word clears");
  dispose();
});

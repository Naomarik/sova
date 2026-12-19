// Settings → Hand-off defaults' hand-off settings route: no read after a save takes an answer from before it
// (src/lib/settings-forms/organizations.ts readBaton's sharing, ended at a write's start and at its finish). The form
// (createForm over its own form spec, no DOM, no Solid) over a transport whose answers the test hands out, so a read
// can be on its way when a save starts, asked during a save, or left unanswered when a save lands, while the file's
// value changes underneath it (60 → 77). Both ending lines are held: the start (a read on its way when the write
// begins is not shared with one asked after it) and the finish (a read asked during the save and unanswered when it
// lands is not shared with one asked after the save).
// Time (R6): well under a second: three small in-process form runs, no timers beyond a yield.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BatonSettings } from "../../shared/baton";
import type { Transport } from "../../shared/settings-kit";
import { ORGANIZATIONS_FORM, readBaton } from "./settings-forms/organizations";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";

const MB = 1024 * 1024;
const baton = (messagesMax: number): BatonSettings =>
  ({ messagesMax, photos: { enabled: true, perMessage: 4, maxBytes: 5 * MB, perConversation: 40 }, files: { maxBytes: 25 * MB } }) as BatonSettings;

type Sent = { method: string; body: unknown; respond: (res: Response) => void };

/** The hand-off settings' route, each request unanswered until the test answers it; reads are answered with the file
 * as it was when they were answered (an earlier answer may be older than a save that landed meanwhile). */
function wire() {
  const sent: Sent[] = [];
  const taken = new Set<Sent>();
  const t: Transport = (_path, init) =>
    new Promise<Response>((respond) => {
      sent.push({ method: init?.method ?? "GET", body: init?.body === undefined ? undefined : JSON.parse(String(init.body)), respond });
    });
  /** Waits for and takes the next request of a method not yet taken. */
  const waiting = async (method: string): Promise<Sent> => {
    for (;;) {
      const next = sent.find((r) => r.method === method && !taken.has(r));
      if (next) {
        taken.add(next);
        return next;
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  /** Requests of a method asked and not yet taken: the read a call just asked for, or none when it shared one. */
  const pending = (method: string): Sent[] => sent.filter((r) => r.method === method && !taken.has(r));
  const answer = (r: Sent, file: BatonSettings) => r.respond(Response.json(file));
  return { t, waiting, pending, answer };
}

test("a read on its way when a save starts: a read asked after the save answers the new value", async () => {
  const { t, waiting, answer } = wire();
  const form = createForm(ORGANIZATIONS_FORM, t, plainCells);
  let file = baton(60);
  const loading = form.load();
  answer(await waiting("GET"), file);
  await loading;
  form.field("organizations.messages-max").input("77");

  const early = readBaton(t); // a read already on its way when the save starts
  const earlyReq = await waiting("GET");
  const saving = form.save(); // the save's own fresh read shares the read on its way: one request
  answer(earlyReq, file);
  const put = await waiting("PUT");
  file = baton(77);
  answer(put, file);
  assert.equal((await saving).status, "saved");
  assert.equal((await early).messagesMax, 60, "the read from before the save answered what the file held then");
  const after = readBaton(t);
  answer(await waiting("GET"), file);
  assert.equal((await after).messagesMax, 77, "the read asked after the save answers the value the file holds now");
});

test("a read on its way when the write starts is not shared with a read asked after it", async () => {
  const { t, waiting, pending } = wire();
  const form = createForm(ORGANIZATIONS_FORM, t, plainCells);
  let file = baton(60);
  const loading = form.load();
  (await waiting("GET")).respond(Response.json(file));
  await loading;
  form.field("organizations.messages-max").input("77");

  const held = readBaton(t); // a read already on its way when the save starts
  const preSave = await waiting("GET");
  // As the save's fresh read gets this answer, another read is asked: one is on its way when the write begins.
  void held.then(() => void readBaton(t));
  const saving = form.save();
  preSave.respond(Response.json(file));
  const beforeWrite = await waiting("GET");
  const put = await waiting("PUT");
  const during = readBaton(t); // asked after the write started
  const own = pending("GET");
  // The write lands with 77 while the read from before it is still unanswered; the read asked after the write began
  // gets its own request (77), never the one from before the save (60).
  file = baton(77);
  put.respond(Response.json(file));
  for (const r of own) r.respond(Response.json(file));
  beforeWrite.respond(Response.json(baton(60)));
  assert.equal((await during).messagesMax, 77, "a read asked after the write began answers the new value, never the read from before the save");
  assert.equal((await saving).status, "saved");
});

test("a read asked during a save and unanswered when it lands is not shared with a read asked after it", async () => {
  const { t, waiting, pending } = wire();
  const form = createForm(ORGANIZATIONS_FORM, t, plainCells);
  let file = baton(60);
  const loading = form.load();
  (await waiting("GET")).respond(Response.json(file));
  await loading;
  form.field("organizations.messages-max").input("77");

  const saving = form.save();
  (await waiting("GET")).respond(Response.json(file)); // the save's own fresh read: 60
  const put = await waiting("PUT");
  const mid = readBaton(t); // asked while the save is on its way
  const midReq = await waiting("GET"); // still unanswered when the save lands
  file = baton(77);
  put.respond(Response.json(file));
  assert.equal((await saving).status, "saved");

  const after = readBaton(t); // a read asked after the save
  const own = pending("GET");
  for (const r of own) r.respond(Response.json(file));
  midReq.respond(Response.json(baton(60)));
  assert.equal((await after).messagesMax, 77, "the read asked after the save answers the file's new value, never the read from during the save");
  assert.equal((await mid).messagesMax, 60, "the read asked during the save keeps its own answer");
});

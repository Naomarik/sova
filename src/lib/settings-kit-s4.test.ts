// Run: pnpm test -- src/lib/settings-kit-s4.test.ts
// Desk 6 S4 (Overseer): a form may declare `rereadAfterFailedSave: true` (plain data, shared/settings-kit/field.ts
// FormSpec): a write that fails outright re-reads through the form's own spec.read and settles as the partial path
// does, so master's post-failure refresh keeps its request count (Overseer's one staged form reads two routes:
// GET, GET, PUT, GET, GET = 5 requests; without the flag a plain failed save stays 3: GET, GET, PUT). The save error
// and its page banner survive the re-read; a failed re-read leaves the last read standing.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const pageMod = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const SETTINGS_ROUTE = "/api/settings/overseer";
const NOTES_ROUTE = "/api/overseer/notes";

/** Overseer's one staged form modelled over its two routes: read = GET settings + GET notes, write = PUT settings. */
function overseerLike(opts: { reread?: boolean; failReadAfterPut?: boolean } = {}) {
  const server = { running: 10, pair: 80 as number | null };
  const requests: string[] = [];
  let putFailed = false;
  const t: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    requests.push(`${method} ${path}`);
    if (method === "PUT") {
      putFailed = true;
      return new Response(JSON.stringify({ error: "disk full settings" }), { status: 500 });
    }
    if (opts.failReadAfterPut === true && putFailed) return new Response("down", { status: 503 });
    if (path === SETTINGS_ROUTE) return Response.json({ caps: { concurrentSessions: server.running } });
    return Response.json({ pairNotesEachWay: server.pair });
  };
  const spec: FormSpec<"overseer.running-at-once" | "overseer.pair-notes"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.running-at-once", "overseer.pair-notes"],
    ...(opts.reread === true ? { rereadAfterFailedSave: true as const } : {}),
    read: async (tr) => {
      const [s, n] = await Promise.all([tr(SETTINGS_ROUTE), tr(NOTES_ROUTE)]);
      if (!s.ok || !n.ok) throw new Error("couldn't read the Overseer settings");
      const sj = (await s.json()) as { caps: { concurrentSessions: number } };
      const nj = (await n.json()) as { pairNotesEachWay: number | null };
      return { values: { "overseer.running-at-once": sj.caps.concurrentSessions, "overseer.pair-notes": nj.pairNotesEachWay } };
    },
    write: async (tr, next) => {
      const r = await tr(SETTINGS_ROUTE, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
      if (!r.ok) return { ok: false, outcome: "failed", message: "disk full settings", partial: false };
      return { ok: true, read: { values: next } };
    },
  };
  return { spec, server, requests, t };
}

test("S4: a plain failed save makes 3 requests today and 5 with rereadAfterFailedSave (GET, GET, PUT, GET, GET)", async () => {
  const plain = overseerLike();
  const form = createForm(plain.spec, plain.t, plainCells);
  await form.load();
  plain.requests.length = 0;
  form.field("overseer.running-at-once").input("20");
  const out = await form.save();
  assert.equal(out.status, "failed", "the write failed outright");
  assert.deepEqual(
    plain.requests,
    ["GET /api/settings/overseer", "GET /api/overseer/notes", "PUT /api/settings/overseer"],
    "without the flag a plain failed save keeps today's 3 requests",
  );
  const flagged = overseerLike({ reread: true });
  const rereadForm = createForm(flagged.spec, flagged.t, plainCells);
  await rereadForm.load();
  flagged.requests.length = 0;
  rereadForm.field("overseer.running-at-once").input("20");
  const rereadOut = await rereadForm.save();
  assert.equal(rereadOut.status, "failed", "the write failed outright");
  assert.deepEqual(
    flagged.requests,
    ["GET /api/settings/overseer", "GET /api/overseer/notes", "PUT /api/settings/overseer", "GET /api/settings/overseer", "GET /api/overseer/notes"],
    "with the flag a plain failed save re-reads both routes once: master's 5 (GET, GET, PUT, GET, GET)",
  );
});

test("S4: the save error and its page banner survive the re-read; the edit stays and an untouched field follows the fresh read", async () => {
  const w = overseerLike({ reread: true });
  const form = createForm(w.spec, w.t, plainCells);
  await form.load();
  // Meanwhile the server's other route changed (what the person didn't edit follows it after the failed save).
  w.server.pair = 55;
  form.field("overseer.running-at-once").input("20");
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.equal(form.error()?.message, "disk full settings", "the save error survives the re-read");
  assert.equal(form.field("overseer.running-at-once").value(), 20, "the edit stays staged");
  assert.ok(form.field("overseer.running-at-once").dirty(), "it is still an edit");
  assert.equal(form.field("overseer.running-at-once").saved(), 10, "the edited field's saved value stands at the last read");
  assert.equal(form.field("overseer.pair-notes").saved(), 55, "an untouched field followed the fresh read (55)");
  assert.equal(form.field("overseer.pair-notes").value(), 55, "and its draft too");
  assert.ok(!form.field("overseer.pair-notes").dirty(), "not an edit");
  const page = { screen: "overseer", sections: [{ id: "overseer-limits", title: "Limits", items: [{ row: "overseer.running-at-once" }] }] } as never;
  const rendered = html(() =>
    pageMod.PageView({
      page,
      forms: [form],
      words: { readFailed: "Couldn't load the Overseer settings.", readUnchanged: "Nothing was changed.", saveFailed: "Couldn't save the Overseer settings.", saveUnchanged: "Your saved settings are unchanged." },
    }),
  );
  assert.match(rendered, /data-item="frame:overseer#save-error"/, "the save-failed banner is still drawn after the re-read");
  assert.match(rendered, /Couldn't save the Overseer settings\./, "with the screen's save-failed title");
  assert.match(rendered, /disk full settings\. Your saved settings are unchanged\./, "and the server's reason plus the unchanged sentence");
});

test("S4: a plain failed save whose re-read also fails leaves the last read standing, with the error and draft kept", async () => {
  const w = overseerLike({ reread: true, failReadAfterPut: true });
  const form = createForm(w.spec, w.t, plainCells);
  await form.load();
  w.requests.length = 0;
  form.field("overseer.running-at-once").input("20");
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.equal(form.error()?.message, "disk full settings", "the save error stays");
  assert.equal(form.field("overseer.running-at-once").saved(), 10, "the last read stands after a failed re-read");
  assert.equal(form.field("overseer.running-at-once").value(), 20, "the edit stays staged");
  assert.ok(form.field("overseer.running-at-once").dirty());
  assert.equal(form.field("overseer.pair-notes").saved(), 80, "the untouched field keeps the last read too");
  assert.deepEqual(
    w.requests,
    ["GET /api/settings/overseer", "GET /api/overseer/notes", "PUT /api/settings/overseer", "GET /api/settings/overseer", "GET /api/overseer/notes"],
    "it still tried the re-read once",
  );
});

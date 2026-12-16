// Run: pnpm test:int server/list-top-view.integration.test.ts
// The program of an extension's drawing at the top of the session list, over the real routes (a real esbuild build):
// a file of its `dist` only, only while the code is what you approved, one kept per extension; and the yes that lets the
// drawing run the extension's commands: your own page's alone to give, apart from its cards', forgotten when it is removed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-list-top-view-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
delete process.env.SOVA_EXTENSIONS_FILE;
mkdirSync(join(root, "agent", "sova"), { recursive: true });
mkdirSync(join(root, "agent", "sessions"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const gate = await import("./extension-gate");
const fp = await import("./extension-fingerprint");
const { pageHeaders } = await import("./testing/page");
const { removeExtension } = await import("./extension-loader");
const { resetCardViewsForTest } = await import("./card-views");
after(() => resetCardViewsForTest());

const put = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const folder = join(root, "ext");
const dist = join(folder, "dist");
put(join(dist, "index.html"), "<p>");
put(join(dist, "bars.tsx"), `import { listTop, mount } from "sova:list-top"; mount(() => <b>{String(listTop.data())} one</b>);`);
put(join(dist, "two.js"), "globalThis.two = 1;");
put(join(folder, "server.mjs"), "globalThis.secret = 1;");
put(join(dist, "reach.js"), `import "../server.mjs";`);
symlinkSync(join(folder, "server.mjs"), join(dist, "link.js"));
put(join(folder, "sova-extension.json"), "{}");
const entry = { id: "builds", title: "Builds", folder, dist, screens: ["list-top"] };
put(join(root, "agent", "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [entry] }));

function approve() {
  const folders = fp.codeFoldersOf(entry);
  const e = gate.entryHash(entry);
  const code = fp.codeHashNow(folders);
  const sig = fp.codeSigNow(folders);
  gate.recordApproval("builds", { version: gate.versionOf(e, code), entry: e, code, sig });
  gate.setCodeReading("builds", { sig, code });
}
gate.migrateTrust(() => ({}));
approve();

const view = async (path: string, id = "builds") => {
  const r = await app.request(`/api/extensions/${id}/list-top-view?view=${encodeURIComponent(path)}`, { headers: pageHeaders() });
  return { status: r.status, ...((await r.json()) as { ok?: boolean; hash?: string; error?: string; code?: string }) };
};
const trust = (owner: string, on: boolean, headers = pageHeaders()) => app.request("/api/session-cards/trust", { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ owner, on }) });
const trusted = async () => {
  const t = (await (await app.request("/api/session-cards/trust?ext=builds", { headers: pageHeaders() })).json()) as { trusted: boolean; drawing: boolean };
  return { cards: t.trusted, drawing: t.drawing };
};

test("a file of its dist is built with the list's toolkit; nothing outside it is", { timeout: 60_000 }, async () => {
  const ok = await view("bars.tsx");
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.match(ok.code!, /only in a drawing at the top of the session list/, "its toolkit is in it");
  for (const p of ["../server.mjs", "/etc/hostname", "a\\b.js", "https://example.com/x.js", ""]) assert.equal((await view(p)).status, 400, p);
  for (const p of ["link.js", "none.js", "."]) assert.deepEqual([(await view(p)).hash, (await view(p)).code], ["missing", undefined], p);
  const reach = await view("reach.js");
  assert.equal(reach.ok, false);
  assert.match(reach.error!, /outside/);
  assert.equal((await view("bars.tsx", "nobody")).hash, "uninstalled");
});

test("changed code isn't handed out until it is approved", { timeout: 60_000 }, async () => {
  assert.equal((await view("two.js")).ok, true);
  put(join(dist, "two.js"), "globalThis.two = 'edited';");
  const changed = await view("two.js");
  // Before the pass that marks it changed: the build still has the old code, or is refused. Never the new one.
  assert.ok(!changed.code?.includes("edited"), JSON.stringify(changed));
  resetCardViewsForTest();
  assert.deepEqual([(await view("two.js")).ok, (await view("two.js")).hash], [false, "changed"]);
  assert.equal((await view("bars.tsx")).hash, "changed", "nor any other file of the changed code");
  approve();
  assert.match((await view("two.js")).code!, /edited/);
});

test("only your page gives the drawing's yes; it is the drawing's alone, and goes with the extension", async () => {
  assert.deepEqual(await trusted(), { cards: false, drawing: false });
  for (const headers of [{}, { authorization: "Bearer nobody" }, { ...pageHeaders(), "x-sova-caller": "chat:x" }] as Record<string, string>[]) {
    const r = await trust("list-top:builds", true, headers as never);
    assert.notEqual(r.status, 200, JSON.stringify(headers));
  }
  assert.deepEqual(await trusted(), { cards: false, drawing: false });
  assert.equal((await trust("list-top:builds", true)).status, 200);
  assert.deepEqual(await trusted(), { cards: false, drawing: true }, "its cards aren't trusted by it");
  await trust("list-top:builds", false);
  await trust("ext:builds", true);
  assert.deepEqual(await trusted(), { cards: true, drawing: false }, "nor it by theirs");
  await trust("list-top:builds", true);
  await removeExtension("builds", false);
  assert.deepEqual(await trusted(), { cards: false, drawing: false });
});

// Run: pnpm test -- src/lib/settings-kit-extensions-card.test.ts
// Settings → Extensions: every card's Remove and its confirm's Remove are named "Remove <title>" for assistive tech
// (Kit item 82 ButtonRowProps.name), while the visible label stays "Remove"; a test of the rendered screen over the
// screen's own live factory with two extensions (Notes, Tasks), Notes' confirm open.
// Development mode as drawn, over the same screen: its switch, its line, its chip and its row's lines; read-only through
// another computer; its tick in the reviews that offer it.
// Time (R6): the first run in a fresh checkout compiles the screen's TSX for Solid's SSR build (shared kit compile);
// later runs reuse .cache/settings-kit-ssr by content hash.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compileSsr, loadR1Screen } from "./settings-kit/r1.test.helper";
import { createExtensionsLive } from "./extensions-screen";
import { installedInfo, rowOf, SAMPLE_REVIEW } from "./extensions-states.test.helper";
import { EXTENSIONS_FORM } from "./settings-forms/extensions";
import { PAGE } from "./settings-pages/extensions";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("./extensions-r1.test.helper.tsx", import.meta.url);
const loaded = await loadR1Screen("extensions", {
  component: componentUrl,
  words: "EXTENSIONS_WORDS",
  views: "EXTENSIONS_VIEWS",
  editors: "EXTENSIONS_EDITORS",
  states: "EXTENSIONS_STATES",
});
type HelperModule = {
  makeExtensionsViews(source: ReturnType<typeof createExtensionsLive>["source"]): Readonly<Record<string, () => unknown>>;
  makeExtensionsEditors(source: ReturnType<typeof createExtensionsLive>["source"]): Readonly<Record<string, unknown>>;
};
const helper = (await import(pathToFileURL(compileSsr(fileURLToPath(componentUrl))).href)) as HelperModule;

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

/** The screen over one list answer, as its page draws it. */
async function drawn(info: ReturnType<typeof installedInfo>, setup?: (live: ReturnType<typeof createExtensionsLive>) => void): Promise<string> {
  const transport = async (path: string, init?: { method?: string }): Promise<Response> =>
    !init?.method && path === "/api/extensions/installed" ? Response.json(info) : new Response("no route", { status: 404 });
  const live = createExtensionsLive({ transport, cells: plainCells, fetchInstalled: async () => info, updates: async () => null, every: () => () => {}, announce: () => {}, openGeneralServer: () => {} });
  live.noteAnswer(info);
  setup?.(live);
  const form = createForm(EXTENSIONS_FORM, transport, plainCells);
  await form.load();
  const out = html(() => loaded.PageView({ page: PAGE, forms: [form], words: loaded.words, views: helper.makeExtensionsViews(live.source), editors: helper.makeExtensionsEditors(live.source) }));
  live.dispose();
  return out;
}
const LIVE_LINE = "Edits to this folder go live without your review, new requests included: commands, places on Sova's screens, reading your chats, refusing agents' edits and seeing who edits which file. Modes you approved change too, with what they tell the agent; one you haven't approved still asks. Anything that can write the folder can change what runs as you.";
const text = (out: string) => out.replace(/<[^>]*>/g, " ").replace(/&#39;|&#x27;/g, "'").replace(/\s+/g, " ");
const count = (out: string, part: string) => out.split(part).length - 1;

test("Development mode on a row: the switch and what it means wherever it can be set; the chip and the lines only while it is on, in every state", async () => {
  const on = { on: true, lastChange: new Date(Date.now() - 5 * 60_000).toISOString(), line: "Its program's code changed. It runs at the next reload." };
  const running = await drawn(installedInfo([
    rowOf("running", { on: true, linkTrust: false, dev: on }),
    rowOf("running", { key: "tasks", title: "Tasks", on: true, linkTrust: false, dev: { on: false } }),
    rowOf("waiting", { key: "wait", title: "Wait" }),
  ]));
  assert.equal(count(running, 'aria-label="Development mode for '), 2, "none on a row that can't have it");
  assert.equal(count(text(running), LIVE_LINE), 2);
  assert.equal(count(running, 'data-item="extensions.dev-mode#chip"'), 1);
  assert.match(text(running), /Last edit 5m ago\./);
  assert.match(text(running), /Its program's code changed\. It runs at the next reload\./);
  assert.equal(count(text(running), "Off while development mode is on."), 1);

  for (const state of ["off", "stopped", "folder-not-found", "starting"] as const) {
    const out = await drawn(installedInfo([rowOf(state, { dev: { on: true } })]));
    assert.match(out, /aria-label="Development mode for Notes"/, state);
    assert.match(text(out), /No edits yet\./, state);
  }

  const through = await drawn(installedInfo([rowOf("running", { on: true, linkTrust: false, dev: on })], { through: "laptop" }));
  assert.equal(count(through, 'aria-label="Development mode for '), 0, "read-only from another computer");
  assert.equal(count(through, 'data-item="extensions.dev-mode#chip"'), 1, "and still said");
});

test("a renamed extension's switches all say its new name, though the page was open before", async () => {
  await drawn(installedInfo([rowOf("running", { key: "renamed", title: "Trial", on: true, linkTrust: false, dev: { on: true } })]));
  const out = await drawn(installedInfo([rowOf("running", { key: "renamed", title: "Trial Two", on: true, linkTrust: false, dev: { on: true } })]));
  assert.match(text(out), /Turn on Trial Two/);
  assert.match(text(out), /Let Trial Two link computers without asking/);
  assert.match(out, /aria-label="Development mode for Trial Two"/);
  assert.doesNotMatch(text(out), /Trial (?!Two)/);
});

test("the review offers Development mode, unticked and with what it means, at Install and at Approve, never for a chosen folder", async () => {
  for (const mode of ["install", "approve", "folder"] as const) {
    const out = await drawn(installedInfo([]), (live) => live.setAdd({ step: "review", mode, review: SAMPLE_REVIEW, folder: "/home/me/x", forId: "notes" }));
    const at = out.indexOf('data-item="extensions.approve#dev-mode"');
    assert.equal(at >= 0, mode !== "folder", mode);
    if (at < 0) continue;
    const box = /<input[^>]*>/.exec(out.slice(at))![0];
    assert.match(box, /type="checkbox"/);
    assert.doesNotMatch(box, /\schecked(?=[\s>])|checked="true"/, `${mode}: unticked`);
    assert.ok(text(out).includes(`Turn on development mode ${LIVE_LINE}`), mode);
  }
});

test("each card's Remove and the confirm's Remove are named Remove <title>, with the visible label Remove", async () => {
  const notes = rowOf("running", { key: "notes", id: "notes", title: "Notes", on: true, linkTrust: false });
  const tasks = rowOf("running", { key: "tasks", id: "tasks", title: "Tasks", folder: "/home/me/extensions/tasks", on: true, linkTrust: false });
  const info = installedInfo([notes, tasks]);
  const transport = async (path: string, init?: { method?: string }): Promise<Response> =>
    !init?.method && path === "/api/extensions/installed" ? Response.json(info) : new Response("no route", { status: 404 });
  const live = createExtensionsLive({
    transport,
    cells: plainCells,
    fetchInstalled: async () => info,
    updates: async () => null,
    every: () => () => {},
    announce: () => {},
    openGeneralServer: () => {},
  });
  live.noteAnswer(info);
  const form = createForm(EXTENSIONS_FORM, transport, plainCells);
  await form.load();
  const removing = live.source.pressRemove(notes);
  assert.equal(live.source.rowUi("notes").confirm, true, "Notes' Remove confirm is open");
  const out = html(() =>
    loaded.PageView({
      page: PAGE,
      forms: [form],
      words: loaded.words,
      views: helper.makeExtensionsViews(live.source),
      editors: helper.makeExtensionsEditors(live.source),
    }),
  );
  // Kit 125: ButtonRow's root carries the action's mark; its opener is the first <button> inside that marked root.
  const openers = (mark: string): { tag: string; at: number }[] => {
    const found: { tag: string; at: number }[] = [];
    for (let at = out.indexOf(`data-item="${mark}"`); at >= 0; at = out.indexOf(`data-item="${mark}"`, at + 1)) {
      const start = out.indexOf("<button", at);
      if (start < 0) continue;
      const close = out.indexOf(">", start);
      if (close > start) found.push({ tag: out.slice(start, close + 1), at: start });
    }
    return found;
  };
  const opener = (mark: string): string => {
    const hit = openers(mark)[0];
    assert.ok(hit, `a ${mark} button is drawn`);
    return hit.tag;
  };
  const textOf = (at: number): string => {
    const open = out.indexOf(">", at);
    return out.slice(open + 1, out.indexOf("</button>", open)).replace(/<[^>]*>/g, "").trim();
  };
  const cardRemove = openers("extensions.remove");
  assert.equal(cardRemove.length, 2, "one Remove per card");
  for (const [i, title] of ["Notes", "Tasks"].entries()) {
    const hit = cardRemove[i]!;
    assert.match(hit.tag, new RegExp(`\\saria-label="Remove ${title}"`), `card ${title}'s Remove is named Remove ${title}`);
    assert.equal(textOf(hit.at), "Remove", "the visible label stays Remove");
  }
  const confirmAt = openers("extensions.remove#confirm-button")[0]!.at;
  const confirm = opener("extensions.remove#confirm-button");
  assert.match(confirm, /\saria-label="Remove Notes"/, "the confirm's Remove is named Remove Notes");
  assert.equal(textOf(confirmAt), "Remove", "the confirm's visible label stays Remove");
  live.source.replyConfirm("notes", false);
  await removing;
  live.dispose();
});

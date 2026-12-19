// Run: pnpm test -- src/lib/settings-kit-disclosure.test.ts
// Item 87: a fact part's disclosure (general.version#built-in-notes). createDisclosure
// (src/lib/settings-kit/disclosures.ts) and DisclosureRow (src/components/form/disclosure-row.tsx):
// the row is drawn only while offered, names its disabled reason as the button's description, and its
// press reads the document through the transport once, opens the reading window (markdown-viewer.ts
// openMarkdown, opener passed so focus returns) and, on a failed read, says today's toast words. No save.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DisclosureDoc, Transport } from "../../shared/settings-kit";
import { SETTINGS } from "../../shared/settings/index";
import { closeMarkdown, markdownViewer } from "./markdown-viewer";
import { createDisclosure } from "./settings-kit/disclosures";
import { dismissToast, toasts } from "./ui-state";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const row = await importSsr(new URL("../components/form/disclosure-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);
const FAILED = "Couldn't read the release notes.";

/** A stand-in for the screen's read: GET /api/updates/notes over the page's transport. */
const notesRead = async (t: Transport): Promise<DisclosureDoc> => {
  const res = await t("/api/updates/notes");
  if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? "No notes.");
  const body = (await res.json()) as { title: string; subtitle?: string; markdown: string };
  return { title: body.title, ...(body.subtitle !== undefined ? { subtitle: body.subtitle } : {}), markdown: body.markdown };
};

test("createDisclosure: carries the fact part and its plain words; offered and disabled follow the screen; reads the doc over the transport once per read and saves nothing", async () => {
  const decl = SETTINGS["general.version"];
  const calls: { path: string; method: string }[] = [];
  const t: Transport = async (path, init) => {
    calls.push({ path, method: init?.method ?? "GET" });
    return Response.json({ title: "Release notes", subtitle: "v0.42.0", markdown: "# Notes", url: null });
  };
  const binding = createDisclosure(decl, "built-in-notes", notesRead, t, { label: "Release Notes", failed: FAILED });
  assert.equal(binding.decl, decl);
  assert.equal(binding.part, "built-in-notes");
  assert.equal(binding.label, "Release Notes");
  assert.equal(binding.failed, FAILED);
  assert.equal(binding.offered(), true, "offered unless the screen says otherwise");
  assert.equal(binding.disabled(), null, "enabled unless the screen says otherwise");
  assert.equal(calls.length, 0, "making the binding reads nothing");
  const doc = await binding.read();
  assert.deepEqual(doc, { title: "Release notes", subtitle: "v0.42.0", markdown: "# Notes" });
  assert.deepEqual(calls, [{ path: "/api/updates/notes", method: "GET" }], "one GET, no write");
  await binding.read();
  assert.equal(calls.length, 2, "each call reads once again");
  assert.ok(calls.every((c) => c.method === "GET" && c.path === "/api/updates/notes"), "nothing is saved: only the notes GET");
  let offered = false;
  const hidden = createDisclosure(decl, "built-in-notes", notesRead, t, { label: "Release Notes", failed: FAILED, offered: () => offered });
  assert.equal(hidden.offered(), false);
  offered = true;
  assert.equal(hidden.offered(), true, "offered follows the screen's read");
  let reason: string | null = "Checks are off on this server.";
  const held = createDisclosure(decl, "built-in-notes", notesRead, t, { label: "Release Notes", failed: FAILED, disabled: () => reason });
  assert.equal(held.disabled(), "Checks are off on this server.");
  reason = null;
  assert.equal(held.disabled(), null);
});

test("createDisclosure: a failed notes read rejects in the server's words", async () => {
  const t: Transport = async () => Response.json({ error: "Release notes aren't built here." }, { status: 404 });
  const binding = createDisclosure(SETTINGS["general.version"], "built-in-notes", notesRead, t, { label: "Release Notes", failed: FAILED });
  await assert.rejects(() => binding.read(), /Release notes aren't built here\./);
});

test("DisclosureRow: drawn only while offered, the button carries the fact part's mark and its plain label", async () => {
  const decl = SETTINGS["general.version"];
  const t: Transport = async () => Response.json({});
  let offered = false;
  const binding = createDisclosure(decl, "built-in-notes", notesRead, t, { label: "Release Notes", failed: FAILED, offered: () => offered });
  assert.equal(html(() => row.DisclosureRow({ disclosure: binding })), "", "not offered: nothing drawn");
  offered = true;
  const out = html(() => row.DisclosureRow({ disclosure: binding }));
  assert.match(out, /^<div class="field row-disclosure" data-row="general\.version#built-in-notes"/);
  assert.match(out, /<button[^>]*type="button"[^>]*class="button button-sm"[^>]*data-item="general\.version#built-in-notes"[^>]*>Release Notes<\/button>/);
  assert.ok(!hasDisabled(out, "button"), "enabled once offered");
  assert.equal(attr(out, "button", "aria-busy"), undefined);
  assert.equal(attr(out, "button", "title"), undefined, "no tooltip left out");
  assert.equal(attr(out, "button", "aria-describedby"), undefined, "no reason when it can be pressed");
  assert.doesNotMatch(out, /row-why/);
});

test("DisclosureRow: a disabled reason is the button's description only (item 77 pattern), and the title is plain data (item 95)", async () => {
  const t: Transport = async () => Response.json({});
  const binding = createDisclosure(SETTINGS["general.version"], "built-in-notes", notesRead, t, {
    label: "Release Notes",
    failed: FAILED,
    disabled: () => "Checks are off on this server.",
  });
  const out = html(() => row.DisclosureRow({ disclosure: binding, title: "Read this copy's built-in notes" }));
  assert.ok(hasDisabled(out, "button"));
  assert.equal(attr(out, "button", "aria-describedby"), "disclosure-general.version#built-in-notes-why");
  assert.match(out, /<span class="visually-hidden row-why" id="disclosure-general\.version#built-in-notes-why">Checks are off on this server\.<\/span>/);
  assert.doesNotMatch(out, /class="field-hint row-why"/, "no visible line");
  assert.equal(attr(out, "button", "title"), "Read this copy's built-in notes");
  assert.match(out, />Release Notes<\/button>/);
});

test("runDisclosure (the press): reads once, opens the reading window with the doc and the opener; nothing is saved", async () => {
  let reads = 0;
  const t: Transport = async (path, init) => {
    assert.equal(path, "/api/updates/notes");
    assert.equal(init?.method ?? "GET", "GET");
    reads++;
    return Response.json({ title: "Release notes", subtitle: "v0.42.0", markdown: "# Notes\n\n- one", url: null });
  };
  const binding = createDisclosure(SETTINGS["general.version"], "built-in-notes", notesRead, t, { label: "Release Notes", failed: FAILED });
  const opener = { id: "notes-button" } as unknown as HTMLElement;
  closeMarkdown();
  assert.equal(await row.runDisclosure(binding, opener), "opened");
  assert.equal(reads, 1, "one read");
  const doc = markdownViewer();
  assert.ok(doc, "the reading window opened");
  assert.equal(doc.title, "Release notes");
  assert.equal(doc.subtitle, "v0.42.0");
  assert.equal(doc.markdown, "# Notes\n\n- one");
  assert.equal(doc.opener, opener, "focus returns to the button that opened it");
  assert.equal(doc.view, "rendered");
  assert.deepEqual(doc.shape, { kind: "markdown", body: "# Notes\n\n- one" }, "rendered markdown, as today");
  closeMarkdown();
});

test("runDisclosure: a failed read says today's toast (<failed> <reason sentence>) and opens no reading window", async () => {
  for (const t of toasts()) dismissToast(t.id);
  const failing = (reason: string): Transport => async () => Response.json({ error: reason }, { status: 500 });
  const one = createDisclosure(SETTINGS["general.version"], "built-in-notes", notesRead, failing("the notes file is gone"), { label: "Release Notes", failed: FAILED });
  closeMarkdown();
  assert.equal(await row.runDisclosure(one, null), "failed");
  assert.equal(markdownViewer(), null, "no reading window on a failed read");
  assert.equal(toasts().at(-1)?.text, "Couldn't read the release notes. the notes file is gone.");
  const two = createDisclosure(SETTINGS["general.version"], "built-in-notes", notesRead, failing("Release notes aren't built here."), { label: "Release Notes", failed: FAILED });
  assert.equal(await row.runDisclosure(two, null), "failed");
  assert.equal(toasts().at(-1)?.text, "Couldn't read the release notes. Release notes aren't built here.", "a reason that already ends a sentence keeps one period");
});

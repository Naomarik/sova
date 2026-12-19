// Run: pnpm test -- src/lib/settings-rows-key-recorder.test.ts
// Item 100: the key-recorder row (src/components/form/key-recorder.tsx) over a part binding (a composite's part),
// rendered with Solid's SSR build. The capture rules themselves are driven DOM-free in
// src/lib/settings-kit/key-recorder.test.ts; here the row's drawing for each state: the button's current chord,
// accessible name, title, marks, Changed word, problem, disabled reason, unread state and copy as plain data.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { FormSpec, PartSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const row = await importSsr(new URL("../components/form/key-recorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);

const GW = "public-links.gateway" as const;
type Whole = { chord?: string | null } | null;

/** A part of public-links.gateway holding a chord string or null (as Keyboard's per-action key part will). */
const CHORD_PART: PartSpec<Whole, string | null> = {
  key: "session.new",
  label: "New session",
  kind: "text",
  read: (whole) => whole?.chord ?? null,
  toValue: (whole, part) => ({ ...(whole ?? {}), chord: part }),
};

/** A form over the composite, read with `chord` stored; `load` false leaves it unread. */
async function form(chord: string | null = null, load = true) {
  const spec: FormSpec<typeof GW> = {
    screen: "public-links",
    label: "Public links",
    save: "staged",
    settings: [GW],
    read: async () => ({ values: { [GW]: { chord } } }) as never,
    write: async () => ({ ok: true, read: { values: { [GW]: { chord } } } }) as never,
  };
  const f = createForm(spec, (async () => new Response("{}")) as Transport, plainCells, { outside: () => "self" });
  if (load) await f.load();
  return { f, part: f.part(GW, CHORD_PART) };
}

describe("item 100: the key-recorder row", () => {
  test("no key: the part's label, a button saying No key, its current key in its accessible name, and Click to record", async () => {
    const { part } = await form(null);
    const out = html(() => row.KeyRecorderRow({ field: part }));
    assert.match(out, /^<div class="field row-key" data-item="public-links\.gateway#session\.new"/);
    assert.match(out, /<span class="field-label" id="setting-public-links\.gateway#session\.new-label">New session<\/span>/);
    const button = /<button[\s\S]*?<\/button>/.exec(out)![0];
    assert.match(button, /type="button"/);
    assert.match(button, /class="button button-sm kb-key kb-key-none"/);
    assert.match(button, /aria-pressed="false"/);
    assert.equal(attr(out, "button", "aria-label"), "Change the key for New session (now no key)");
    assert.equal(attr(out, "button", "title"), "Click, then press the new key");
    assert.equal(attr(out, "button", "aria-invalid"), undefined);
    assert.equal(attr(out, "button", "aria-describedby"), "setting-public-links.gateway#session.new-hint");
    assert.ok(!hasDisabled(out, "button"));
    assert.match(button, />No key<\/button>/);
    // The hint line is the row's when placeholder; with no hint there is no #applies mark, and no problem, why or Changed.
    assert.match(out, /<span class="row-applies"><span class="row-when" data-when="public-links\.gateway#session\.new"><\/span><\/span>/);
    assert.doesNotMatch(out, /#applies|field-error|row-why|Changed/);
  });

  test("holding a chord: the button shows the formatted chord (and its name says it), not the no-key look; the button carries the screen's mark when given", async () => {
    const { part } = await form("Alt+N");
    const out = html(() => row.KeyRecorderRow({ field: part, buttonMark: "keyboard.sets#entry" }));
    assert.match(out, /<button[^>]*class="button button-sm kb-key"[^>]*>Alt\+N<\/button>/);
    assert.equal(attr(out, "button", "aria-label"), "Change the key for New session (now Alt+N)");
    assert.equal(attr(out, "button", "data-item"), "keyboard.sets#entry");
    // A modifier chord off a Mac formats as Ctrl; the part's own value is unchanged.
    const { part: mod } = await form("Mod+K");
    const ctrl = html(() => row.KeyRecorderRow({ field: mod }));
    assert.match(ctrl, />Ctrl\+K<\/button>/);
    assert.equal(attr(ctrl, "button", "aria-label"), "Change the key for New session (now Ctrl+K)");
  });

  test("copy is plain data: its words replace the defaults (placeholders filled), and hint and notes draw their marks", async () => {
    const { part } = await form(null);
    const out = html(() =>
      row.KeyRecorderRow({
        field: part,
        copy: {
          noKey: "Unbound",
          name: "Record {label} (currently {key})",
          hint: "Click a key to change it.",
          notes: { moved: "Sova's default is now Alt+J." },
        },
      }),
    );
    assert.match(out, />Unbound<\/button>/);
    assert.equal(attr(out, "button", "aria-label"), "Record New session (currently no key)");
    assert.match(out, /Click a key to change it\./);
    assert.match(out, /data-item="public-links\.gateway#session\.new#applies"/);
    assert.match(out, /data-item="public-links\.gateway#session\.new#moved">Sova's default is now Alt\+J\.<\/span>/);
    // The defaults are exported as data too (no functions).
    assert.equal(row.KEY_RECORDER_WORDS.noKey, "No key");
    assert.equal(row.KEY_RECORDER_WORDS.waiting, "Press a second key for a sequence, or Enter to keep {first}.");
  });

  test("changed: the row says Changed (never a bar) and the button is described by the plain word, its name kept", async () => {
    const { part } = await form("Alt+N");
    part.pick("Alt+G");
    const out = html(() => row.KeyRecorderRow({ field: part }));
    assert.match(out, /<span class="chip row-changed" aria-hidden="true"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span>/);
    const described = attr(out, "button", "aria-describedby") ?? "";
    assert.match(described, /setting-public-links\.gateway#session\.new-changed/);
    assert.ok(out.includes(`<span class="visually-hidden" id="setting-public-links.gateway#session.new-changed" aria-hidden="true">Changed</span>`));
    assert.match(out, /<span class="field-label" id="setting-public-links\.gateway#session\.new-label">New session/);
    assert.equal(attr(out, "button", "aria-label"), "Change the key for New session (now Alt+G)");
  });

  test("problem: the button is invalid and described by its problem line under <part>#problems", async () => {
    const { part } = await form("Alt+N");
    const bad = { ...part, problem: () => "That isn't a key Sova can use." } as never;
    const out = html(() => row.KeyRecorderRow({ field: bad }));
    assert.equal(attr(out, "button", "aria-invalid"), "true");
    assert.match(attr(out, "button", "aria-describedby") ?? "", /setting-public-links\.gateway#session\.new-error/);
    assert.ok(out.includes(`<span class="field-error" id="setting-public-links.gateway#session.new-error" data-item="public-links.gateway#session.new#problems">That isn't a key Sova can use.</span>`));
  });

  test("disabled with why: the button waits, its reason written on the row (and pinned marks it)", async () => {
    const { part } = await form("Alt+N");
    const off = { ...part, disabled: () => "Your keyboard sets are from a newer Sova." } as never;
    const out = html(() => row.KeyRecorderRow({ field: off }));
    assert.ok(hasDisabled(out, "button"));
    assert.match(out, /<span class="field-hint row-why" id="setting-public-links\.gateway#session\.new-why">Your keyboard sets are from a newer Sova\.<\/span>/);
    assert.match(attr(out, "button", "aria-describedby") ?? "", /setting-public-links\.gateway#session\.new-why/);
    // Pinned by another source: its why line carries the #pinned mark.
    const pinned = { ...part, inForce: () => ({ value: "Alt+P", why: "overridden", from: "Set by a profile." }), disabled: () => "Set by a profile." } as never;
    const pinnedOut = html(() => row.KeyRecorderRow({ field: pinned }));
    assert.match(pinnedOut, /data-item="public-links\.gateway#session\.new#pinned"/);
  });

  test("unread: the row is busy, the button is off and names the page's one Not read yet line; hidden when not shown", async () => {
    const { part } = await form(null, false);
    assert.equal(part.disabled(), "Not read yet.");
    const out = html(() => row.KeyRecorderRow({ field: part }));
    assert.match(out, /^<div class="field row-key" data-item="public-links\.gateway#session\.new" aria-busy="true"/);
    assert.ok(hasDisabled(out, "button"));
    assert.equal(attr(out, "button", "aria-describedby"), "settings-public-links-not-read setting-public-links.gateway#session.new-hint");
    assert.doesNotMatch(out, /row-why|Not read yet/);
    const hidden = { ...part, shown: () => false } as never;
    assert.equal(html(() => row.KeyRecorderRow({ field: hidden })), "");
  });
});

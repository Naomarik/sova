// The Settings kit's parts of a composite (FormBinding.part, shared/settings-kit/field.ts `PartBinding`) and pinned
// fields (`pinnedWhenOverridden`, shared/settings/declare.ts), over the kit's own form (src/lib/settings-kit/form.ts)
// with plain cells and a fake server. Real declarations: Public links' gateway (a composite with typed parts whose
// rules are the server's, shared/public-links-limits.ts), Mesh's subscriptions (pinned by SOVA_SYNC_LOGIN_KINDS) and
// Alignment's eagerness (overridden by a profile, which never pins it).
import assert from "node:assert/strict";
import { test } from "node:test";
import { problemOf, type Rule } from "../../shared/form-rules";
import { PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../shared/public-links-limits";
import { setting } from "../../shared/settings/declare";
import type { FormRead, FormSpec, InForce, PartSpec, SettingOnlyId, Transport, Values } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

type Gateway = { publicUrl?: string; port?: number; previewUrl?: string } | null;

/** A server holding one document; `inForce` answers each read point; `writes` is every body it took. */
function fakeServer(initial: Record<string, unknown>, inForce: Record<string, InForce<unknown>> = {}) {
  const state = { doc: { ...initial }, writes: [] as Record<string, unknown>[], inForce };
  const t: Transport = async (_path, init) => {
    if (!init?.method) return Response.json(state.doc);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    state.writes.push(body);
    state.doc = { ...body };
    return Response.json(state.doc);
  };
  return { state, t };
}

function specOf<Ids extends SettingOnlyId>(ids: readonly Ids[], server: ReturnType<typeof fakeServer>, label = "Public links"): FormSpec<Ids> {
  const toRead = (doc: Record<string, unknown>): FormRead<Ids> => ({ values: Object.fromEntries(ids.map((id) => [id, doc[id]])) as Values<Ids>, inForce: server.state.inForce as never });
  return {
    screen: ids[0]!.slice(0, ids[0]!.indexOf(".")) as FormSpec<Ids>["screen"],
    label,
    save: "staged",
    settings: ids,
    read: async (t) => toRead((await (await t("/api/x")).json()) as Record<string, unknown>),
    async write(t, next) {
      const r = await t("/api/x", { method: "PUT", body: JSON.stringify(next) });
      return { ok: true, read: toRead((await r.json()) as Record<string, unknown>) };
    },
  };
}

const URL_PART: PartSpec<Gateway, string> = { key: "publicUrl", label: "Public address", kind: "text", rule: PUBLIC_URL_RULE };
const PORT_PART: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number", rule: SHARE_PORT_RULE };
const GW = "public-links.gateway" as const;

test("a part keeps what was typed; its rule's words (the server's) are its problem and the composite's, and Save waits", async () => {
  const server = fakeServer({ [GW]: { publicUrl: "https://share.example.com", port: 4802 } });
  const form = createForm(specOf([GW], server), server.t, plainCells, { outside: () => "self" });
  await form.load();
  const url = form.part(GW, URL_PART);
  const port = form.part(GW, PORT_PART);
  assert.equal(url.decl.id, "public-links.gateway#publicUrl", "its parity mark");
  assert.equal(port.text(), "4802");
  for (const [part, rule, raw] of [
    [port, SHARE_PORT_RULE, "0"],
    [port, SHARE_PORT_RULE, "48o2"],
    [url, PUBLIC_URL_RULE, "http://x.example.com"],
    [url, PUBLIC_URL_RULE, "https://x.example.com/path"],
  ] as const) {
    part.input(raw);
    assert.equal(part.text(), raw, "kept exactly as typed");
    assert.equal(part.value(), undefined);
    assert.equal(part.problem(), problemOf(rule as Rule, raw), "the shared rule's own words");
    assert.equal(form.field(GW).problem(), part.problem(), "the composite's problem is its part's");
    assert.equal(form.problem(), `Public links: ${problemOf(rule as Rule, raw)}`);
    assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
    form.discard();
    assert.equal(part.problem(), null, "Discard Changes drops what was typed");
  }
  assert.equal(server.state.writes.length, 0, "nothing was written");
  port.input("4900");
  url.input("https://links.example.com");
  assert.ok(port.dirty() && url.dirty() && form.dirty());
  assert.deepEqual(form.field(GW).value(), { publicUrl: "https://links.example.com", port: 4900 }, "both parts are in the composite's draft");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(server.state.doc[GW], { publicUrl: "https://links.example.com", port: 4900 });
  assert.ok(!form.dirty() && !port.dirty(), "clean once saved");
  assert.equal(port.saved(), 4900);
});

test("a part typed half-way survives a rebase on a fresh read; an untouched composite follows the server", async () => {
  const server = fakeServer({ [GW]: { publicUrl: "https://a.example.com", port: 4802 } });
  const form = createForm(specOf([GW], server), server.t, plainCells, { outside: () => "self" });
  await form.load();
  const port = form.part(GW, PORT_PART);
  port.input("48o");
  server.state.doc = { [GW]: { publicUrl: "https://b.example.com", port: 4802 } };
  await form.load();
  assert.equal(port.text(), "48o", "what was typed is kept across the read");
  assert.ok(form.problem(), "and still blocks Save");
  form.discard();
  assert.equal(form.part(GW, URL_PART).text(), "https://b.example.com", "once discarded, the server's value");
});

test("a part is bound once: the same spec answers the same binding, another spec for its key is refused", async () => {
  const server = fakeServer({ [GW]: null });
  const form = createForm(specOf([GW], server), server.t, plainCells, { outside: () => "self" });
  await form.load();
  assert.equal(form.part(GW, PORT_PART), form.part(GW, PORT_PART));
  assert.throws(() => form.part(GW, { ...PORT_PART }), /bound twice/);
  assert.equal(form.part(GW, URL_PART).text(), "", "a composite holding none: its parts are empty");
});

test("a part its own read point says is overridden is off, in the read point's words, and shows its value in force", async () => {
  const from = "Set by environment (SOVA_SHARE_PORT). Change it there, then restart Sova.";
  const server = fakeServer({ [GW]: { publicUrl: "https://a.example.com", port: 4802 } }, { [GW]: { value: { port: 5000 }, why: "overridden", stored: { port: 4802 }, from } as InForce<unknown> });
  const form = createForm(specOf([GW], server), server.t, plainCells, { outside: () => "self" });
  await form.load();
  const pinnedPort = form.part(GW, { ...PORT_PART, inForce: (w) => (w ? { ...w, value: (w.value as { port: number }).port, stored: 4802 } : undefined) });
  assert.equal(pinnedPort.disabled(), from);
  assert.equal(pinnedPort.inForce()?.value, 5000);
  assert.equal(form.part(GW, URL_PART).disabled(), null, "a part with no read point of its own stays editable");
});

const SUBS = "mesh.subscriptions" as const;
const EAGER = "alignment.eagerness" as const;

test("pinned while overridden: an opted-in setting is off in its read point's words; one not opted in stays editable", async () => {
  const pinWords = "Set by SOVA_SYNC_LOGIN_KINDS on this host.";
  const mesh = fakeServer({ [SUBS]: "all" }, { [SUBS]: { value: "api-keys", why: "overridden", stored: "all", from: pinWords } as InForce<unknown> });
  const outside = (id: string) => (id === "mesh.sync-logins" || id === "mesh.on" ? true : undefined);
  const subs = createForm(specOf([SUBS], mesh, "Mesh"), mesh.t, plainCells, { outside });
  await subs.load();
  assert.equal(subs.field(SUBS).disabled(), pinWords, "the read point's own words, never a string on the page");

  const words = "Its profile sets its own.";
  const align = fakeServer({ [EAGER]: "eager" }, { [EAGER]: { value: "careful", why: "overridden", stored: "eager", from: words } as InForce<unknown> });
  const eager = createForm(specOf([EAGER], align, "Alignment"), align.t, plainCells);
  await eager.load();
  assert.equal(eager.field(EAGER).disabled(), null, "a profile's override leaves the row editable");

  const free = fakeServer({ [SUBS]: "all" }, { [SUBS]: { value: "all", why: "stored", stored: "all" } as InForce<unknown> });
  const unpinned = createForm(specOf([SUBS], free, "Mesh"), free.t, plainCells, { outside });
  await unpinned.load();
  assert.equal(unpinned.field(SUBS).disabled(), null, "not overridden now: editable");
});

test("a setting pinned while overridden says what overrides it", () => {
  const base = { id: "mesh.x", kind: "switch", label: "X", default: false, store: "peers", key: "x", save: "staged", followers: [{ context: "mesh", when: "at-once", by: ["server/mesh/index.ts"] }] } as const;
  assert.throws(() => setting({ ...base, pinnedWhenOverridden: true }), /say what overrides it/);
  assert.doesNotThrow(() => setting({ ...base, pinnedWhenOverridden: true, resolves: { overridden: "SOVA_X pins it" } }));
});

test("a condition on a composite's variant: a row shows for every value of that kind, and only then", async () => {
  const { knowDeclarations } = await import("./settings-kit/declarations");
  const { variantOf } = await import("../../shared/settings/declare");
  assert.deepEqual([variantOf({ via: { nodeId: "n1" } }), variantOf("quick"), variantOf(null), variantOf({ a: 1, b: 2 })], ["via", "quick", null, { a: 1, b: 2 }]);
  const port = setting<number>({
    id: "public-links.x-ingress",
    kind: "number",
    label: "X port",
    rule: SHARE_PORT_RULE,
    default: 4803,
    visibleWhen: { setting: "public-links.route", equals: "via", variant: true, because: "Shown when links open through another computer." },
    store: "public-links",
    key: "xIngress",
    save: "staged",
    followers: [{ context: "public-links", when: "at-once", by: ["server/share/ingress.ts"] }],
  });
  knowDeclarations({ "public-links.x-ingress": port } as never);
  const ids = ["public-links.route", "public-links.x-ingress"] as never as readonly ("public-links.route" | "public-links.ingress-port")[];
  const server = fakeServer({ "public-links.route": "quick", "public-links.x-ingress": 4803 });
  const form = createForm(specOf(ids, server), server.t, plainCells);
  await form.load();
  const route = form.field("public-links.route");
  const x = form.field("public-links.x-ingress" as never) as ReturnType<typeof form.field>;
  assert.equal(x.shown(), false, "hidden under Free");
  x.input("0");
  assert.equal(form.problem(), null, "a hidden row's problem never holds Save");
  route.pick({ via: { nodeId: "n1" } } as never);
  assert.equal(x.shown(), true, "shown for any computer it goes through");
  assert.ok(form.problem(), "and now its problem holds Save");
  route.pick({ via: { nodeId: "n2" } } as never);
  assert.equal(x.shown(), true);
});

test("item 94: a part's save result belongs to the part the save wrote: atOnce() and written() stay empty on the other part", async () => {
  const ID = "mcp-servers.servers" as const;
  let mode: "ok" | "fail" = "ok";
  const spec: FormSpec<typeof ID> = {
    screen: "mcp-servers",
    label: "Test",
    save: "immediate",
    settings: [ID],
    read: async () => ({ values: { [ID]: { a: false, b: false } } } as never),
    write: async (_t, next) => {
      if (mode === "fail") return { ok: false, outcome: "failed", message: "disk full", partial: false, status: 500 };
      return { ok: true, read: { values: next } as never };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells);
  await form.load();
  const PART_A: PartSpec<unknown[], boolean> = { key: "a", label: "A", kind: "switch", read: (w) => !!((w as unknown as { a?: boolean } | null)?.a), toValue: (w, v) => ({ ...((w as unknown as Record<string, unknown> | null) ?? {}), a: v }) as unknown as unknown[] };
  const PART_B: PartSpec<unknown[], boolean> = { key: "b", label: "B", kind: "switch", read: (w) => !!((w as unknown as { b?: boolean } | null)?.b), toValue: (w, v) => ({ ...((w as unknown as Record<string, unknown> | null) ?? {}), b: v }) as unknown as unknown[] };
  const a = form.part(ID, PART_A);
  const b = form.part(ID, PART_B);
  assert.equal(a.written(), false, "nothing written before any save");
  assert.equal(b.written(), false);
  // Save part A alone: only A has a result and is marked written.
  a.pick(true);
  assert.equal((await form.save()).status, "saved");
  assert.equal(a.written(), true, "A was written by the save");
  assert.equal(b.written(), false, "B was not written by A's save");
  assert.equal(a.atOnce()?.state, "saved", "A draws its own result");
  assert.equal(b.atOnce(), null, "B draws no result for A's save");
  // A failed save that wrote B alone: only B has the failure and is marked written.
  mode = "fail";
  b.pick(true);
  assert.equal((await form.save()).status, "failed");
  assert.equal(b.written(), true, "B was written by the failed save");
  assert.equal(a.written(), false, "A was not written by B's failed save");
  assert.equal(b.atOnce()?.state, "failed", "B draws its own failure");
  assert.equal(a.atOnce(), null, "A draws no result for B's failed save");
});

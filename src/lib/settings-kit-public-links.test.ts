// Settings → Public links (tab id public-links) on the Settings kit: its two staged forms
// (src/lib/settings-forms/public-links.ts) driven through createForm over a fake server of its three routes (the
// setting, the connector token, the visitor switches). The composites (route, gateway, Account) have no generated R2
// edges yet (G3 editors), so their saves are proven here through the same form; R2's suite
// (settings-r2-public-links) covers the ingress port and the two visitor switches.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicLinksFile, PublicLinksInfo, PublicLinksPatch, VisitorLogging } from "../../shared/public-links";
import type { Transport } from "../../shared/settings-kit";
import { ACCOUNT_TOKEN_ROUTE, linkPatch, linkValuesOf, PUBLIC_LINKS_FORM, PUBLIC_LINKS_ROUTE, VISITOR_LOGGING_FORM, VISITOR_LOGGING_ROUTE } from "./settings-forms/public-links";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

const VIA = { via: { nodeId: "nGateway1CNTRL" } };

type Fail = { route: "links" | "token" | "visitors"; status: number; error: string };
/** The three routes over one file, one token and the visitor switches; `fail` refuses one route's write. */
function server(file: Partial<PublicLinksFile> = {}, opts: { broken?: boolean; hasToken?: boolean } = {}) {
  const s = {
    file: { version: 1, route: "quick", ...file } as PublicLinksFile,
    hasToken: !!opts.hasToken,
    broken: !!opts.broken,
    visitors: { logVisitors: false, forwardIp: false } as VisitorLogging,
    puts: [] as string[],
    fail: null as Fail | null,
  };
  const info = (): PublicLinksInfo => ({ file: s.file, share: {} as PublicLinksInfo["share"], pinnedByEnv: [], broken: s.broken, account: { hasToken: s.hasToken } });
  const t: Transport = async (path, req) => {
    const route = path === PUBLIC_LINKS_ROUTE ? "links" : path === ACCOUNT_TOKEN_ROUTE ? "token" : path === VISITOR_LOGGING_ROUTE ? "visitors" : null;
    if (!route) return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push(`${route} ${JSON.stringify(body)}`);
      if (s.fail?.route === route) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (route === "token") {
        s.hasToken = true;
        return Response.json({ hasToken: true });
      }
      if (route === "visitors") s.visitors = { ...body };
      else {
        const p = body as PublicLinksPatch;
        s.file = { ...s.file, ...p };
        s.broken = false;
      }
    }
    return Response.json(route === "visitors" ? s.visitors : info());
  };
  return { s, t };
}

async function loaded(file?: Partial<PublicLinksFile>, opts?: { broken?: boolean; hasToken?: boolean }) {
  const { s, t } = server(file, opts);
  const form = createForm(PUBLIC_LINKS_FORM, t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return { s, t, form };
}

test("the ingress port saves only through another computer, as today: an edited port on any other route is never sent", async () => {
  for (const route of ["quick", "account", "self", "off"] as const) {
    const was = linkValuesOf({ version: 1, route });
    assert.deepEqual(linkPatch({ ...was, "public-links.ingress-port": 4900 }, was, false), {}, `${route}: the port isn't sent`);
  }
  const was = linkValuesOf({ version: 1, route: VIA });
  assert.deepEqual(linkPatch({ ...was, "public-links.ingress-port": 4900 }, was, false), { ingressPort: 4900 }, "through another computer: sent");
  assert.deepEqual(linkPatch(was, was, false), {}, "unchanged: nothing");

  // Through the form, as the footer saves it.
  const free = await loaded({ route: "quick", ingressPort: 4802 });
  free.form.field("public-links.ingress-port").input("4900");
  await free.form.save();
  assert.deepEqual(free.s.puts, [], "on Free, the edited port writes nothing");
  assert.equal(free.s.file.ingressPort, 4802);
  const via = await loaded({ route: VIA, ingressPort: 4802 });
  via.form.field("public-links.ingress-port").input("4900");
  assert.deepEqual(await via.form.save(), { status: "saved", notes: [] });
  assert.deepEqual(via.s.puts, ['links {"ingressPort":4900}']);
  assert.equal(via.s.file.ingressPort, 4900);
});

test("the route: only a changed route is sent, and over a setting that can't be read the first save always sends it (PUB-049)", async () => {
  const { s, form } = await loaded({ route: "quick" });
  form.field("public-links.route").pick("off");
  await form.save();
  assert.deepEqual(s.puts, ['links {"route":"off"}']);
  // Over a setting that can't be read (its effective route fails closed to off), the patch always carries the route.
  // Gap (Kit): today's screen shows such a setting as unsaved at once, so Save rewrites it with no edit; a kit form is
  // clean until an edit, so the first save comes with the user's first change (which on a broken setting always picks
  // a route other than off for anything else to be sent).
  const off = linkValuesOf({ version: 1, route: "off" });
  assert.deepEqual(linkPatch(off, off, true), { route: "off" }, "the chosen route is written though it equals the effective one");
  assert.deepEqual(linkPatch(off, off, false), {});
});

test("the gateway: addresses saved without their trailing slash (PUB-046); its accept list's order alone is no edit (PUB-048)", async () => {
  const gw = { publicUrl: "https://share.example.com", front: "external" as const, sharePort: 4802, acceptFrom: ["nA", "nB"] };
  const { s, form } = await loaded({ route: "self", gateway: gw });
  const field = form.field("public-links.gateway");
  field.pick({ ...gw, acceptFrom: ["nB", "nA"] });
  await form.save();
  assert.deepEqual(s.puts, [], "the same hosts in another order: nothing sent");
  field.pick({ ...gw, publicUrl: "https://links.example.com//", previewUrl: "https://*.Example.com/" });
  await form.save();
  assert.deepEqual(s.puts, [
    'links {"gateway":{"publicUrl":"https://links.example.com","front":"external","sharePort":4802,"acceptFrom":["nA","nB"],"previewUrl":"https://*.example.com"}}',
  ]);
});

test("Pick the gateway. (PUB-105) and the gateway's own field problems block the save", async () => {
  const { s, form } = await loaded({ route: "quick" });
  form.field("public-links.route").pick({ via: { nodeId: "" } });
  assert.equal(form.problem(), "Public links: Pick the gateway.");
  const self = await loaded({ route: "quick" });
  self.form.field("public-links.route").pick("self");
  self.form.field("public-links.gateway").pick({ publicUrl: "http://x.example.com", front: "external", sharePort: 4802, acceptFrom: "all" });
  assert.equal(self.form.problem(), "Public links: The public address must start with https://.");
  assert.deepEqual(s.puts, []);
});

test("Cloudflare Account: Paste the tunnel's token first. (PUB-068); a pasted token is written first; a token that landed before a refused setting is a save in part", async () => {
  const { s, form } = await loaded({ route: "quick" });
  form.field("public-links.route").pick("account");
  form.field("public-links.account").pick({ publicUrl: "https://share.example.com/" });
  assert.equal(form.problem(), "Public links: Paste the tunnel's token first.");
  form.field("public-links.account-token").input("tok-123");
  assert.equal(form.problem(), null);
  s.fail = { route: "links", status: 400, error: "account.publicUrl must be https" };
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(form.error()?.partial, true, "the token landed: never 'unchanged'");
  assert.deepEqual(s.puts, ['token {"token":"tok-123"}', 'links {"route":"account","account":{"publicUrl":"https://share.example.com"}}']);
  s.fail = null;
  s.puts.length = 0;
  form.field("public-links.account-token").input("");
  assert.equal(form.problem(), null, "a held token is enough");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, ['links {"route":"account","account":{"publicUrl":"https://share.example.com"}}']);
  assert.equal(form.field("public-links.account-token").value(), "", "the token never comes back");
});

test("Visitor logging: its own form, written whole", async () => {
  const { s, t } = server();
  const form = createForm(VISITOR_LOGGING_FORM, t, plainCells);
  await form.load();
  form.field("public-links.log-visitors").pick(true);
  await form.save();
  assert.deepEqual(s.puts, ['visitors {"logVisitors":true,"forwardIp":false}']);
});

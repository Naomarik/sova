// R6: the first run in a fresh checkout compiles the screen's TSX for Solid's SSR build (2-5 s, for its banner words);
// later runs reuse .cache/settings-kit-ssr by content hash.
// Settings → Public links (tab id public-links) on the Settings kit: its two staged forms
// (src/lib/settings-forms/public-links.ts) driven through createForm over a fake server of its three routes (the
// setting, the connector token, the visitor switches). The composites (route, gateway, Account) have no generated R2
// edges yet (G3 editors), so their saves are proven here through the same form; R2's suite
// (settings-r2-public-links) covers the ingress port and the two visitor switches.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicLinksFile, PublicLinksInfo, PublicLinksPatch, VisitorLogging } from "../../shared/public-links";
import type { Transport } from "../../shared/settings-kit";
import { ACCOUNT_TOKEN_ROUTE, followLinksAnswers, gatewayProblem, linkPatch, linkProblem, linkValuesOf, PUBLIC_LINKS_FORM, PUBLIC_LINKS_ROUTE, VISITOR_LOGGING_FORM, VISITOR_LOGGING_ROUTE } from "./settings-forms/public-links";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { formsOver, loadR1Screen, textOf } from "./settings-kit/r1.test.helper";
import { FORMS } from "./settings-forms/index";
import { PAGE } from "./settings-pages/public-links";
import "./settings-kit/all-declarations.test.helper";

const screen = await loadR1Screen("public-links", {
  component: new URL("../components/PublicLinksSettings.tsx", import.meta.url),
  helper: new URL("../components/PublicLinksSettings.r1.test.helper.tsx", import.meta.url),
  words: "PUBLIC_LINKS_WORDS",
  views: "PUBLIC_LINKS_VIEWS",
  editors: "PUBLIC_LINKS_EDITORS",
  states: "PUBLIC_LINKS_STATES",
});
const { words } = screen;

const VIA = { via: { nodeId: "nGateway1CNTRL" } };

type Fail = { route: "links" | "token" | "visitors"; status: number; error: string };
/** The three routes over one file, one token and the visitor switches; `fail` refuses one route's write. */
function server(file: Partial<PublicLinksFile> = {}, opts: { broken?: boolean; hasToken?: boolean; pinned?: string[] } = {}) {
  const s = {
    file: { version: 1, route: "quick", ...file } as PublicLinksFile,
    hasToken: !!opts.hasToken,
    broken: !!opts.broken,
    visitors: { logVisitors: false, forwardIp: false } as VisitorLogging,
    puts: [] as string[],
    fail: null as Fail | null,
  };
  const info = (): PublicLinksInfo => ({ file: s.file, share: {} as PublicLinksInfo["share"], pinnedByEnv: opts.pinned ?? [], broken: s.broken, account: { hasToken: s.hasToken } });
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

async function loaded(file?: Partial<PublicLinksFile>, opts?: { broken?: boolean; hasToken?: boolean; pinned?: string[] }) {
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
  const gw = { publicUrl: "https://share.example.com", front: "vhost" as const, sharePort: 4802, acceptFrom: ["nA", "nB"] };
  const { s, form } = await loaded({ route: "self", gateway: gw });
  const field = form.field("public-links.gateway");
  field.pick({ ...gw, acceptFrom: ["nB", "nA"] });
  await form.save();
  assert.deepEqual(s.puts, [], "the same hosts in another order: nothing sent");
  field.pick({ ...gw, publicUrl: "https://links.example.com//", previewUrl: "https://*.Example.com/" });
  await form.save();
  assert.deepEqual(s.puts, [
    'links {"gateway":{"publicUrl":"https://links.example.com","front":"vhost","sharePort":4802,"acceptFrom":["nA","nB"],"previewUrl":"https://*.example.com"}}',
  ]);
});

test("Pick the gateway. (PUB-105) and the gateway's own field problems block the save", async () => {
  const { s, form } = await loaded({ route: "quick" });
  form.field("public-links.route").pick({ via: { nodeId: "" } });
  assert.equal(form.problem(), "Public links: Pick the gateway.");
  const self = await loaded({ route: "quick" });
  self.form.field("public-links.route").pick("self");
  self.form.field("public-links.gateway").pick({ publicUrl: "http://x.example.com", front: "vhost", sharePort: 4802, acceptFrom: "all" });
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

const GW = { publicUrl: "https://share.example.com", front: "caddy" as const, sharePort: 4802, acceptFrom: ["n1"] };

test("a save sends only what changed: the gateway whole, its accept list as stored; all ↔ a list is an edit", () => {
  const was = linkValuesOf({ version: 1, route: "self", gateway: GW });
  assert.deepEqual(linkPatch(was, was, false), {});
  assert.deepEqual(linkPatch({ ...was, "public-links.route": "off" }, was, false), { route: "off" });
  assert.deepEqual(linkPatch({ ...was, "public-links.gateway": { ...GW, publicUrl: "https://s2.example.com/" } }, was, false), { gateway: { ...GW, publicUrl: "https://s2.example.com" } });
  assert.deepEqual(linkPatch({ ...was, "public-links.gateway": { ...GW, acceptFrom: "all" } }, was, false), { gateway: { ...GW, acceptFrom: "all" } });
  assert.deepEqual(linkPatch({ ...was, "public-links.gateway": { ...GW, acceptFrom: [] } }, was, false), { gateway: { ...GW, acceptFrom: [] } });
  const off = linkValuesOf({ version: 1, route: "off" });
  assert.deepEqual(linkPatch({ ...off, "public-links.route": "self", "public-links.gateway": { publicUrl: "https://share.example.com", front: "vhost", sharePort: 4802, acceptFrom: "all" } }, off, false), {
    route: "self",
    gateway: { publicUrl: "https://share.example.com", front: "vhost", sharePort: 4802, acceptFrom: "all" },
  });
  const via = linkValuesOf({ version: 1, route: { via: { nodeId: "n9" } } });
  assert.deepEqual(linkPatch({ ...via, "public-links.route": { via: { nodeId: "n8" } } }, via, false), { route: { via: { nodeId: "n8" } } });
});

test("the problems: only the chosen route's fields, in each field's words; a field the environment pins is never checked", () => {
  const v = (r: unknown, g: unknown = null) => ({ ...linkValuesOf({ version: 1, route: "off" }), "public-links.route": r, "public-links.gateway": g }) as never;
  assert.equal(linkProblem(v("off", { ...GW, publicUrl: "nope" }), false), null, "off: the gateway isn't checked");
  for (const [url, words] of [
    ["", "Enter the public address."],
    ["http://share.example.com", "The public address must start with https://."],
    ["https://share.example.com/x", "The public address is a host only, with no path."],
    ["https://share example.com", "Enter the public address as https://share.example.com."],
  ] as const) assert.equal(gatewayProblem({ ...GW, publicUrl: url }), words, url);
  assert.equal(gatewayProblem({ ...GW, previewUrl: "https://preview.example.com" }), "Enter the preview address as https://*.example.com: one * label over your domain, no path.");
  assert.equal(gatewayProblem({ ...GW, publicUrl: "https://share.example.com/" }), null, "a trailing slash is no path");
  assert.equal(linkProblem(v("self", { ...GW, publicUrl: "http://x" }), false), "The public address must start with https://.");
  assert.equal(linkProblem(v("self", { ...GW, publicUrl: "http://x" }), false, ["SOVA_SHARE_PUBLIC_URL"]), null);
  assert.equal(linkProblem(v("self", { ...GW, sharePort: 0 }), false)?.startsWith("The local port") ?? false, true);
  assert.equal(linkProblem(v("self", { ...GW, sharePort: 0 }), false, ["SOVA_SHARE_PORT"]), null);
  assert.equal(linkProblem(v({ via: { nodeId: "" } }), false), "Pick the gateway.");
  assert.equal(linkProblem(v({ via: { nodeId: "n9" } }), false), null);
});

test("a pasted token alone makes the form unsaved (PUB-047), and is never read back", async () => {
  const { s, form } = await loaded({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true });
  assert.ok(!form.dirty());
  form.field("public-links.account-token").input("eyJh");
  assert.ok(form.dirty(), "the token alone is an edit");
  await form.save();
  assert.deepEqual(s.puts, ['token {"token":"eyJh"}'], "the token goes to its own route; the setting is unchanged, so nothing else is written");
  assert.ok(!form.dirty());
  assert.equal(form.field("public-links.account-token").value(), "");
});

test("Visitor logging is its own draft (PUB-053): its edits never make Public links unsaved, and each saves alone", async () => {
  const both = (PUBLIC_LINKS_FORM.settings as readonly string[]).filter((id) => (VISITOR_LOGGING_FORM.settings as readonly string[]).includes(id));
  assert.deepEqual(both, [], "no setting in both forms");
  assert.equal(VISITOR_LOGGING_FORM.label, "Visitor logging", "its own form, saved and failing under its own name");
  const { s, t } = server();
  const links = createForm(PUBLIC_LINKS_FORM, t, plainCells);
  const visitors = createForm(VISITOR_LOGGING_FORM, t, plainCells);
  assert.equal(visitors.field("public-links.log-visitors").disabled() !== null, true, "off until read");
  await Promise.all([links.load(), visitors.load()]);
  assert.equal(visitors.field("public-links.log-visitors").disabled(), null);
  visitors.field("public-links.forward-ip").pick(true);
  assert.ok(visitors.dirty() && !links.dirty());
  const saving = visitors.save();
  assert.ok(visitors.field("public-links.log-visitors").disabled() !== null, "off while its own save runs");
  assert.equal(links.field("public-links.route").disabled(), null, "the setting's fields stay on");
  await saving;
  assert.deepEqual(s.puts, ['visitors {"logVisitors":false,"forwardIp":true}']);
});

// What each answer tells the form besides the values (the trunk's draft join, now the forms file's own): the
// environment's pins, a setting that can't be read, a token already held, and the answer itself for the screen.

test("the answer's pins: a field the environment pins is never checked, so its stored value never holds the save", async () => {
  const bad = { publicUrl: "", front: "vhost" as const, sharePort: 4802, acceptFrom: "all" as const };
  const pinned = await loaded({ route: "self", gateway: bad }, { pinned: ["SOVA_SHARE_PUBLIC_URL"] });
  pinned.form.field("public-links.gateway").pick({ ...bad, sharePort: 4803 });
  assert.equal(pinned.form.problem(), null, "the pinned address isn't checked");
  const open = await loaded({ route: "self", gateway: bad });
  open.form.field("public-links.gateway").pick({ ...bad, sharePort: 4803 });
  assert.equal(open.form.problem(), "Public links: Enter the public address.");
});

test("an answer that the setting can't be read: the save that follows writes the route, though it equals the one in force", async () => {
  const gw = { publicUrl: "https://share.example.com", front: "vhost" as const, sharePort: 4802, acceptFrom: "all" as const };
  const { s, form } = await loaded({ route: "self", gateway: gw }, { broken: true });
  form.field("public-links.gateway").pick({ ...gw, sharePort: 4803 });
  await form.save();
  assert.deepEqual(s.puts, ['links {"route":"self","gateway":{"publicUrl":"https://share.example.com","front":"vhost","sharePort":4803,"acceptFrom":"all"}}']);
});

test("an answer that a token is held: an Account needs none pasted", async () => {
  const held = await loaded({ route: "quick" }, { hasToken: true });
  held.form.field("public-links.route").pick("account");
  held.form.field("public-links.account").pick({ publicUrl: "https://share.example.com" });
  assert.equal(held.form.problem(), null);
});

test("every answer of the setting's route (a read, a save, a read while a draft is open) reaches the screen, and the draft's edits stay", async () => {
  const heard: string[] = [];
  const stop = followLinksAnswers((i) => heard.push(JSON.stringify(i.file.route)));
  try {
    const { s, form } = await loaded({ route: "quick", ingressPort: 4802 });
    form.field("public-links.route").pick({ via: { nodeId: "n9" } });
    s.file = { ...s.file, route: "off" };
    await form.load();
    assert.deepEqual(form.field("public-links.route").value(), { via: { nodeId: "n9" } }, "the edit stays over the new answer");
    await form.save();
    // The read, the read while the draft is open, the save's own read of what's there now, and the save's answer.
    assert.deepEqual(heard, ['"quick"', '"off"', '"off"', '{"via":{"nodeId":"n9"}}']);
  } finally {
    stop();
  }
});

test("each form's banners in its own words: the setting's (PUB-007, PUB-110) and Visitor logging's (PUB-054)", () => {
  const of = (label: string) => (typeof words === "function" ? words({ label } as never) : words);
  assert.deepEqual(of("Public links"), { readFailed: "Couldn't read the public links setting.", saveFailed: "Couldn't save the public links setting." });
  assert.deepEqual(of("Visitor logging"), { readFailed: "Couldn't read the public links setting.", saveFailed: "Couldn't save visitor logging." });
});

const { renderToString } = await import("solid-js/web");
/** The page in one of the screen's named states (PublicLinksSettings.states.tsx), as R1 draws it. */
async function drawn(state: string): Promise<string> {
  const forms = formsOver(FORMS["public-links"] as never);
  for (const f of forms) await f.load();
  const b = await screen.states![state]!.enter({ forms });
  return renderToString((() => screen.PageView({ page: PAGE, forms, words: screen.words, views: b.views ?? screen.views, editors: screen.editors })) as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}
/** One section of a render, from its tag to the next section's. */
const sectionOf = (out: string, id: string): string => {
  const at = out.indexOf(`data-section="${id}"`);
  assert.ok(at >= 0, `no section ${id}`);
  const next = out.indexOf("data-section=", at + 1);
  return out.slice(out.lastIndexOf("<section", at), next < 0 ? undefined : out.lastIndexOf("<section", next));
};

test("an editor under a section of its own name is named by that heading, whose words show once", async () => {
  for (const [state, id, mark, heading] of [
    ["this host as the gateway, unreachable", "gateway", "public-links.gateway", "Gateway on this host"],
    ["a new Cloudflare Account", "account", "public-links.account", "Cloudflare Account"],
  ] as const) {
    const sec = sectionOf(await drawn(state), id);
    const group = new RegExp(`<fieldset[^>]*data-item="${mark.replace(".", "\\.")}"[^>]*>`).exec(sec)?.[0] ?? "";
    assert.match(group, new RegExp(`aria-labelledby="settings-public-links-${id}-title"`), `${heading}: the group is named by its section's heading`);
    assert.match(sec, new RegExp(`<h3[^>]*id="settings-public-links-${id}-title"[^>]*>${heading}</h3>`), `${heading}: the heading it names`);
    assert.equal(textOf(sec).split(heading).length - 1, 1, `${heading}: said once in its section`);
  }
});

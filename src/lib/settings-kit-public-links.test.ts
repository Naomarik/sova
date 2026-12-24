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
import { ACCOUNT_URL } from "./public-links-parts";
import { findSettings } from "./settings/find-index";
import { TURN_ON_QUESTION } from "./opens-at";
import { PAGE } from "./settings-pages/public-links";
import "./settings-kit/all-declarations.test.helper";

// The screen's one live factory (src/components/PublicLinksSettings.tsx screenOver), compiled for SSR as the R1 test
// compiles it: tests press the same bindings and the route chooser's kit CompositeChoice the component draws.
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { screenOver } = (await importSsr(new URL("../components/PublicLinksSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
  screenOver: typeof import("../components/PublicLinksSettings").screenOver;
};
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
function server(file: Partial<PublicLinksFile> = {}, opts: { broken?: boolean; hasToken?: boolean; pinned?: string[]; gateways?: PublicLinksInfo["gateways"] } = {}) {
  const s = {
    file: { version: 1, route: "quick", ...file } as PublicLinksFile,
    hasToken: !!opts.hasToken,
    broken: !!opts.broken,
    visitors: { logVisitors: false, forwardIp: false } as VisitorLogging,
    puts: [] as string[],
    fail: null as Fail | null,
  };
  const info = (): PublicLinksInfo => ({ file: s.file, share: {} as PublicLinksInfo["share"], pinnedByEnv: opts.pinned ?? [], broken: s.broken, account: { hasToken: s.hasToken }, ...(opts.gateways ? { gateways: opts.gateways } : {}) });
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
  // The read says needsWrite (item 50), so the form starts dirty and Save rewrites it with no edit too.
  const off = linkValuesOf({ version: 1, route: "off" });
  assert.deepEqual(linkPatch(off, off, true), { route: "off" }, "the chosen route is written though it equals the effective one");
  assert.deepEqual(linkPatch(off, off, false), {});
});

test("a setting that can't be read says needsWrite: dirty with no edit, Discard keeps it, and Save writes the route (PUB-049)", async () => {
  const { s, form } = await loaded({ route: "off" }, { broken: true });
  assert.equal(form.needsWrite(), "Your public links setup can't be read.");
  assert.equal(form.dirty(), true, "the form starts dirty with the needs-write reason");
  form.discard();
  assert.equal(form.needsWrite(), "Your public links setup can't be read.", "Discard cannot clear the read's needs-write");
  assert.equal(form.dirty(), true);
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(s.puts, ['links {"route":"off"}'], "Save with no edit writes the effective route it shows (broken fails closed to off)");
  assert.equal(form.needsWrite(), null, "the saved answer is no longer broken");
  assert.equal(form.dirty(), false);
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
    ["free, not turned on", "where", "public-links.route", "Where links open"],
    ["this host as the gateway, unreachable", "gateway", "public-links.gateway", "Gateway on this host"],
    ["a new Cloudflare Account", "account", "public-links.account", "Cloudflare Account"],
  ] as const) {
    const sec = sectionOf(await drawn(state), id);
    const group = new RegExp(`<(?:fieldset|div)[^>]*data-item="${mark.replace(".", "\\.")}"[^>]*>`).exec(sec)?.[0] ?? "";
    assert.match(group, new RegExp(`aria-labelledby="settings-public-links-${id}-title"`), `${heading}: the group is named by its section's heading`);
    assert.match(sec, new RegExp(`<h3[^>]*id="settings-public-links-${id}-title"[^>]*>${heading}</h3>`), `${heading}: the heading it names`);
    assert.equal(textOf(sec).split(heading).length - 1, 1, `${heading}: said once in its section`);
  }
});


test("Turn On's banner draws today's question above its button; no Cancel and no second ask (PUB-057, Kit item 1)", async () => {
  const out = await drawn("free, not turned on");
  const at = out.indexOf('data-item="public-links.turn-on#confirm"');
  assert.ok(at >= 0, "the banner's mark is drawn");
  const buttonAt = out.indexOf('data-item="public-links.turn-on"', at);
  assert.ok(buttonAt > at, "the Turn On button is inside the banner");
  const words = textOf(out.slice(at, buttonAt));
  assert.ok(words.includes(TURN_ON_QUESTION.title), "the banner says the question's title");
  assert.ok(words.includes(TURN_ON_QUESTION.body), "the banner says the question's body");
  assert.ok(!/>Cancel</.test(out), "no Cancel button: Turn On acts once, as today");
});

test("item 40b: the ingress port row and the Gateway on this host section show only on their route", async () => {
  const sections = (out: string) => [...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]!);
  const free = await drawn("free, not turned on");
  const account = await drawn("a new Cloudflare Account");
  const gateway = await drawn("this host as the gateway, edited, pinned");
  const via = await drawn("through another computer, its gateway asleep");
  const row = 'data-item="public-links.ingress-port"';
  assert.equal(free.includes(row), false, "Free: no ingress port row");
  assert.equal(account.includes(row), false, "Account: no ingress port row");
  assert.equal(gateway.includes(row), false, "Gateway: no ingress port row");
  assert.equal(via.includes(row), true, "Through another computer: the ingress port row shows");
  assert.ok(sections(gateway).includes("gateway"), "Gateway on this host shows on the gateway route");
  for (const [name, out] of [["Free", free], ["Account", account], ["Through", via]] as const)
    assert.equal(sections(out).includes("gateway"), false, `${name}: no Gateway on this host section`);
  assert.equal(gateway.includes('data-item="public-links.gateway"'), true, "the gateway editor draws on its route");
});

test("the route chooser draws its four option groups, the Through gateway's note under its hint, and unique ids for two gateways (Kit item 108)", async () => {
  const free = sectionOf(await drawn("free, not turned on"), "where");
  const titles = [...free.matchAll(/<p class="choice-group-title"[^>]*>([^<]*)<\/p>/g)].map((m) => textOf(m[1]!));
  assert.deepEqual(titles, ["Cloudflare", "Tailscale", "Your own web server", "Off"], "the four visible option group titles, in order");
  for (const m of free.matchAll(/<div class="choice-group" role="group" aria-labelledby="([^"]+)"><p class="choice-group-title" id="([^"]+)">/g))
    assert.equal(m[1], m[2], "each group is named by its own title");
  assert.equal((free.match(/class="choice-group"/g) ?? []).length, 4, "four titled groups");
  // The Through option's note is its own line under the hint, not folded into the hint.
  const via = sectionOf(await drawn("through another computer, its gateway asleep"), "where");
  const viaCard = [...via.matchAll(/<label class="choice" data-item="public-links\.route#through-gateway"[\s\S]*?<\/label>/g)].map((m) => m[0]!);
  assert.equal(viaCard.length, 1);
  assert.match(viaCard[0]!, /<span class="choice-desc" id="[^"]+-desc">Links go over Tailscale to vps\. vps must be on for them to open\.<\/span>/);
  assert.match(viaCard[0]!, /<span class="choice-desc choice-note" id="[^"]+-note">vps serves these with its own web server \(Your own domain\)\.<\/span>/);
  // Two gateways offered: both options carry the one parity mark, with distinct DOM ids (Kit 108's id fix).
  const two = sectionOf(await drawn("two gateways offered"), "where");
  const twoCards = [...two.matchAll(/<label class="choice" data-item="public-links\.route#through-gateway"[\s\S]*?<\/label>/g)].map((m) => m[0]!);
  assert.equal(twoCards.length, 2);
  const labelIds = twoCards.map((c) => /aria-labelledby="([^"]+)"/.exec(c)?.[1] ?? "");
  assert.equal(new Set(labelIds).size, 2, "the two Through options have distinct DOM ids");
  for (const id of labelIds) assert.ok(id && two.includes(`id="${id}"`), `the radio's label id ${id} is in the page`);
});

test("item 115: the four route headings show only on their route (Cloudflare tunnel on quick or account)", async () => {
  const sections = (out: string) => [...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]!);
  const free = sections(await drawn("free, not turned on"));
  const account = sections(await drawn("a new Cloudflare Account"));
  const gateway = sections(await drawn("this host as the gateway, edited, pinned"));
  const via = sections(await drawn("through another computer, its gateway asleep"));
  assert.ok(free.includes("free"), "Free route: Cloudflare tunnel shows");
  for (const id of ["account", "hosts-sending", "through"]) assert.equal(free.includes(id), false, `Free route hides ${id}`);
  assert.ok(account.includes("free"), "Account route: Cloudflare tunnel shows");
  assert.ok(account.includes("account"), "Account route: Cloudflare Account shows");
  for (const id of ["hosts-sending", "through"]) assert.equal(account.includes(id), false, `Account route hides ${id}`);
  assert.ok(gateway.includes("hosts-sending"), "gateway route: Hosts sending links here shows");
  for (const id of ["free", "account", "through"]) assert.equal(gateway.includes(id), false, `gateway route hides ${id}`);
  assert.ok(via.includes("through"), "via route: Through another computer shows");
  for (const id of ["free", "account", "hosts-sending"]) assert.equal(via.includes(id), false, `via route hides ${id}`);
});

test("an Account's tunnel shows under a heading true of it, and a held Verify Address says why beside it", async () => {
  const saved = sectionOf(await drawn("a saved Cloudflare Account, its token failing to go"), "free");
  assert.match(saved, /data-item="public-links\.route#tunnel-state"/, "the Account's tunnel state is drawn");
  assert.doesNotMatch(textOf(saved), /Cloudflare Free/, "never under Cloudflare Free's name");
  const held = sectionOf(await drawn("a new Cloudflare Account"), "address");
  assert.match(held, /<span class="form-row-hint" aria-hidden="true">Save the Account setting first\.<\/span>/, "the reason is on screen, not only read aloud");
});

test("item 115: the find box follows the route conditions — each heading and its rows only on its route", () => {
  const found = (route: unknown, q: string) => findSettings(q, { values: { "public-links.route": route }, holds: {} });
  const hasSection = (hits: ReturnType<typeof findSettings>, id: string) => hits.some((h) => h.kind === "section" && h.section === id);
  const hasItem = (hits: ReturnType<typeof findSettings>, id: string) => hits.some((h) => h.id === id || h.item === id);
  const via = { via: { nodeId: "n1" } };
  assert.ok(hasSection(found("quick", "Cloudflare tunnel"), "free"), "quick: Cloudflare tunnel is found");
  assert.ok(hasSection(found("account", "Cloudflare tunnel"), "free"), "account: Cloudflare tunnel is found");
  assert.equal(hasSection(found("self", "Cloudflare tunnel"), "free"), false, "self: Cloudflare tunnel is not found");
  assert.equal(hasSection(found(via, "Cloudflare tunnel"), "free"), false, "via: Cloudflare tunnel is not found");
  assert.ok(hasSection(found("account", "Cloudflare Account"), "account"), "account: Cloudflare Account is found");
  assert.equal(hasSection(found("quick", "Cloudflare Account"), "account"), false, "quick: Cloudflare Account is not found");
  assert.ok(hasSection(found("self", "Hosts sending links here"), "hosts-sending"), "self: Hosts sending links here is found");
  assert.equal(hasSection(found("quick", "Hosts sending links here"), "hosts-sending"), false, "quick: Hosts sending links here is not found");
  assert.ok(hasSection(found(via, "Through another computer"), "through"), "via: Through another computer is found");
  assert.equal(hasSection(found("quick", "Through another computer"), "through"), false, "quick: Through another computer is not found");
  // Rows placed only in a hidden section leave Find too: Free's Turn On on the gateway route; Through's ingress port on quick.
  assert.ok(hasItem(found("quick", "Turn On"), "public-links.turn-on"), "quick: Turn On is found");
  assert.equal(hasItem(found("self", "Turn On"), "public-links.turn-on"), false, "self: Turn On is not found");
  assert.ok(hasItem(found(via, "Ingress port"), "public-links.ingress-port"), "via: Ingress port is found");
  assert.equal(hasItem(found("quick", "Ingress port"), "public-links.ingress-port"), false, "quick: Ingress port is not found");
});

// ---- The route chooser on the kit's composite choice (item 47): choosing each route through the real binding ----

async function chooser(file: Partial<PublicLinksFile> = {}, opts: Parameters<typeof server>[1] = {}) {
  const { s, t } = server(file, opts);
  const links = createForm(PUBLIC_LINKS_FORM, t, plainCells);
  await links.load();
  const sc = screenOver([links], t, {}, plainCells);
  return { s, t, links, sc };
}

const CHOOSER_GW = { publicUrl: "https://share.example.com", front: "vhost" as const, sharePort: 4802, acceptFrom: "all" as const };

test("the route chooser changes the route through the kit's composite choice and saves what it picked (item 47)", async () => {
  // Free, Off and Account (ready): a value pick; clicking itself never writes a request.
  const free = await chooser({ route: "off" });
  free.sc.chooseRoute("free");
  assert.equal(free.links.field("public-links.route").value(), "quick");
  assert.deepEqual(free.s.puts, [], "picking writes nothing until Save Changes");
  assert.deepEqual(await free.links.save(), { status: "saved", notes: [] });
  assert.deepEqual(free.s.puts, ['links {"route":"quick"}']);

  const off = await chooser({ route: "quick" });
  off.sc.chooseRoute("off");
  assert.equal(off.links.field("public-links.route").value(), "off");
  await off.links.save();
  assert.deepEqual(off.s.puts, ['links {"route":"off"}']);

  const account = await chooser({ route: "off", account: { publicUrl: "https://share.example.com" } }, { hasToken: true });
  account.sc.chooseRoute("account");
  assert.equal(account.links.field("public-links.route").value(), "account");
  await account.links.save();
  assert.deepEqual(account.s.puts, ['links {"route":"account","account":{"publicUrl":"https://share.example.com"}}']);

  // A gateway already a gateway: the option is ready and picks its route.
  const via = await chooser({ route: "off" }, { gateways: [{ nodeId: "nVps", peer: "vps", publicUrl: "https://vps.example.com" }] });
  via.sc.chooseRoute("through-gateway");
  assert.deepEqual(via.links.field("public-links.route").value(), { via: { nodeId: "nVps" } });
  await via.links.save();
  assert.deepEqual(via.s.puts, ['links {"route":{"via":{"nodeId":"nVps"}}}']);
});

test("a needs-setup route option opens its setup help and selects its route in the draft, as today's pick did, never saving (PUB-044)", async () => {
  // The saved gateway is a web server: Funnel needs setup. Picking it opens the help and sets route self + front funnel.
  const funnel = await chooser({ route: "off", gateway: { ...CHOOSER_GW, front: "vhost" } });
  funnel.sc.chooseRoute("funnel");
  assert.equal(funnel.links.field("public-links.route").value(), "self");
  assert.deepEqual(funnel.links.field("public-links.gateway").value(), { ...CHOOSER_GW, front: "funnel" });
  assert.deepEqual(funnel.s.puts, [], "the pick itself sends no request");
  await funnel.links.save();
  assert.deepEqual(funnel.s.puts, ['links {"route":"self","gateway":{"publicUrl":"https://share.example.com","front":"funnel","sharePort":4802,"acceptFrom":"all"}}']);

  // Funnel saved: Your own web server needs setup and picks the web front back.
  const web = await chooser({ route: "off", gateway: { ...CHOOSER_GW, front: "funnel" } });
  web.sc.chooseRoute("own-web-server");
  assert.equal(web.links.field("public-links.route").value(), "self");
  assert.deepEqual(web.links.field("public-links.gateway").value(), { ...CHOOSER_GW, front: "vhost" });
  web.sc.chooseRoute("funnel");
  assert.deepEqual(web.links.field("public-links.gateway").value(), { ...CHOOSER_GW, front: "funnel" }, "picking Funnel again sets the funnel front");

  // A tunnel you run: the saved gateway is one, so the option shows and picks.
  const yours = await chooser({ route: "off", gateway: { ...CHOOSER_GW, front: "cloudflared" } });
  yours.sc.chooseRoute("you-run-it");
  assert.equal(yours.links.field("public-links.route").value(), "self");

  // Through another computer with no gateway offered: its help opens and nothing is picked.
  const another = await chooser({ route: "quick" });
  another.sc.chooseRoute("through-another");
  assert.equal(another.links.field("public-links.route").value(), "quick");
  assert.equal(another.links.dirty(), false, "no route exists to pick");
  assert.deepEqual(another.s.puts, []);

  // Cloudflare Account not set up: help opens, route account is selected, and Save refuses without a token (no request).
  const account = await chooser({ route: "quick" });
  account.sc.chooseRoute("account");
  assert.equal(account.links.field("public-links.route").value(), "account");
  assert.match(account.links.problem() ?? "", /Enter the public address\./);
  assert.deepEqual(await account.links.save(), { status: "skipped", why: "invalid" });
  assert.deepEqual(account.s.puts, []);
});


// ---- Desk-proofing: real bindings over a stand-in transport, temporary state, request counts ----

type Call = { method: string; path: string; body?: unknown };
function recorder(file: Partial<PublicLinksFile> = {}, o: { hasToken?: boolean; failRemove?: boolean } = {}) {
  const calls: Call[] = [];
  const s = { file: { version: 1, route: "quick", ...file } as PublicLinksFile, hasToken: !!o.hasToken };
  const info = (): PublicLinksInfo => ({ file: s.file, share: {} as PublicLinksInfo["share"], pinnedByEnv: [], broken: false, account: { hasToken: s.hasToken } });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    let body: unknown;
    if (typeof req?.body === "string" && req.body) body = JSON.parse(req.body);
    calls.push({ method, path, ...(body !== undefined ? { body } : {}) });
    if (path === PUBLIC_LINKS_ROUTE) return Response.json(info());
    if (path === VISITOR_LOGGING_ROUTE) return Response.json({ logVisitors: false, forwardIp: false });
    if (path === ACCOUNT_TOKEN_ROUTE) {
      if (method === "DELETE") {
        if (o.failRemove) return Response.json({ error: "The token file is read-only." }, { status: 400 });
        s.hasToken = false;
        return Response.json({ hasToken: false });
      }
      s.hasToken = true;
      return Response.json({ hasToken: true });
    }
    if (path === "/api/public-links/turn-on" && method === "POST") return Response.json(info());
    if (path === "/api/public-links/cloudflared/download" && method === "POST") return Response.json({ ok: true });
    if (path === "/api/public-links/verify" && method === "POST") return Response.json({ ok: true });
    if (path === "/api/public-links/candidate" && method === "DELETE") return Response.json(info());
    if (path === "/api/public-links/setup-chat" && method === "POST") return Response.json({ error: "No chat could start." }, { status: 400 });
    return new Response("no route", { status: 404 });
  };
  return { calls, s, t };
}

async function live(file: Partial<PublicLinksFile> = {}, o: { hasToken?: boolean; failRemove?: boolean } = {}) {
  const rec = recorder(file, o);
  const links = createForm(PUBLIC_LINKS_FORM, rec.t, plainCells);
  const visitors = createForm(VISITOR_LOGGING_FORM, rec.t, plainCells);
  await Promise.all([links.load(), visitors.load()]);
  rec.calls.length = 0;
  const sc = screenOver([links, visitors], rec.t, {}, plainCells);
  return { ...rec, links, visitors, sc };
}

test("the buttons press the real bindings over a stand-in transport: route, body, one question, Cancel sends nothing, Turn On no question", async () => {
  const { calls, sc } = await live({ route: "quick" });
  const turnOn = sc.actions["public-links.turn-on"];
  assert.equal(turnOn.decl.label, "Turn On");
  // Kit item 1 (a9d9222d5): Turn On has no confirm step; its banner states the question and one press sends once.
  assert.equal(turnOn.decl.confirm, undefined);
  let asked = 0;
  const accepted = await turnOn.press(async () => {
    asked++;
    return false;
  });
  assert.equal(asked, 0, "no question is asked: the banner above states it");
  assert.equal(accepted.status, "saved");
  assert.deepEqual(calls.filter((c) => c.path === "/api/public-links/turn-on"), [{ method: "POST", path: "/api/public-links/turn-on", body: {} }]);

  // Download: POST, no question, its own failure words for a checksum mismatch.
  const dl = sc.actions["public-links.download"];
  assert.equal((await dl.press(async () => false)).status, "saved");
  assert.deepEqual(calls.filter((c) => c.path === "/api/public-links/cloudflared/download"), [{ method: "POST", path: "/api/public-links/cloudflared/download", body: {} }]);

  // Verify: POST and its result kept on the screen until the route changes (PUB-040…PUB-042, PUB-099).
  const verify = sc.actions["public-links.verify"];
  assert.equal(verify.disabled() !== null, true, "blocked until the saved route is a gateway or Account");
  const account = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true });
  const accountVerify = account.sc.actions["public-links.verify"];
  assert.equal(accountVerify.disabled(), null);
  assert.equal((await accountVerify.press(async () => false)).status, "saved");
  assert.deepEqual(account.calls.filter((c) => c.path === "/api/public-links/verify"), [{ method: "POST", path: "/api/public-links/verify" }]);
  assert.equal(account.sc.lastVerifyResult()?.ok, true);

  // Cancel: DELETE on its own part, no question.
  const cancel = account.sc.cancelVerify;
  assert.equal(cancel.decl.id, "public-links.verify#cancel");
  assert.equal(cancel.decl.label, "Cancel");
  assert.equal((await cancel.press(async () => false)).status, "saved");
  assert.deepEqual(account.calls.filter((c) => c.path === "/api/public-links/candidate"), [{ method: "DELETE", path: "/api/public-links/candidate" }]);

  // Remove Token: DELETE; a refusal says the token is unchanged.
  const remove = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true, failRemove: true });
  const out = await remove.sc.actions["public-links.remove-token"].press(async () => false);
  assert.equal(out.status, "refused");
  assert.deepEqual(remove.calls.filter((c) => c.path === ACCOUNT_TOKEN_ROUTE), [{ method: "DELETE", path: ACCOUNT_TOKEN_ROUTE }]);
  assert.deepEqual(remove.sc.actions["public-links.remove-token"].error(), { message: "The token file is read-only. The token is unchanged.", partial: false });

  // Set Up With a Chat: POST with the option, its failure followed by "Nothing was set up."
  const chat = await live({ route: "quick" });
  const failed = await chat.sc.setupChats.account.press(async () => false);
  assert.equal(chat.sc.setupChats.account.error()?.message, "No chat could start. Nothing was set up.");
  assert.equal(failed.status, "refused");
  assert.deepEqual(chat.calls.filter((c) => c.path === "/api/public-links/setup-chat"), [{ method: "POST", path: "/api/public-links/setup-chat", body: { option: "account" } }]);
});

test("per-item temporary state resets on a route switch, on leaving the screen and on closing Settings", async () => {
  // An opened setup (a needs-setup route option) and an action's failure go when another route is picked.
  const s1 = await live({ route: "quick" });
  s1.sc.chooseRoute("account");
  assert.equal(s1.sc.openedSetup(), "account", "the Account setup help opened");
  s1.sc.chooseRoute("off");
  assert.equal(s1.sc.openedSetup(), null, "a route switch closes the setup help");
  // An action's failure goes on a route switch.
  const s2 = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true, failRemove: true });
  await s2.sc.actions["public-links.remove-token"].press(async () => false);
  assert.ok(s2.sc.actions["public-links.remove-token"].error(), "the removal failure is shown");
  s2.sc.chooseRoute("off");
  assert.equal(s2.sc.actions["public-links.remove-token"].error(), null, "a route switch clears the failure");
  // Leaving the screen (the panel unmounts: close) and opening it again (open) clear help and failures alike.
  const s3 = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true, failRemove: true });
  await s3.sc.actions["public-links.remove-token"].press(async () => false);
  s3.sc.chooseRoute("free");
  s3.sc.chooseRoute("account");
  s3.sc.close();
  assert.equal(s3.sc.actions["public-links.remove-token"].error(), null, "leaving the screen clears the failure");
  assert.equal(s3.sc.openedSetup(), null);
  s3.sc.open();
  assert.equal(s3.sc.actions["public-links.remove-token"].error(), null, "opening clears the last visit");
  // A Verify result is the visit's own: another route clears it.
  const s4 = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true });
  await s4.sc.actions["public-links.verify"].press(async () => false);
  assert.ok(s4.sc.lastVerifyResult(), "the Verify result shows");
  s4.sc.chooseRoute("off");
  assert.equal(s4.sc.lastVerifyResult(), null, "a route switch clears the Verify result");
  // The token box: what was typed is the draft's; closing Settings resets the form (the dialog's form.reset).
  const s5 = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true });
  s5.links.field("public-links.account-token").input("eyJh-token");
  assert.equal(s5.links.field("public-links.account-token").text(), "eyJh-token");
  s5.links.reset();
  assert.equal(s5.links.field("public-links.account-token").text(), "", "closing Settings clears the token box");
  assert.ok(!s5.links.field("public-links.account-token").value(), "and the token is no longer in the draft");
});

test("PL1: typing in the token or address box keeps the setup help, a Verify result and an action's reason; a real route switch clears them", async () => {
  // Saved Account with a token: Verify is available and its result shows.
  const a = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true });
  await a.sc.actions["public-links.verify"].press(async () => false);
  assert.ok(a.sc.lastVerifyResult(), "the Verify result shows");
  // Through another computer's setup help opens without picking a route (no gateway offered): help and result together.
  a.sc.chooseRoute("through-another");
  assert.equal(a.sc.openedSetup(), "through", "the setup help is open");
  assert.ok(a.sc.lastVerifyResult(), "the Verify result is still shown");
  // Typing in the token box and the Account address box: the route watcher runs with the same route and keeps both.
  a.links.field("public-links.account-token").input("eyJh-token");
  a.sc.watchRoute(a.links.field("public-links.route").value());
  assert.equal(a.sc.openedSetup(), "through", "typing the token keeps the setup help");
  assert.ok(a.sc.lastVerifyResult(), "typing the token keeps the Verify result");
  a.links.part("public-links.account" as never, ACCOUNT_URL as never).input("https://other.example.com");
  a.sc.watchRoute(a.links.field("public-links.route").value());
  assert.equal(a.sc.openedSetup(), "through", "typing the address keeps the setup help");
  assert.ok(a.sc.lastVerifyResult(), "typing the address keeps the Verify result");
  // A failed action's reason stays on typing too.
  const b = await live({ route: "account", account: { publicUrl: "https://share.example.com" } }, { hasToken: true, failRemove: true });
  await b.sc.actions["public-links.remove-token"].press(async () => false);
  assert.ok(b.sc.actions["public-links.remove-token"].error(), "the removal failure shows");
  b.links.field("public-links.account-token").input("typed");
  b.sc.watchRoute(b.links.field("public-links.route").value());
  assert.ok(b.sc.actions["public-links.remove-token"].error(), "typing keeps the failed action's reason");
  // A real route switch (another value, or another route variant) still clears the visit's temporary state.
  a.sc.watchRoute("off");
  assert.equal(a.sc.openedSetup(), null, "a route switch closes the setup help");
  assert.equal(a.sc.lastVerifyResult(), null, "a route switch clears the Verify result");
  b.sc.watchRoute({ via: { nodeId: "nVps" } });
  assert.equal(b.sc.actions["public-links.remove-token"].error(), null, "a switch to another route's variant clears the failure");
});

test("requests on open and while idle match today's: the two read routes once on open, and nothing while idle", async () => {
  // Today's screen (master src/components/PublicLinksSettings.tsx:53,60) made two resources when it opened — GET
  // /api/public-links and GET /api/visitor-logging — and kept no timer; the rebuilt screen opens the same two reads
  // once (PublicLinksSettingsSection's onMount) and polls nothing while it sits open.
  const rec = recorder();
  const links = createForm(PUBLIC_LINKS_FORM, rec.t, plainCells);
  const visitors = createForm(VISITOR_LOGGING_FORM, rec.t, plainCells);
  const sc = screenOver([links, visitors], rec.t, {}, plainCells);
  await sc.open();
  assert.deepEqual(
    rec.calls.map((c) => `${c.method} ${c.path}`).sort(),
    ["GET /api/public-links", "GET /api/visitor-logging"],
  );
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(rec.calls.length, 2, "nothing is read while idle");
  // A save writes only its own route; the visitor switches are their own form's save.
  links.field("public-links.route").pick("off");
  await links.save();
  // The kit's save reads afresh before it writes (writeOnce's rebase); the write itself is one PUT of this route.
  assert.deepEqual(rec.calls.slice(2).map((c) => `${c.method} ${c.path}`), ["GET /api/public-links", "PUT /api/public-links"]);
});

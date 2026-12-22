// Settings → Mesh on the Settings kit: its one staged form over the peers store
// (src/lib/settings-forms/mesh.ts) driven through createForm over a fake server of GET/PUT /api/mesh/settings, and its
// page (src/lib/settings-pages/mesh.ts) string-rendered by the kit's PageView (src/components/form/page.tsx) for its
// sections, hints and choice words. Every parity item of the screen is checked by the generated R1 render test
// (src/lib/settings-kit-r1-mesh.test.ts, src/lib/settings-kit/r1.test.helper.ts). First run in a fresh checkout compiles the
// kit's TSX for SSR (2-5 s); later runs reuse .cache/settings-kit-ssr (0.2-0.3 s).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeshLocalSettings } from "../../shared/mesh-local";
import type { SyncCategory } from "../../shared/protocol";
import type { FormBinding, InForceOf, SettingIdsOf, Transport } from "../../shared/settings-kit";
import { MESH_FORM } from "./settings-forms/mesh";
import { PAGE } from "./settings-pages/mesh";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
// PageView and Mesh's own words, from one compiled SSR graph (cached by file content).
const { PageView, words, rowDrawers } = await loadR1Screen("mesh", {
  component: new URL("../components/MeshSettings.tsx", import.meta.url),
  words: "MESH_WORDS",
  rowDrawers: "MESH_ROW_DRAWERS",
});

type Ids = SettingIdsOf<"mesh">;
type MeshRead = MeshLocalSettings & { inForce: InForceOf<Ids> };
interface Stored {
  /** null: nothing stored (the name is inherited). */
  hostLabel: string | null;
  inherited?: string;
  sync: Record<SyncCategory, boolean>;
  frontDoor: string | null;
  loginKinds: "all" | "api-keys";
  pinned?: boolean;
}

/** What GET /api/mesh/settings answers for a stored state: the read point's answers and the fields beside them. */
function infoOf(s: Stored): MeshRead {
  const { hostLabel, sync, frontDoor, loginKinds } = s;
  const f: InForceOf<Ids> = {
    "mesh.host-name":
      hostLabel === null
        ? { value: s.inherited ?? "box", why: "inherited", stored: undefined, from: "this host's id, else its computer's host name" }
        : { value: hostLabel, why: "stored", stored: hostLabel },
    "mesh.sync-settings": { value: sync.settings, why: "stored", stored: sync.settings },
    "mesh.sync-themes": { value: sync.themes, why: "stored", stored: sync.themes },
    "mesh.sync-extensions": { value: sync.extensions, why: "stored", stored: sync.extensions },
    "mesh.sync-logins": { value: sync.logins, why: "stored", stored: sync.logins },
    "mesh.subscriptions": s.pinned
      ? { value: "api-keys", why: "overridden", stored: loginKinds === "api-keys" ? "api-keys" : undefined, from: "Set by SOVA_SYNC_LOGIN_KINDS on this host." }
      : { value: loginKinds, why: loginKinds === "api-keys" ? "stored" : "default", stored: loginKinds === "api-keys" ? "api-keys" : undefined },
    "mesh.front-door": frontDoor === null ? { value: null, why: "default", stored: undefined } : { value: frontDoor, why: "stored", stored: frontDoor },
  };
  const effective = s.pinned ? "api-keys" : loginKinds;
  return {
    hostLabel: f["mesh.host-name"].value ?? "box",
    sync: { ...sync },
    frontDoor,
    ...(effective === "api-keys" ? { loginKinds: "api-keys" as const } : {}),
    ...(s.pinned ? { loginKindsPinned: true as const } : {}),
    inForce: f,
  };
}

/** The one route: GET answers the read point, PUT merges the body as the server does; `fail` refuses a write. */
function server(init: Partial<Stored> = {}) {
  const s: Stored = {
    hostLabel: "laptop",
    sync: { settings: true, themes: true, extensions: true, logins: true },
    frontDoor: null,
    loginKinds: "all",
    ...init,
  };
  const out = {
    s,
    puts: [] as unknown[],
    fail: null as null | { status: number; error: string },
    readFails: false,
  };
  const t: Transport = async (path, req) => {
    assert.equal(path, "/api/mesh/settings");
    if (out.readFails && !req?.method) return Response.json({ error: "boom" }, { status: 500 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as Partial<MeshLocalSettings>;
      out.puts.push(body);
      if (out.fail) return Response.json({ error: out.fail.error }, { status: out.fail.status });
      if (body.hostLabel !== undefined) s.hostLabel = body.hostLabel;
      if (body.sync) s.sync = { ...s.sync, ...body.sync };
      if (body.frontDoor !== undefined) s.frontDoor = body.frontDoor;
      if (body.loginKinds !== undefined) s.loginKinds = body.loginKinds ?? "all";
    }
    return Response.json(infoOf(s));
  };
  return { out, t };
}

async function loaded(init?: Partial<Stored>) {
  const { out, t } = server(init);
  const form = createForm(MESH_FORM, t, plainCells, { outside: (id) => (id === "mesh.on" ? true : undefined) });
  await form.load();
  return { s: out, form };
}

test("one form: the values read from the read point; a save sends only the fields that changed", async () => {
  const { s, form } = await loaded();
  assert.equal(form.field("mesh.host-name").value(), "laptop");
  assert.equal(form.field("mesh.front-door").value(), null);
  assert.equal(form.field("mesh.subscriptions").value(), "all");
  form.field("mesh.host-name").input(" desk ");
  form.field("mesh.sync-themes").pick(false);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [{ hostLabel: "desk", sync: { themes: false } }], "the name trimmed by its rule, only the moved category sent");
  assert.ok(!form.dirty());
  s.puts.length = 0;
  form.field("mesh.front-door").input("https://door.example");
  await form.save();
  assert.deepEqual(s.puts, [{ frontDoor: "https://door.example" }]);
  s.puts.length = 0;
  form.field("mesh.front-door").input("");
  await form.save();
  assert.deepEqual(s.puts, [{ frontDoor: null }], "cleared: null");
  s.puts.length = 0;
  form.field("mesh.subscriptions").pick("api-keys");
  await form.save();
  assert.deepEqual(s.puts, [{ loginKinds: "api-keys" }]);
  assert.equal(form.field("mesh.subscriptions").saved(), "api-keys");
});

test("nothing stored reads as the declaration's defaults, with the inherited name in force", async () => {
  const { s, form } = await loaded({ hostLabel: null, inherited: "box", sync: { settings: true, themes: true, extensions: true, logins: true }, frontDoor: null, loginKinds: "all" });
  assert.equal(form.field("mesh.host-name").value(), null, "nothing stored: the declaration's default");
  assert.equal(form.field("mesh.host-name").text(), "", "the box is empty");
  assert.equal(form.field("mesh.host-name").inForce()?.value, "box", "the value in force is the inherited host id");
  assert.equal(form.field("mesh.host-name").inForce()?.why, "inherited");
  form.field("mesh.front-door").input("https://door.example");
  await form.save();
  assert.deepEqual(s.puts, [{ frontDoor: "https://door.example" }], "an untouched empty name writes nothing");
});

test("SOVA_SYNC_LOGIN_KINDS pins the subscriptions row: it shows the pinned value, why, and never overwrites the stored one", async () => {
  const { s, form } = await loaded({ loginKinds: "all", pinned: true });
  const f = form.field("mesh.subscriptions");
  assert.equal(f.value(), "api-keys", "the row shows the value in force");
  assert.equal(f.saved(), "api-keys");
  assert.equal(f.inForce()?.why, "overridden");
  assert.equal(f.inForce()?.from, "Set by SOVA_SYNC_LOGIN_KINDS on this host.");
  assert.equal(f.disabled(), "Set by SOVA_SYNC_LOGIN_KINDS on this host.", "the row is read-only, with the reason");
  assert.ok(!form.dirty(), "the stored value was not counted as edited");
  form.field("mesh.host-name").input("desk");
  await form.save();
  assert.deepEqual(s.puts, [{ hostLabel: "desk" }], "no loginKinds sent: the stored value stays");
});

test("a refusal keeps the edits in the server's words", async () => {
  const { s, form } = await loaded();
  s.fail = { status: 409, error: "peers.json couldn't be written" };
  form.field("mesh.host-name").input("desk");
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: s.fail.error, partial: false, http: 409 });
  assert.deepEqual(form.error(), { message: s.fail.error, partial: false });
  assert.ok(form.dirty(), "the edit waits");
  s.fail = null;
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [{ hostLabel: "desk" }, { hostLabel: "desk" }], "the failed try and the retry each sent the one field");
});

test("a blank name and a bad front door are the fields' own problems and Save waits", async () => {
  const { s, form } = await loaded();
  const name = form.field("mesh.host-name");
  name.input("");
  assert.equal(name.problem(), "This host needs a name.");
  assert.equal(form.problem(), "Mesh: This host needs a name.");
  name.input("x".repeat(81));
  assert.equal(name.problem(), "This host's name can be at most 80 characters.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  assert.deepEqual(s.puts, []);
  name.input("desk");
  const door = form.field("mesh.front-door");
  for (const [bad, said] of [
    ["not a url", "The front door must be a web address, like https://sova.example.ts.net."],
    ["ftp://x.example.com", "The front door must start with http:// or https://."],
    ["https://x.example.com/path", "The front door is a scheme, host and port only, with no path."],
    ["https://u:p@x.example.com", "The front door is a scheme, host and port only, with no path."],
    ["https://x.example.com/?a=1", "The front door is a scheme, host and port only, with no path."],
    ["https://x.example.com/#h", "The front door is a scheme, host and port only, with no path."],
  ] as const) {
    door.input(bad);
    assert.equal(door.problem(), said, bad);
    assert.equal(form.problem(), `Mesh: ${said}`);
    assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  }
  door.input("https://sova.tail1234.ts.net");
  assert.equal(form.problem(), null);
});

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** The page as the screen draws it (its own words), over a form of the test's. */
const render = (form: FormBinding<any>) => html(() => PageView({ page: PAGE, forms: [form], words, rowDrawers }));

test("the page is the brief's: J's two sections in order, today's legend, labels, hints and placeholder", async () => {
  const { form } = await loaded();
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["this-host", "what-syncs"]);
  assert.deepEqual([...out.matchAll(/<h3 class="form-title"[^>]*>([^<]+)</g)].map((m) => m[1]), ["This host", "What syncs"]);
  assert.deepEqual([...out.matchAll(/<legend class="form-legend">([^<]+)</g)].map((m) => m[1]!.trim()), ["Keep in sync with peers"]);
  const labels = [...out.matchAll(/<(?:span class="toggle-title"|label class="field-label"[^>]*|legend class="field-label")>([^<]+)/g)].map((m) => m[1]!.trim());
  assert.deepEqual(
    labels.filter((l) => !/^mesh\.|^This host$|^What syncs$/.test(l)),
    ["This host's name", "Front door", "Settings", "Themes", "Extensions", "Logins", "Sync subscriptions to this host"],
  );
  for (const w of [
    "Shown beside its sessions on every host, and in New Session's Host field.",
    "One address that reaches whichever host is up. Leave it empty if you open each host by its own address.",
    "Sova's settings, the model policy and mode defaults.",
    "The themes in your themes folder. Which one this browser wears stays its own.",
    "Installed extensions and their manifest.",
    "Provider sign-ins and API keys in pi's auth.json, and Claude Code's login. Tailscale and SSH keys never leave their machine.",
  ]) {
    assert.ok(out.includes(w), w);
  }
  assert.ok(out.includes('placeholder="https://sova.tail1234.ts.net"'));
  assert.ok(!/Public entry URL|Add a Peer|Remove Peer|Stored in|Copy Path/.test(out), "none of J's sample parts");
  assert.ok(out.includes("How this host appears to its peers, and what it keeps the same as them. Peers themselves are added on the Mesh page."), "today's one lead line");
});

test("the subscriptions row draws On/Off (all / api-keys) with today's state lines under their parts, and the pinned row shows the reason once", async () => {
  const { form } = await loaded();
  const out = render(form);
  const options = [...out.matchAll(/<label class="choice" data-item="([^"]+)">[\s\S]*?<span class="choice-title"[^>]*>([^<]*)<\/span><span class="choice-desc"[^>]*>([^<]*)<\/span>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(options, [
    ["mesh.subscriptions#on", "On", "Sign-ins like Claude Code and ChatGPT move with the API keys."],
    [
      "mesh.subscriptions#off",
      "Off",
      "Only API keys come and go. Sign-ins already here stay, but nothing refreshes or shares them, so a copy from another host can go stale.",
    ],
  ]);
  assert.ok(!out.includes("mesh.subscriptions#pinned"), "not pinned: the row draws no pinned mark and no placeholder");
  assert.ok(!out.includes("Set by SOVA_SYNC_LOGIN_KINDS on this host."), "not pinned: the reason is not said");
  // The kit's own pinned row: its reason line under #pinned, said once.
  const { form: pinnedForm } = await loaded({ pinned: true });
  assert.equal(pinnedForm.field("mesh.subscriptions").inForce()?.why, "overridden");
  const pinned = render(pinnedForm);
  const row = /<fieldset[^>]*data-item="mesh\.subscriptions"[^>]*>[\s\S]*?<\/fieldset>/.exec(pinned)?.[0] ?? "";
  assert.equal((row.match(/<input[^>]*type="radio"[^>]*disabled/g) ?? []).length, 2, "both options wait while pinned");
  assert.match(row, /<input[^>]*value="api-keys"[^>]*checked/, "the value in force is checked");
  assert.match(row, /<span[^>]*class="field-hint row-why"[^>]*data-item="mesh\.subscriptions#pinned">Set by SOVA_SYNC_LOGIN_KINDS on this host\.<\/span>/);
  assert.equal((pinned.match(/Set by SOVA_SYNC_LOGIN_KINDS on this host\./g) ?? []).length, 1, "the reason is said once");
});

test("a failed read shows the screen's own words", async () => {
  const { out, t } = server();
  out.readFails = true;
  const form = createForm(MESH_FORM, t, plainCells, { outside: (id) => (id === "mesh.on" ? true : undefined) });
  await form.load();
  assert.equal(form.loadError(), "boom");
  const shown = render(form);
  assert.match(shown, /Couldn't read the mesh settings\./);
  assert.match(shown, /Nothing was changed\./);
});

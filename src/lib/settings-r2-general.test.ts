// Run: pnpm test -- src/lib/settings-r2-general.test.ts
// Rule R2's per-setting tests for Settings → General: generated from its declarations (shared/settings/general.ts)
// and run through its own forms (src/lib/settings-forms/general.ts) over the in-process app, with the owner re-read
// from the scratch stores, not the GET route. No socket, no process.
// Time (R6): 2.9 s fresh at load 21, 3.2-5.0 s at load 25-60, 10.3 s at load 63; over the unit tier's 2 s target
// and the 5 s ceiling under load. The cause is importing server/app.ts for the in-process app (testApp) plus the
// custom world's stand-in AgentCpu (32 generated cases over five forms); the lighter app is the proof engine owner's,
// as Alignment's R2 header says.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import type { FormBinding, FormSpec, SettingOnlyId, Transport } from "../../shared/settings-kit";
import type { FormOptions } from "./settings-kit/form";
import { declOf, isSetting } from "../../shared/settings/index";
import { r2RemoveStored, r2StoreDoc, r2Suite, type R2World } from "./settings-kit/r2.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { FORMS } from "./settings-forms/index";
import { GENERAL_FORM_OPTIONS, TAG_PART } from "./settings-forms/general";

// Agents' CPU's route needs a stand-in AgentCpu (no systemd or process is started in the unit tier): the real
// installed-service shape, Linux, 4096 cores (the declaration's rule's max), with a systemd that holds the slices.
const slices = new Map<string, { quota: string; weight: string }>();
const sliceOf = (name: string) => (slices.has(name) ? slices : slices.set(name, { quota: "infinity", weight: "[not set]" })).get(name)!;
const said = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const standInSystemd = async (file: string, args: string[]) => {
  if (file === "systemd-run" && args[0] === "--version") return said("systemd 258 (258)\n");
  if (file !== "systemctl" || args[0] !== "--user") return { code: 1, stdout: "", stderr: "no" };
  const [verb, ...rest] = args.slice(1);
  if (verb === "show" && rest[0] === "--property=Version") return said("Version=258\n");
  if (verb === "show") return said(`CPUWeight=${sliceOf(rest[0]!).weight}\nCPUQuotaPerSecUSec=${sliceOf(rest[0]!).quota}\n`);
  if (verb === "start" || verb === "stop") return said("");
  if (verb === "set-property" && rest[0] === "--runtime") {
    const it = sliceOf(rest[1]!);
    for (const a of rest.slice(2)) {
      const [k, v] = a.split("=") as [string, string];
      if (k === "CPUWeight") it.weight = v;
      if (k === "CPUQuota") it.quota = v === "" ? "infinity" : `${Number(v.replace("%", "")) / 100}s`;
    }
    return said("");
  }
  return { code: 1, stdout: "", stderr: "no" };
};

const { scratchRoot } = await import("../../server/test-scratch");
const agentDir = scratchRoot("sova-settings-r2-general-");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const appP = (async () => (await import("../../server/mesh/app-test-fixtures")).testApp())();
const ownersP = import("../../server/settings-owners.test.helper");
const updatesP = import("../../server/updates/routes");
const authP = import("../../server/auth");
const cpuP = import("../../server/agent-cpu");
const updatesStateP = import("../../server/updates/state");
const updatesManagerP = import("../../server/updates/manager");
const [app, { STORE_OWNERS, OWNERS }, updates, auth, cpu, updatesStateMod, updatesManagerMod] = await Promise.all([appP, ownersP, updatesP, authP, cpuP, updatesStateP, updatesManagerP]);
cpu.setAgentCpuForTest(
  new cpu.AgentCpu({ exec: standInSystemd, env: {}, platform: "linux", cores: () => 4096, ownCgroup: () => "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n", legacyBusy: () => false, ppid: () => 4321 }),
);

// Seed at least one live release so the generated choicesFrom-part edges run a live pick, not only the refused one,
// and serve the Updates routes from a stand-in manager whose git answers the seeded releases (no process, no socket).
const seededReleases = [
  { tag: "v0.19.0", sha: "a".repeat(40), date: "2026-11-01", newest: true, running: false, older: false, withdrawn: null, notesUrl: null },
  { tag: "v0.18.2", sha: "b".repeat(40), date: "2026-10-01", newest: false, running: false, older: false, withdrawn: null, notesUrl: null },
];
/** Each generated check starts from the form's defaults with the seeded release list. */
const seedUpdatesFile = () =>
  updatesStateMod.writeUpdatesFile(updatesStateMod.updatesFile(), {
    source: { kind: "stable" },
    autoCheck: true,
    autoUpgrade: false,
    lastCheck: null,
    lastUpgrade: null,
    releases: { at: "2026-12-01T00:00:00Z", releases: seededReleases },
    holdAfter: null,
  });
seedUpdatesFile();
const fakeGit = async (args: string[]) => {
  const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
  if (args[0] === "ls-remote") return ok(`${seededReleases[0]!.sha}\trefs/tags/v0.19.0\n${seededReleases[1]!.sha}\trefs/tags/v0.18.2\n${"c".repeat(40)}\trefs/tags/stable\n`);
  if (args[0] === "rev-parse" && args[1] === "--is-shallow-repository") return ok("false\n");
  if (args[0] === "-c") return ok("");
  if (args[0] === "for-each-ref" && (args[1] ?? "").includes("creatordate:short")) return ok("v0.19.0\t2026-11-01\nv0.18.2\t2026-10-01\n");
  return { code: 1, stdout: "", stderr: "" };
};
updates.setUpdatesForTest(
  new updatesManagerMod.UpdatesManager({
    file: updatesStateMod.updatesFile(),
    jobsDir: join(agentDir, "sova", "updates", "jobs"),
    repo: "file:///r2-general",
    checksOff: true,
    startedHead: null,
    install: async () => ({ kind: "check-only", whyNot: null, checkout: "/r2-general-checkout", unit: null, launcher: null, installPort: null, noExtensions: false, noAppEntry: false }),
    git: () => fakeGit,
    now: () => Date.parse("2026-12-01T12:00:00Z"),
    timers: { set: () => 0, clear: () => {} },
    startDelayMs: 0,
    launch: async () => null,
    port: () => 47_917,
    healthUrl: () => "http://127.0.0.1:47917/api/health",
    pid: 4321,
    uid: 1000,
    jobEnv: () => ({}),
    serverLog: join(agentDir, "sova", "app-server.log"),
    log: () => {},
  }),
);
const { AUTH_COOKIE, initAuthToken, setAuthPort, sovaToken } = auth;
const port = 47_917;
initAuthToken();
setAuthPort(port);
const self = `127.0.0.1:${port}`;
const transport: Transport = async (path, init) => {
  const headers = new Headers(init?.headers);
  for (const [k, v] of Object.entries({ Host: self, Origin: `http://${self}`, "Sec-Fetch-Site": "same-origin", Cookie: `${AUTH_COOKIE}=${sovaToken()}` })) headers.set(k, v);
  if (init?.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  const lower: Record<string, string> = {};
  headers.forEach((v, k) => (lower[k] = v));
  const incoming = { headers: lower, socket: { remoteAddress: "127.0.0.1" }, url: path, method: init?.method ?? "GET" };
  return app.fetch(new Request(`http://${self}${path}`, { ...init, headers }), { incoming });
};
const g = globalThis as { localStorage?: Storage };
if (!g.localStorage) {
  const items = new Map<string, string>();
  g.localStorage = {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (k) => void items.delete(k),
    setItem: (k, v) => void items.set(k, String(v)),
  };
}
after(() => {
  updates.setUpdatesForTest(null);
  cpu.setAgentCpuForTest(null);
  rmSync(agentDir, { recursive: true, force: true });
});
const formOptions = (spec: FormSpec<any>): FormOptions => GENERAL_FORM_OPTIONS(spec, () => []);
const world: R2World = {
  makeForm: (spec) => {
    seedUpdatesFile();
    return createForm(spec, transport, plainCells, formOptions(spec));
  },
  transport,
  choicesOf: (decl) => {
    const setting = decl.id.includes("#") ? decl.id.slice(0, decl.id.indexOf("#")) : decl.id;
    const spec = (FORMS.general as readonly FormSpec<any>[]).find((s) => (s.settings as readonly string[]).includes(setting));
    return spec ? formOptions(spec).choicesNow?.(decl.id) : undefined;
  },
  readOwner: (id) => {
    const mod = (FORMS.general as readonly FormSpec<any>[]).length;
    assert.ok(mod > 0);
    const d = declOf(id);
    assert.ok(d && isSetting(d), `r2: ${id} is no declared setting`);
    const owner = STORE_OWNERS[d.store as keyof typeof STORE_OWNERS];
    assert.ok(owner, `r2: no owner read for store ${d.store} (${id})`);
    const pick = OWNERS[id as SettingOnlyId];
    assert.ok(pick, `r2: no owner pick for ${id}`);
    return pick.pick(owner.read(r2StoreDoc(agentDir, d.store)));
  },
  remove: (id) => {
    const d = declOf(id);
    assert.ok(d && isSetting(d), `r2: ${id} is no declared setting`);
    r2RemoveStored(agentDir, d);
  },
};

await r2Suite("general", FORMS.general, {
  world,
  formOptions,
  parts: (decl, form) =>
    decl.id === "general.update-source" ? [(form as FormBinding<"general.update-source">).part("general.update-source", TAG_PART)] : [],
});

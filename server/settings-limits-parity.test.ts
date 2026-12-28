// Run: pnpm test -- server/settings-limits-parity.test.ts
// Settings' forms check each server limit before Save (§app.settings-dialog/save-bar: a value the
// server would refuse is red and Save waits; one it takes is never red). For every numeric or length
// limit a settings route enforces, both sides of it go to both checks: the form's own validator (the
// pure function its draft store asks) and the route's strict parse (a PUT on the real app, in-process,
// throwaway PI_CODING_AGENT_DIR). Each must take the value at the limit and refuse the one past it,
// so the two agree. A form that lets through what the server refuses (Overseer limits up to 1000 vs a
// server max of 500, D1) or refuses what the server takes fails here, naming the limit.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { readdirSync } from "node:fs";
import type { Rule } from "../shared/form-rules";
import { scratchRoot } from "./test-scratch";
import { pathWithoutClaude } from "./testing/path-without-claude";

const agentDir = scratchRoot("sova-settings-parity-");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
// A library with one profile to edit (Sova seeds none: an older build's starter, as most computers have).
{
  const { legacyProfile, writeSubagentProfiles } = await import("../pi-config/extensions/subagents/subagent-profiles.ts");
  writeSubagentProfiles(agentDir, { version: 1, profiles: [legacyProfile(agentDir)] });
}
// No program but git in the unit tier: with no `claude` on PATH a claude-code pick's version check
// answers without a spawn, and the drift list is primed empty (as src/lib/settings-forms-roundtrip.test.ts).
process.env.PATH = pathWithoutClaude();
after(() => rmSync(agentDir, { recursive: true, force: true }));

const { testApp } = await import("./mesh/app-test-fixtures");
const { pageHeaders } = await import("./testing/page");
const app = await testApp();

const { OVERSEER_FORM, OVERSEER_IDS, SETTINGS_ROUTE } = await import("../src/lib/settings-forms/overseer");
const { CAP_SETTING } = await import("../src/lib/overseer-form");
const providerLimits = await import("../src/lib/provider-limits");
const profiles = await import("../src/lib/subagent-profiles-draft");
const { quietHoursProblem } = await import("../src/lib/notifications-screen");
const links = await import("../src/lib/settings-forms/public-links");

type Json = any;
async function get(url: string): Promise<Json> {
  const res = await app.request(url);
  assert.equal(res.status, 200, `GET ${url}`);
  return res.json();
}
/** The route's verdict: taken (2xx) or refused (4xx, with its words). Never a 5xx. */
async function putStatus(url: string, body: unknown): Promise<{ ok: boolean; error?: string }> {
  // As the operator's page sends it: some settings (Public links) pass only the page's own click.
  const res = await app.request(url, { method: "PUT", headers: { "Content-Type": "application/json", ...pageHeaders() }, body: JSON.stringify(body) });
  assert.ok(res.status < 500, `PUT ${url} answered ${res.status}`);
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  return res.ok ? { ok: true } : { ok: false, error: json.error };
}

interface Limit {
  name: string;
  /** The shared rule both sides read (shared/*-limits.ts): its edges are the values below, and the
      server refuses in the rule's own words. */
  rule?: Rule;
  /** No rule, but the server still refuses in the form's sentence. */
  sameWords?: boolean;
  /** Values at the limit (taken) and past it (refused). `v` is what the user types or the list they build. */
  takes: unknown[];
  refuses: unknown[];
  /** The form's check: its problem sentence, or null. */
  client(v: unknown): string | null | Promise<string | null>;
  server(v: unknown): Promise<{ ok: boolean; error?: string }>;
  known?: string;
  /** The server refuses in these words instead of the form's (a route that tells an API caller the whole rule). */
  serverWords?: string;
}

const long = (n: number) => "x".repeat(n);
const limits = await import("../shared/overseer-limits");
const titleLimits = await import("../shared/session-title-limits");
const providerLimitRules = await import("../shared/provider-limits");
const instructionRules = await import("../shared/model-instructions");
const accountLimits = await import("../shared/account-limits");
const { firstIssue, problemOf } = await import("../shared/form-rules");
/** A rule's edges: the values at it (taken) and just past it (refused). */
function ruled(rule: Rule): Pick<Limit, "name" | "rule" | "takes" | "refuses"> {
  if (rule.kind === "whole") return { name: `${rule.label} (${rule.min} to ${rule.max}, whole)`, rule, takes: [rule.min, rule.max], refuses: [rule.min - 1, rule.max + 1, rule.min + 0.5] };
  if (rule.kind === "text") {
    const min = rule.min ?? 0;
    return { name: `${rule.label} (${min} to ${rule.max} characters)`, rule, takes: [long(Math.max(min, 1)), long(rule.max), ...(min ? [] : [""])], refuses: [long(rule.max + 1), ...(min ? [""] : [])] };
  }
  throw new Error(`no edges for a ${rule.kind} rule (${rule.label}): give takes and refuses`);
}
const fresh = { overseer: await get("/api/settings/overseer"), baton: await get("/api/baton/settings"), titles: await get("/api/settings/session-titles"), subagents: await get("/api/settings/subagents"), decisions: await get("/api/settings/decisions"), push: await get("/api/push"), links: await get("/api/public-links") };
const subLimits = await import("../shared/subagent-limits");
const profileLimits = await import("../shared/profile-limits");
const meshLimits = await import("../shared/mesh-limits");
// The screen's own form field (src/lib/settings-forms/mesh.ts): the same check its row makes before Save.
const { createForm } = await import("../src/lib/settings-kit/form");
const { plainCells } = await import("../src/lib/settings-kit/cells");
const { MESH_FORM } = await import("../src/lib/settings-forms/mesh");
const meshForm = createForm(MESH_FORM, async (path, init) => {
  const headers = new Headers(init?.headers);
  for (const [k, v] of Object.entries(pageHeaders())) headers.set(k, v);
  return app.request(path, { ...init, headers });
}, plainCells, { outside: (id) => (id === "mesh.on" ? true : undefined) });
await meshForm.load();
const meshFieldProblem = (id: "mesh.host-name" | "mesh.front-door", v: string): string | null => {
  const f = meshForm.field(id);
  f.input(v);
  const problem = f.problem();
  meshForm.discard();
  return problem;
};
const pushLimits = await import("../shared/push-limits");
const linkLimits = await import("../shared/public-links-limits");
const outreachLimits = await import("../shared/outreach-limits");
const mcpLimits = await import("../shared/mcp-limits");
const mcpLib = await import("../src/lib/mcp");
/** The add route's own parse of the form's body (the route then checks the server, which the unit tier never reaches). */
const mcpAdd = async (b: Json) => {
  try {
    (await import("./mcp/routes")).entryOfNew(b);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
};
const outreachForm = await import("../src/lib/settings-forms/outreach");
const outreachStore = await import("./outreach/settings");
/** The save's own parse (the route also asks the senders, which the unit tier never reaches). */
const outreachSave = async (patch: Json) => {
  const r = outreachStore.saveOutreach(patch);
  return "error" in r ? { ok: false, error: r.error } : { ok: true };
};
const outreachDraft = async () => outreachForm.outreachValuesOf(outreachStore.readOutreachState().file);
// The page's own check (Public links' form, src/lib/settings-forms/public-links.ts), over the gateway as it would be saved.
const linkClient = (patch: Json) => links.gatewayProblem({ publicUrl: "https://share.example.com", front: "vhost", sharePort: 4802, acceptFrom: "all", ...patch });
const linkServer = (patch: Json) => putStatus("/api/public-links", { route: "self", gateway: { publicUrl: "https://share.example.com", front: "vhost", sharePort: 4802, acceptFrom: "all", ...patch } });
const { addProfile } = await import("./profiles-store");
const teamSeed = (await get("/api/settings/team")).defaults;
/** Subagents profile 0 with its teams on (on Claude Code picks, which this process can verify), edited by `edit`. */
const subProfile = (edit: (p: Json) => void): Json => {
  const p: Json = JSON.parse(JSON.stringify(fresh.subagents.settings.profiles[0]));
  const claude = { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null };
  p.teams = JSON.parse(JSON.stringify({ coordinator: { ...teamSeed.coordinator, ...claude }, monitor: { ...teamSeed.monitor, ...claude, role: "monitor" }, handover: teamSeed.handover }));
  edit(p);
  return p;
};
const subClient = (edit: (p: Json) => void) => firstIssue(profiles.profilesFields({ version: 1, default: fresh.subagents.default, profiles: [subProfile(edit)] }))?.message ?? null;
const subServer = (edit: (p: Json) => void) => putStatus("/api/settings/subagents", { version: 1, profiles: [subProfile(edit)] });
const ovSettings = (): Json => JSON.parse(JSON.stringify(fresh.overseer.settings));
/**
 * The Overseer's own form check over settings `s` (its boxes hold text, as the form keeps them): the kit form made
 * over a fake read of the current server settings, with `s`'s differences typed or picked into its fields as the
 * screen does, then its problem sentence without the form's "Overseer: " prefix.
 */
const ovClient = async (s: Json, notes = ""): Promise<string | null> => {
  const t = async (path: string) => (path === SETTINGS_ROUTE ? Response.json(fresh.overseer) : Response.json({ text: "" }));
  const form = createForm(OVERSEER_FORM, t as never, plainCells);
  await form.load();
  const f = (id: string) => form.field(id as never) as unknown as { value(): unknown; input(raw: string): void; pick(v: unknown): void };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const id of OVERSEER_IDS) {
    if (id === "overseer.notes") {
      if (notes !== "") f(id).input(notes);
      continue;
    }
    if (id === "overseer.quick-actions") {
      if (!same(f(id).value(), s.quickActions)) f(id).pick(s.quickActions);
      continue;
    }
    if (id === "overseer.explorer") {
      if (!same(f(id).value(), s.explorer)) f(id).pick(s.explorer);
      continue;
    }
    if (id === "overseer.extra-instructions") {
      if (f(id).value() !== s.extraSystemPrompt) f(id).input(String(s.extraSystemPrompt));
      continue;
    }
    if (id === "overseer.pair-notes") {
      const v = s.pairNotesEachWay;
      if (v === null) {
        if (f(id).value() !== null) f(id).pick(null);
      } else if (f(id).value() !== v) f(id).input(String(v));
      continue;
    }
    const capKey = (CAP_SETTING as Record<string, string>)[id];
    if (capKey) {
      const v = s.caps?.[capKey];
      if (f(id).value() !== v) f(id).input(String(v));
      continue;
    }
    if (id === "overseer.auto-resume") {
      if (f(id).value() !== (s.autoResume !== false)) f(id).pick(s.autoResume !== false);
      continue;
    }
    const raw = id === "overseer.proactivity" ? s.proactivity : id === "overseer.model" ? s.model : id === "overseer.thinking" ? s.thinking : undefined;
    if (raw !== undefined && !same(f(id).value(), raw)) f(id).pick(raw);
  }
  const p = form.problem();
  return p?.startsWith("Overseer: ") ? p.slice("Overseer: ".length) : p;
};
const ovServer = (s: Json) => putStatus("/api/settings/overseer", s);
const withAction = (patch: Json) => {
  const s = ovSettings();
  s.quickActions[0] = { ...s.quickActions[0], ...patch };
  return s;
};
const withActions = (n: number) => {
  const s = ovSettings();
  s.quickActions = Array.from({ length: n }, (_, i) => s.quickActions[i] ?? { id: `custom-${i}`, label: `Action ${i}`, description: "", prompt: "Go." });
  return s;
};

const LIMITS: Limit[] = [
  {
    name: "MCP server name (never sova)",
    rule: mcpLimits.SERVER_NAME_RULE,
    takes: ["docs", "sova2"],
    refuses: ["sova", "SOVA", " sova "],
    client: (v) => problemOf(mcpLimits.SERVER_NAME_RULE, v),
    server: (v) => mcpAdd({ way: "address", name: v, address: "https://mcp.example.com" }),
  },
  {
    name: "MCP secret's name (letters, digits and underscores)",
    rule: mcpLimits.SECRET_NAME_RULE,
    takes: ["", "API_KEY", "_x1"],
    refuses: ["1KEY", "a-b", "a.b"],
    client: (v) => mcpLib.secretNameIssue(v as string),
    server: (v) => mcpAdd({ way: "command", name: "docs", command: "docs-server", secretName: v }),
  },
  {
    ...ruled(outreachLimits.SENDER_LABEL_RULE),
    client: async (v) => outreachForm.outreachProblem({ ...(await outreachDraft()), "outreach.labels": { local: v as string } }),
    server: (v) => outreachSave({ labels: v === "" ? {} : { local: v } }),
  },
  {
    name: "Outreach socket (an absolute path)",
    rule: outreachLimits.SOCKET_RULE,
    takes: ["", "/srv/wa/sender.sock"],
    refuses: ["wa/sender.sock", "./x.sock"],
    client: async (v) => outreachForm.outreachProblem({ ...(await outreachDraft()), "outreach.sender": { local: v === "" ? {} : { socket: v as string } } }),
    server: (v) => outreachSave({ sender: { local: v === "" ? {} : { socket: v } } }),
  },
  {
    name: "Outreach number name (lowercase, digits and dashes, at most 32)",
    rule: outreachLimits.NUMBER_NAME_RULE,
    takes: ["sales", `a${"-".repeat(31)}`],
    refuses: ["Sales", "", "-x", `a${"b".repeat(32)}`],
    client: async (v) => outreachForm.outreachProblem({ ...(await outreachDraft()), "outreach.numbers": [{ id: v as string, socket: "/srv/wa/sales.sock" }] }),
    server: (v) => outreachSave({ numbers: [{ id: v, socket: "/srv/wa/sales.sock" }] }),
  },
  ...limits.CAP_KEYS.map(
    (k): Limit => ({
      ...ruled(limits.CAP_RULES[k]),
      // The box holds what was typed: the text of the number.
      client: (v) => ovClient({ ...ovSettings(), caps: { ...ovSettings().caps, [k]: v } }),
      server: (v) => ovServer({ ...ovSettings(), caps: { ...ovSettings().caps, [k]: v } }),
    }),
  ),
  ...(["label", "description", "prompt"] as const).map(
    (k): Limit => ({ ...ruled(limits.QA_RULES[k]), client: (v) => ovClient(withAction({ [k]: v })), server: (v) => ovServer(withAction({ [k]: v })) }),
  ),
  { name: "Overseer quick actions (at most 12)", sameWords: true, takes: [1, 12], refuses: [13], client: (v) => ovClient(withActions(v as number)), server: (v) => ovServer(withActions(v as number)) },
  { ...ruled(limits.EXTRA_PROMPT_RULE), client: (v) => ovClient({ ...ovSettings(), extraSystemPrompt: v }), server: (v) => ovServer({ ...ovSettings(), extraSystemPrompt: v }) },
  { ...ruled(limits.PAIR_NOTES_RULE), client: (v) => ovClient({ ...ovSettings(), pairNotesEachWay: v }), server: (v) => ovServer({ ...ovSettings(), pairNotesEachWay: v }) },
  {
    name: "Notes each way, per pairing: Unlimited (∞, null)",
    takes: [null],
    refuses: [],
    client: (v) => ovClient({ ...ovSettings(), pairNotesEachWay: v }),
    server: (v) => ovServer({ ...ovSettings(), pairNotesEachWay: v }),
  },
  {
    ...ruled(limits.NOTES_RULE),
    client: (v) => ovClient(ovSettings(), v as string),
    server: async (v) => putStatus("/api/overseer/notes", { text: v, base: (await get("/api/overseer/notes")).text }),
  },
  {
    ...ruled(providerLimitRules.LIMIT_RULE),
    client: (v) => providerLimits.limitsProblem({ zai: String(v) }),
    server: (v) => putStatus("/api/settings/provider-limits", { limits: { zai: v } }),
  },
  // Each box's rule names its model and is made for it (the form's field checks it: src/lib/settings-pages/models.ts).
  ...instructionRules.INSTRUCTION_FIELDS.map((field): Limit => {
    const rule = instructionRules.modelInstructionsRule("mock/m1", field);
    return { ...ruled(rule), client: (v) => problemOf(rule, v), server: (v) => putStatus("/api/settings/model-instructions", { models: { "mock/m1": { [field]: v } } }) };
  }),
  {
    ...ruled(accountLimits.LOGIN_NAME_RULE),
    // The rename box shows exactly its rule's sentence. A label the rule takes reaches the login lookup (404 for this unknown id); one it refuses is a 400 first.
    client: (v) => problemOf(accountLimits.LOGIN_NAME_RULE, v),
    server: async (v) => {
      const res = await app.request("/api/claude/accounts/no-such-login", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: v }) });
      return res.status === 400 ? { ok: false, error: ((await res.json()) as { error?: string }).error } : { ok: true };
    },
  },
  ...(["intervalMinutes", "quietMinutes"] as const).map(
    (key): Limit => ({
      ...ruled(titleLimits.TITLE_RULES[key]),
      // The kit form's number field checks the shared rule (src/lib/settings-forms/summaries.ts → form.ts).
      client: (v) => problemOf(titleLimits.TITLE_RULES[key], String(v)),
      server: (v) => putStatus("/api/settings/session-titles", { ...fresh.titles.settings, [key]: v }),
    }),
  ),
  {
    // A profile's name as yours' writer adds it (Settings → Profiles' editor and Save Current As Profile check the same rule).
    ...ruled(profileLimits.PROFILE_LABEL_RULE),
    client: (v) => problemOf(profileLimits.PROFILE_LABEL_RULE, v),
    server: async (v) => {
      try {
        addProfile({ label: v as string }, join(agentDir, `profiles-${Math.random()}.json`));
        return { ok: true };
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    },
  },
  {
    // A profile file's read: a name an older Sova saved, up to 60, still reads (§chat.profiles/profile-name).
    ...ruled(profileLimits.PROFILE_READ_RULE),
    client: (v) => problemOf(profileLimits.PROFILE_READ_RULE, v),
    server: async (v) => {
      const { parseProfile } = await import("../shared/profiles");
      const r = parseProfile({ id: "named", label: v });
      return "error" in r ? { ok: false, error: r.error } : { ok: true };
    },
  },
  {
    ...ruled(subLimits.PROFILE_NAME_RULE),
    client: (v) => subClient((p) => (p.name = v)),
    server: (v) => subServer((p) => (p.name = v)),
  },
  ...([["coordinator", "Coordinator"], ["monitor", "Monitor"]] as const).flatMap(([r, name]) => [
    { ...ruled(subLimits.ROLE_RULE), name: `${name} role name`, refuses: [long(65), ""], client: (v: unknown) => subClient((p) => (p.teams[r].role = v)), server: (v: unknown) => subServer((p) => (p.teams[r].role = v)) },
    { ...ruled(subLimits.INSTRUCTIONS_RULE), name: `${name} instructions`, client: (v: unknown) => subClient((p) => (p.teams[r].instructions = v)), server: (v: unknown) => subServer((p) => (p.teams[r].instructions = v)) },
  ]),
  ...(Object.keys(subLimits.TEAM_RULES) as (keyof typeof subLimits.TEAM_RULES)[]).map((f) => {
    const set = (v: unknown) => (p: Json) => {
      const path = subLimits.TEAM_NUMBERS[f].path;
      path.slice(0, -1).reduce((o: Json, k) => o[k], p.teams)[path.at(-1)!] = v;
    };
    return { ...ruled(subLimits.TEAM_RULES[f]), client: (v: unknown) => subClient(set(typeof v === "number" ? String(v) : v)), server: (v: unknown) => subServer(set(v)) };
  }),
  {
    name: "Notifications quiet hours start (HH:MM, 00:00 to 23:59)",
    takes: ["00:00", "23:59"],
    refuses: ["24:00", "23:60", "7:00"],
    client: (v) => quietHoursProblem({ enabled: true, start: v as string, end: "06:00" }),
    server: (v) => putStatus("/api/push/settings", { ...fresh.push.settings, quietHours: { enabled: true, start: v, end: "06:00" } }),
  },
  {
    name: "Phone Notifications contact address (mailto: or https://, at most 200)",
    rule: pushLimits.CONTACT_RULE,
    takes: ["", "mailto:you@example.com", "https://ops.example.com", `mailto:${"a".repeat(180)}@example.com`],
    refuses: ["ops@example.com", "mailto:a b@example.com", "https://u:p@example.com", "https://localhost", `mailto:${"a".repeat(190)}@example.com`],
    client: (v) => problemOf(pushLimits.CONTACT_RULE, v),
    server: (v) => putStatus("/api/push/settings", { ...fresh.push.settings, contact: v === "" ? null : v }),
  },
  {
    ...ruled(linkLimits.SHARE_PORT_RULE),
    client: (v) => problemOf(linkLimits.SHARE_PORT_RULE, v) ?? linkClient({ sharePort: Number(v) }),
    server: (v) => linkServer({ sharePort: v }),
  },
  {
    ...ruled(linkLimits.INGRESS_PORT_RULE),
    // Its declared rule, which the kit's number row parses by (R2's settings-r2-public-links holds the field's edges).
    client: (v) => problemOf(linkLimits.INGRESS_PORT_RULE, v),
    server: (v) => putStatus("/api/public-links", { route: { via: { nodeId: "n1" } }, ingressPort: v }),
  },
  {
    name: "Public links public address (https://, a host only)",
    rule: linkLimits.PUBLIC_URL_RULE,
    takes: ["https://share.example.com", "https://share.example.com/"],
    refuses: ["", "http://share.example.com", "https://share.example.com/x", "https://u:p@share.example.com"],
    client: (v) => linkClient({ publicUrl: v as string }),
    server: (v) => linkServer({ publicUrl: v }),
  },
  {
    name: "Public links preview address (https://*.domain)",
    rule: linkLimits.PREVIEW_URL_RULE,
    takes: ["https://*.example.com", "https://*.preview.example.com:8443"],
    refuses: ["https://example.com", "https://*.example.com/x", "http://*.example.com"],
    client: (v) => linkClient({ previewUrl: v as string }),
    server: (v) => linkServer({ previewUrl: v }),
  },
  {
    ...ruled(meshLimits.HOST_LABEL_RULE),
    refuses: ["", "   ", "n".repeat(81)],
    client: (v) => meshFieldProblem("mesh.host-name", v as string),
    server: (v) => putStatus("/api/mesh/settings", { hostLabel: v }),
  },
  {
    name: "Mesh front door (a scheme, host and port only)",
    rule: meshLimits.FRONT_DOOR_RULE,
    takes: ["", "https://sova.example.ts.net", "http://10.0.0.1:4800"],
    refuses: ["not a url", "ftp://x.example.com", "https://x.example.com/path"],
    client: (v) => meshFieldProblem("mesh.front-door", v as string),
    server: (v) => putStatus("/api/mesh/settings", { frontDoor: v === "" ? null : v }),
  },
];

describe("each settings limit: the form and the server agree on both sides of it", () => {
  for (const limit of LIMITS) {
    test(limit.name, { todo: limit.known }, async () => {
      const shown = (v: unknown) => (typeof v === "string" && v.length > 12 ? `${v.length} characters` : JSON.stringify(v));
      for (const v of limit.takes) {
        assert.equal(await limit.client(v), null, `${limit.name}: the form refuses ${shown(v)}, a value at the limit`);
        const s = await limit.server(v);
        assert.ok(s.ok, `${limit.name}: the server refuses ${shown(v)}, a value at the limit: ${s.error}`);
      }
      for (const v of limit.refuses) {
        const said = await limit.client(v);
        assert.notEqual(said, null, `${limit.name}: the form takes ${shown(v)}, past the limit (it would fail only at Save)`);
        const s = await limit.server(v);
        assert.ok(!s.ok, `${limit.name}: the server takes ${shown(v)}, past the limit`);
        if (limit.serverWords !== undefined) assert.equal(s.error, limit.serverWords, `${limit.name}: the server refuses ${shown(v)} in other words than its own`);
        else if (limit.rule || limit.sameWords) assert.equal(s.error, said, `${limit.name}: the server refuses ${shown(v)} in other words than the form`);
      }
    });
  }
  test("every rule in a shared limits table (shared/*-limits.ts) has a row above, or is a kit-drawn screen's", async () => {
    // A screen the Settings kit draws proves its rules in its generated per-setting suite
    // (src/lib/settings-r2-<screen>.test.ts): the field's own sentence is the server's refusal, at each edge.
    const { KIT_DRAWN } = await import("../src/lib/settings/kit-drawn");
    const { isSetting, screenOf, settingsList } = await import("../shared/settings/index");
    const kitRules = settingsList().flatMap((d) => (isSetting(d) && d.rule && KIT_DRAWN.has(screenOf(d.id)) ? [d.rule] : []));
    const tested = new Set<unknown>([...LIMITS.map((l) => l.rule), ...kitRules]);
    const rulesIn = (v: unknown): Rule[] =>
      v && typeof v === "object" ? ("kind" in v && "label" in v ? [v as Rule] : Object.values(v).flatMap(rulesIn)) : [];
    for (const file of readdirSync(join(import.meta.dirname, "../shared")).filter((f) => f.endsWith("-limits.ts"))) {
      for (const rule of rulesIn(await import(`../shared/${file}`))) assert.ok(tested.has(rule), `${file}: "${rule.label}" has no row in LIMITS`);
    }
  });
  test("MCP Servers: the Add form's secret-name rule is the route's (D12)", async () => {
    const { secretNameIssue } = await import("../src/lib/mcp");
    const { isSecretName } = await import("./mcp/values");
    for (const n of ["API_KEY", "_x", "a1", "A", "bad-name x", "1KEY", "a.b", "KEY ", "é", "A_B_C9"]) {
      assert.equal(secretNameIssue(n.trim()) === null, isSecretName(n.trim()), `"${n}": the form and the route disagree`);
    }
  });
  test("Merge Queue: a time limit box's whole minutes are the project file's seconds the save takes, and its cap is the server's (D13)", async () => {
    const mq = await import("../src/lib/merge-queue-settings");
    const { check } = await import("../shared/form-rules");
    const typed = (t: string) => {
      const r = check(mq.minutesRule(cap), t);
      return r.ok ? r.value : null;
    };
    const { parseChange } = await import("./merge-queue/settings-edit");
    const { HOOK_TIMEOUT_MAX } = await import("../shared/project-contract");
    const cap = Math.round(HOOK_TIMEOUT_MAX / 60);
    const server = (sec: number) => {
      try {
        parseChange({ checks: { unit: { timeoutSec: sec } } });
        return true;
      } catch {
        return false;
      }
    };
    for (const m of [1, cap]) {
      assert.equal(typed(String(m)), m, `the form refuses ${m} minutes`);
      assert.equal(server(m * 60), true, `the save refuses ${m} minutes`);
    }
    for (const m of [0, cap + 1]) {
      assert.equal(typed(String(m)), null, `the form takes ${m} minutes`);
      assert.equal(server(m * 60), false, `the save takes ${m} minutes`);
    }
    for (const t of ["", "-", "1e", "1.", "2.5", "-3", "a5", " ", "99999"]) assert.equal(typed(t), null, `the form takes "${t}"`);
  });
  test("a refusal names the field in words, never an internal key (D1's 'caps.concurrentSessions')", async () => {
    const s = ovSettings();
    s.caps.concurrentSessions = 1001;
    const r = await ovServer(s);
    assert.equal(r.ok, false);
    assert.doesNotMatch(r.error ?? "", /caps\.|quickActions\[|extraSystemPrompt/, r.error);
  });
});

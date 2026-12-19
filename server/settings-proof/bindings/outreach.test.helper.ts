/**
 * Settings → Outreach, proven (shared/settings/outreach.ts). Saved as the screen saves: the form's Save sends the whole
 * form (PUT /api/outreach with sender, acceptFrom, numbers and labels, the others as the file holds them), Pause all
 * sending at once (PUT /api/outreach { paused }), an organization's sender on its page (PUT /api/outreach/orgs/<id>).
 * The world (outreachWorld, made once before the proofs): an organization with Ann, who has a WhatsApp number, and two
 * WhatsApp senders in-process (server/outreach/sender-test-fixtures.ts: the sender's real state machine and IPC over a
 * fake WhatsApp, reached through an in-memory stream): this host's own on its default socket, and the added number
 * `office`'s on a folder of its own. A third socket (`office` moved there) has no sender. No systemd: a sender that
 * doesn't answer offers no unit. The places:
 * - outreach: a send to Ann (server/outreach/core.ts send, as the outreach-send effect runs it): which sender it went
 *   from, or its refusal's code; and a peer's send through this host (server/outreach/relay.ts, mounted with the mesh
 *   stood in: the caller is a peer of this host's);
 * - overseer: the overseers' sova_whatsapp status (server/overseer-whatsapp.ts whatsappTool, the global Overseer's and
 *   a project overseer's of the organization); and the Overseer's file tools' guard over each added number's folder
 *   (server/outreach/protected-paths.ts, as server/overseer-deny.ts SecretGuard holds it at a file-tool call).
 * Product modules are imported when the world is made, after the test file set the scratch agent dir.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

type Sender = ReturnType<typeof import("../../outreach/sender-test-fixtures").inProcessSender>;
interface World {
  orgId: string;
  personId: string;
  /** This host's own sender, on the default socket. */
  host: Sender;
  /** The added number office's sender, on its own socket. */
  office: Sender;
  /** office as the form adds it, its sender answering; and moved to a socket nothing answers. */
  officeNumber: { id: string; socket: string };
  movedNumber: { id: string; socket: string };
  /** The world's folder. */
  root: string;
  relay: { request(path: string, init: RequestInit, env: unknown): Response | Promise<Response> };
}
let world: World | null = null;
/** Whether this host's sender runs (its stand-in unit's state). */
let hostUp = true;
function startHost(): void {
  w().host.start();
  hostUp = true;
}
const w = (): World => {
  if (!world) throw new Error("settings proof: the outreach world isn't made (outreachWorld)");
  return world;
};

/** The peer that sends through this host in the relay's proofs, and another this host may accept instead. */
const DESK = "nDESK";
const OTHER = "nOTHER";

/** What Outreach acts on, made once: the organization and Ann, the two senders, the relay. */
export async function outreachWorld(env: ProofEnv): Promise<{}> {
  delete process.env.SOVA_WA_SOCKET;
  delete process.env.SOVA_WA_HOME;
  const orgs = await import("../../orgs");
  const { inProcessSender } = await import("../../outreach/sender-test-fixtures");
  const { setSenderClientOptionsForTest } = await import("../../outreach/whatsapp");
  const { setSystemctlForTest } = await import("../../outreach/unit");
  const { mountOutreachRelay } = await import("../../outreach/relay");
  const { Hono } = await import("hono");
  // systemd stood in: this host's sender has its unit, sova-whatsapp.service, serving its default socket, active while
  // the in-process sender runs, and its start starts it; nothing else is installed, and nothing is spawned.
  setSystemctlForTest(async (args) => {
    if (args[1] !== "sova-whatsapp.service") return { code: 1, stdout: "" };
    if (args[0] === "start") return startHost(), { code: 0, stdout: "" };
    return { code: 0, stdout: `LoadState=loaded\nActiveState=${hostUp ? "active" : "inactive"}\nEnvironment=PI_CODING_AGENT_DIR=${env.agentDir}\n` };
  });
  const root = join(env.agentDir, "outreach-proof");
  mkdirSync(join(root, "ws"), { recursive: true });
  const org = await orgs.createOrg({ name: "Outreach Proof", dir: join(root, "ws") });
  const ann = await orgs.addPerson(org.id, { name: "Ann", role: "Staff", contact: { whatsapp: "+1 555 000 0100" } });
  const officeHome = join(root, "wa-office");
  mkdirSync(officeHome, { recursive: true });
  mkdirSync(join(root, "wa-moved"), { recursive: true });
  // Every proof's sends stay far inside the sender's limits.
  const host = inProcessSender({ env: { ...process.env }, me: "15550000123", limits: "0/1000/1000" });
  const office = inProcessSender({ env: { ...process.env, SOVA_WA_HOME: officeHome }, me: "15550000456", limits: "0/1000/1000" });
  const bySocket = new Map([
    [host.socket, host],
    [office.socket, office],
  ]);
  setSenderClientOptionsForTest({ connect: (path: string) => (bySocket.get(path) ?? host).connect(path), retryMs: 0 });
  const relay = new Hono();
  mountOutreachRelay(relay, { requestPeer: (c) => ((c.env as { meshPeer?: { nodeId: string } } | undefined)?.meshPeer ?? null) as never, peers: () => [{ nodeId: DESK, label: "Desk" }, { nodeId: OTHER, label: "Other" }] as never });
  world = {
    root,
    orgId: org.id,
    personId: ann.id,
    host,
    office,
    officeNumber: { id: "office", socket: office.socket },
    movedNumber: { id: "office", socket: join(root, "wa-moved", "sender.sock") },
    relay,
  };
  return {};
}
export async function stopOutreachWorld(): Promise<void> {
  if (!world) return;
  world.host.stop();
  world.office.stop();
  const { resetLocalClient, setSenderClientOptionsForTest } = await import("../../outreach/whatsapp");
  resetLocalClient();
  setSenderClientOptionsForTest({});
  (await import("../../outreach/unit")).setSystemctlForTest(null);
  world = null;
}

// ---- saving, as the screen does -------------------------------------------------------------------------

type File = import("../../../shared/outreach").OutreachFile;
const ok = async (res: Response, what: string): Promise<Response> => {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}): ${await res.clone().text()}`);
  return res;
};
/** The form's Save: the whole form as the page's draft of the file holds it, with `change` made. */
async function saveForm(env: ProofEnv, change: Partial<Pick<File, "sender" | "acceptFrom" | "numbers" | "labels">>): Promise<Response> {
  // The draft's base read comes from the owner's one read point (no sender probe per save); the save itself is the
  // screen's own PUT route, whole, as the page sends it.
  const { readOutreachState } = await import("../../outreach/settings");
  const file = readOutreachState().file;
  return env.request("/api/outreach", json("PUT", { sender: file.sender, acceptFrom: file.acceptFrom, numbers: file.numbers ?? [], labels: file.labels ?? {}, ...change }));
}
/** The organization's page's pick (null: the default). */
const pickOrgSender = (env: ProofEnv, sender: string | null) => env.request(`/api/outreach/orgs/${w().orgId}`, json("PUT", { sender }));

// ---- the places ------------------------------------------------------------------------------------------

/** Which of the world's senders sent, from how many each has sent before and after. */
async function whoSent<T>(act: () => Promise<T>): Promise<{ out: T; from: string }> {
  const { host, office } = w();
  const [h, o] = [host.sent(), office.sent()];
  const out = await act();
  const from = host.sent() > h ? "this host's sender" : office.sent() > o ? "office's sender" : "no sender";
  return { out, from };
}
let sends = 0;
/** A send to Ann, as the outreach-send effect runs it: where it went from, or its refusal; and the sender it logged. */
async function sendToAnn(): Promise<{ said: string; label?: string }> {
  const { send } = await import("../../outreach/core");
  const { readSendLog } = await import("../../outreach/log");
  const { orgId, personId } = w();
  const { out, from } = await whoSent(() => send({ orgId, personId, note: "Proof", by: "operator", key: `proof-send-${++sends}` }));
  const line = readSendLog(orgId).at(-1);
  return { said: out.outcome === "sent" ? `sent from ${from}` : `${out.outcome}: ${out.code}`, ...(line?.senderLabel ? { label: line.senderLabel } : {}) };
}
const SEND_SEAM = "server/outreach/core.ts send (a send to Ann, as the outreach-send effect runs it)";
const SEND_NONE = { none: "a send resolves its sender, number and pause when it runs (server/outreach/core.ts send); a held send runs this step at its release, after the save" };

/** A peer's send through this host's relay: from which sender, or its refusal's code. */
async function relayedSend(from = DESK): Promise<string> {
  const { out, from: by } = await whoSent(async () => {
    const res = await w().relay.request("/api/peer/outreach/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idem: `proof-relay-${++sends}`, digits: "15550000100", text: "Proof" }) }, { meshPeer: { nodeId: from } });
    return (await res.json()) as { ok?: boolean; code?: string };
  });
  return out.ok ? `relayed from ${by}` : `refused: ${out.code}`;
}
const RELAY_SEAM = "server/outreach/relay.ts mountOutreachRelay gate and send (a peer's send through this host)";
const RELAY_NONE = { none: "the relay reads outreach.json at each peer's request; none made before the save is answered after it" };

type Tool = { execute(id: string, params: unknown): Promise<{ content: { text: string }[]; details: { sender: string } }> };
/** The overseers' sova_whatsapp as their tool lists build it: the global Overseer's, or a project overseer's of the organization. */
async function overseerTool(who: "global" | "project"): Promise<Tool> {
  const { whatsappTool } = await import("../../overseer-whatsapp");
  const actions = join(w().root, "wa-actions.jsonl");
  return whatsappTool({
    who,
    ...(who === "project" ? { orgOf: () => w().orgId } : { resolveOrg: (r: unknown) => String(r) }),
    attended: () => true,
    unattendedRefusal: "not in this run",
    overseerId: () => "proof-overseer",
    actionsFile: () => actions,
    refusal: (m: string) => new Error(m),
    obj: (p: unknown) => p,
    str: (d: string) => d,
  }) as unknown as Tool;
}
/** Its status read: the text's lines, or the refusal. */
async function statusOf(tool: Tool): Promise<string[]> {
  try {
    return (await tool.execute("proof-call", { op: "status" })).content[0]!.text.split("\n");
  } catch (e) {
    return [`refused: ${(e as Error).message}`];
  }
}
const TOOL_SEAM = (who: string) => `server/overseer-whatsapp.ts whatsappTool (${who}'s sova_whatsapp status)`;
/** The sender a status names, and its state: its first line. */
const senderLine = async (tool: Tool) => (await statusOf(tool))[0]!;
const OFF_LINE = "refused: Outreach is off: there is no WhatsApp sender. The user sets one up in Settings → Outreach.";
const HOST_LINE = (label = "This host") => `WhatsApp sender ${label} (local), on this host: open · linked number …123.`;
const OFFICE_LINE = "WhatsApp sender office (local:office), on this host: open · linked number …456.";
const MOVED_LINE = "WhatsApp sender office (local:office), on this host: stopped: no process answers its socket.";

// ---- the settings ----------------------------------------------------------------------------------------

type Route = File["sender"];
const HOST: Route = { local: {} };
const OFFICE: Route = { number: { id: "office" } };
const sender: SettingBinding<Route> = {
  // office is added on the form first, so it can be picked as the default.
  prepare: async (env) => void (await ok(await saveForm(env, { numbers: [w().officeNumber], acceptFrom: [DESK] }), "adding office")),
  values: [HOST, OFFICE, "off"],
  missing: { noFile: "outreach.json without its sender is unreadable: read as off, and every save refused until it is fixed or removed (server/outreach/settings.ts parseOutreach)" },
  save: (v, env) => saveForm(env, { sender: v }),
  malformed: [
    { body: "on", error: /sender must be \\"off\\", \{local\}, \{number\} or \{via\}/, send: (b, env) => saveForm(env, { sender: b as Route }) },
    { body: { number: { id: "nobody" } }, error: "the default is nobody, which is not an added number", send: (b, env) => saveForm(env, { sender: b as Route }) },
  ],
  places: {
    outreach: [
      {
        seam: SEND_SEAM,
        observe: async () => (await sendToAnn()).said,
        expect: (v) => (v === "off" ? "refused: off" : "local" in (v as object) ? "sent from this host's sender" : "sent from office's sender"),
        opened: SEND_NONE,
      },
      {
        seam: RELAY_SEAM,
        observe: () => relayedSend(),
        expect: (v) => (v === "off" ? "refused: no-sender" : "local" in (v as object) ? "relayed from this host's sender" : "relayed from office's sender"),
        opened: RELAY_NONE,
      },
    ],
    overseer: {
      seam: TOOL_SEAM("the global Overseer"),
      observe: async () => senderLine(await overseerTool("global")),
      expect: (v) => (v === "off" ? OFF_LINE : "local" in (v as object) ? HOST_LINE() : OFFICE_LINE),
      // A chat's tool, built before the save, reads the file at each call.
      opened: { take: () => overseerTool("global"), observe: (h) => senderLine(h as Tool) },
    },
  },
};

type Num = { id: string; socket: string };
/** Is a file in each of office's two folders (its sender's, and the one it moved to) hidden from the Overseer's file tools? */
async function foldersHidden(): Promise<{ office: boolean; moved: boolean }> {
  const { SecretGuard } = await import("../../overseer-deny");
  await import("../../outreach/protected-paths");
  const { dirname } = await import("node:path");
  const g = new SecretGuard();
  return { office: g.isSecret(join(dirname(w().officeNumber.socket), "config.json")), moved: g.isSecret(join(dirname(w().movedNumber.socket), "config.json")) };
}
const numbers: SettingBinding<readonly Num[] | "office" | "moved"> = {
  // The organization sends through office: with no such number, it falls back to the default, this host's.
  prepare: async (env) => {
    await ok(await saveForm(env, { sender: HOST, numbers: [w().officeNumber] }), "adding office");
    await ok(await pickOrgSender(env, "local:office"), "picking office for the organization");
  },
  // office as added (its sender answers), then moved to a socket nothing answers; by name, as the world makes them.
  values: ["office", "moved", []],
  save: (v, env) => saveForm(env, { numbers: v === "office" ? [w().officeNumber] : v === "moved" ? [w().movedNumber] : (v as Num[]) }),
  malformed: [
    { body: [{ id: "Office!", socket: "/tmp/x.sock" }], error: "A number's name is lowercase letters, digits and dashes, at most 32.", send: (b, env) => saveForm(env, { numbers: b as Num[] }) },
    { body: [{ id: "office", socket: "relative.sock" }], error: "office: the socket path must be absolute.", send: (b, env) => saveForm(env, { numbers: b as Num[] }) },
  ],
  places: {
    outreach: {
      seam: SEND_SEAM,
      observe: async () => (await sendToAnn()).said,
      expect: (v) => (v === "office" ? "sent from office's sender" : v === "moved" ? "refused: sender-down" : "sent from this host's sender"),
      opened: SEND_NONE,
    },
    overseer: [
      {
        seam: TOOL_SEAM("the organization's project overseer"),
        observe: async () => senderLine(await overseerTool("project")),
        expect: (v) => (v === "office" ? OFFICE_LINE : v === "moved" ? MOVED_LINE : HOST_LINE()),
        opened: { take: () => overseerTool("project"), observe: (h) => senderLine(h as Tool) },
      },
      {
        seam: "server/outreach/protected-paths.ts outreachSecretDirs, as server/overseer-deny.ts SecretGuard holds it at an Overseer file-tool call",
        observe: foldersHidden,
        expect: (v) => ({ office: v === "office", moved: v === "moved" }),
        opened: { none: "the guard is made at each of the Overseer's file-tool calls (server/overseer-deny.ts); none made before the save is used after it" },
      },
    ],
  },
};

const labels: SettingBinding<Record<string, string>> = {
  prepare: async (env) => void (await ok(await saveForm(env, { sender: HOST }), "picking this host's sender")),
  values: [{ local: "Front desk" }, { local: "Lobby" }],
  save: (v, env) => saveForm(env, { labels: v }),
  malformed: [{ body: { local: "Call 5550001234" }, error: "A label can't hold a phone number: use a name, like Office.", send: (b, env) => saveForm(env, { labels: b as Record<string, string> }) }],
  places: {
    outreach: {
      seam: SEND_SEAM,
      observe: async () => (await sendToAnn()).label,
      expect: (v) => v.local ?? "This host",
      opened: SEND_NONE,
    },
    overseer: {
      seam: TOOL_SEAM("the global Overseer"),
      observe: async () => senderLine(await overseerTool("global")),
      expect: (v) => HOST_LINE(v.local ?? "This host"),
      opened: { take: () => overseerTool("global"), observe: (h) => senderLine(h as Tool) },
    },
  },
};

const acceptFrom: SettingBinding<"all" | string[]> = {
  prepare: async (env) => void (await ok(await saveForm(env, { sender: HOST }), "picking this host's sender")),
  values: [[DESK], "all", [OTHER]],
  save: (v, env) => saveForm(env, { acceptFrom: v }),
  malformed: [{ body: "everyone", error: /acceptFrom must be \\"all\\" or a list of StableIDs/, send: (b, env) => saveForm(env, { acceptFrom: b as string[] }) }],
  places: {
    outreach: {
      seam: RELAY_SEAM,
      observe: () => relayedSend(DESK),
      expect: (v) => (v === "all" || v.includes(DESK) ? "relayed from this host's sender" : "refused: not-accepted"),
      opened: RELAY_NONE,
    },
  },
};

const paused: SettingBinding<boolean> = {
  prepare: async (env) => void (await ok(await saveForm(env, { sender: HOST }), "picking this host's sender")),
  // As the switch saves it, at once.
  save: (v, env) => env.request("/api/outreach", json("PUT", { paused: v })),
  places: {
    outreach: {
      seam: SEND_SEAM,
      observe: async () => (await sendToAnn()).said,
      expect: (v) => (v ? "refused: paused" : "sent from this host's sender"),
      opened: SEND_NONE,
    },
    overseer: {
      seam: TOOL_SEAM("the global Overseer"),
      observe: async () => (await statusOf(await overseerTool("global"))).some((l) => l.includes("all sending from this host is paused (Settings → Outreach)")),
      expect: (v) => v,
      opened: { take: () => overseerTool("global"), observe: async (h) => (await statusOf(h as Tool)).some((l) => l.includes("all sending from this host is paused (Settings → Outreach)")) },
    },
  },
};

/** The proof's organization in a value: its id is made with the world, so a value names it by this key. */
const ORG = "<the proof's organization>";
const orgSenders: SettingBinding<Record<string, string>> = {
  prepare: async (env) => void (await ok(await saveForm(env, { sender: HOST, numbers: [w().officeNumber] }), "adding office")),
  values: [{ [ORG]: "local:office" }, { [ORG]: "local" }],
  save: (v, env) => pickOrgSender(env, v[ORG] ?? null),
  malformed: [{ body: "local:nobody", error: "No sender this host can use has that id.", send: (b, env) => pickOrgSender(env, b as string) }],
  places: {
    outreach: {
      seam: SEND_SEAM,
      observe: async () => (await sendToAnn()).said,
      expect: (v) => (v[ORG] === "local:office" ? "sent from office's sender" : "sent from this host's sender"),
      opened: SEND_NONE,
    },
    overseer: {
      seam: TOOL_SEAM("the organization's project overseer"),
      observe: async () => senderLine(await overseerTool("project")),
      expect: (v) => (v[ORG] === "local:office" ? OFFICE_LINE : HOST_LINE()),
      opened: { take: () => overseerTool("project"), observe: (h) => senderLine(h as Tool) },
    },
  },
};

export const OUTREACH_BINDINGS = {
  "outreach.sender": sender,
  "outreach.numbers": numbers,
  "outreach.labels": labels,
  "outreach.accept-from": acceptFrom,
  "outreach.paused": paused,
  "outreach.org-senders": orgSenders,
} satisfies Record<string, SettingBinding>;

// ---- the buttons -----------------------------------------------------------------------------------------

type ActionBinding = import("../engine.test.helper").ActionBinding;
const SENT = "sent from this host's sender";
const post = (env: ProofEnv, op: string, body: unknown = {}) => env.request(`/api/outreach/sender/${op}`, json("POST", body));
/** This host's sender's state as Sova reads it now. */
async function hostState(): Promise<string> {
  const { whatsapp } = await import("../../outreach/whatsapp");
  const { defaultTarget } = await import("../../outreach/targets");
  return (await whatsapp.status(defaultTarget())).state;
}
// The sender's own state events (server/outreach/health.ts onSenderChange, fed by whatsapp.ts's event dispatch): waits
// on the state a press is heading for instead of polling a timer. One hook for the proof file; a timed wait only
// guards a hang.
type StateWait = { match: (state: string) => boolean; resolve: () => void };
const stateWaits: StateWait[] = [];
let stateHook: Promise<void> | null = null;
function waitHook(): Promise<void> {
  stateHook ??= import("../../outreach/health").then(({ onSenderChange }) => {
    onSenderChange((id, status) => {
      if (id !== "local") return;
      for (const w of [...stateWaits]) {
        if (!w.match(status.state)) continue;
        stateWaits.splice(stateWaits.indexOf(w), 1);
        w.resolve();
      }
    });
  });
  return stateHook;
}
function waitChange(match: (state: string) => boolean, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const waiter: StateWait = { match, resolve: () => (clearTimeout(timer), resolve()) };
    const timer = setTimeout(() => {
      const i = stateWaits.indexOf(waiter);
      if (i >= 0) stateWaits.splice(i, 1);
      resolve();
    }, ms);
    stateWaits.push(waiter);
  });
}
/** Until this host's sender has settled (no longer connecting); its state event wakes the wait. */
async function settled(): Promise<string> {
  await waitHook();
  const { senderReading } = await import("../../outreach/health");
  let s = await hostState();
  for (let i = 0; i < 20 && s === "connecting"; i++) {
    s = senderReading("local")?.status.state ?? s;
    if (s !== "connecting") break;
    await waitChange((next) => next !== "connecting", 5);
    s = await hostState();
  }
  return s;
}
/** A send to Ann once this host's sender has settled. */
const sendSettled = async (): Promise<string> => (await settled(), (await sendToAnn()).said);
/**
 * What each press starts from: this host's sender the default (office added, no organization's pick), running, linked,
 * open and not paused.
 */
async function readyHost(env: ProofEnv): Promise<void> {
  if (!hostUp) startHost();
  await ok(await saveForm(env, { sender: HOST, numbers: [w().officeNumber] }), "picking this host's sender");
  await ok(await pickOrgSender(env, null), "the organization back on the default");
  const { resetLocalClient } = await import("../../outreach/whatsapp");
  resetLocalClient();
  let s = await settled();
  if (s === "unpaired" || s === "logged-out") {
    await ok(await post(env, "link"), "linking");
    w().host.scan();
    s = await settled();
  }
  if (s !== "open") await ok(await post(env, "reconnect"), "reconnecting");
  await ok(await post(env, "pause", { on: false }), "resuming");
  if ((await settled()) !== "open") throw new Error(`settings proof: this host's sender didn't open (${await hostState()})`);
}
/** Until this host's sender reads `state` (a close's event reaches Sova on its own, and wakes the wait). */
async function until(state: string): Promise<void> {
  await waitHook();
  const { senderReading } = await import("../../outreach/health");
  if (senderReading("local")?.status.state === state) return;
  if ((await hostState()) === state) return;
  for (let i = 0; i < 20; i++) {
    await waitChange((next) => next === state, 5);
    if (senderReading("local")?.status.state === state) return;
    if ((await hostState()) === state) return;
  }
  throw new Error(`settings proof: this host's sender never read ${state} (reads ${senderReading("local")?.status.state ?? "none"})`);
}

const PAUSE_SENDER: ActionBinding = {
  press: (env) => post(env, "pause", { on: true }),
  refusals: [
    { what: "Pause Sender on a peer's sender", send: (env) => post(env, "pause", { on: true, sender: `peer:${DESK}` }), error: "Only the sender's own host pauses it." },
    { what: "a pause that says neither on nor off", send: (env) => post(env, "pause", {}), error: /Body must be \{ on: true \| false, sender\? \}/ },
  ],
  places: {
    outreach: {
      seam: "POST /api/outreach/sender/pause → server/outreach/routes.ts → server/outreach/ipc-client.ts: a send to Ann after it",
      arrange: readyHost,
      observe: () => sendSettled(),
      before: SENT,
      after: "refused: sender-paused",
    },
  },
  parts: {
    // Resume Sender: the same route with on false, on a sender paused before.
    resume: {
      by: "effect",
      context: "outreach",
      press: (env) => post(env, "pause", { on: false }),
      note: "Resume Sender lifts the sender's own pause: a send goes again",
      proof: {
        seam: "POST /api/outreach/sender/pause { on: false } → server/outreach/routes.ts → server/outreach/ipc-client.ts: a send to Ann after it",
        arrange: async (env) => {
          await readyHost(env);
          await ok(await post(env, "pause", { on: true }), "pausing");
        },
        observe: () => sendSettled(),
        before: "refused: sender-paused",
        after: SENT,
      },
    },
  },
};

const RECONNECT: ActionBinding = {
  press: (env) => post(env, "reconnect"),
  // The screen's step (coordinator-2 i_10z): with this host's sender blocked by WhatsApp (it closes the connection with 403),
  // Reconnect Now asks src/lib/outreach.ts's question (senderActions' reconnect is "blocked", as the page reads GET
  // /api/outreach) above Reconnect Anyway and Cancel. Declined, the sender stays blocked; accepted, Reconnect Anyway sends the
  // press and the sender leaves the block, reconnecting. Each is checked on the sender's own state.
  confirm: {
    seam: "src/lib/outreach.ts blockedReconnectQuestion (ButtonRow's Kit confirm, title and body lines) → POST /api/outreach/sender/reconnect on Reconnect Anyway",
    step: async (answer, env) => {
      const { blockedReconnectQuestion } = await import("../../../src/lib/outreach");
      // WhatsApp blocks a connection it has: the sender connected first (a sender replaced has none).
      if ((await hostState()) !== "blocked") {
        if ((await hostState()) !== "open") {
          await ok(await post(env, "reconnect"), "connecting before the block");
          await until("open");
        }
        w().host.close(403);
        await until("blocked");
      }
      const info = (await (await env.request("/api/outreach")).json()) as Parameters<typeof blockedReconnectQuestion>[0];
      const lines = blockedReconnectQuestion(info);
      const built = lines?.join("\n") ?? null;
      if (built && answer) await ok(await post(env, "reconnect"), "Reconnect Anyway");
      const state = await hostState();
      if (!answer && state !== "blocked") throw new Error(`declined, the sender left its block: ${state}`);
      if (answer && state === "blocked") throw new Error("accepted, the sender is still blocked");
      return { asked: built, sent: !!built && answer, built };
    },
  },
  parts: { anyway: { by: "press", route: "POST /api/outreach/sender/reconnect", note: "Reconnect Anyway, past the blocked warning, sends Reconnect Now's own route" } },
  refusals: [{ what: "Reconnect Now on a sender that is connected (office's)", send: (env) => post(env, "reconnect", { sender: "local:office" }), error: "Already connected." }],
  places: {
    outreach: {
      seam: "POST /api/outreach/sender/reconnect → server/outreach/routes.ts → server/outreach/ipc-client.ts: a send to Ann after it, this host's sender replaced (440) before",
      arrange: async (env) => {
        await readyHost(env);
        w().host.close(440);
        await until("replaced");
      },
      observe: () => sendSettled(),
      before: "refused: sender-down",
      after: SENT,
    },
  },
};

const START_SENDER: ActionBinding = {
  press: (env) => post(env, "start"),
  refusals: [{ what: "Start Sender on a sender that runs (office's)", send: (env) => post(env, "start", { sender: "local:office" }), error: "The sender is already running." }],
  places: {
    outreach: {
      seam: "POST /api/outreach/sender/start → server/outreach/unit.ts startSenderUnit (systemd stood in: its unit's start starts the sender): a send to Ann after it",
      arrange: async (env) => {
        await readyHost(env);
        w().host.stop();
        hostUp = false;
        (await import("../../outreach/whatsapp")).resetLocalClient();
      },
      observe: () => sendSettled(),
      before: "refused: sender-down",
      after: SENT,
    },
  },
};

const UNLINK: ActionBinding = {
  press: (env) => post(env, "unlink", { confirm: "UNLINK" }),
  // The screen's step: Unlink This Number opens Kit's confirm with src/lib/outreach.ts's question and the declared gate
  // (label Type UNLINK to confirm, exact word UNLINK); Unlink Number, enabled once the word is typed, sends it (the
  // route refuses a press without it: the refusal below).
  confirm: {
    seam: "src/lib/outreach.ts UNLINK_QUESTION and UNLINK_WORD (ButtonRow's Kit confirm: question lines and gate input) → POST /api/outreach/sender/unlink { confirm: UNLINK } on Unlink Number",
    step: async (answer, env) => {
      const { UNLINK_QUESTION, UNLINK_WORD } = await import("../../../src/lib/outreach");
      if (answer) await ok(await post(env, "unlink", { confirm: UNLINK_WORD }), "unlinking");
      return { asked: `${UNLINK_QUESTION.title} ${UNLINK_QUESTION.body}`, sent: answer };
    },
  },
  refusals: [{ what: "an unlink without its confirm word", send: (env) => post(env, "unlink", {}), error: /Body must be \{ confirm: \\"UNLINK\\", sender\? \}/ }],
  places: {
    outreach: {
      seam: "POST /api/outreach/sender/unlink → server/outreach/routes.ts, server/outreach/link.ts dropLink: a send to Ann after it",
      arrange: readyHost,
      observe: () => sendSettled(),
      before: SENT,
      after: "refused: sender-down",
    },
  },
};

/** The phone, shown a link's QR, scans it; then a send to Ann. With no link waiting, nothing to scan. */
async function phoneScans(): Promise<string> {
  if (!w().host.linking()) return "no link waiting for the phone";
  w().host.scan();
  return sendSettled();
}
/** This host's sender ready, then unlinked: nothing linked, no link waiting. */
async function unlinked(env: ProofEnv): Promise<void> {
  await readyHost(env);
  await ok(await post(env, "unlink", { confirm: "UNLINK" }), "unlinking");
  await until("unpaired");
}
const LINK_PHONE: ActionBinding = {
  press: (env) => post(env, "link"),
  refusals: [{ what: "a pairing code for a phone that isn't digits", send: (env) => post(env, "link", { phone: 5550100 }), error: "phone must be a string of digits" }],
  places: {
    outreach: {
      seam: "POST /api/outreach/sender/link → server/outreach/link.ts startLink: the phone scans the QR, then a send to Ann",
      arrange: unlinked,
      observe: phoneScans,
      before: "no link waiting for the phone",
      after: SENT,
    },
  },
  parts: {
    "try-again": { by: "press", route: "POST /api/outreach/sender/link", note: "Try Again, after a link ended, starts one as Link a Phone does" },
    "get-code": {
      by: "effect",
      context: "outreach",
      press: (env) => post(env, "link", { phone: "15550000123" }),
      note: "Get Pairing Code starts a link by the phone's number: typed on the phone, it links",
      proof: {
        seam: "POST /api/outreach/sender/link { phone } → server/outreach/link.ts startLink: the phone types the code, then a send to Ann",
        arrange: unlinked,
        observe: phoneScans,
        before: "no link waiting for the phone",
        after: SENT,
      },
    },
    cancel: {
      by: "effect",
      context: "outreach",
      press: (env) => env.request("/api/outreach/sender/link/cancel", json("POST", {})),
      note: "Cancel stops the link waiting for the phone",
      proof: {
        seam: "POST /api/outreach/sender/link/cancel → server/outreach/link.ts cancelLink: is a link still waiting for the phone?",
        arrange: async (env) => {
          await unlinked(env);
          await ok(await post(env, "link"), "starting a link");
        },
        observe: async () => w().host.linking(),
        before: true,
        after: false,
      },
    },
  },
};

/** Needs you's WhatsApp items, as Needs you reads them five minutes on (a sender unreachable that long alerts). */
async function needsYouLater(): Promise<string[]> {
  const { senderAttention } = await import("../../outreach/health");
  return senderAttention(Date.now() + 6 * 60_000).map((i) => i.id);
}
const CHECK: ActionBinding = {
  // As the button does: the page's info and the list of senders read again.
  press: async (env) => {
    const info = await env.request("/api/outreach");
    return info.ok ? env.request("/api/outreach/senders") : info;
  },
  places: {
    outreach: {
      seam: "GET /api/outreach, /api/outreach/senders (Check Again) → server/outreach/health.ts senderAttention: Needs you's WhatsApp items",
      // This host's sender was read while it was stopped, then started again without Sova reading it.
      arrange: async (env) => {
        await readyHost(env);
        w().host.stop();
        const { resetLocalClient } = await import("../../outreach/whatsapp");
        resetLocalClient();
        await until("unreachable");
        w().host.start();
      },
      observe: needsYouLater,
      before: ["whatsapp-sender:local"],
      after: [],
    },
  },
};

export const OUTREACH_ACTIONS = {
  "outreach.check": CHECK,
  "outreach.reconnect": RECONNECT,
  "outreach.pause-sender": PAUSE_SENDER,
  "outreach.start-sender": START_SENDER,
  "outreach.link-phone": LINK_PHONE,
  "outreach.unlink": UNLINK,
};

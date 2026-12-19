/**
 * Settings → Notifications, proven (shared/settings/notifications.ts): each setting saved as the screen's Save Changes
 * saves it — the page's own form spec (src/lib/settings-forms/notifications.ts NOTIFICATIONS_FORM) reads GET /api/push
 * and writes the whole settings file PUT /api/push/settings, with only the transport replaced by the in-process app —
 * each button pressed as its section presses it (src/lib/api.ts postPushSubscription, deletePushSubscription,
 * sendPushTest). The places are server/push.ts's two ways a notification goes out:
 * notifyBlockers, the Overseer loop's each tick (the attention digest's act tier, by kind), and notifyOnce, one
 * notification of no session (the merge queue's). Each delivery is Web Push, encrypted to the device's keys and signed
 * for the contact (server/web-push.ts), sent to a stand-in push service (`pushService`, the test file's fetch) that
 * records which device it reached and the contact it was signed for.
 */
import { createECDH, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, EffectProof, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { PushKind, PushSettings } from "../../../shared/protocol";
import { json } from "../harness.test.helper";

const PUSH_ORIGIN = "https://push.example.invalid";
/** What the stand-in push service received: the device's endpoint, and the contact the request was signed for. */
const pushed: { endpoint: string; sub: string }[] = [];
/** The test file's fetch: the push service records each delivery and accepts it; anything else is offline. */
export const pushService = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(`${PUSH_ORIGIN}/`)) throw new Error("offline");
  const auth = new Headers(init?.headers).get("authorization") ?? "";
  const jwt = /t=([^,\s]+)/.exec(auth)?.[1] ?? "";
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString() || "{}") as { sub?: string };
  pushed.push({ endpoint: url, sub: claims.sub ?? "" });
  return new Response(null, { status: 201 });
}) as typeof fetch;

/** A browser's subscription, as its push service makes one: an https endpoint of its own and a P-256 key. */
let subs = 0;
function aSubscription(): { endpoint: string; keys: { p256dh: string; auth: string } } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { endpoint: `${PUSH_ORIGIN}/sub/${++subs}`, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
}
/** Enable on This Device's request (postPushSubscription): the device's id. */
async function subscribe(env: ProofEnv, sub = aSubscription()): Promise<{ id: string; endpoint: string }> {
  const r = await env.request("/api/push/subscribe", json("POST", { subscription: sub, label: "Proof phone" }));
  const d = (await r.json()) as { id?: string; error?: string };
  if (!r.ok || !d.id) throw new Error(`subscribing answered ${r.status}: ${d.error}`);
  return { id: d.id, endpoint: sub.endpoint };
}

const CONTACT = "mailto:proof@example.invalid";
/** Local times the notifications are sent at (quiet hours are the server clock's). */
const NOON = new Date(2026, 9, 14, 12, 30).getTime();
const NIGHT = new Date(2026, 9, 14, 23, 30).getTime();

/** Each notification kind's declaration id, from its PushKind key. */
const KIND_DECL: Readonly<Record<PushKind, string>> = {
  "needs-input": "notifications.needs-input",
  "open-questions": "notifications.open-questions",
  error: "notifications.error",
  "baton-needs-you": "notifications.baton",
  "worker-error": "notifications.worker-error",
  "playbook-review": "notifications.playbook-review",
  "whatsapp-down": "notifications.whatsapp-down",
  "owner-outage": "notifications.owner-outage",
};

/** Save Changes as the screen sends it: the page's own form read and write over the in-process app, `patch` applied. */
async function saveForm(env: ProofEnv, patch: Record<string, unknown>): Promise<Response> {
  const { NOTIFICATIONS_FORM } = await import("../../../src/lib/settings-forms/notifications");
  const t = (path: string, init?: RequestInit) => env.request(path, init);
  const fresh = await NOTIFICATIONS_FORM.read(t);
  const next = { ...fresh.values, ...patch } as typeof fresh.values;
  const out = await NOTIFICATIONS_FORM.write(t, next, fresh);
  if (out.ok) return Response.json(out.read.values);
  return Response.json({ error: out.message, ...(out.partial ? { partial: true } : {}) }, { status: out.status ?? 400 });
}

/** Settings with sending on, a contact, the kinds as shipped, no quiet hours; one device (`device`); nothing told yet. */
async function aPhoneWorld(env: ProofEnv): Promise<void> {
  const { defaultPushSettings, pushDevicesFile } = await import("../../push-store");
  const { notificationsValuesOf } = await import("../../../src/lib/settings-forms/notifications");
  const { rmSync } = await import("node:fs");
  rmSync(pushDevicesFile(), { force: true });
  const r = await saveForm(env, notificationsValuesOf({ ...defaultPushSettings(), contact: CONTACT }) as unknown as Record<string, unknown>);
  if (!r.ok) throw new Error(`the settings answered ${r.status}: ${await r.text()}`);
  const sub = aSubscription();
  device = { ...(await subscribe(env, sub)), sub };
  (await import("../../push")).resetPushState();
}
const sendRaw = (body: unknown, env: ProofEnv) => env.request("/api/push/settings", json("PUT", body));
const withSettings = async (env: ProofEnv, patch: Partial<PushSettings>) => {
  const info = (await (await env.request("/api/push")).json()) as { settings: PushSettings };
  return { ...info.settings, ...patch };
};

/** What went out since `from`, said: to how many devices, signed for which contact. */
const said = (from: number) => {
  const got = pushed.slice(from);
  return got.length ? `sent to ${got.length} device${got.length === 1 ? "" : "s"}, signed for ${[...new Set(got.map((p) => p.sub))].join(", ")}` : "not sent";
};
/**
 * The Overseer loop's next notifications (server/push.ts notifyBlockers): a reading of nothing (the first reading is
 * its baseline), then a minute later a blocker of `kind` no reading has seen, at `at`.
 */
let blockers = 0;
async function aBlockerAt(kind: PushKind, at: number): Promise<string> {
  const push = await import("../../push");
  push.resetPushState();
  const from = pushed.length;
  await push.notifyBlockers([], 0, at - 60_000);
  const id = `proof-chat-${++blockers}`;
  await push.notifyBlockers([{ id, kind, title: "Proof chat", detail: "Proof detail", name: "Proof chat", path: `/proof/${id}.jsonl` }], 1, at);
  return said(from);
}
/** One notification of no session (server/push.ts notifyOnce, the merge queue's), at `at`. */
async function onceAt(at: number): Promise<string> {
  const from = pushed.length;
  await (await import("../../push")).notifyOnce({ title: "The merge queue needs you", body: "Proof", hash: "#/projects", tag: "sova:proof" }, at);
  return said(from);
}
/**
 * The Overseer loop's next two ticks with no Overseer (server/overseer.ts tick, as tickNowForTest runs it): the first
 * reads what needs you as its baseline, then a chat's turn ends in an error (a blocker of kind "error", as a session's
 * end tells the server: the list and what needs you read again), and the second tick finds it new.
 */
let erred = 0;
async function aTickedBlocker(env: ProofEnv): Promise<string> {
  const { tickNowForTest } = await import("../../overseer");
  (await import("../../push")).resetPushState();
  await tickNowForTest({ ignoreGap: true });
  const from = pushed.length;
  const dir = join(env.agentDir, "sessions", "--proof-push-blockers--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-push-blocker-${++erred}`;
  const at = new Date().toISOString();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd: dir },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "build it" }] } },
    { type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", content: [], api: "openai-completions", provider: "proof-pi", model: "thinker", stopReason: "error", errorMessage: "the provider stopped", usage, timestamp: Date.now() } },
  ];
  writeFileSync(join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  (await import("../../list-generation")).sessionsChanged();
  (await import("../../attention-memo")).attentionChanged();
  await tickNowForTest({ ignoreGap: true });
  return said(from);
}
const GATE = "server/overseer.ts tick → server/push.ts pushWanted, then notifyBlockers (the Overseer loop's next ticks, no Overseer: a chat's turn ending in an error between them)";
const SENT = `sent to 1 device, signed for ${CONTACT}`;
const sentIf = (v: boolean) => (v ? SENT : "not sent");
const NONE = "every notification reads push.json and the devices afresh as it goes out; the module keeps only which blockers it told and when it last sent, never a setting";

const TICK = "server/push.ts notifyBlockers (the Overseer loop's tick, its act tier: a blocker no reading has seen, at noon)";
const ONCE = "server/push.ts notifyOnce (the merge queue's notification of no session, at noon)";

/** One kind's switch: a blocker of that kind goes out while it is on. */
const kindBinding = (kind: PushKind): SettingBinding => ({
  prepare: aPhoneWorld,
  save: (v: boolean, env) => saveForm(env, { [KIND_DECL[kind]]: v }),
  places: {
    notifications: { seam: `${TICK}: whether a ${kind} blocker goes out`, observe: () => aBlockerAt(kind, NOON), expect: sentIf, opened: { none: NONE } },
  },
});

/** Within quiet hours `q` at a local HH:MM (an hour and a half past midnight wraps). */
const quietAt = (q: { enabled: boolean; start: string; end: string }, hhmm: string) => {
  if (!q.enabled) return false;
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const [a, b, t] = [m(q.start), m(q.end), m(hhmm)];
  return a < b ? t >= a && t < b : t >= a || t < b;
};
const quietSaid = async (look: (at: number) => Promise<string>) => `at 12:30: ${await look(NOON)}; at 23:30: ${await look(NIGHT)}`;
const quietExpect = (q: { enabled: boolean; start: string; end: string }) => `at 12:30: ${sentIf(!quietAt(q, "12:30"))}; at 23:30: ${sentIf(!quietAt(q, "23:30"))}`;

export const NOTIFICATIONS_BINDINGS = {
  "notifications.enabled": {
    prepare: aPhoneWorld,
    save: (v: boolean, env) => saveForm(env, { "notifications.enabled": v }),
    places: {
      notifications: [
        { seam: `${GATE}: whether it goes out`, observe: (env) => aTickedBlocker(env), expect: sentIf, opened: { none: NONE } },
        { seam: `${TICK}: whether it goes out`, observe: () => aBlockerAt("needs-input", NOON), expect: sentIf, opened: { none: NONE } },
        { seam: `${ONCE}: whether it goes out`, observe: () => onceAt(NOON), expect: sentIf, opened: { none: NONE } },
      ],
    },
  },
  "notifications.contact": {
    prepare: aPhoneWorld,
    values: [CONTACT, "https://example.invalid/sova-contact"],
    save: (v: string | null, env) => saveForm(env, { "notifications.contact": v }),
    malformed: [{ body: { contact: "proof at example" }, error: "The contact address can't contain spaces.", send: async (b, env) => sendRaw(await withSettings(env, b as Partial<PushSettings>), env) }],
    places: {
      notifications: [
        { seam: `${GATE}: whether it goes out, and the contact it is signed for`, observe: (env) => aTickedBlocker(env), expect: (v: string | null) => (v ? `sent to 1 device, signed for ${v}` : "not sent"), opened: { none: NONE } },
        { seam: `${TICK}: whether it goes out, and the contact it is signed for (server/web-push.ts vapidAuthorization)`, observe: () => aBlockerAt("needs-input", NOON), expect: (v: string | null) => (v ? `sent to 1 device, signed for ${v}` : "not sent"), opened: { none: NONE } },
        { seam: `${ONCE}: whether it goes out, and the contact it is signed for`, observe: () => onceAt(NOON), expect: (v: string | null) => (v ? `sent to 1 device, signed for ${v}` : "not sent"), opened: { none: NONE } },
      ],
    },
  },
  "notifications.needs-input": kindBinding("needs-input"),
  "notifications.open-questions": kindBinding("open-questions"),
  "notifications.error": kindBinding("error"),
  "notifications.baton": kindBinding("baton-needs-you"),
  "notifications.worker-error": kindBinding("worker-error"),
  "notifications.playbook-review": kindBinding("playbook-review"),
  "notifications.whatsapp-down": kindBinding("whatsapp-down"),
  "notifications.owner-outage": kindBinding("owner-outage"),
  "notifications.quiet-hours": {
    prepare: aPhoneWorld,
    values: [{ enabled: true, start: "22:00", end: "07:00" }, { enabled: true, start: "09:00", end: "17:00" }],
    save: (v: { enabled: boolean; start: string; end: string }, env) => saveForm(env, { "notifications.quiet-hours": v }),
    malformed: [
      { body: { quietHours: { enabled: true, start: "9", end: "17:00" } }, error: "quietHours needs enabled (true or false), and start and end as HH:MM.", send: async (b, env) => sendRaw(await withSettings(env, b as Partial<PushSettings>), env) },
      { body: { quietHours: { enabled: true, start: "08:00", end: "08:00" } }, error: "Quiet hours can't start and end at the same time.", send: async (b, env) => sendRaw(await withSettings(env, b as Partial<PushSettings>), env) },
    ],
    places: {
      notifications: [
        { seam: `${TICK.replace(", at noon", "")}: whether it goes out at 12:30 and at 23:30, server clock`, observe: () => quietSaid((at) => aBlockerAt("needs-input", at)), expect: quietExpect, opened: { none: NONE } },
        { seam: `${ONCE.replace(", at noon", "")}: whether it goes out at 12:30 and at 23:30, server clock`, observe: () => quietSaid(onceAt), expect: quietExpect, opened: { none: NONE } },
      ],
    },
  },
} satisfies Record<string, SettingBinding>;

/** The device a press acts on (arranged fresh for each press). */
let device: { id: string; endpoint: string; sub: ReturnType<typeof aSubscription> } | null = null;
/** Whether the next notification reaches the arranged device. */
const reaches = async (_: unknown, env: ProofEnv): Promise<boolean> => {
  const from = pushed.length;
  await aTickedBlocker(env);
  return pushed.slice(from).some((p) => p.endpoint === device!.sub.endpoint);
};
const DEVICE_SEAM = (what: string) => `server/push-routes.ts ${what} → ${GATE}: whether the Overseer loop's next notification reaches this device`;
const deviceRefusals = [{ what: "a press naming no device", send: (env: ProofEnv) => env.request("/api/push/subscribe", json("DELETE", {})), error: "Name the device: { endpoint } or { id }." }];
/** The arranged device, subscribed already (Enable on This Device pressed before). */
const subscribedDevice = aPhoneWorld;

export const NOTIFICATIONS_ACTIONS = {
  "notifications.enable-device": {
    press: (env) => env.request("/api/push/subscribe", json("POST", { subscription: device!.sub, label: "Proof phone" })),
    places: {
      notifications: {
        seam: DEVICE_SEAM("POST /api/push/subscribe"),
        // The phone's world (its one device), and this browser, not subscribed yet.
        arrange: async (env) => {
          await aPhoneWorld(env);
          device = { id: "", endpoint: "", sub: aSubscription() };
        },
        observe: reaches,
        before: false,
        after: true,
      } satisfies EffectProof<boolean>,
    },
    refusals: [
      { what: "a subscription with no keys", send: (env) => env.request("/api/push/subscribe", json("POST", { subscription: { endpoint: `${PUSH_ORIGIN}/sub/nokeys` } })), error: "subscription needs endpoint and keys." },
      { what: "an endpoint that isn't https", send: (env) => env.request("/api/push/subscribe", json("POST", { subscription: { ...aSubscription(), endpoint: "http://push.example.invalid/x" } })), error: "The endpoint must be an https URL." },
    ],
  },
  "notifications.disable-device": {
    press: (env) => env.request("/api/push/subscribe", json("DELETE", { endpoint: device!.sub.endpoint })),
    places: {
      notifications: { seam: DEVICE_SEAM("DELETE /api/push/subscribe { endpoint }"), arrange: subscribedDevice, observe: reaches, before: true, after: false } satisfies EffectProof<boolean>,
    },
    refusals: deviceRefusals,
  },
  "notifications.remove-device": {
    press: (env) => env.request("/api/push/subscribe", json("DELETE", { id: device!.id })),
    places: {
      notifications: { seam: DEVICE_SEAM("DELETE /api/push/subscribe { id }"), arrange: subscribedDevice, observe: reaches, before: true, after: false } satisfies EffectProof<boolean>,
    },
    refusals: deviceRefusals,
  },
  "notifications.send-test": {
    press: (env) => env.request("/api/push/test", json("POST", {})),
    places: {
      notifications: {
        seam: "POST /api/push/test, server/push-routes.ts → server/push.ts sendTest, with sending off: what the push service received since",
        arrange: async (env) => {
          await subscribedDevice(env);
          const off = await env.request("/api/push/settings", json("PUT", await withSettings(env, { enabled: false })));
          if (!off.ok) throw new Error(`turning sending off answered ${off.status}`);
          return pushed.length;
        },
        observe: async (from) => said(from as number),
        before: "not sent",
        after: SENT,
      } satisfies EffectProof<string>,
    },
    refusals: [
      {
        what: "a test with no contact address",
        send: async (env) => {
          const r = await env.request("/api/push/settings", json("PUT", await withSettings(env, { contact: null })));
          if (!r.ok) throw new Error(`clearing the contact answered ${r.status}`);
          return env.request("/api/push/test", json("POST", {}));
        },
        error: "Save a contact address first. Push services refuse requests without one.",
      },
      {
        what: "a test with no device",
        send: async (env) => {
          await env.request("/api/push/subscribe", json("DELETE", { id: device!.id }));
          return env.request("/api/push/test", json("POST", {}));
        },
        error: "No device is subscribed yet.",
      },
    ],
  },
} satisfies Record<string, ActionBinding>;

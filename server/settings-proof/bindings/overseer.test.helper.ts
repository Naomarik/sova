/**
 * Settings → Overseer, proven (shared/settings/overseer.ts). Saved the way the screen saves: the whole
 * settings as loaded, one field changed, through PUT /api/settings/overseer. The places:
 * - Resume interrupted sessions, open chats: a chat whose process died mid-run is continued once, a few
 *   seconds on (the chat host's death handling, server/chat-host.ts died under the crash rule,
 *   server/chat-runtime/crash.ts, then server/overseer.ts resumeCrashedChat, the delay run on mock timers;
 *   the send itself is stopped at the step it takes first, so nothing is sent);
 * - Resume interrupted sessions, workers: a worker whose process died mid-run is reopened and told to continue
 *   (server/chat-workers.ts WorkerRegistry.died under the one crash rule, server/chat-runtime/crash.ts, with the
 *   worker processes faked).
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, mock } from "node:test";
import type { OverseerSettings } from "../../../shared/protocol";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

/** Save one field of the Overseer form as Save does: the settings as loaded, that field changed. */
async function saveForm(env: ProofEnv, change: (s: OverseerSettings) => void): Promise<Response> {
  const info = (await (await env.request("/api/settings/overseer")).json()) as { settings: OverseerSettings };
  const s = structuredClone(info.settings);
  change(s);
  return env.request("/api/settings/overseer", json("PUT", s));
}

let made = 0;
/** A chat's session file in a project folder, with one exchange in it: a chat that exists before anything dies. */
function aChat(env: ProofEnv): string {
  const cwd = join(env.agentDir, "proof-project");
  const dir = join(env.agentDir, "sessions", "--proof-resume--");
  mkdirSync(dir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const id = `proof-resume-${++made}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  const at = new Date().toISOString();
  writeFileSync(
    path,
    [
      { type: "session", version: 3, id, timestamp: at, cwd },
      { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "build it" }] } },
    ]
      .map((l) => JSON.stringify(l))
      .join("\n") + "\n",
  );
  return path;
}

/**
 * The server's chat host (server/chat-host.ts ChatHostRouter), its chat processes faked (no driver starts
 * anything, no link connects), with the server's own crash resume (server/overseer.ts resumeCrashedChat) in which
 * only the first step, opening the chat to mark its next run a resume, is replaced: recorded and stopped there,
 * so nothing is sent. A host made before a save is the long-lived one.
 */
async function aHost(env: ProofEnv) {
  const { ChatHostRouter } = await import("../../chat-host");
  const { FakeDriver } = await import("../../chat-runtime/fake-driver");
  const { resumeCrashedChat } = await import("../../overseer");
  const dir = join(env.agentDir, "proof-host", String(++made));
  mkdirSync(dir, { recursive: true });
  const asked: string[] = [];
  let ended: (() => void) | null = null;
  const router = new ChatHostRouter(1000 + made, "proof", {
    driver: new FakeDriver(),
    connect: (async () => {
      throw new Error("no chat process in the settings proof");
    }) as never,
    supervisor: { registryDir: () => join(dir, "registry"), deathsFile: () => join(dir, "deaths.jsonl"), socketPath: (id: string, suffix?: string) => join(dir, `${id}${suffix ?? ""}.sock`), isChatProcess: () => false },
    bun: () => null,
    resumeCrashed: (path, since, _before, done) =>
      resumeCrashedChat(
        path,
        since,
        async (p) => {
          asked.push(p);
          throw new Error("stopped by the settings proof before the send");
        },
        () => (done?.(), ended?.()),
      ),
  });
  hosts.push(router);
  return { router, asked, whenEnded: () => new Promise<void>((r) => (ended = r)) };
}
const hosts: { detach(): void }[] = [];
/** Every host the proof made lets its (fake) chats go when the test file ends. */
after(() => hosts.splice(0).forEach((h) => h.detach()));

/** A chat of that host dies with a run in flight (its in-flight marker on disk, as its process left it): is it continued? */
async function chatResumed(host: Awaited<ReturnType<typeof aHost>>, env: ProofEnv): Promise<boolean> {
  const path = aChat(env);
  const id = path.split("_").pop()!.replace(/\.jsonl$/, "");
  const { inflightDir } = await import("../../chat-runtime/inflight");
  const { RESUME_DELAY_MS } = await import("../../auto-resume");
  mkdirSync(inflightDir(), { recursive: true });
  writeFileSync(join(inflightDir(), `${encodeURIComponent(id)}.json`), JSON.stringify({ v: 1, path, since: Date.now() - 1000 }));
  const before = host.asked.length;
  const ended = host.whenEnded();
  mock.timers.enable({ apis: ["setTimeout"] });
  let scheduled = false;
  try {
    const at = new Date().toISOString();
    (host.router as unknown as { died(d: unknown): void }).died({ chatId: id, sessionPath: path, exit: 1, signal: null, logTail: [], at, endedAt: at });
    mock.timers.tick(RESUME_DELAY_MS);
    scheduled = true;
  } finally {
    mock.timers.reset();
  }
  // Refused by the crash rule: nothing was scheduled, so nothing ends; else wait for the resume to end.
  if (scheduled) await Promise.race([ended, new Promise((r) => setTimeout(r, 200))]);
  return host.asked.length > before;
}

/** Fake worker processes: each start a handle that records its calls; nothing is spawned. */
function fakeWorkerProcs() {
  const handles: { calls: string[] }[] = [];
  let n = 0;
  const procs = {
    start: async (rec: { chatId: string; spec: { model?: string | null } }) => {
      const h = {
        mirror: { sessionId: rec.chatId, running: false, starting: false, compacting: false, model: null, thinking: "low", worker: { proc: `p${++n}`, lastSettled: null } },
        at: { pid: 1000 + n, unit: "u" },
        closed: false,
        calls: [] as string[],
        call: async (method: string) => (h.calls.push(method), method === "send" ? { queued: false, turnId: null } : method === "feedSince" ? { gap: true } : null),
        sendWorker: () => {},
      };
      handles.push(h);
      return h;
    },
    stop: async () => {},
  };
  return { procs, handles };
}

/** A worker registry as the server builds it for the crash rule (its own setting reader), with a worker running. */
async function aWorker(env: ProofEnv) {
  const { WorkerRegistry } = await import("../../chat-workers");
  const { procs, handles } = fakeWorkerProcs();
  const dir = join(env.agentDir, "proof-workers", String(++made));
  mkdirSync(dir, { recursive: true });
  const reg = new WorkerRegistry(procs as never, { dir: () => join(dir, "workers"), openParent: async () => {}, logResume: () => {} });
  const ref = await reg.start({
    key: `proof:${made}`,
    spec: { kind: "worker", parent: { sessionId: "sid", path: join(dir, "parent.jsonl"), workerId: "ag_01" }, cwd: dir, model: "zai/glm-5.3", thinking: "low", builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true },
    session: { new: { dir: join(dir, "sessions") } },
    task: null,
  } as never);
  return { reg, ref, handles };
}
/** That worker's process died mid-run: is it reopened and told to continue? */
async function workerResumed(w: Awaited<ReturnType<typeof aWorker>>): Promise<boolean> {
  const before = w.handles.length;
  w.reg.died({ chatId: w.ref.chatId, sessionPath: w.ref.sessionFile, unit: "u", cause: "crashed", exit: null, signal: "KILL", logTail: [], at: new Date().toISOString() } as never, { since: Date.now() - 1000 } as never);
  for (let i = 0; i < 20 && !(w.handles[before]?.calls.includes("send") ?? false); i++) await new Promise((r) => setTimeout(r, 1));
  return w.handles.slice(before).some((h) => h.calls.includes("markResuming") && h.calls.includes("send"));
}

export const OVERSEER_BINDINGS = {
  "overseer.auto-resume": {
    save: (v, env) => saveForm(env, (s) => (s.autoResume = v)),
    places: {
      "open-chats": {
        seam: "server/chat-host.ts ChatHostRouter.died → server/chat-runtime/crash.ts crashSkip → server/overseer.ts resumeCrashedChat → server/auto-resume.ts resumeInterrupted",
        observe: async (env) => chatResumed(await aHost(env), env),
        expect: (v: boolean) => v,
        // A chat host running before the save, one of whose chats dies after it, goes by the switch as it is at the death.
        opened: { take: aHost, observe: (h, env) => chatResumed(h as Awaited<ReturnType<typeof aHost>>, env) },
      },
      workers: {
        seam: "server/chat-workers.ts WorkerRegistry.died → server/chat-runtime/crash.ts crashSkip",
        observe: async (env) => workerResumed(await aWorker(env)),
        expect: (v: boolean) => v,
        // A worker started before the save, whose process dies after it, goes by the switch as it is at the death.
        opened: { take: aWorker, observe: (h) => workerResumed(h as Awaited<ReturnType<typeof aWorker>>) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

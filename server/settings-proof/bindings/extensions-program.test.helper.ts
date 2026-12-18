/**
 * Settings → Extensions' Start and Restart Program (shared/settings/extensions.ts extensions.program), pressed as an
 * extension's row presses them (src/lib/api.ts extensionProgram: POST /api/extensions/:id/program { action }). Proven in
 * a test file of its own, the integration tier's (PROGRAM_PROOF): a press runs the extension's program, a process of its
 * own, which the unit tier never starts. Nothing here runs until that file asks: the unit tier holds only the binding,
 * whose one place is proven there and whose Restart Program waits there too.
 *
 * The extension: a folder outside the agent dir with a description and a program (a loopback HTTP server that answers
 * its own pid), added and turned on as Add Extension adds one (Review, then Install and Turn On).
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchRoot } from "../../test-scratch";
import type { ActionBinding, EffectProof, ProofEnv, StepProof } from "../engine.test.helper";
import { json } from "../harness.test.helper";

/** The file that proves Start's effect (proveOneEffect) and Restart Program (proveAction with the whole binding). */
export const PROGRAM_PROOF = "server/settings-proof/extensions.integration.test.ts";
export const PROGRAM_ID = "proof-program";

const SOURCE = `import { createServer } from "node:http";
createServer((q, r) => r.end(JSON.stringify({ pid: process.pid }))).listen(Number(process.env.PORT), "127.0.0.1");
`;
let folder: string | undefined;
function programFolder(): string {
  if (folder) return folder;
  folder = join(scratchRoot("sova-proof-program-"), "ext");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "s.mjs"), SOURCE);
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: PROGRAM_ID, title: "Proof Program", needsContract: "1.20", backend: { run: ["node", "s.mjs"] } }));
  return folder;
}

const ok = async (res: Response, what: string): Promise<Response> => {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}): ${await res.clone().text()}`);
  return res;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The row's press: Start, Restart Program, or the stop a test uses to start from a stopped program. */
const program = (action: "start" | "restart" | "stop") => (env: ProofEnv) => env.request(`/api/extensions/${PROGRAM_ID}/program`, json("POST", { action }));

type Row = { id: string; state: string };
/** Its row on Settings → Extensions, as the screen reads it (GET /api/extensions/installed). */
async function row(env: ProofEnv): Promise<Row | undefined> {
  return ((await (await env.request("/api/extensions/installed")).json()) as { rows: Row[] }).rows.find((r) => r.id === PROGRAM_ID);
}
/** The row's state once it is no longer Starting (a program reads Starting until it answers). */
async function settledRow(env: ProofEnv): Promise<Row | undefined> {
  const end = Date.now() + 15_000;
  for (;;) {
    const r = await row(env);
    if (r?.state !== "starting" || Date.now() > end) return r;
    await sleep(50);
  }
}
/** Whether its program's process runs, as the program driver (server/extension-program.ts) reports it. */
async function programRuns(): Promise<boolean> {
  const st = await (await import("../../extension-program")).programStatus(PROGRAM_ID);
  return st.state === "active" || st.state === "activating";
}
/** The pid of the process answering at its address, waited for (a process just started listens a moment later). */
async function answeringPid(): Promise<number> {
  const api = (await import("../../extensions")).listedExtension(PROGRAM_ID)?.raw.api;
  if (typeof api !== "string") throw new Error("the entry has no address");
  const end = Date.now() + 15_000;
  for (;;) {
    const pid = await fetch(`${api}/`)
      .then(async (r) => ((await r.json()) as { pid: number }).pid)
      .catch(() => 0);
    if (pid > 0) return pid;
    if (Date.now() > end) throw new Error("its program never answered");
    await sleep(50);
  }
}

/**
 * On the list, on, its code what was approved, and its program stopped: added first if it isn't there, turned on if
 * off; a refusal before may have changed its code, which is put back and read again.
 */
async function onAndStopped(env: ProofEnv): Promise<void> {
  const dir = programFolder();
  writeFileSync(join(dir, "s.mjs"), SOURCE);
  await (await import("../../extension-loader")).loaderPass();
  const r = await row(env);
  if (!r) {
    const review = (await (await ok(await env.request("/api/extensions/inspect", json("POST", { folder: dir })), "Review")).json()) as { review?: { version: string } };
    await ok(await env.request("/api/extensions/install", json("POST", { folder: dir, version: review.review?.version })), "Install and Turn On");
  } else if (r.state === "off") await ok(await env.request(`/api/extensions/${PROGRAM_ID}/on`, json("POST", {})), "Turn On");
  await ok(await program("stop")(env), "the stop");
  const end = Date.now() + 15_000;
  while (await programRuns()) {
    if (Date.now() > end) throw new Error("its program never stopped");
    await sleep(50);
  }
}

/**
 * Start's place: whether the extension's program runs, as the driver reports it; while the extension is on, its row
 * on the screen must say the same (Running, or Stopped), or the reading throws.
 */
export const PROGRAM_PLACE: EffectProof<string> = {
  seam: "POST /api/extensions/:id/program → server/extension-routes.ts → server/extension-loader.ts programAction → startIfProgram: whether its program runs (server/extension-program.ts programStatus), and its row on Settings → Extensions (GET /api/extensions/installed rows[].state) while it is on",
  arrange: onAndStopped,
  observe: async (_h, env) => {
    const r = await settledRow(env);
    const runs = await programRuns();
    if ((r?.state === "running" || r?.state === "stopped") && (r.state === "running") !== runs) throw new Error(`its row says ${r.state} while its program ${runs ? "runs" : "doesn't run"}`);
    return runs ? "running" : "stopped";
  },
  before: "stopped",
  after: "running",
};

/** Restart Program, on a running program: the process answering at its address is a new one. */
export const RESTART_STEP: StepProof = {
  by: "effect",
  context: "extensions",
  press: program("restart"),
  note: "Restart Program stops its program and starts it again (programAction's restart)",
  proof: {
    seam: "POST /api/extensions/:id/program { action: restart } → server/extension-loader.ts programAction → startIfProgram(restart): the process answering at its address",
    arrange: async (env) => {
      await onAndStopped(env);
      await ok(await program("start")(env), "Start");
      return answeringPid();
    },
    observe: async (h) => ((await answeringPid()) === h ? "the same process" : "a new process"),
    before: "the same process",
    after: "a new process",
  },
};

export const PROGRAM: ActionBinding = {
  press: program("start"),
  places: { extensions: { provenIn: PROGRAM_PROOF, by: "server/extension-loader.ts" } },
  refusals: [
    {
      what: "Start while the extension is off",
      send: async (env) => {
        await ok(await env.request(`/api/extensions/${PROGRAM_ID}/off`, json("POST", {})), "Turn Off");
        return program("start")(env);
      },
      error: "This extension isn't on, so its program won't start.",
    },
    {
      // Only while it is what you approved: code changed since then never runs unseen.
      what: "Start after its code changed since you approved it",
      send: async (env) => {
        appendFileSync(join(programFolder(), "s.mjs"), "// changed after approval\n");
        return program("start")(env);
      },
      error: "This extension changed since you looked.",
    },
  ],
  parts: { restart: { pending: `Restart Program runs a new process of the program, which the unit tier never starts: proven in ${PROGRAM_PROOF} (RESTART_STEP)` } },
};

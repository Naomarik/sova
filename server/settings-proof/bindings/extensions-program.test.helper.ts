/**
 * Settings → Extensions' Start and Restart Program (shared/settings/extensions.ts extensions.program), pressed as an
 * extension's row presses them (src/lib/api.ts extensionProgram: POST /api/extensions/:id/program { action }). Proven in
 * a test file of its own, the integration tier's (PROGRAM_PROOF): a press runs the extension's program, a process of its
 * own, which the unit tier never starts. Nothing here runs until that file asks: the unit tier holds only the binding,
 * whose one place is proven there and whose Restart Program waits there too.
 *
 * The extension: a folder outside the agent dir with a description and a program (a loopback HTTP server that answers
 * its own pid), added and turned on as Add Extension adds one (Review, then Install and Turn On). It offers the Overseer
 * one command, so the same file proves the Overseer's place of the installed list (extensions.installed × overseer):
 * an extension may offer commands only with a program to answer them (server/extension-description.ts).
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchRoot } from "../../test-scratch";
import type { ActionBinding, EffectProof, PlaceProof, ProofEnv, SettingBinding, StepProof } from "../engine.test.helper";
import { json } from "../harness.test.helper";
import { EXT_PART, newConversationReads, nextRunReads, runningConversation, type Running } from "./overseer.test.helper";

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
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: PROGRAM_ID, title: "Proof Program", needsContract: "1.20", backend: { run: ["node", "s.mjs"] }, commands: [{ name: "go", label: "Go", overseer: true }] }));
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
/** Add Extension: Review of its folder, then Install and Turn On at the version Review showed. */
async function add(env: ProofEnv): Promise<void> {
  const dir = programFolder();
  const review = (await (await ok(await env.request("/api/extensions/inspect", json("POST", { folder: dir })), "Review")).json()) as { review?: { version: string } };
  await ok(await env.request("/api/extensions/install", json("POST", { folder: dir, version: review.review?.version })), "Install and Turn On");
}
async function onAndStopped(env: ProofEnv): Promise<void> {
  writeFileSync(join(programFolder(), "s.mjs"), SOURCE);
  await (await import("../../extension-loader")).loaderPass();
  const r = await row(env);
  if (!r) await add(env);
  else if (r.state === "off") await ok(await env.request(`/api/extensions/${PROGRAM_ID}/on`, json("POST", {})), "Turn On");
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

type Entry = { id: string; off?: true };
/** The one command it offers the Overseer, by its catalogue id. */
const GO = `ext.${PROGRAM_ID}.go`;
/** The extension commands a text names, by id. */
const commandIds = (text: string): string[] => [...text.matchAll(/\bext\.[\w.-]+/g)].map((m) => m[0]);
/** The commands GET /api/overseer/abilities lists (the Overseer's About panel), by id. */
async function aboutIds(env: ProofEnv): Promise<string[]> {
  const a = (await (await env.request("/api/overseer/abilities")).json()) as { extensions?: { commands: { id: string }[] }[] };
  return (a.extensions ?? []).flatMap((e) => e.commands.map((c) => c.id));
}
/**
 * Settings → Extensions' list (extensions.installed), saved as the screen saves it, for the Overseer's place only: this
 * extension added if it isn't on the list (Add Extension), then turned on or off (POST /api/extensions/:id/on|off).
 */
export const OVERSEER_INSTALLED: SettingBinding<Entry[]> = {
  values: [[{ id: PROGRAM_ID }], [{ id: PROGRAM_ID, off: true }]],
  save: async (v, env) => {
    const want = v.find((e) => e.id === PROGRAM_ID);
    if (!want) {
      if (await row(env)) await ok(await env.request(`/api/extensions/${PROGRAM_ID}`, json("DELETE", {})), "Remove");
      return new Response("{}");
    }
    if (!(await row(env))) await add(env);
    return env.request(`/api/extensions/${PROGRAM_ID}/${want.off ? "off" : "on"}`, json("POST", {}));
  },
  places: {},
};
/**
 * The extension commands the Overseer may call: the {{EXT}} part of its prompt as a new conversation's first run writes
 * it (its special host's runStart), and the commands its About panel lists.
 */
export const OVERSEER_PLACE: PlaceProof<Entry[], { prompt: string[]; about: string[] }> = {
  seam: "server/overseer.ts extCommandsText (the {{EXT}} part of the Overseer's prompt, as a new conversation's first run writes it) and overseerAbilities (GET /api/overseer/abilities, its About panel): the extension commands it may call",
  observe: async (env) => ({ prompt: commandIds(await newConversationReads(env, EXT_PART)), about: await aboutIds(env) }),
  expect: (v) => {
    const ids = v.some((e) => e.id === PROGRAM_ID && !e.off) ? [GO] : [];
    return { prompt: ids, about: ids };
  },
  // A conversation already open is told the new list in its next run's note (its prompt keeps its opening); its About
  // panel is the same route, asked again.
  opened: {
    take: (env) => runningConversation(env, EXT_PART),
    observe: async (h, env) => ({ prompt: commandIds(await nextRunReads(h as Running, EXT_PART)), about: await aboutIds(env) }),
  },
};

// ---- Let it link computers without asking (extensions.link-trust) ----------------------------------------------

/** Its program's key, as the program is given it (server/extension-keys.ts, the file its environment names). */
async function programKey(): Promise<string> {
  const { extensionKeys } = await import("../../extension-keys");
  return readFileSync(extensionKeys.fileOf(PROGRAM_ID), "utf8").trim();
}
let proposed = 0;
type Made = { id: string; state: string; key: string; peer: string };
const stateWords = (state: string): string => (state === "waiting" ? "waits for your answer" : "applied without asking");
/**
 * A proposal its program sends to link a new computer (POST /api/mesh/proposals with its key, a pair that widens what
 * this computer lets in; server/mesh/proposals.ts): applied without asking, or waiting for the person's answer in Sova's
 * dialog. Each is a computer never proposed before.
 */
async function propose(env: ProofEnv): Promise<Made> {
  const key = await programKey();
  const peer = `proof-peer-${++proposed}`;
  const body = { kind: "pair", peer, role: "accept", fingerprint: (proposed.toString(16).padStart(2, "0")).repeat(16), grant: "presence", label: peer };
  const res = await env.request("/api/mesh/proposals", { method: "POST", headers: { "content-type": "application/json", "x-sova-token": key }, body: JSON.stringify(body) });
  const out = (await res.json()) as { proposal?: { id: string; state: string }; error?: string };
  if (!res.ok || !out.proposal) throw new Error(`the proposal was refused (${res.status}): ${out.error}`);
  return { id: out.proposal.id, state: out.proposal.state, key, peer };
}
/** One that waits is withdrawn after it is read, so the next starts from none waiting. */
async function settle(made: Made, env: ProofEnv): Promise<string> {
  if (made.state === "waiting") await env.request(`/api/mesh/proposals/${made.id}`, { method: "DELETE", headers: { "x-sova-token": made.key } });
  return stateWords(made.state);
}
/** What becomes of a proposal made now. */
async function aProposal(env: ProofEnv): Promise<string> {
  return settle(await propose(env), env);
}
/**
 * A proposal made before the save, as it stands now: one waiting is still a proposal (GET /api/mesh/proposals/:id with its
 * program's key); one applied is a link of the extension's (GET /api/mesh/proposals' links), its proposal not kept.
 */
async function proposalNow(h: unknown, env: ProofEnv): Promise<string> {
  const made = h as Made;
  const headers = { "x-sova-token": made.key };
  if (made.state !== "waiting") {
    const mine = (await (await env.request("/api/mesh/proposals", { headers })).json()) as { links?: { peer: string }[] };
    return mine.links?.some((l) => l.peer === made.peer) ? stateWords("applied") : `${made.peer}: not linked any more`;
  }
  const res = await env.request(`/api/mesh/proposals/${made.id}`, { headers });
  const out = (await res.json()) as { proposal?: { state: string }; error?: string };
  if (!res.ok || !out.proposal) throw new Error(`the proposal made before the save is gone (${res.status}): ${out.error}`);
  return settle({ ...made, state: out.proposal.state }, env);
}
type Trust = Record<string, unknown>;
/**
 * Settings → Extensions' "Let it link computers without asking", saved as the switch saves it (POST
 * /api/extensions/:id/link-trust { on }), the extension on as approved first (Add Extension, Turn On).
 */
export const LINK_TRUST: SettingBinding<Trust> = {
  values: [{ [PROGRAM_ID]: true }, {}],
  save: async (v, env) => {
    if (!(await row(env))) await add(env);
    await ok(await env.request(`/api/extensions/${PROGRAM_ID}/on`, json("POST", {})), "Turn On");
    return env.request(`/api/extensions/${PROGRAM_ID}/link-trust`, json("POST", { on: PROGRAM_ID in v }));
  },
  places: {},
};
export const LINK_TRUST_PLACE: PlaceProof<Trust, string> = {
  seam: "server/mesh/index.ts the proposals' trusted (extension-link-trust.ts linkTrusted) → server/mesh/proposals.ts propose: a pair its program proposes, applied without asking or waiting for your answer",
  observe: aProposal,
  expect: (v) => (PROGRAM_ID in v ? "applied without asking" : "waits for your answer"),
  // A proposal made before the save keeps what it got then: one applied stays applied, and one waiting keeps its dialog
  // for the person's answer, trusted since or not (only proposals made after the save follow it).
  opened: { take: propose, observe: proposalNow },
};

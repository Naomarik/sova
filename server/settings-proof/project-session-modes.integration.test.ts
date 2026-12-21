// Run: pnpm test:int server/settings-proof/project-session-modes.integration.test.ts
// Settings → Profiles' Make Default, proven where a project's coding session takes its modes, on a whole hermetic
// server whose chats each run in a process of their own (server/testing/hermetic-server.ts): the al_1 seam list's
// real-process check for project sessions. Two profiles of yours are made and chosen as the default through the
// screen's own routes; a coding session is started through the project's own start route (POST
// /api/projects/<id>/overseer/coding, server/project-overseer.ts startCoding) while mode.json says other modes (as
// after a chat's Save as Default), and the modes are read back from the chat's own process (GET /api/mode?path=).
// The start must take the default profile's modes, field by field, over mode.json's (6ce592828). The proof's rule is
// settings-proof/engine.test.helper.ts, narrowed to this follower (proveOnePlace); the in-process proofs of the same
// place are in bindings/profiles.test.helper.ts. A verb playbook run's start (server/projects/runtime.ts startOnboard),
// which needs a Git project and its verbs playbook, is proven here alone: the binding names this file for it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { STAND_IN_MODEL, startHermeticServer, type HermeticServer } from "../testing/hermetic-server";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

let s: HermeticServer;
let env: ProofEnv;
before(async () => {
  s = await startHermeticServer();
  const headers = { "x-sova-token": s.token, "content-type": "application/json" };
  env = {
    agentDir: s.agentDir,
    request: (path, init = {}) => fetch(`${s.base}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } }),
    files: { agentDir: s.agentDir, stateDir: join(s.agentDir, "sova") },
  };
});
after(async () => {
  await s?.stop();
});

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
async function ok<T>(res: Promise<Response>, what: string): Promise<T> {
  const r = await res;
  const text = await r.text();
  if (!r.ok) throw new Error(`${what}: ${r.status} ${text}`);
  return JSON.parse(text) as T;
}

/** Two profiles of yours, each with modes of its own; the default moves between them. */
const PROFILES = {
  "proof-modes-a": { name: "Proof Modes A", mode: "delegate", minorModes: [] as string[] },
  "proof-modes-b": { name: "Proof Modes B", mode: "normal", minorModes: ["align"] },
} as const;
type Id = keyof typeof PROFILES;
/** What mode.json says meanwhile: other modes than either profile, in both fields. */
const STALE = { mode: "delegate", minorModes: ["vis"] };

let project: string | undefined;
/** The project (Sova's own kind, no organization), its root the hermetic server's work folder; made once. */
async function theProject(): Promise<string> {
  project ??= (await ok<{ project: { id: string } }>(env.request("/api/projects", json("POST", { name: "Proof modes", root: s.work })), "the project")).project.id;
  return project;
}

/** mode.json saying STALE while `fn` runs (its own writer, the server's; Save as Default), then put back as it was. */
async function whileModeJsonDiffers<T>(fn: () => Promise<T>): Promise<T> {
  const file = join(s.agentDir, "mode.json");
  const was = existsSync(file) ? readFileSync(file) : null;
  await ok(env.request("/api/mode", json("POST", { mode: STALE.mode, minorModes: STALE.minorModes })), "mode.json's modes");
  try {
    return await fn();
  } finally {
    if (was) writeFileSync(file, was);
    else rmSync(file, { force: true });
  }
}

/** A coding session as New Coding Session starts it, naming nothing: its path. */
async function codingSession(): Promise<string> {
  const id = await theProject();
  return (await whileModeJsonDiffers(() => ok<{ path: string }>(env.request(`/api/projects/${encodeURIComponent(id)}/overseer/coding`, json("POST", {})), "New Coding Session"))).path;
}
/** The modes the chat's own process says it runs in. */
async function modesOf(path: string): Promise<{ mode: string; minorModes: string[] }> {
  const r = await ok<{ mode: string; minorModes: string[] }>(env.request(`/api/mode?path=${encodeURIComponent(path)}`), "the chat's modes");
  return { mode: r.mode, minorModes: [...r.minorModes].sort() };
}

/** Both profiles made through the screen's own route, once, and Make Default: the binding both places share. */
const binding: SettingBinding<Id> = {
  values: ["proof-modes-a", "proof-modes-b"],
  // Both profiles made through the screen's own route, once; nothing saved for new chats by an earlier start.
  prepare: async (e) => {
    for (const f of ["mode.json", "subagent-profiles-default.json", join("sova", "defaults.json")]) rmSync(join(e.agentDir, f), { force: true });
    const listed = await ok<{ joined?: { key: string }[] }>(e.request("/api/profiles"), "the profiles");
    for (const [id, p] of Object.entries(PROFILES)) {
      if (listed.joined?.some((r) => r.key === `user:${id}`)) continue;
      const made = await ok<{ savedKey?: string }>(
        e.request("/api/profiles/mine", json("POST", { name: p.name, starts: { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true, mode: p.mode, minorModes: p.minorModes }, model: STAND_IN_MODEL })),
        `making ${p.name}`,
      );
      assert.equal(made.savedKey, `user:${id}`);
    }
  },
  save: (v, e) => e.request("/api/profiles/default", json("PUT", { key: `user:${v}` })),
  places: {},
};

test("profiles.default reaches a project's coding session in its own chat process, over mode.json's modes", async () => {
  const [{ SETTINGS }, { proveOnePlace }] = await Promise.all([import("../../shared/settings"), import("./engine.test.helper")]);
  const fails = await proveOnePlace(SETTINGS["profiles.default"], "project-sessions", "server/project-overseer.ts", binding, {
    seam: "server/project-overseer.ts startCoding (POST …/overseer/coding) in a chat process of its own → the modes the coding session runs in, read from its process",
    observe: async () => modesOf(await codingSession()),
    expect: (v: Id | null) => (v ? { mode: PROFILES[v].mode, minorModes: [...PROFILES[v].minorModes].sort() } : { mode: STALE.mode, minorModes: [...STALE.minorModes] }),
    // A coding session started before the save keeps the modes it started in.
    opened: { take: codingSession, observe: (h) => modesOf(h as string) },
  }, env);
  assert.deepEqual(fails, []);
});

/** A Git project of its own, made fresh (its verbs chat is one per project, so each press starts a new run). */
let made = 0;
async function aGitProject(): Promise<string> {
  const root = join(s.scratch, `proof-run-${++made}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "README.md"), "A project for the settings proof.\n");
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=proof@example.invalid", "-c", "user.name=Proof", "-c", "commit.gpgsign=false", ...a], { cwd: root, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return (await ok<{ project: { id: string } }>(env.request("/api/projects", json("POST", { name: `Proof run ${made}`, root })), "a Git project")).project.id;
}
/** A verb playbook run started as the project page's Project verbs starts one (POST …/verbs/onboard): its first chat's path. */
async function aRun(): Promise<string> {
  const id = await aGitProject();
  return (await whileModeJsonDiffers(() => ok<{ path: string }>(env.request(`/api/projects/${encodeURIComponent(id)}/verbs/onboard`, json("POST", {})), "a verb run"))).path;
}
const withAlign = (m: { mode: string; minorModes: readonly string[] }) => ({ mode: m.mode, minorModes: [...new Set([...m.minorModes, "align"])].sort() });

test("profiles.default reaches a verb playbook run's chat as the run starts, with align, over mode.json's modes", async () => {
  const [{ SETTINGS }, { proveOnePlace }] = await Promise.all([import("../../shared/settings"), import("./engine.test.helper")]);
  const fails = await proveOnePlace(SETTINGS["profiles.default"], "project-sessions", "server/projects/runtime.ts", binding, {
    seam: "server/projects/runtime.ts startOnboard (POST …/verbs/onboard) in a chat process of its own → the modes the run's first chat runs in, read from its process",
    observe: async () => modesOf(await aRun()),
    expect: (v: Id | null) => withAlign(v ? PROFILES[v] : STALE),
    // A run started before the save keeps the modes it pinned.
    opened: { take: aRun, observe: (h) => modesOf(h as string) },
  }, env);
  assert.deepEqual(fails, []);
});

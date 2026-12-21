// R5 layer 2 receiver contract: the helper library and the device's default profile as the subagents
// extension (the code that runs in a chat's own process) acts on them. Receiver under test:
// `pi-config/extensions/subagents/index.ts` registerSubagents driven in-process (a recording fake
// worker runner: no process, no socket, no model), whose team start resolves the library/default
// files through `subagent-profiles.ts` at each use; the files are saved through their owners
// (`writeSubagentProfiles`, `writeProfilesDefault`, and the legacy `saveDelegate`).
// Settings covered:
// - `profiles.helpers` (subagent-profiles.json): the library's Delegate routes and team roles a team
//   member and its coordinator/monitor start on, read again at the next team creation; a malformed
//   library falls to the legacy mode-delegate.json, whose saves show at the next creation;
// - `profiles.default` (subagent-profiles-default.json): which profile a chat with no pick follows at a
//   team start — the effect a chat sees — and a dangling default falling back to no helper profile.
// The effect observed is the WorkerStart each member is launched with (model and effort), or the
// refusal/no-route line the tool answers.
import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER, PROOF_PI_SEER } from "./harness.test.helper";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-profiles-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { registerSubagents } = await import("../../pi-config/extensions/subagents/index.ts");
const { writeSubagentProfiles, writeProfilesDefault } = await import("../../pi-config/extensions/subagents/subagent-profiles.ts");
const { writeTeamBriefing } = await import("../../pi-config/extensions/subagents/briefing.ts");
const { saveDelegate, normalizeDelegate } = await import("../../pi-config/extensions/mode/delegate.ts");

const MODELS = [PROOF_PI_MODEL, PROOF_PI_OTHER, PROOF_PI_BASE, PROOF_PI_SEER].map((ref) => {
  const [provider, id] = ref.split("/") as [string, string];
  return { provider, id, name: id, input: ["text"], reasoning: true };
});
const CHAT_MODEL = PROOF_PI_MODEL;

let seq = 0;
let stamp = 1_700_000_000;
/** A scratch agent dir with team briefing off (members carry their own task) and a fresh library. */
function freshDir(): string {
  const dir = join(root, `agent-${++seq}`);
  mkdirSync(dir, { recursive: true });
  writeTeamBriefing(dir, { on: false, mode: "all" });
  return dir;
}
const touch = (file: string) => {
  utimesSync(file, stamp, stamp);
  stamp += 10;
};

/** One team start's recorded WorkerStarts: coordinator, the named member, monitor (the extension's order). */
function harness(agentDir: string, entries: unknown[] = []) {
  const tools = new Map<string, any>();
  const workers: any[] = [];
  const events = new Map<string, any>();
  const ctx: any = {
    cwd: root,
    mode: "rpc",
    hasUI: false,
    thinkingLevel: "high",
    isIdle: () => true,
    model: { provider: "proof-pi", id: CHAT_MODEL.split("/")[1] },
    sessionManager: { getBranch: () => entries, getEntries: () => entries, getSessionFile: () => undefined, getSessionId: () => `s-${seq}` },
    modelRegistry: {
      find: (p: string, m: string) => MODELS.find((x) => x.provider === p && x.id === m),
      getAvailable: () => MODELS,
    },
    ui: { setStatus() {}, notify() {} },
  };
  registerSubagents(
    {
      events: { on: () => () => {}, emit() {} },
      registerTool: (t: any) => tools.set(t.name, t),
      on: (e: string, f: any) => events.set(e, f),
      registerCommand() {},
      registerShortcut() {},
      registerFlag() {},
      getFlag: () => undefined,
      appendEntry() {},
      getAgentDir: () => agentDir,
      getActiveTools: () => ["read", "bash"],
      sendMessage() {},
      sendUserMessage() {},
    } as any,
    ((opts: any, handlers: any) => {
      const worker: any = {
        ...opts,
        status: "running",
        processAlive: true,
        usage: { input: 0, output: 0, turns: 0 },
        isFinished() { return this.status === "killed" || this.status === "done"; },
        isSettled() { return this.isFinished(); },
        finalOutput() { return ""; },
        change() { handlers.onChange?.(); },
        async steer() { return { ok: true }; },
        async kill() { this.status = "killed"; },
        async dispose() { this.status = "killed"; },
        exit() { this.status = "done"; handlers.onExit?.(this); },
      };
      workers.push(worker);
      return worker;
    }) as any,
    { agentDir, mailboxRoot: join(agentDir, "mailbox"), setTimer: (() => ({})) as any },
  );
  return {
    workers,
    call: async (name: string, params: unknown) => {
      const res = await tools.get(name).execute("test", params, undefined, () => {}, ctx);
      const answer = (res?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("\n");
      return { answer, res };
    },
    close: async () => { await events.get("session_shutdown")?.({}, ctx); },
  };
}

const w = (model: string, backend = "pi", effort = "off") => ({ backend, model, effort });
/** The four kinds on four distinct models (routine/other are the two the library saves apart), effort not the chat's "high". */
const routes = (routine: string, effort = "medium") => {
  const other = routine === PROOF_PI_OTHER ? PROOF_PI_SEER : PROOF_PI_OTHER;
  return {
    planning: { primary: w(PROOF_PI_MODEL, "pi", "low"), fallback: null },
    investigation: { primary: w(PROOF_PI_BASE, "pi", "low"), fallback: null },
    routine: { primary: w(routine, "pi", effort), fallback: null },
    complex: { primary: w(other, "pi", "low"), fallback: null },
  };
};
const teamsOf = (coordinator: string, monitor: string) => ({
  coordinator: { role: "coordinator", primary: w(coordinator, "pi", "high"), fallback: null, instructions: "" },
  monitor: {
    role: "monitor",
    primary: w(monitor, "pi", "low"),
    fallback: null,
    contextPct: 60,
    everyMinutes: 10,
    usage: { enabled: true, pausePct: 90, resumeMarginMinutes: 5 },
    instructions: "",
  },
  handover: { retireTimeoutMinutes: 10 },
});
const profile = (id: string, name: string, model: string, extra: Record<string, unknown> = {}) => ({ id, name, delegate: routes(model), teams: null, members: null, specWriter: null, ...extra });
const library = (...profiles: ReturnType<typeof profile>[]) => ({ version: 1, profiles });

/** One team of one kind-routed member: the three WorkerStarts and the tool's answer. */
async function team(h: ReturnType<typeof harness>, name: string) {
  const before = h.workers.length;
  const { answer } = await h.call("team_create", { name, objective: "ship it", members: [{ role: "dev", kind: "routine", prompt: "build it" }] });
  const started = h.workers.slice(before);
  assert.equal(started.length, 3, `${name}: coordinator, dev and monitor started`);
  return { coordinator: started[0], member: started[1], monitor: started[2], answer };
}

test("profiles.helpers: a team member, coordinator and monitor start on the library's routes and team roles, read again at the next team (owner saves and hand edits)", async () => {
  const dir = freshDir();
  const libFile = join(dir, "subagent-profiles.json");
  writeSubagentProfiles(dir, library(profile("mine", "Mine", PROOF_PI_OTHER)));
  touch(libFile);
  writeProfilesDefault(dir, { version: 1, default: "mine" });
  touch(join(dir, "subagent-profiles-default.json"));
  const h = harness(dir);
  try {
    const a = await team(h, "RoutedA");
    assert.equal(a.member.model, PROOF_PI_OTHER, "the library's routine route is the member's model");
    assert.equal(a.member.effort, "medium", "and its effort, unlike the chat's own high");
    assert.match(a.answer, /subagent profile "Mine"/, "the tool says which profile routed it");

    // Save the library again (the same held extension and agent dir): the next team's member and standing roles follow.
    writeSubagentProfiles(dir, library(profile("mine", "Mine", PROOF_PI_SEER, { teams: teamsOf(PROOF_PI_SEER, PROOF_PI_BASE) })));
    touch(libFile);
    const b = await team(h, "RoutedB");
    assert.equal(b.member.model, PROOF_PI_SEER, "the saved routine route reaches the next team's member");
    assert.equal(b.coordinator.model, PROOF_PI_SEER, "the coordinator starts on the library's team coordinator route");
    assert.equal(b.monitor.model, PROOF_PI_BASE, "the monitor starts on the library's team monitor route");

    // Hand edit (not the owner writer): the next team creation reads the edited route.
    const doc = JSON.parse(readFileSync(libFile, "utf8"));
    doc.profiles[0].delegate.routine.primary.model = PROOF_PI_BASE;
    writeFileSync(libFile, JSON.stringify(doc));
    touch(libFile);
    const c = await team(h, "RoutedC");
    assert.equal(c.member.model, PROOF_PI_BASE, "the hand-edited route is the next team member's model");
  } finally {
    await h.close();
  }
});

test("profiles.helpers inherited: a malformed library falls to the legacy mode-delegate.json, whose owner saves show at the next team", async () => {
  const dir = freshDir();
  const libFile = join(dir, "subagent-profiles.json");
  const legacyFile = join(dir, "mode-delegate.json");
  const legacy = (model: string) => ({ version: 1, profiles: routes(model, "low") });
  saveDelegate(legacyFile, normalizeDelegate(legacy(PROOF_PI_OTHER)));
  touch(legacyFile);
  writeFileSync(libFile, "{not json"); // the user's broken library, never overwritten
  const h = harness(dir);
  try {
    const a = await team(h, "LegacyA");
    assert.equal(a.member.model, PROOF_PI_OTHER, "the legacy file's route is the member's model");
    assert.equal(a.member.effort, "low", "with its effort");
    // Saved again through the owner, not cached with the malformed library's error: the next team follows.
    saveDelegate(legacyFile, normalizeDelegate(legacy(PROOF_PI_SEER)));
    touch(legacyFile);
    const b = await team(h, "LegacyB");
    assert.equal(b.member.model, PROOF_PI_SEER, "the legacy file is read again at the next team creation");
  } finally {
    await h.close();
  }
});

test("profiles.default: a chat with no pick starts its team on the device's default profile, re-read at the next team; a pick wins; a dangling default routes nothing", async () => {
  const dir = freshDir();
  const libFile = join(dir, "subagent-profiles.json");
  const defaultFile = join(dir, "subagent-profiles-default.json");
  writeSubagentProfiles(dir, library(profile("mine", "Mine", PROOF_PI_OTHER), profile("other", "Other", PROOF_PI_SEER)));
  touch(libFile);
  writeProfilesDefault(dir, { version: 1, default: "mine" });
  touch(defaultFile);

  const h = harness(dir);
  try {
    const a = await team(h, "DefaultA");
    assert.equal(a.member.model, PROOF_PI_OTHER, "no pick: the default profile's route starts the member");

    // Save B: another default; the same held extension and agent dir start the next team on it.
    writeProfilesDefault(dir, { version: 1, default: "other" });
    touch(defaultFile);
    const b = await team(h, "DefaultB");
    assert.equal(b.member.model, PROOF_PI_SEER, "the saved default takes effect at the next team creation");

    // A pick still wins over the default: the same library and default, this chat pinned to "mine".
    const picked = harness(dir, [{ type: "custom", customType: "subagent-profile", data: { v: 1, profile: "mine" } }]);
    try {
      const p = await team(picked, "PickA");
      assert.equal(p.member.model, PROOF_PI_OTHER, "the chat's pick routes the member, not the device default");
    } finally {
      await picked.close();
    }

    // A default naming a profile that isn't there: no helper profile routes the member; it runs on the chat's own model.
    writeProfilesDefault(dir, { version: 1, default: "gone" });
    touch(defaultFile);
    const dangling = await team(h, "Dangling");
    assert.equal(dangling.member.model, CHAT_MODEL, "a dangling default routes nothing: the member starts on the chat's own model");
    assert.match(dangling.answer, /no profile routes it \(this chat has no helper profile\)/, "and the tool answer says so");
  } finally {
    await h.close();
  }
});

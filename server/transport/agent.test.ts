// The Transport agent (§app.transport/agent): the setup checks first, an agent only for what they
// show missing, once per device, its model, and the private files still holding the source's paths.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { scratchRoot } from "../test-scratch";
import { onboardModels } from "../projects/onboard";
import { agentBrief } from "./agent-prompt";
import { type AgentScope, agentLaunchFlags, agentScope, toolDirsToMake } from "./agent-scope";
import { parseParentScope } from "../../pi-config/extensions/sandbox/policy.ts";
import { type AgentDeps, preparedAt as preparedAtOf, agentModel, agentModelChoices, strongestRunnable, cleanRemote, needsAnswer, agentOf, afterArrival, isTransportAgent, prepareDestination, preflight, type PrepareRequest, projectNeeds, sameRemote, sourceValuesIn } from "./agent";

after(dropScratchAgentDir);

const REMOTE = "git@github.com:acme/motors.git";

test("what a project's files say it needs, per kind", () => {
  const needs = (...files: string[]) => projectNeeds((f) => files.includes(f));
  assert.deepEqual(needs("package.json", "pnpm-lock.yaml"), { programs: ["node", "pnpm"], deps: [{ dir: "node_modules", how: "pnpm install" }] });
  assert.deepEqual(needs("Cargo.toml").programs, ["cargo"]);
  assert.deepEqual(needs("go.mod").programs, ["go"]);
  assert.deepEqual(needs("deps.edn", "bb.edn", "mise.toml").programs, ["mise", "clojure", "bb"]);
  assert.deepEqual(needs("README.md"), { programs: [], deps: [] });
  assert.ok(sameRemote(REMOTE, "https://github.com/acme/motors"));
  assert.ok(!sameRemote(REMOTE, "https://github.com/acme/other.git"));
});

/** A device where `git` answers as a repository of the project in every existing folder, and programs are as given. */
function device(root: string, over: Partial<AgentDeps> = {}) {
  const started: { cwd: string; prompt: string; model: string; scope: AgentScope }[] = [];
  const told: string[] = [];
  const linked: string[][] = [];
  const ended: string[] = [];
  let busyPolls = 0;
  let clock = 0;
  const deps: AgentDeps = {
    stateRoot: () => join(root, "state"),
    home: () => root,
    protectedRoots: () => [join(root, "state")],
    device: () => "laptop-b",
    which: async (ps) => new Set(ps),
    git: async (args) => (args[0] === "remote" ? { code: 0, stdout: `origin\t${REMOTE} (fetch)\n` } : { code: 0, stdout: "" }),
    doctor: async () => null,
    offeredModels: async () => ["zai/glm-5.3", ...onboardModels()],
    claudeUsable: () => true,
    agentHidden: async () => [],
    confine: async () => null,
    startChat: async (i) => {
      started.push(i);
      busyPolls = 2;
      return { id: `agent-${started.length}`, path: join(root, `agent-${started.length}.jsonl`) };
    },
    link: async (a, peer, chat) => {
      linked.push([a, peer, chat]);
      return { linkId: "lk_1" };
    },
    endLink: async (id) => void ended.push(id),
    tell: async (_p, text) => {
      told.push(text);
      busyPolls = 2;
    },
    busy: () => busyPolls-- > 0,
    sleep: async () => undefined,
    now: () => (clock += 5_000),
    ...over,
  };
  return { deps, started, told, linked, ended };
}

const request = (root: string, tid = "tr_1", model?: string): PrepareRequest => ({
  tid,
  sourcePeer: "sova-laptop",
  sourceLabel: "laptop",
  sourceChatId: "chat-1",
  title: "Fix the motors",
  project: { remotes: [REMOTE], path: join(root, "webapps", "motors") },
  worktrees: [{ name: "motors-fix", branch: "feat/fix" }],
  ...(model ? { model } : {}),
});

test("the checks: a missing folder says clone; a folder of another repository is asked about; missing tools and dependencies named", async () => {
  const root = scratchRoot("transport-agent-");
  const d = device(root);
  const req = request(root);
  assert.deepEqual(await preflight(req.project, d.deps), [{ id: "folder", ok: false, detail: `${req.project.path} doesn't exist: clone ${REMOTE} there` }]);
  mkdirSync(req.project.path, { recursive: true });
  writeFileSync(join(req.project.path, "package.json"), "{}");
  writeFileSync(join(req.project.path, "pnpm-lock.yaml"), "");
  assert.deepEqual((await preflight({ remotes: [], path: req.project.path }, d.deps)).map((c) => [c.id, c.ok]), [["folder", false]], "nothing to know it by: not taken as the project");
  const other = device(root, { git: async (args) => (args[0] === "remote" ? { code: 0, stdout: "origin\tgit@github.com:acme/else.git (fetch)\n" } : { code: 0, stdout: "" }) });
  assert.deepEqual((await preflight(req.project, other.deps)).map((c) => [c.id, c.ok]), [["folder", false]]);
  const noPnpm = device(root, { which: async (ps) => new Set(ps.filter((p) => p !== "pnpm")) });
  assert.deepEqual((await preflight(req.project, noPnpm.deps)).filter((c) => !c.ok).map((c) => c.id), ["tool:pnpm", "deps:node_modules"]);
});

test("nothing missing: ready at once, no agent; something missing: one agent, briefed with it, linked, until its turn ends with the checks green; later transports skip it", async () => {
  const root = scratchRoot("transport-agent-");
  const req = request(root);
  const d = device(root, {
    // The agent's turn clones the project and installs it.
    busy: () => {
      mkdirSync(join(req.project.path, "node_modules"), { recursive: true });
      writeFileSync(join(req.project.path, "package.json"), "{}");
      return false;
    },
  });
  assert.deepEqual(await prepareDestination(req, d.deps), { ready: true });
  assert.equal(d.started.length, 1);
  const s = d.started[0]!;
  assert.match(s.prompt, /doesn't exist: clone git@github\.com:acme\/motors\.git there/);
  assert.match(s.prompt, /What you ask first/);
  assert.match(s.prompt, /check out feat\/fix and leave the tracked files exactly as they are/);
  assert.ok(s.prompt.includes(`look only under this device's home (${root}), never elsewhere on the disk`));
  const bare = agentBrief({ title: "t", device: "d", source: "s", folder: "/f", remotes: [], branches: [], checks: [], home: root });
  assert.ok(bare.includes("No remote is recorded: don't search the disk for a copy. Ask the user where to get it: say it in plain words in your reply"));
  assert.equal(s.model, onboardModels()[0], "the strongest model this device offers");
  assert.equal(s.cwd, req.project.path, "it starts in the project's folder, made empty for its clone");
  assert.deepEqual(d.linked, [["agent-1", "sova-laptop", "chat-1"]]);
  assert.deepEqual(d.ended, ["lk_1"], "its link ends once the device is ready: no report bounces between the two chats");
  assert.match(s.prompt, /at most three messages/);
  assert.ok(s.prompt.includes(`Never write into Sova's own folders (${join(root, "state")})`));
  assert.equal(agentOf(d.deps.stateRoot(), "tr_1")?.state, "ready");
  assert.ok(isTransportAgent(d.deps.stateRoot(), "agent-1"));

  const later = device(root, { stateRoot: d.deps.stateRoot });
  assert.deepEqual(await prepareDestination(request(root, "tr_2"), later.deps), { ready: true });
  assert.equal(later.started.length, 0, "prepared once per device");
});

test("still missing after its turn: Needs you; a Retry hands the same agent what is left; the dialog's model wins", async () => {
  const root = scratchRoot("transport-agent-");
  const d = device(root);
  const r = await prepareDestination(request(root, "tr_1", "zai/glm-5.3"), d.deps);
  assert.ok("needsYou" in r && /laptop-b still needs 1 thing .*Transport: Fix the motors/.test(r.needsYou));
  assert.equal(d.started[0]!.model, "zai/glm-5.3");
  assert.equal(agentOf(d.deps.stateRoot(), "tr_1")?.state, "needs-you");
  await prepareDestination(request(root, "tr_1"), d.deps);
  assert.equal(d.started.length, 1, "the same agent");
  assert.match(d.told[0]!, /Still missing:/);
  assert.equal(agentModel(undefined, ["zai/glm-5.3"], { claudeUsable: true }), null);
  const none = device(root, { offeredModels: async () => ["zai/glm-5.3"] });
  const nr = await prepareDestination(request(root, "tr_9"), none.deps);
  assert.ok("needsYou" in nr && /no model for the Transport agent/.test(nr.needsYou));
});

test("after arrival: private files still holding the source's paths go to the agent, longest match first", async () => {
  const root = scratchRoot("transport-agent-");
  const env = join(root, ".env");
  writeFileSync(env, "DATABASE_URL=postgres://localhost/motors\nDATA=/Users/omar/webapps/motors/data\n");
  writeFileSync(join(root, "clean.edn"), "{:port 3000}\n");
  assert.deepEqual(sourceValuesIn([env, join(root, "clean.edn")], ["/Users/omar", "/Users/omar/webapps/motors"]), [{ file: env, found: ["/Users/omar/webapps/motors"] }]);
  const d = device(root);
  const req = { ...request(root), privateFiles: [env], sourceValues: ["/Users/omar/webapps/motors"] };
  // The device was prepared already (the project is in its folder), so no agent ran: one starts for these files alone.
  mkdirSync(req.project.path, { recursive: true });
  writeFileSync(join(req.project.path, "README.md"), "motors\n");
  assert.deepEqual(await afterArrival(req, d.deps), [env]);
  assert.match(d.started[0]!.prompt, /still holds laptop's \/Users\/omar\/webapps\/motors/);
  assert.match(d.started[0]!.prompt, /you have no link to it/);
  assert.deepEqual(d.linked, [], "the chat is here now: no link");
  assert.equal(agentOf(d.deps.stateRoot(), "tr_1")?.state, "needs-you", "its turn ended with the file unchanged");
  // The agent fixes the file this time: once its turn ends, the transport's agent reads as ready.
  const fixing = device(root, { stateRoot: d.deps.stateRoot, tell: async () => writeFileSync(env, "DATABASE_URL=postgres://localhost/motors\nDATA=/home/me/webapps/motors/data\n") });
  await afterArrival(req, fixing.deps);
  assert.equal(fixing.started.length, 0, "the same agent");
  assert.equal(agentOf(d.deps.stateRoot(), "tr_1")?.state, "ready");
});

test("a remote's credentials never reach the brief, a check or the dialog's answer", async () => {
  const root = scratchRoot("transport-agent-");
  const d = device(root);
  const tokenUrl = "https://x-access-token:ghp_SECRET@github.com/acme/motors.git";
  assert.equal(cleanRemote(tokenUrl), "https://github.com/acme/motors.git");
  assert.equal(cleanRemote("ssh://git@host/o/r.git"), "ssh://git@host/o/r.git");
  assert.equal(cleanRemote("ssh://me:pw@host/o/r.git"), "ssh://host/o/r.git");
  const req = { ...request(root), project: { remotes: [tokenUrl], path: join(root, "webapps", "motors") } };
  const answer = await needsAnswer(req.project, d.deps);
  assert.ok(answer.needs.length && !JSON.stringify(answer).includes("SECRET"));
  await prepareDestination(req, d.deps);
  assert.ok(!d.started[0]!.prompt.includes("SECRET"));
  assert.ok(!agentBrief({ title: "t", device: "d", source: "s", folder: "/f", remotes: [cleanRemote(tokenUrl)], branches: [], checks: [] }).includes("SECRET"));
});

test("a folder outside the home or inside Sova's own folders is refused before anything is made or started", async () => {
  const root = scratchRoot("transport-agent-");
  const d = device(root);
  mkdirSync(join(root, "state"), { recursive: true });
  symlinkSync(join(root, "state"), join(root, "projects"));
  for (const path of ["/etc/motors", join(root, "state", "x", "y"), "relative/motors", root, join(root, "projects", "motors")]) {
    const r = await prepareDestination({ ...request(root), project: { remotes: [REMOTE], path } }, d.deps);
    assert.ok("needsYou" in r, path);
  }
  assert.equal(d.started.length, 0);
  assert.match((await needsAnswer({ remotes: [REMOTE], path: "/etc/motors" }, d.deps)).needs[0]!, /isn't a folder inside your home/);
  // The source's "~/…" is this device's home.
  assert.deepEqual((await needsAnswer({ remotes: [REMOTE], path: "~/webapps/motors" }, d.deps)).needs, [`${join(root, "webapps", "motors")} doesn't exist: clone ${REMOTE} there`]);
});

test("the default model is the strongest this device can run: Claude Code only with a usable login, else gpt-6.3-astra, else gpt-6-astra, else the chat's own", async () => {
  const [opus, astra63, astra6] = onboardModels();
  assert.deepEqual([astra63, astra6], ["openai-codex/gpt-6.3-astra", "openai-codex/gpt-6-astra"]);
  const all = ["zai/glm-5.3", astra6!, opus!, astra63!];
  assert.equal(strongestRunnable(all, { claudeUsable: true }), opus);
  // Claude Code is listed on every device (always on), signed in or not: without a login it is never the default.
  assert.equal(strongestRunnable(all, { claudeUsable: false }), astra63);
  // A device that turned 6.3 Astra off falls back to GPT-6 Astra.
  assert.equal(strongestRunnable(["zai/glm-5.3", opus!, astra6!], { claudeUsable: false, chatModel: "zai/glm-5.3" }), astra6);
  assert.equal(strongestRunnable(["zai/glm-5.3", opus!], { claudeUsable: false, chatModel: "zai/glm-5.3" }), "zai/glm-5.3");
  assert.equal(strongestRunnable(["zai/glm-5.3", opus!], { claudeUsable: false }), null);
  assert.deepEqual(agentModelChoices(["zai/glm-5.3", opus!], { claudeUsable: false, chatModel: "zai/glm-5.3" }), { models: ["zai/glm-5.3", opus!], default: "zai/glm-5.3" });
  assert.equal(agentModel(opus, ["zai/glm-5.3", opus!], { claudeUsable: false })?.model, opus, "the dialog's pick still wins");
  // The prepare: a device with only a zai key and no Claude login starts the agent on the chat's model.
  const root = scratchRoot("transport-agent-");
  const d = device(root, { claudeUsable: () => false, offeredModels: async () => ["zai/glm-5.3", opus!] });
  await prepareDestination({ ...request(root), chatModel: "zai/glm-5.3" }, d.deps);
  assert.equal(d.started[0]!.model, "zai/glm-5.3");
  const nd = device(root, { claudeUsable: () => false, offeredModels: async () => ["zai/glm-5.3", opus!] });
  assert.equal((await needsAnswer({ remotes: [REMOTE], path: join(root, "webapps", "x") }, nd.deps)).modelDefault, null);
});

test("the project from the source: no agent before arrival, an earlier one's link ends; after arrival one starts only for what the checks find missing, never told to clone", async () => {
  const root = scratchRoot("transport-agent-");
  const d = device(root, { which: async (ps) => new Set(ps.filter((p) => p !== "pnpm")) });
  const req = { ...request(root), fromSource: true };
  assert.deepEqual(await prepareDestination(req, d.deps), { ready: true });
  assert.equal(d.started.length, 0, "nothing to clone, nothing to check before it arrives");
  // It arrived: the project's folder is there now, without pnpm on this device.
  mkdirSync(req.project.path, { recursive: true });
  writeFileSync(join(req.project.path, "package.json"), "{}");
  writeFileSync(join(req.project.path, "pnpm-lock.yaml"), "");
  await afterArrival({ ...req, privateFiles: [], sourceValues: [] }, d.deps);
  const brief = d.started[0]!.prompt;
  assert.match(brief, /pnpm isn't installed for this user/);
  assert.match(brief, /Never clone it, fetch it or look for another copy/);
  assert.doesNotMatch(brief, /clone the repository|When you clone it|doesn't exist: clone/);
  // A device where everything is there: recorded as prepared, no agent.
  mkdirSync(join(req.project.path, "node_modules"));
  const fine = device(root, { stateRoot: () => join(root, "state2") });
  await afterArrival({ ...req, tid: "tr_2", privateFiles: [], sourceValues: [] }, fine.deps);
  assert.equal(fine.started.length, 0);
  assert.ok(preparedAtOf(fine.deps.stateRoot(), req.project));
  // A Retry after the agent's clone failed: it stops reporting over its link, and none starts.
  const tried = device(join(root, "t3"));
  const r3 = request(join(root, "t3"), "tr_3");
  assert.ok("needsYou" in (await prepareDestination(r3, tried.deps)));
  assert.deepEqual(await prepareDestination({ ...r3, fromSource: true }, tried.deps), { ready: true });
  assert.deepEqual(tried.ended, ["lk_1"]);
  assert.equal(tried.started.length, 1);
});

test("the project from the source: the dialog lists what its own setup definition says this device lacks, after it arrives, running none of the project's commands", async () => {
  const { readSetupDef } = await import("./setup-def");
  const root = scratchRoot("transport-agent-");
  // The source's checkout: its definition runs mise and pnpm and declares a host value; its mise.toml names java.
  const src = join(root, "src");
  mkdirSync(join(src, ".sova"), { recursive: true });
  writeFileSync(join(src, "package.json"), "{}");
  writeFileSync(join(src, "pnpm-lock.yaml"), "");
  writeFileSync(join(src, "mise.toml"), '[tools]\njava = "21"\n"npm:x" = "1"\n[env]\nFOO = "1"\n');
  writeFileSync(join(src, ".sova", "project.json"), JSON.stringify({ version: 1, host: ["DATABASE_URL", "PORT_BASE"], setup: [{ id: "trust", run: ["mise", "trust"] }], services: { web: { cmd: ["pnpm", "dev"] } } }));
  const setup = readSetupDef(src)!;
  assert.deepEqual(setup.programs, ["mise", "pnpm", "java"]);
  assert.deepEqual(setup.host, ["DATABASE_URL", "PORT_BASE"]);
  const ran: string[] = [];
  const d = device(root, {
    reachable: async () => false,
    which: async (ps) => new Set(ps.filter((p) => p !== "java" && p !== "mise")),
    hostValues: () => new Set(["PORT_BASE"]),
    doctor: async () => (ran.push("doctor"), null),
    git: async (args) => (ran.push(`git ${args[0]}`), { code: 1, stdout: "" }),
    startChat: async () => Promise.reject(new Error("no agent before arrival")),
  });
  const a = await needsAnswer({ remotes: [REMOTE], path: join(root, "there", "motors") }, d.deps, { setup });
  assert.equal(a.fromSource, true);
  assert.deepEqual(a.needs, []);
  assert.deepEqual(a.afterArrival, ["mise isn't installed for this user", "java isn't installed for this user", "node_modules is missing: pnpm install", "host value DATABASE_URL isn't set on this device"]);
  assert.deepEqual(ran, [], "no doctor, no git in the project: the folder isn't there and nothing of the project runs");
  // A project that can be cloned there lists the clone, never an after-arrival list.
  const near = await needsAnswer({ remotes: [REMOTE], path: join(root, "there", "motors") }, device(root, { reachable: async () => true }).deps, { setup });
  assert.equal(near.afterArrival, undefined);
});

test("the agent runs confined: its scope writes only the project's folder, the arrived worktrees and the tool folders, hides host.json and the other projects, and is what its chat opens with", async () => {
  const root = scratchRoot("transport-agent-");
  const req = request(root);
  const hostJson = join(root, "state", "project-services", "host.json");
  mkdirSync(join(root, "state", "project-services"), { recursive: true });
  writeFileSync(hostJson, JSON.stringify({ version: 1, projects: { "/elsewhere": { DB_URL: "secret" } } }));
  const other = join(root, "webapps", "other-repo");
  mkdirSync(other, { recursive: true });
  mkdirSync(join(root, ".cargo"), { recursive: true });
  const tree = join(root, "webapps", "motors-fix");
  mkdirSync(tree, { recursive: true });
  // A project registered at a folder above this one stays readable: hiding it would hide the project itself.
  const d = device(root, { agentHidden: async () => [hostJson, other, join(root, "webapps"), join(root, "nowhere")] });
  await prepareDestination({ ...req, trees: [tree, join(root, "webapps", "not-there")] }, d.deps);
  const scope = d.started[0]!.scope;
  // Of the tool folders only their install and cache folders, made first: never a folder's top or its bin.
  const m = join(root, ".local/share/mise");
  assert.deepEqual(scope.writable, [req.project.path, tree, join(m, "downloads"), join(m, "installs"), join(m, "plugins"), join(root, ".cargo/registry"), join(root, ".cargo/git")]);
  // The PATH's folders in its tool folders stay read-only, made so the sandbox can bind them; ~/.local/bin is none of its.
  assert.equal(scope.readOnly, undefined, "nothing installed yet to hold");
  assert.ok(!existsSync(join(root, ".cargo", "bin")) && !existsSync(join(m, "shims")), "no PATH folder is made for it");
  assert.ok(!existsSync(join(root, ".local", "bin")), "the user's own bin folder is never made for it");
  assert.equal(scope.workspaceRoot, req.project.path);
  assert.deepEqual(scope.hidden, [hostJson, other]);
  assert.ok(!scope.writable.some((w) => w.startsWith(join(root, "state"))), "never Sova's own state");
  // Its chat opens with the sandbox On at that scope (chat-manager's flags), a scope the sandbox extension takes.
  const flags = agentLaunchFlags(d.deps.stateRoot(), "agent-1");
  assert.ok(flags && "extra" in flags);
  const parsed = parseParentScope(flags.extra["sandbox-parent"]);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.writable, scope.writable);
  assert.deepEqual(parsed.value.hidden, scope.hidden);
  assert.deepEqual(parsed.value.readOnly, scope.readOnly);
  assert.equal(agentLaunchFlags(d.deps.stateRoot(), "someone-else"), null, "an ordinary chat gets nothing");
  assert.match(d.started[0]!.prompt, /You can write only in /);
  assert.match(d.started[0]!.prompt, /Never set the project's host values/);
  assert.match(d.started[0]!.prompt, /what is installed there already \(each version, plugin and toolchain\) stays read-only, a version you install goes in a new folder of its own/);
  assert.match(d.started[0]!.prompt, /call `transport_setup` with `op: "path"` and the exact command for the user to run themselves/);
});

test("the Clojure CLI's config folder is a tool folder: made for a project that runs the CLI and writable then, the rest of ~/.config not; the brief asks anything else outside its folders as a plain request, never as an admin command", async () => {
  const root = scratchRoot("transport-agent-");
  const req = request(root);
  mkdirSync(req.project.path, { recursive: true });
  writeFileSync(join(req.project.path, "deps.edn"), "{}");
  mkdirSync(join(root, ".config", "mise"), { recursive: true });
  const d = device(root, { which: async (ps) => new Set(ps.filter((p) => p !== "clojure")), configHome: () => join(root, ".config") });
  await afterArrival({ ...req, fromSource: true, privateFiles: [], sourceValues: [] }, d.deps);
  const scope = d.started[0]!.scope;
  assert.ok(existsSync(join(root, ".config", "clojure")), "made before its scope was read");
  assert.ok(scope.writable.includes(join(root, ".config", "clojure")));
  for (const ro of [join(root, ".config"), join(root, ".config", "mise")]) assert.ok(!scope.writable.includes(ro), `${ro} stays read-only`);
  assert.ok(!existsSync(join(root, ".clojure")), "with XDG_CONFIG_HOME set, ~/.clojure isn't the CLI's and isn't made");
  assert.deepEqual(parseParentScope(JSON.stringify(scope)).ok, true);
  const brief = d.started[0]!.prompt;
  assert.ok(brief.split("\n").some((l) => l.includes("You can write only in") && l.includes(join(root, ".config", "clojure"))), "its brief names the folder as writable");
  assert.match(brief, /`op: "admin"` is only for a command that needs administrator rights/);
  assert.match(brief, /a folder in the user's home your sandbox can't write, such as a tool's config folder\) is a plain request: say it in plain words in your reply/);
  // Each place the CLI keeps its config, by the environment; a project without a deps.edn has none made.
  const has = (f: string) => f === "deps.edn";
  const mise = ["/h/.local/share/mise/downloads", "/h/.local/share/mise/installs", "/h/.local/share/mise/plugins"];
  assert.deepEqual(toolDirsToMake("/h", has), ["/h/.local/share/mise", "/h/.clojure", ...mise]);
  assert.deepEqual(toolDirsToMake("/h", has, "/h/.config"), ["/h/.local/share/mise", "/h/.config/clojure", ...mise]);
  assert.deepEqual(toolDirsToMake("/h", has, "/elsewhere/config"), ["/h/.local/share/mise", ...mise], "outside the home: not a tool folder of its scope");
  assert.deepEqual(toolDirsToMake("/h", () => false, "/h/.config"), ["/h/.local/share/mise", ...mise]);
  // Either place, when there, is writable like every tool folder; neither when missing.
  const at = (...there: string[]) => agentScope({ folder: "/h/p", home: "/h", exists: (p) => there.includes(p) }).writable;
  assert.deepEqual(at("/h/.clojure", "/h/.config/clojure"), ["/h/p", "/h/.clojure", "/h/.config/clojure"]);
  assert.deepEqual(at(), ["/h/p"]);
});

test("no confinement on this device: no agent starts, the transport waits as Needs you with the reason, and nothing is left made", async () => {
  const root = scratchRoot("transport-agent-");
  const req = request(root);
  const d = device(root, { confine: async () => "no sandbox backend for this platform" });
  const r = await prepareDestination(req, d.deps);
  assert.ok("needsYou" in r);
  assert.match(r.needsYou, /laptop-b can't confine the Transport agent to the project's folders \(no sandbox backend for this platform\), so it didn't start/);
  assert.equal(d.started.length, 0);
  assert.equal(agentOf(d.deps.stateRoot(), "tr_1"), null);
  assert.deepEqual(await preflight(req.project, d.deps), [{ id: "folder", ok: false, detail: `${req.project.path} doesn't exist: clone ${REMOTE} there` }], "its folder wasn't left behind");
  // After arrival, too: nothing starts, and the card hears why.
  const blocked: string[] = [];
  const after = device(root, { confine: async () => "bwrap is missing", onBlocked: (_t, why) => void blocked.push(why) });
  mkdirSync(req.project.path, { recursive: true });
  writeFileSync(join(req.project.path, "package.json"), "{}");
  assert.deepEqual(await afterArrival({ ...req, fromSource: true, privateFiles: [], sourceValues: [] }, after.deps), []);
  assert.equal(after.started.length, 0);
  assert.equal(blocked.length, 1);
  assert.match(blocked[0]!, /bwrap is missing/);
});

test("a host value the device lacks is never the agent's: alone it starts none, and beside other findings the agent isn't shown it", async () => {
  const root = scratchRoot("transport-agent-");
  const req = request(root);
  mkdirSync(join(req.project.path, ".sova"), { recursive: true });
  writeFileSync(join(req.project.path, ".sova", "project.json"), "{}");
  const host = [{ id: "host:DB_URL", ok: false, detail: "set it in the host overlay" }];
  const only = device(root, { doctor: async () => host });
  assert.deepEqual(await prepareDestination(req, only.deps), { ready: true });
  assert.equal(only.started.length, 0, "no agent for a host value");
  const more = device(root, { doctor: async () => [...host, { id: "program:pg_ctl", ok: false, detail: "pg_ctl isn't on the PATH" }] });
  await prepareDestination({ ...req, tid: "tr_2" }, more.deps);
  assert.equal(more.started.length, 1);
  assert.ok(!more.started[0]!.prompt.includes("doctor:host:DB_URL"), "the brief never lists it as something to fix");
  assert.match(more.started[0]!.prompt, /doctor:program:pg_ctl/);
  assert.ok(!(agentOf(more.deps.stateRoot(), "tr_2")?.checks ?? []).some((c) => c.id.startsWith("doctor:host:")), "nor does its card's list");
});

test("every text the agent reads sends its asks to the card or its reply, never to an alignment; a missing file in this home is an outside_file ask first, and only what the checks or the copy need is set up", async () => {
  const { agentArrivedMissing, agentCopyFailed, agentPrivateValues, agentStillMissing } = await import("./agent-prompt");
  const { TRANSPORT_SETUP_DESCRIPTION, TRANSPORT_SETUP_PARAMETERS } = await import("./agent-tool");
  const { outsideAsked, outsideDone } = await import("./agent-asks");
  const { cleanOutsidePath } = await import("./outside-file");
  const missing = [{ id: "copy:lab/x", ok: false, detail: "resources: compose file missing: /h/Projects/stack/override.yml" }];
  const base = { title: "t", device: "desk", source: "laptop", folder: "/h/p", branches: [], checks: missing, home: "/h" };
  // Each brief the agent can get: before arrival with a remote, with none, the project from the source, after arrival with a copy.
  const briefs = [
    agentBrief({ ...base, remotes: [REMOTE] }),
    agentBrief({ ...base, remotes: [] }),
    agentBrief({ ...base, remotes: [REMOTE], arrivedProject: true, arrived: true, copies: ["lab/x"] }),
  ];
  const f = { path: "~/a.json", from: "laptop" };
  const texts = [
    ...briefs,
    agentStillMissing(missing),
    agentArrivedMissing("laptop", missing),
    agentCopyFailed("laptop", missing),
    agentPrivateValues("laptop", [{ file: ".env", found: ["/old"] }]),
    TRANSPORT_SETUP_DESCRIPTION,
    JSON.stringify(TRANSPORT_SETUP_PARAMETERS),
    outsideAsked(f),
    ...(["brought", "kept", "placed"] as const).map((how) => outsideDone(f, how, "/h/a.json")),
    ...["/etc/x", ""].map((p) => { const r = cleanOutsidePath(p); return "error" in r ? r.error : ""; }),
  ];
  // The align tool is never named as a way to ask (only "never open an alignment" may name one).
  for (const t of texts) assert.doesNotMatch(t, /\balign\b/i, t.slice(0, 120));
  for (const b of briefs) {
    assert.match(b, /never open an alignment, a plan or any other tool's question/);
    // The missing file the copy names in this home: outside_file first, as ~/…, never write access to its folder.
    assert.match(b, /names as missing, outside the project's folder and in this device's home \(such as "compose file missing: \/h\/Projects\/stack\/override\.yml"\), is such a file: it came from laptop/);
    assert.match(b, /Ask for it this way first, as ~\/… \(~\/Projects\/stack\/override\.yml\), even when its folder isn't there or your sandbox can't write it: never ask for write access to that folder/);
    assert.match(b, /Set up only what the setup checks above list and what the running copy needs to start: nothing for the chat's own work later \(a browser for its tests or screenshots/);
    assert.match(b, /List only what a setup check above or the running copy's failure needs/);
  }
  assert.match(agentCopyFailed("laptop", missing), /a missing file the log names in this device's home outside the project is asked with outside_file first, as ~\/…, never by asking for write access to its folder/);
  assert.match(TRANSPORT_SETUP_DESCRIPTION, /ask for it here first \(its path as ~\/…, or as this device's path, read as the same\), never for write access to its folder/);
  assert.match(TRANSPORT_SETUP_DESCRIPTION, /never extras for the chat's own work/);
});

// Run: npx tsx --test server/session-profiles.test.ts (or pnpm test). The pure parts of session
// profiles (§chat/profiles): the model, the snapshot fold, where profiles come from and a session's
// project (§chat.profiles/projects), approvals (/trust), the linked playbook (/playbook), the
// limits, the hop and who may be seen. No runtime; files and git fixtures go to the OS temp dir.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "sova-profiles-")));
after(() => rmSync(dir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(dir, "agent"); // before the modules below compute their paths

const {
  DEFAULT_LIMITS,
  excludedTools,
  isCapabilityNeutral,
  keyOf,
  lockedReason,
  profileSentence,
  normalizeCaps,
  parseProfile,
  profileFileError,
  PROFILE_ENTRY,
  PROFILE_MINOR_MODES,
  REMOVABLE,
  sessionSentHeader,
  stripSessionHeader,
} = await import("../shared/profiles");
type Profile = import("../shared/profiles").Profile;
type SessionSummary = import("../shared/protocol").SessionSummary;
const { linkedPlaybook, playbookTurnText } = await import("../shared/playbooks");
const { readProfiles } = await import("./profiles-store");
const { findProfile, profileSources } = await import("./profile-sources");
const { createNotNamed } = await import("../shared/profiles");
const { profilesListing } = await import("./session-profile-routes");
const { approve, trustFile } = await import("./profile-trust");
const { clearProjectCache, projectOf } = await import("./project-root");
const { listPlaybooks } = await import("./playbooks");
const { profileField, profileOnBranch, resolveChoice, singletonHolder } = await import("./session-profile");
const { RunState, SessionLimits, resetPairSends, visibleTo } = await import("./session-powers");
const { harnessEventOf } = await import("./harness/pi/session");

/** A built-in profile of this test's own (Sova ships none): reads sessions, no shell, edits or
    workers. Its file is in SHIPPED, the fixture `profiles/` folder. */
const REVIEWER = { id: "reviewer", label: "Read-only reviewer", icon: "eye", remove: ["shell", "edit", "workers"], grant: ["sessions.read"] };
const SHIPPED = join(dir, "shipped");
mkdirSync(SHIPPED, { recursive: true });
writeFileSync(join(SHIPPED, "reviewer.json"), JSON.stringify(REVIEWER));
const shippedDeps = { shippedDir: SHIPPED };
const reviewer = { ...(parseProfile(REVIEWER) as Profile), source: "sova" as const };
/** A project's One at a time profile that reads, messages and sees all: the fixture every captain test uses. */
const CAPTAIN = {
  id: "captain",
  label: "Release captain",
  icon: "branch",
  remove: ["workers", "web"],
  grant: ["sessions.read", "sessions.message", "sessions.all"],
  singleton: true,
};
const captainIn = (root: string) => ({ ...(parseProfile(CAPTAIN) as Profile), source: "project" as const, project: root, projectName: root.split("/").pop() });
const entry = (profile: unknown, id = "p") => ({ type: "custom", id, customType: PROFILE_ENTRY, data: { v: 1, profile } });

/** A folder with `.sova/profiles/<id>.json` files. */
/** A granting profile (reads and messages sessions in its project, can't edit), read from its own project file. */
const MINI = { id: "mini-overseer", label: "Mini overseer", icon: "network", remove: ["edit", "workers"], grant: ["sessions.read", "sessions.message"] };
function project(name: string, profiles: Record<string, unknown>, playbooks: Record<string, string> = {}): string {
  const root = join(dir, name);
  mkdirSync(join(root, ".sova", "profiles"), { recursive: true });
  for (const [id, p] of Object.entries(profiles)) writeFileSync(join(root, ".sova", "profiles", `${id}.json`), typeof p === "string" ? p : JSON.stringify(p));
  for (const [id, body] of Object.entries(playbooks)) {
    mkdirSync(join(root, ".sova", "playbooks", id), { recursive: true });
    writeFileSync(join(root, ".sova", "playbooks", id, "PLAYBOOK.md"), body);
  }
  return root;
}
const mini = (await findProfile({ source: "project", id: "mini-overseer" }, project("mini-fixture", { "mini-overseer": MINI })))!;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "init.defaultBranch=master", ...args], { cwd, stdio: "pipe" });

describe("the model", () => {
  test("grants imply reading, and any removal removes workers too", () => {
    assert.deepEqual(normalizeCaps([], ["sessions.message"]), { remove: [], grant: ["sessions.read", "sessions.message"] });
    assert.deepEqual(normalizeCaps([], ["sessions.all"]), { remove: [], grant: ["sessions.read", "sessions.all"] });
    assert.deepEqual(normalizeCaps(["web"], []), { remove: ["workers", "web"], grant: [] });
    assert.deepEqual(normalizeCaps(["mcp"], []), { remove: ["mcp"], grant: [] }, "removing only MCP Servers leaves Workers alone");
    assert.deepEqual(normalizeCaps(["web", "mcp"], []), { remove: ["workers", "web", "mcp"], grant: [] }, "any other removal behaves as before");
    assert.equal(lockedReason("workers", ["mcp"]), null, "Workers can be switched with only MCP Servers off");
    const words = (remove: ("workers" | "mcp" | "web")[]) => profileSentence({ label: "P", remove, grant: [] });
    assert.match(words(["workers", "mcp"]), /Workers & teams, MCP Servers off/, "Workers off by hand are said");
    assert.match(words(["workers"]), /has Workers & teams off/);
    assert.ok(!words(["workers", "web"]).includes("Workers"), "taken by a removal, they go unsaid, as before");
    assert.match(lockedReason("workers", ["web", "mcp"]) ?? "", /Workers would get every tool back/);
    assert.deepEqual(normalizeCaps(["nope", "shell"], ["root"]), { remove: ["shell", "workers"], grant: [] });
    assert.equal(lockedReason("workers", ["web", "workers"]), "Workers would get every tool back, so removing anything removes them too.");
    assert.equal(lockedReason("workers", ["workers"]), null);
    assert.equal(lockedReason("web", ["web", "workers"]), null);
  });

  test("Sova ships no listed profile file: Default and the built-in Claude, DeepSeek and OpenAI profiles are in code; its system profiles are never listed", async () => {
    const src = await profileSources(null);
    assert.deepEqual(src.builtins.map((p) => p.key), ["sova:default", "sova:claude", "sova:deepseek", "sova:openai"]);
    // Each built-in one: the chat's own model and effort and its helpers, changing no tool or power.
    assert.deepEqual(src.builtins.slice(1).map((p) => [p.label, p.model, p.thinking, p.subagents, p.remove.length + p.grant.length]), [
      ["Claude", "claude-code-cli/claude-opus-5-6", "medium", "claude", 0],
      ["DeepSeek", "ollama-cloud/deepseek-v4.1-flash", "high", "deepseek", 0],
      ["OpenAI", "openai-codex/gpt-6.2-sol", "medium", "openai", 0],
    ]);
    // Default (an older page's "My settings" card, the one that names no profile) never says "Off" on the wire.
    assert.equal(src.builtins[0]!.label, "No profile");
    assert.deepEqual(src.problems, [], "a profiles/ folder with no profile files lists none, and is no problem");
    // The merge queue's thread and reviewer, and the release chat: found only by an explicit Sova pick, never by a bare
    // id, never in a list.
    const system = ["merge-reviewer", "merge-reviewer-fix", "merge-reviewer-shell", "merge-thread", "release-thread"];
    for (const id of system) {
      assert.equal((await findProfile({ source: "sova", id }, null))?.key, `sova:${id}`, id);
      assert.equal(await findProfile(id, null), null, `${id} by a bare id`);
    }
    const listing = await profilesListing(null);
    const listed = [...listing.builtins, ...listing.yours, ...listing.project.profiles].map((p) => p.id);
    for (const id of system) assert.ok(!listed.includes(id), `${id} listed for a picker`);
    const { readdirSync } = await import("node:fs");
    const dir = join(import.meta.dirname, "..", "profiles", "system");
    assert.deepEqual(readdirSync(dir).sort(), system.map((id) => `${id}.json`).sort(), "exactly these system profiles");
    // The chats Sova starts for its queue and its releases run in a plain mode of their own, never the user's everyday modes.
    for (const id of ["merge-thread", "release-thread"]) {
      const p = await findProfile({ source: "sova", id }, null);
      assert.deepEqual([p?.mode, p?.minorModes], ["normal", []], id);
    }
  });

  test("a shipped profile file is listed after Default, in its normal form", async () => {
    for (const p of [reviewer, mini]) assert.deepEqual(normalizeCaps(p.remove, p.grant), { remove: p.remove, grant: p.grant }, p.id);
    const src = await profileSources(null, shippedDeps);
    assert.deepEqual(src.builtins.map((p) => p.key), ["sova:default", "sova:claude", "sova:deepseek", "sova:openai", "sova:reviewer"]);
    assert.deepEqual(src.problems, []);
    // Profile content only (ids, names, text): the file paths are left out, so the checkout's folder
    // name (a worktree "…-merged") can neither trip nor satisfy it.
    const paths = new Set(["file", "yoursFile"]);
    const content = JSON.stringify(src, (k, v) => (paths.has(k) || (k === "project" && typeof v === "string") ? undefined : v));
    for (const p of src.builtins) assert.ok(content.includes(`"label":${JSON.stringify(p.label)}`), p.id);
    assert.ok(!content.toLowerCase().includes("merge"), "no Merge captain anywhere in what ships");
  });

  test("removals exclude exact names, and the * groups by every name they hold", () => {
    const ex = excludedTools(["workers"], ["agent_new_thing", "link_send", "read"]);
    for (const t of ["agent_spawn", "team_create", "agent_new_thing"]) assert.ok(ex.includes(t), t);
    assert.ok(!ex.includes("read"));
    assert.ok(!ex.includes("link_send"), "the link tools are no capability: no removal names them");
    assert.deepEqual(excludedTools(["shell", "edit"], []).sort(), ["background_job", "bash", "edit", "write"]);
  });

  test("workers off drops the Slim tools setting's own tools, though they register after the runtime loads", () => {
    // Registered at session_start (fold's two tools): never in the `present` list a runtime starts from.
    const ex = excludedTools(["workers"], ["read", "agent_spawn"]);
    for (const t of ["agent_ops", "team_ops"]) assert.ok(ex.includes(t), t);
    assert.ok(!excludedTools(["shell"], []).some((t) => t.startsWith("agent_") || t.startsWith("team_")), "only the workers removal names them");
  });

  test("the retired `links` removal: a profile file naming it still parses, read as if it didn't", () => {
    assert.ok(!(REMOVABLE as readonly string[]).includes("links"), "no Mesh links capability on any board");
    const file = { ...CAPTAIN, remove: ["links", "web"] };
    assert.equal(profileFileError(file), null, "not a mistake in the file");
    const p = parseProfile(file) as Profile;
    assert.deepEqual(p.remove, ["workers", "web"], "web kept, and Workers & teams with it, as for any removal");
    // Alone, it removes nothing at all: the old implied Workers & teams removal goes with it.
    assert.deepEqual((parseProfile({ id: "only-links", label: "L", remove: ["links"] }) as Profile).remove, []);
    // Still a typo next to it is an error, naming only the typo and the names that exist today.
    const err = profileFileError({ ...CAPTAIN, remove: ["links", "linkz"] }) ?? "";
    assert.match(err, /unknown name "linkz"\. Known: shell, edit, workers, web, worktrees, timers, mcp\.$/);
  });

  test("parseProfile refuses bad ids and names, and clamps limits to whole numbers from 1", () => {
    assert.ok("error" in parseProfile({ id: "Bad Id", label: "x" }));
    assert.ok("error" in parseProfile({ id: "ok", label: "" }));
    const p = parseProfile({ id: "a", label: "A", limits: { hops: 0, perDay: 7, perPair: 2.5 }, remove: ["edit"], mode: "weird" }) as Profile;
    assert.deepEqual(p.limits, { ...DEFAULT_LIMITS, perDay: 7 });
    assert.deepEqual(p.remove, ["edit", "workers"]);
    assert.equal(p.mode, undefined);
  });

  test("a profile FILE is strict: a typo is an error sentence, never a silently dropped field", () => {
    assert.equal(profileFileError(CAPTAIN), null);
    assert.match(profileFileError({ ...CAPTAIN, remvoe: ["web"] }) ?? "", /^Unknown field "remvoe"/);
    assert.match(profileFileError({ ...CAPTAIN, remove: ["shel"] }) ?? "", /"remove" has unknown name "shel"/);
    assert.match(profileFileError({ ...CAPTAIN, grant: ["sessions.write"] }) ?? "", /"grant" has unknown name/);
    assert.match(profileFileError({ ...CAPTAIN, limits: { perDay: 0 } }) ?? "", /"limits.perDay" must be a whole number/);
    // The retired playbook link (§chat.profiles/playbook): accepted whatever it says, and dropped.
    assert.equal(profileFileError({ ...CAPTAIN, playbook: "../x" }), null);
    assert.equal(profileFileError({ ...CAPTAIN, playbook: "merge-round" }), null);
    assert.equal("playbook" in (parseProfile({ ...CAPTAIN, playbook: "merge-round" }) as object), false);
    assert.match(profileFileError({ ...CAPTAIN, singleton: "yes" }) ?? "", /"singleton" must be true or false/);
    assert.match(profileFileError({ ...CAPTAIN, thinking: "hot" }) ?? "", /^"thinking" must be one of off, minimal, low, medium, high, xhigh, max\./);
    assert.match(profileFileError({ ...CAPTAIN, thinking: 3 }) ?? "", /^"thinking" must be one of/);
    assert.match(profileFileError({ ...CAPTAIN, subagents: "Claude Subs" }) ?? "", /^"subagents" must be "off" or a subagent profile's id/);
    assert.match(profileFileError({ ...CAPTAIN, subagents: "x".repeat(49) }) ?? "", /^"subagents" must be/, "longer than a subagent profile id can be");
    assert.match(profileFileError({ ...CAPTAIN, subagents: true }) ?? "", /^"subagents" must be/);
    assert.equal(profileFileError({ ...CAPTAIN, thinking: "xhigh", subagents: "off" }), null);
    assert.equal(profileFileError({ ...CAPTAIN, subagents: "x".repeat(48) }), null);
  });

  test("model, effort and subagents parse when valid and are absent otherwise", () => {
    const card = parseProfile({ id: "claude", label: "Claude session", model: "claude-code-cli/claude-opus-5-5", thinking: "high", subagents: "claude-subs" }) as Profile;
    assert.deepEqual([card.model, card.thinking, card.subagents], ["claude-code-cli/claude-opus-5-5", "high", "claude-subs"]);
    const none = parseProfile({ id: "x", label: "X", thinking: "hot", subagents: "Bad Id" }) as Profile;
    assert.equal("thinking" in none, false);
    assert.equal("subagents" in none, false);
    assert.equal((parseProfile({ id: "x", label: "X", subagents: "off" }) as Profile).subagents, "off");
  });

  test("minorModes is the whole set: any order reads in the mode extension's, [] stays none, absent stays absent", async () => {
    const minors = (v: unknown) => (parseProfile({ id: "x", label: "X", minorModes: v }) as Profile).minorModes;
    assert.deepEqual(minors(["vis", "align", "spec", "vis"]), ["align", "spec", "vis"]);
    assert.deepEqual(minors([]), [], "[] is kept: the session starts with none");
    assert.equal("minorModes" in (parseProfile({ id: "x", label: "X" }) as Profile), false, "absent: mode.json's default");
    // The file parse is strict about it.
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: ["spec", "align"] }), null);
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: [] }), null);
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: ["spec", "aling"] }), `"minorModes" has unknown name "aling". Known: align, spec, vis.`);
    // codemode is no minor mode: a profile naming it is refused like any unknown name.
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: ["spec", "codemode"] }), `"minorModes" has unknown name "codemode". Known: align, spec, vis.`);
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: "spec" }), `"minorModes" must be a list of names.`);
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: [1] }), `"minorModes" must be a list of names.`);
    // shared/ imports nothing, so it keeps its own copy of the mode extension's list.
    const { MINOR_MODES } = await import("./mode-state");
    const { MINOR_SURFACES } = await import("../pi-config/extensions/mode/minor.ts");
    assert.deepEqual([...PROFILE_MINOR_MODES], MINOR_MODES.filter((m) => MINOR_SURFACES[m] !== "web"));
    // memory is web-only: a profile naming it is refused with its own sentence, never "unknown name".
    assert.equal(profileFileError({ ...CAPTAIN, minorModes: ["spec", "memory"] }), `"minorModes": memory is for chats only: turn it on from a chat's mode menu.`);
    assert.equal("memory" in Object.fromEntries((minors(["memory", "spec"]) ?? []).map((m) => [m, 1])), false, "parseProfile drops it");
  });

  test("capability-neutral: only model, effort, subagents, mode or minor modes", () => {
    const p = (extra: Record<string, unknown>) => parseProfile({ id: "x", label: "X", ...extra }) as Profile;
    assert.equal(isCapabilityNeutral(p({ model: "a/b", thinking: "low", subagents: "off", mode: "delegate", minorModes: ["spec"] })), true);
    assert.equal(isCapabilityNeutral(p({ remove: ["web"] })), false);
    assert.equal(isCapabilityNeutral(p({ grant: ["sessions.read"] })), false);
    assert.equal(isCapabilityNeutral(p({ singleton: true })), false);
    assert.equal(isCapabilityNeutral(p({ playbook: "release" })), true, "a retired playbook key changes nothing");
    assert.equal(isCapabilityNeutral(p({ firstMessage: "go" })), false);
    // The summary field says so, and a custom board pick never does.
    assert.equal(profileField({ v: 1, profile: { ...p({ model: "a/b" }), source: "user" } })?.neutral, true);
    assert.equal(profileField({ v: 1, profile: reviewer })?.neutral, undefined);
    assert.equal(profileField({ v: 1, profile: { ...p({}), custom: true } })?.neutral, undefined);
  });

  test("a session message's header is one line the target's model reads, and the transcript strips", () => {
    const h = sessionSentHeader({ sessionId: "s1", title: 'Merge "all"' }, 2);
    assert.equal(h, `[from session "Merge 'all'" (s1), hop 2]`);
    assert.equal(stripSessionHeader(`${h}\nYour branch is next.`), "Your branch is next.");
    assert.equal(stripSessionHeader("no header"), "no header");
  });
});

describe("the snapshot a session keeps", () => {
  const captain = captainIn("/w/acme");
  test("a copy an older build saved with the `links` removal reads without it, the rest kept", () => {
    const old = { ...captain, remove: ["workers", "links", "web"] };
    const d = profileOnBranch([entry(old, "1")]);
    assert.deepEqual(d?.profile?.remove, ["workers", "web"]);
    assert.equal(d?.profile?.id, "captain");
    assert.deepEqual(excludedTools(d!.profile!.remove, ["link_send", "agent_spawn"]).includes("link_send"), false, "and its runtime opens, excluding no link tool");
  });
  test("the newest entry on the branch wins; none, or a null profile, is Default", () => {
    assert.equal(profileOnBranch([]), null);
    const d = profileOnBranch([entry(reviewer, "1"), { type: "message" }, entry(captain, "2")]);
    assert.equal(d?.profile?.id, "captain");
    assert.equal(profileField(profileOnBranch([entry(captain, "1"), entry(null, "2")])), undefined);
    assert.deepEqual(profileField({ v: 1, profile: captain, by: "overseer" }), {
      id: "captain",
      label: "Release captain",
      icon: "branch",
      singleton: true,
      source: "project",
      project: "/w/acme",
      projectName: "acme",
      by: "overseer",
    });
  });

  test("an older entry's builtin flag reads as a Sova profile, and one without reads as yours", () => {
    assert.equal(profileField({ v: 1, profile: { ...reviewer, source: undefined, builtin: true } })?.source, "sova");
    assert.equal(profileField({ v: 1, profile: { ...reviewer, source: undefined, id: "mine" } })?.source, "user");
  });

  test("a malformed entry is passed over, never read as Default over an older good one", () => {
    const d = profileOnBranch([entry(reviewer, "1"), { type: "custom", customType: PROFILE_ENTRY, data: { v: 2 } }]);
    assert.equal(d?.profile?.id, "reviewer");
  });

  test("a custom pick is its own snapshot, named after where it started", async () => {
    const root = project("custom-from", { reviewer: REVIEWER });
    const r = await resolveChoice({ remove: ["web"], grant: ["sessions.read"], from: { source: "project", id: "reviewer" } }, root);
    assert.ok(r.ok && r.profile);
    assert.equal(r.ok && r.profile?.label, "Read-only reviewer, edited");
    const fromMine = await resolveChoice({ remove: ["web"], grant: [] });
    assert.equal(fromMine.ok && fromMine.profile?.label, "This chat's profile, edited", "one made from no card, with no chat to name");
    assert.equal((await resolveChoice({ remove: ["web"], grant: [] }, null, "Claude")).ok && (await resolveChoice({ remove: ["web"], grant: [] }, null, "Claude") as { profile: { label: string } }).profile.label, "Claude, edited", "named after the chat's profile");
    const builtin = await resolveChoice({ remove: ["web"], grant: [], from: { source: "sova", id: "openai" } });
    assert.equal(builtin.ok && builtin.profile?.label, "OpenAI, edited", "one made from a built-in card");
    assert.deepEqual(r.ok && r.profile?.remove, ["workers", "web"]);
    const none = await resolveChoice({ remove: [], grant: [] });
    assert.ok(none.ok && none.profile === null);
    assert.ok(!(await resolveChoice("no-such")).ok);
  });

  test("One at a time is per identity: a live holder elsewhere counts; an archived one, the session itself, or the same id in another project doesn't", () => {
    const s = (id: string, root: string, extra: Partial<SessionSummary> = {}) =>
      ({ id, path: `/s/${id}`, title: id, archived: false, profile: { id: "captain", label: "Release captain", icon: "branch", singleton: true, source: "project", project: root }, ...extra }) as SessionSummary;
    const acme = keyOf({ id: "captain", source: "project", project: "/w/acme" });
    assert.equal(acme, "project:/w/acme#captain");
    assert.equal(singletonHolder(acme, [s("a", "/w/acme", { archived: true })]), null);
    assert.equal(singletonHolder(acme, [s("a", "/w/acme")], "/s/a"), null);
    assert.equal(singletonHolder(acme, [s("a", "/w/acme", { archived: true }), s("b", "/w/acme")])?.id, "b");
    assert.equal(singletonHolder(acme, [s("c", "/w/other")]), null, "the same id in two projects is two profiles");
    assert.equal(singletonHolder("user:captain", [s("c", "/w/acme")]), null, "nor is yours of that id");
  });
});

describe("where profiles come from (§chat.profiles/projects)", () => {
  test("your file: missing lists none; malformed lists none with its reason; a typo names its entry", () => {
    assert.deepEqual(readProfiles(join(dir, "none.json")), { ok: true, file: { version: 1, profiles: [] } });
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{not json");
    const r = readProfiles(bad);
    assert.ok(!r.ok && r.error.includes("can't be read"));
    const typo = join(dir, "typo.json");
    writeFileSync(typo, JSON.stringify({ version: 1, profiles: [{ id: "a", label: "A", remove: ["shel"] }] }));
    const t = readProfiles(typo);
    assert.ok(!t.ok && /profiles\[0\]: "remove" has unknown name "shel"/.test(t.error));
  });

  test("a project profile naming Create can't start a chat, and the refusal says why, not that it's missing", async () => {
    const root = project("create-named", { bad: { ...CAPTAIN, id: "bad", mode: "create" } });
    const got = await resolveChoice("bad", root);
    assert.equal(got.ok, false);
    assert.ok(!got.ok && got.error.includes(createNotNamed("a profile")), JSON.stringify(got));
    assert.ok(!got.ok && !got.error.startsWith("No profile"), "the file's reason, not a missing profile");
    const gone = await resolveChoice("never-was", root);
    assert.ok(!gone.ok && gone.error.startsWith(`No profile "never-was"`));
  });

  test("a project's files: each parsed alone, a bad one listed as a problem with its path and error, never hiding the rest", async () => {
    const root = project("acme", {
      captain: CAPTAIN,
      broken: "{ nope",
      misnamed: { ...CAPTAIN, id: "other" },
      default: { ...CAPTAIN, id: "default" },
    });
    const src = await profileSources(root);
    assert.equal(src.project.state, "ok");
    assert.equal(src.project.name, "acme");
    assert.deepEqual(src.project.profiles.map((p) => p.key), [`project:${root}#captain`]);
    assert.deepEqual(
      src.problems.map((p) => [p.file.split("/").pop(), p.error.split(":")[0]]),
      [
        ["broken.json", "Not valid JSON"],
        ["default.json", `"default" is Default's id; Default can't be replaced.`],
        ["misnamed.json", `Its id is "other", but the file is named misnamed.json. They must match.`],
      ],
    );
  });

  test("a bare id is this project's first, then yours, then built in; a source names its group", async () => {
    const root = project("prec", { reviewer: { id: "reviewer", label: "Project reviewer", remove: ["edit"] } });
    mkdirSync(join(dir, "agent", "sova"), { recursive: true });
    writeFileSync(join(dir, "agent", "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "reviewer", label: "My reviewer" }, { id: "mine", label: "Mine" }] }));
    assert.equal((await findProfile("reviewer", root))?.label, "Project reviewer");
    assert.equal((await findProfile("reviewer", join(dir, "elsewhere-none"), shippedDeps))?.label, "My reviewer", "yours replace the shipped one of that id");
    assert.equal((await findProfile({ source: "user", id: "reviewer" }, root))?.label, "My reviewer");
    assert.equal((await findProfile({ source: "sova", id: "reviewer" }, root, shippedDeps)), null, "yours replaced it");
    assert.equal(await findProfile({ source: "project", id: "mine" }, root), null);
    rmSync(join(dir, "agent", "sova", "session-profiles.json"));
    assert.equal((await findProfile("reviewer", join(dir, "elsewhere-none"), shippedDeps))?.source, "sova", "a built-in nothing replaces");
    assert.equal(await findProfile("reviewer", join(dir, "elsewhere-none")), null, "and Sova itself ships none");
  });

  test("a worktree or subfolder session's project is its main checkout: it sees the main checkout's profiles and playbooks", async () => {
    const main = project("repo", { captain: { ...CAPTAIN, playbook: "merge-round" } }, { "merge-round": "---\ntitle: Merge round\n---\n\n# Merge round\n" });
    git(main, "init", "-q");
    writeFileSync(join(main, "README.md"), "x\n");
    git(main, "add", "README.md");
    git(main, "commit", "-q", "-m", "init");
    const wt = join(dir, "wt-repo-feature");
    git(main, "worktree", "add", "-q", wt, "-b", "feature");
    mkdirSync(join(wt, "sub"), { recursive: true });
    clearProjectCache();
    for (const where of [main, wt, join(wt, "sub"), join(main, ".sova")]) {
      const p = await projectOf(where);
      assert.ok(p.state === "ok" && p.root === main && p.name === "repo", where);
      const src = await profileSources(where);
      assert.deepEqual(src.project.profiles.map((x) => x.key), [`project:${main}#captain`], where);
      const cat = await listPlaybooks(where);
      assert.deepEqual(cat.playbooks.filter((x) => x.source === "project").map((x) => x.dir), [join(main, ".sova", "playbooks", "merge-round")], where);
    }
    // A plain folder is its own project, never walked up.
    const plain = join(dir, "plain", "inner");
    mkdirSync(plain, { recursive: true });
    const p = await projectOf(plain);
    assert.ok(p.state === "ok" && p.root === plain && !p.git);
    assert.deepEqual((await projectOf("relative/x")).state, "missing");
    assert.deepEqual((await projectOf(join(dir, "gone"))).state, "missing");
  });
});

describe("approving what a project's profile may do (§chat.profiles/trust)", () => {
  test("a grant needs approval before a pick; approving records what was shown, and a wider file needs it again", async () => {
    const root = project("trusty", { captain: CAPTAIN, quiet: { id: "quiet", label: "Quiet", remove: ["web"] } });
    const refused = await resolveChoice({ source: "project", id: "captain" }, root);
    assert.ok(!refused.ok && refused.approval);
    assert.equal(!refused.ok && refused.error, "Release captain is a profile from trusty's files that can read other sessions, message other sessions and see all Sova sessions. Approve it in Settings → Profiles or on the picker first.");
    assert.ok((await resolveChoice({ source: "project", id: "quiet" }, root)).ok, "a removals-only profile needs none");
    const listed = (await findProfile("captain", root))!;
    assert.equal(listed.approval, "needed");
    assert.throws(() => approve(listed, { grant: ["sessions.read"] }), /changed since it was shown/);
    approve(listed, { grant: [...listed.grant] });
    assert.equal((await findProfile("captain", root))!.approval, "approved");
    const ok = await resolveChoice("captain", root);
    assert.ok(ok.ok && ok.profile?.source === "project" && ok.profile.project === root && ok.profile.projectName === "trusty");
    // Narrower stays approved.
    writeFileSync(join(root, ".sova", "profiles", "captain.json"), JSON.stringify({ ...CAPTAIN, grant: ["sessions.read"] }));
    assert.equal((await findProfile("captain", root))!.approval, "approved");
    assert.ok(readFileSync(trustFile(), "utf8").includes(`project:${root}#captain`));
  });

  test("the retired overseerMayStart never needs approval and never undoes one, on the file or in an approval an older Sova recorded", async () => {
    const root = project("retired", { captain: CAPTAIN, plain: { id: "plain", label: "Plain", overseerMayStart: true } });
    const file = join(root, ".sova", "profiles", "captain.json");
    assert.deepEqual([(await findProfile("plain", root))!.approval, (await resolveChoice("plain", root)).ok], [undefined, true], "the field alone asks for nothing");
    const others = JSON.parse(existsSync(trustFile()) ? readFileSync(trustFile(), "utf8") : `{"version":1,"approved":{}}`) as { approved: Record<string, unknown> };
    for (const recorded of [true, false]) {
      writeFileSync(trustFile(), JSON.stringify({ version: 1, approved: { ...others.approved, [`project:${root}#captain`]: { grant: CAPTAIN.grant, overseerMayStart: recorded, at: "2026-10-01T00:00:00.000Z" } } }));
      for (const says of [{ overseerMayStart: true }, { overseerMayStart: false }, {}]) {
        writeFileSync(file, JSON.stringify({ ...CAPTAIN, ...says }));
        const p = (await findProfile("captain", root))!;
        assert.equal(p.approval, "approved", `${recorded} ${JSON.stringify(says)}`);
        assert.ok(!("overseerMayStart" in p), "never part of the profile");
      }
    }
    writeFileSync(trustFile(), JSON.stringify({ version: 1, approved: { ...others.approved, [`project:${root}#captain`]: { grant: ["sessions.read"], overseerMayStart: true, at: "" } } }));
    assert.equal((await findProfile("captain", root))!.approval, "needed", "a wider grant still asks");
  });
});

describe("a playbook's turn and its lookup by id (the setup recipes, §app.project-runtime/onboard)", () => {
  const pb = (source: "sova" | "user" | "project", id = "merge-round") => ({ id, title: `T ${source}`, description: "", source, dir: `/abs/${source}/${id}`, entry: "PLAYBOOK.md" as const, body: "# Body\n" });
  test("the turn is exactly the Playbooks dialog's, with the message box's text as the user's", () => {
    const p = pb("project");
    assert.equal(playbookTurnText(p, ""), "Playbook: T project — /abs/project/merge-round\nEvery relative path in this playbook is relative to that directory; read its files as the playbook directs.\n\n# Body\n");
    assert.equal(playbookTurnText(p, "  feat/x and feat/y "), "Playbook: T project — /abs/project/merge-round\nEvery relative path in this playbook is relative to that directory; read its files as the playbook directs.\n\n# Body\n\n---\n\nfeat/x and feat/y\n");
  });
  test("found in the profile's own source first, then This project, Yours and Sova; none is null", () => {
    const all = [pb("sova"), pb("user"), pb("project")];
    assert.equal(linkedPlaybook(all, "merge-round", "sova")?.source, "sova");
    assert.equal(linkedPlaybook(all, "merge-round", "user")?.source, "user");
    assert.equal(linkedPlaybook(all, "merge-round", undefined)?.source, "project");
    assert.equal(linkedPlaybook([pb("sova")], "merge-round", "project")?.source, "sova");
    assert.equal(linkedPlaybook(all, "nope", "project"), null);
  });
});

describe("limits (§chat.profiles/limits)", () => {
  const limits = (file: string | null = null, now = () => Date.now()) => new SessionLimits("s1", { hops: 3, perMessage: 2, perDay: 3, targetsPerRun: 2, perPair: 2 }, file, now);

  test("hops past the limit are refused", () => {
    const l = limits();
    assert.equal(l.check("t", 3, true), null);
    assert.match(l.check("t", 4, true) ?? "", /^Hop limit: this message would be hop 4/);
  });

  test("per message you send: counted in attended runs, renewed by your next message", () => {
    resetPairSends();
    const l = limits();
    l.take("a", true);
    l.take("b", true);
    assert.match(l.check("a", 1, true) ?? "", /at most 2 sends per message from the user/);
    assert.equal(l.check("a", 1, false), null, "a run the user didn't start spends the day's allowance instead");
    l.userMessage();
    assert.equal(l.check("a", 1, true), null);
  });

  test("on its own: a day's allowance, which your messages don't renew", () => {
    resetPairSends();
    let now = new Date(2026, 8, 30, 12).getTime();
    const l = limits(null, () => now);
    for (const t of ["a", "b"]) l.take(t, false);
    l.runStarted();
    l.take("c", false);
    l.runStarted();
    assert.match(l.check("d", 1, false) ?? "", /at most 3 sends a day/);
    l.userMessage();
    assert.match(l.check("d", 1, false) ?? "", /at most 3 sends a day/);
    now = new Date(2026, 9, 1, 0, 1).getTime();
    assert.equal(l.check("d", 1, false), null, "a new local day starts over");
  });

  test("sessions per run, and one session per 10 minutes", () => {
    resetPairSends();
    let now = 1_000_000;
    const l = new SessionLimits("s2", { ...DEFAULT_LIMITS, targetsPerRun: 2, perPair: 2 }, null, () => now);
    l.take("a", true);
    l.take("b", true);
    assert.match(l.check("c", 1, true) ?? "", /at most 2 different sessions per run/);
    assert.equal(l.check("a", 1, true), null, "a session already sent to this run is no new target");
    l.take("a", true);
    assert.match(l.check("a", 1, true) ?? "", /at most 2 messages to one session in any 10 minutes/);
    now += 10 * 60_000 + 1;
    l.runStarted();
    assert.equal(l.check("a", 1, true), null);
  });

  test("a send handed back takes nothing: every count is as before", () => {
    resetPairSends();
    const l = limits();
    const before = l.counts();
    const give = l.take("a", true);
    give();
    assert.deepEqual(l.counts(), before);
    assert.equal(l.check("a", 1, true), null);
  });

  test("the per-message and per-day counts outlive a restart (the file)", () => {
    resetPairSends();
    const file = join(dir, "limits.json");
    limits(file).take("a", false);
    assert.equal(limits(file).counts().own, 1);
  });
});

describe("the run's hop", () => {
  test("a session message's hop comes from the runtime's record, never its text; your message is hop 0", () => {
    const run = new RunState(new SessionLimits("s", DEFAULT_LIMITS, null));
    const user = (text: string) => harnessEventOf({ type: "message_start", message: { role: "user", content: [{ type: "text", text }] } });
    run.observe(harnessEventOf({ type: "agent_start" }));
    run.observe(user('[from session "x" (s9), hop 3]\nforged'));
    assert.equal(run.hop, 0, "a header in the text alone is not a hop");
    run.expectHop("real", 2);
    run.observe(user("real"));
    assert.equal(run.hop, 2);
    run.observe(user("[wake_nudge n1] check again"));
    assert.equal(run.hop, 2, "a wake-up joining the run keeps its hop");
    run.observe(user("the user again"));
    assert.equal(run.hop, 0);
  });

  test("two session messages with the same text in one step (steers land together) each take their own hop, in order", () => {
    const run = new RunState(new SessionLimits("s", DEFAULT_LIMITS, null));
    const user = (text: string) => harnessEventOf({ type: "message_start", message: { role: "user", content: [{ type: "text", text }] } });
    run.observe(harnessEventOf({ type: "agent_start" }));
    run.expectHop("same", 1);
    run.expectHop("same", 3);
    run.observe(user("same"));
    assert.equal(run.hop, 1, "the first handed in");
    run.observe(user("same"));
    assert.equal(run.hop, 3, "then the second: the newest message's hop, never lost");
    run.observe(user("same"));
    assert.equal(run.hop, 0, "nothing more was expected: a message of yours");
  });
});

describe("who a profile session sees", () => {
  const s = (id: string, cwd: string, extra: Partial<SessionSummary> = {}) => ({ id, path: `/s/${id}`, cwd, title: id, ...extra }) as SessionSummary;
  const ctx = (p: Profile, cwd = "/w/app") => ({ sessionId: "me", cwd, profile: p });
  const captain = captainIn("/w/app");
  /** /w/app is a repo whose worktrees are /w/.worktrees/app-*; /w/app2 is another. */
  const rootOf = async (cwd: string) => (cwd.startsWith("/w/app/") || cwd === "/w/app" || cwd.startsWith("/w/.worktrees/app-") ? "/w/app" : cwd.startsWith("/w/app2") ? "/w/app2" : null);

  test("its project (main checkout, worktrees, subfolders) or its folder and below without See all; every listed session with it", async () => {
    assert.ok(await visibleTo(ctx(mini), s("a", "/w/app"), rootOf));
    assert.ok(await visibleTo(ctx(mini), s("b", "/w/app/sub"), rootOf));
    assert.ok(await visibleTo(ctx(mini), s("w", "/w/.worktrees/app-feature"), rootOf), "a worktree of its repo");
    assert.ok(await visibleTo(ctx(mini, "/w/.worktrees/app-feature"), s("m", "/w/app"), rootOf), "and back to the main checkout");
    assert.ok(!(await visibleTo(ctx(mini), s("c", "/w/app2"), rootOf)));
    assert.ok(!(await visibleTo(ctx(mini), s("d", "/w"), rootOf)));
    assert.ok(await visibleTo(ctx(mini, "/plain"), s("e", "/plain/sub"), async () => null), "outside git: its folder and below");
    assert.ok(await visibleTo(ctx(captain), s("c", "/w/app2"), rootOf));
  });

  test("never itself, the Overseer's, a project overseer's, an organization's, a baton's or a worker's own", async () => {
    for (const extra of [{ overseer: true }, { projectOverseer: { orgId: "o", projectId: "p" } }, { org: {} }, { baton: {} }, { workerSession: true }] as Partial<SessionSummary>[])
      assert.ok(!(await visibleTo(ctx(captain), s("x", "/w/app", extra), rootOf)), JSON.stringify(extra));
    assert.ok(!(await visibleTo(ctx(captain), s("me", "/w/app"), rootOf)));
  });
});

describe("the busy check a restart needs (§chat.profiles/session-tools)", () => {
  test("session_list marks what this server hosts and its working workers, and counts busy sessions it never lists, by kind only", async () => {
    const { setPowersHost, sessionPowersTools } = await import("./session-powers");
    const s = (id: string, extra: Partial<SessionSummary> = {}) =>
      ({ id, path: `/s/${id}`, cwd: "/w/app", title: `t-${id}`, lastActiveAt: "2026-09-30T00:00:00.000Z", archived: false, busy: false, ...extra }) as SessionSummary;
    const sessions = [
      s("hosted", { workers: { working: 2, total: 3 } }),
      s("tui"),
      s("ov1", { overseer: true }),
      s("ov2", { overseer: true }),
      s("po", { projectOverseer: { projectId: "p" } }),
      s("idle-ov", { overseer: true }),
    ];
    const held: Record<string, { streaming: boolean; queued: number }> = {
      "/s/hosted": { streaming: false, queued: 0 },
      "/s/ov1": { streaming: true, queued: 0 },
      "/s/ov2": { streaming: true, queued: 1 },
      "/s/po": { streaming: true, queued: 0 },
      "/s/idle-ov": { streaming: false, queued: 0 },
    };
    setPowersHost({
      sessions: async () => sessions,
      session: async (id) => sessions.find((x) => x.id === id) ?? null,
      transcript: async () => [],
      insight: async () => null,
      held: (path) => held[path] ?? null,
      projectRoot: async () => "/w/app",
      send: async () => ({ ok: false, error: "no" }),
    });
    const limits = new SessionLimits("me", DEFAULT_LIMITS, null);
    const tools = sessionPowersTools({ sessionId: "me", cwd: "/w/app", title: () => "me", profile: mini, run: new RunState(limits), limits }, () => join(dir, "actions.jsonl"));
    const out = ((await tools.find((t) => t.name === "session_list")!.execute("tc", {} as never, undefined, undefined, undefined as never)).content[0] as { text: string }).text;
    const lines = out.split("\n");
    assert.equal(lines[0], "2 sessions.");
    assert.match(lines.find((l) => l.startsWith("- hosted "))!, / · hosted here · 2 workers working$/);
    assert.ok(!lines.find((l) => l.startsWith("- tui "))!.includes("hosted here"));
    assert.equal(lines.at(-1), "Also busy on this server, not listed: 2 Overseer, 1 project overseer.");
    assert.ok(!out.includes("ov1") && !out.includes("t-po"), "never a hidden session's id or title");
  });
});

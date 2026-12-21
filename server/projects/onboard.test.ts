// What `verbs/onboard` starts (§app.project-runtime/onboard): the shipped Project verbs playbook as the
// first prompt with the run's why, its title, the model (asked, else the first of claude-code's current
// Opus, openai-codex gpt-6.3-astra and gpt-6-astra the host lists, at medium; none: refused), and the host's
// refusals in their order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { listPlaybooks } from "../playbooks";
import * as PW from "../project-worktrees";
import { noOnboardModel, onboardModels, ONBOARD_PLAYBOOK_ID, onboardInvalid, onboardModel, onboardStartFrom, type OnboardFacts } from "./onboard";
import { linkedPlaybook } from "../../shared/playbooks";

const PLAYBOOK = { title: "Project verbs", dir: "/x/playbooks/project-verbs", body: "# Project verbs\n", proposes: "definition" as const };
const facts = (over: Partial<OnboardFacts> = {}): OnboardFacts => ({ name: "Motors", root: "/w/motors", remote: null, rootExists: true, playbook: PLAYBOOK, ...over });

test("the model: asked wins (medium unless given); else the catalog's current Opus, then gpt-6.3-astra, then gpt-6-astra, when the host lists it, at medium; never an unlisted ref", () => {
  assert.deepEqual(onboardModel({ model: "zai/glm-5.3" }, null), { model: "zai/glm-5.3", thinking: "medium" });
  assert.deepEqual(onboardModel({ model: "zai/glm-5.3", thinking: "high" }, []), { model: "zai/glm-5.3", thinking: "high" });
  // This host's list: Sova's Claude catalog.
  assert.deepEqual(
    onboardModel({}, ["claude-code-cli/claude-sonnet-5-5", "claude-code-cli/claude-opus-5-6", "claude-code-cli/claude-haiku-4-5", "openai-codex/gpt-6-astra"]),
    { model: "claude-code-cli/claude-opus-5-6", thinking: "medium" },
  );
  assert.deepEqual(onboardModel({}, ["anthropic/claude-sonnet-5", "openai-codex/gpt-6-astra", "openai-codex/gpt-6.3-astra"]), { model: "openai-codex/gpt-6.3-astra", thinking: "medium" });
  // A host that turned 6.3 Astra off still gets GPT-6 Astra.
  assert.deepEqual(onboardModel({}, ["anthropic/claude-sonnet-5", "openai-codex/gpt-6-astra"]), { model: "openai-codex/gpt-6-astra", thinking: "medium" });
  // An old alias is no catalog ref: a host listing only it has no Opus to give.
  assert.deepEqual(onboardModel({}, ["claude-code-cli/opus[1m]", "openai-codex/gpt-6-astra"]), { model: "openai-codex/gpt-6-astra", thinking: "medium" });
  // Nothing usable listed, or the list unreadable: no model, never a guess.
  assert.equal(onboardModel({ model: "  " }, ["zai/glm-5.3", "claude-code-cli/claude-sonnet-5-5"]), null);
  assert.equal(onboardModel({}, null), null);
  assert.deepEqual([...onboardModels()], ["claude-code-cli/claude-opus-5-6", "openai-codex/gpt-6.3-astra", "openai-codex/gpt-6-astra"]);
  assert.equal(noOnboardModel(), "No model for the Project verbs playbook: this host offers none of Claude Code Opus 5.6, openai-codex gpt-6.3-astra or gpt-6-astra. Pick a model to run it with.");
  const none = onboardStartFrom(facts(), { why: "x" }, ["zai/glm-5.3"]);
  assert.equal(none.invalid, noOnboardModel());
  assert.equal(none.prompt, "");
});

test("refusals: a remote folder, then a missing one, then no playbook", () => {
  assert.equal(onboardInvalid(facts()), null);
  assert.equal(onboardInvalid(facts({ remote: "vps", rootExists: false, playbook: null })), "Motors's folder is on vps: the playbook runs only on a local folder.");
  assert.equal(onboardInvalid(facts({ rootExists: false, playbook: null })), "Motors's folder /w/motors is missing on this host.");
  assert.equal(onboardInvalid(facts({ playbook: null })), 'No playbook "project-verbs" is listed for Motors.');
  const refused = onboardStartFrom(facts({ playbook: null }), { why: "first time" }, ["claude-code-cli/claude-opus-5-6"]);
  assert.equal(refused.prompt, "");
  assert.match(refused.invalid ?? "", /No playbook/);
});

test("no Git refuses the Project verbs playbook only, with each reason in its own words, before the playbook check", () => {
  const { NOT_GIT, NO_COMMITS, DETACHED } = PW;
  assert.equal(onboardInvalid(facts({ noGit: NOT_GIT })), "Running copies are set up on a branch: Motors's folder isn't a Git repository.");
  assert.equal(onboardInvalid(facts({ noGit: NO_COMMITS })), "Running copies are set up on a branch: the repository has no commits yet.");
  assert.equal(onboardInvalid(facts({ noGit: DETACHED, playbook: null })), "Running copies are set up on a branch: its checkout is on a detached HEAD.");
  // The folder's host refusals come first; any other verb playbook (the Setup chat, deploy, release) never hears of Git.
  assert.match(onboardInvalid(facts({ noGit: NOT_GIT, remote: "vps" })) ?? "", /is on vps/);
  for (const id of ["project-setup", "project-deploy", "release-maker"]) assert.equal(onboardInvalid(facts({ noGit: NOT_GIT, playbookId: id, playbook: { ...PLAYBOOK, proposes: "deploy" } })), null, id);
});

test("the first prompt is the playbook's turn plus the why; the title names the project", () => {
  const s = onboardStartFrom(facts(), { why: "  bb.edn gained a worker  " }, ["claude-code-cli/claude-opus-5-6"]);
  assert.equal(s.invalid, undefined);
  assert.equal(s.title, "Project verbs: Motors");
  assert.ok(s.prompt.startsWith("Playbook: Project verbs — /x/playbooks/project-verbs\n"));
  assert.ok(s.prompt.endsWith("\n---\n\nbb.edn gained a worker\n"));
  assert.equal(s.model, "claude-code-cli/claude-opus-5-6");
  assert.ok(!onboardStartFrom(facts(), { why: " " }, ["claude-code-cli/claude-opus-5-6"]).prompt.includes("---"));
});

test("project-verbs is Sova's own: never in the Playbooks list, found by Sova's caller in system-playbooks/ with its PLAYBOOK.md body", async () => {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const deps = { userDir: "/nonexistent-user-playbooks" };
  assert.equal(linkedPlaybook((await listPlaybooks(cwd, deps)).playbooks, ONBOARD_PLAYBOOK_ID, "sova"), null, "not listed");
  const p = linkedPlaybook((await listPlaybooks(cwd, { ...deps, includeUnlisted: true })).playbooks, ONBOARD_PLAYBOOK_ID, "sova");
  assert.ok(p, "found");
  assert.equal(p.dir, fileURLToPath(new URL("../../system-playbooks/project-verbs", import.meta.url)));
  assert.equal(p.source, "sova");
  assert.equal(p.title, "Project verbs");
  assert.match(p.body, /At most 6 conform runs/);
  // A standing chat (§app.project-runtime/playbook): each new message is a refinement, only what it names changes.
  assert.match(p.body, /Each new message from the operator is a refinement to do, even when nothing in the project changed/);
  assert.match(p.body, /Change only what the message names/);
  assert.match(p.body, /end "No change" only when the message asks for nothing you can change/);
  assert.equal(p.proposes, "definition", "a verb playbook: its frontmatter says what it proposes");
});

test("a run is keyed by its verb playbook: id, title, what it proposes; a playbook without proposes: is refused (§app.project-runtime/verb-playbooks)", () => {
  const s = onboardStartFrom(facts(), {}, ["claude-code-cli/claude-opus-5-6"]);
  assert.deepEqual([s.playbookId, s.label, s.proposes], ["project-verbs", "Project verbs", "definition"]);
  const deploy = onboardStartFrom(facts({ playbookId: "project-deploy", playbook: { title: "Project deploy", dir: "/x/playbooks/project-deploy", body: "# d\n", proposes: "deploy" } }), {}, ["claude-code-cli/claude-opus-5-6"]);
  assert.deepEqual([deploy.playbookId, deploy.label, deploy.proposes, deploy.title, deploy.invalid], ["project-deploy", "Project deploy", "deploy", "Project deploy: Motors", undefined]);
  const plain = facts({ playbookId: "tidy", playbook: { title: "Tidy", dir: "/x/playbooks/tidy", body: "# t\n" } });
  assert.equal(onboardInvalid(plain), "tidy is not a verb playbook: its PLAYBOOK.md says no proposes:.");
});

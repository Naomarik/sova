// Run: pnpm test server/project-services/slim-tools-verbs.test.ts. A main chat's project_verbs
// (server/project-services/tools.ts slimSessionVerbs): an ordinary chat lists only the verbs it may call; Sova's own
// chats and workers keep the whole tool, byte-identical to its pin (tests/fixtures/project-verbs-whole.json in server/modes).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEPLOY_VERBS, MERGE_VERBS, RELEASE_VERBS, VERBS } from "../../shared/project-contract";
import { RELEASE_THREAD_PROFILE } from "../../shared/fixed-names";
import { ORDINARY_CHAT_VERBS, ORDINARY_CHAT_VERBS_DESCRIPTION_FOLD, REVIEWER_TOOL_VERBS, sessionVerbsSlim, sessionVerbsTool, slimSessionVerbs } from "./tools";

const fixture = JSON.parse(readFileSync(new URL("../modes/tests/fixtures/project-verbs-whole.json", import.meta.url), "utf8")) as { projectVerbs: string };
const decl = (t: { name: string; label?: string; description: string; promptSnippet?: string; parameters: unknown }) =>
  JSON.stringify({ name: t.name, label: t.label, description: t.description, promptSnippet: t.promptSnippet, parameters: t.parameters });
const full = sessionVerbsTool(() => ({}) as never);
type Params = { properties: Record<string, { enum?: string[]; description?: string }> };

test("the whole tool (Sova's own chats, workers) is its pin, byte for byte", () => {
  assert.equal(createHash("sha256").update(decl(full)).digest("hex"), fixture.projectVerbs);
  assert.equal(slimSessionVerbs(full, false), full, "not slim hands the spec back untouched");
});

test("an ordinary chat's lists only what it may call, and names no verb it leaves out", () => {
  {
    const t = slimSessionVerbs(full, true);
    const p = t.parameters as Params;
    assert.deepEqual(p.properties.verb!.enum, [...ORDINARY_CHAT_VERBS]);
    assert.equal(t.execute, full.execute, "the same tool runs: the server's checks still decide");
    // Each verb the tool leaves out is one a session is refused: shipping, sharing, the merge thread's, the user's, the release chat's.
    const all = [...VERBS, ...DEPLOY_VERBS, ...MERGE_VERBS, ...RELEASE_VERBS] as string[];
    const left = all.filter((v) => !ORDINARY_CHAT_VERBS.includes(v));
    for (const v of ["share", "deploy.run", "deploy.plan", "deploy.request", "deploy.rollback", "merge.add", "merge.note", "merge.rule", "merge.review", "merge.reply", "release.step", "release.notes", "release.start"]) assert.ok(left.includes(v), v);
    for (const v of ["test", "up", "apply", "logs", "merge.respond", "merge.try", "merge.status", "release.status", "deploy.check"]) assert.ok(ORDINARY_CHAT_VERBS.includes(v), v);
    // Every verb the description or a param's words name is one the tool lists (collision, not a literal list).
    const text = [t.description, ...Object.values(p.properties).map((s) => s.description ?? "")].join(" ");
    for (const named of text.match(/\b(?:merge|release|deploy)\.[a-z-]+/g) ?? []) assert.ok(ORDINARY_CHAT_VERBS.includes(named), `names ${named}`);
    assert.ok(!/\bshare \{/.test(text), "share is not offered");
    for (const gone of ["ruling", "verdict", "contents", "note", "facts", "plan", "days", "why"]) assert.equal(p.properties[gone], undefined, `${gone} is the merge thread's, release chat's or operator's`);
    assert.ok(decl(t).length < decl(full).length * 0.75, `${decl(t).length} vs ${decl(full).length} chars`);
  }
  assert.ok(ORDINARY_CHAT_VERBS_DESCRIPTION_FOLD.includes("Run tests with test {select: [...]} rather than by hand"));
  // fold: the merge, release and deploy params carry no words (a merge queue request's note says how to answer it).
  const fold = slimSessionVerbs(full, true).parameters as Params;
  for (const key of ["answer", "request", "choices", "text", "drafts", "entry", "release", "target"]) assert.equal(fold.properties[key]!.description, undefined, key);
});

test("a chat in a process of its own: the server's declaration of the whole tool, narrowed as the chat registers it", async () => {
  // chat-handle servedToolsFor declares sessionVerbsTool whole; chat-manager projectVerbsLoad maps the served spec
  // (serverToolSpec spreads the declaration's description and parameters) through slimSessionVerbs.
  const { declOfTool } = await import("../chat-handle");
  const { serverToolSpec } = await import("../chat-manager");
  const served = serverToolSpec("/c.jsonl", declOfTool(full));
  assert.equal(served.description, full.description, "the declaration is the whole tool");
  const slim = slimSessionVerbs(served, true);
  assert.equal(slim.description, ORDINARY_CHAT_VERBS_DESCRIPTION_FOLD);
  assert.deepEqual((slim.parameters as Params).properties.verb!.enum, [...ORDINARY_CHAT_VERBS]);
  assert.equal(slim.execute, served.execute, "still runs on the server");
  assert.equal(decl(slimSessionVerbs(served, true)), decl(slimSessionVerbs(full, true)), "the same narrowed tool either way");
});

test("Sova's own chats keep the whole tool; every other main chat lists only its verbs", () => {
  for (const id of ["merge-thread", "merge-reviewer", "merge-reviewer-shell", "merge-reviewer-fix", RELEASE_THREAD_PROFILE]) assert.equal(sessionVerbsSlim({ id, source: "sova" }), false, id);
  assert.equal(sessionVerbsSlim({ id: "merge-thread", source: "user" }), true, "a user's profile of the same id is an ordinary chat");
  assert.equal(sessionVerbsSlim(null), true);
  assert.equal(sessionVerbsSlim({ id: "mine" }), true);
  // A reviewer's verbs are all in the whole tool it keeps.
  for (const v of REVIEWER_TOOL_VERBS) assert.ok((full.parameters as Params).properties.verb!.enum!.includes(v), v);
  console.log(`project_verbs tokens (chars/2.82): whole ${Math.round(decl(full).length / 2.82)}, ordinary chat ${Math.round(decl(slimSessionVerbs(full, true)).length / 2.82)}`);
});

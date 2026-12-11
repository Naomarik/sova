// What the chat keys and the palette's chat actions share (commands/chat-acts): the chat's project, and each chat
// view's last reply on screen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasReplyOf, lastReplyOf, projectIdOf, registerReplies } from "./chat-acts";

test("the last reply: the newest view of the chat answers; none on screen is null, none yet is \"\"", () => {
  assert.equal(lastReplyOf("/s/1.jsonl"), null);
  assert.equal(lastReplyOf(null), null);
  const off1 = registerReplies("/s/1.jsonl", () => "");
  assert.equal(lastReplyOf("/s/1.jsonl"), "");
  const off2 = registerReplies("/s/1.jsonl", () => "the answer");
  assert.equal(lastReplyOf("/s/1.jsonl"), "the answer");
  assert.equal(lastReplyOf("/s/2.jsonl"), null, "another chat's view answers nothing here");
  off2();
  off2(); // idempotent
  assert.equal(lastReplyOf("/s/1.jsonl"), "");
  off1();
  assert.equal(lastReplyOf("/s/1.jsonl"), null);
});

test("the chat's project: a project's session, an organization's when a project claims it, a project overseer's; else none", () => {
  assert.equal(projectIdOf({ project: { projectId: "prj_a", projectName: "a", kind: "folder" } }), "prj_a");
  assert.equal(projectIdOf({ org: { orgId: "o", orgName: "O", projectId: "prj_b", kind: "coding" } }), "prj_b");
  assert.equal(projectIdOf({ org: { orgId: "o", orgName: "O", kind: "other" } }), null);
  assert.equal(projectIdOf({ projectOverseer: { projectId: "prj_c" } }), "prj_c");
  assert.equal(projectIdOf({}), null);
  assert.equal(projectIdOf(undefined), null);
});

test("whether there's a reply: the newest view's own check, or its text not being \"\" when it gives none; null with no view", () => {
  assert.equal(hasReplyOf("/s/3.jsonl"), null);
  assert.equal(hasReplyOf(null), null);
  let texts = 0;
  const off1 = registerReplies("/s/3.jsonl", () => (texts++, "an answer"), () => false);
  assert.equal(hasReplyOf("/s/3.jsonl"), false, "the view's own check answers");
  assert.equal(texts, 0, "without building the reply's text");
  const off2 = registerReplies("/s/3.jsonl", () => "");
  assert.equal(hasReplyOf("/s/3.jsonl"), false);
  off2();
  const off3 = registerReplies("/s/3.jsonl", () => "yes");
  assert.equal(hasReplyOf("/s/3.jsonl"), true);
  off3();
  off1();
  assert.equal(hasReplyOf("/s/3.jsonl"), null);
});

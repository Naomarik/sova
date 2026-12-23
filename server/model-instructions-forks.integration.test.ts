// Run: pnpm test:int server/model-instructions-forks.integration.test.ts. Who gets the instructions per model once a chat
// is forked, for every kind of chat (model-instructions-starts.test.helper.ts), and for those of Sova's own from before
// their file said so. A fork is what the chat it came from is. Each chat is started by the first row that needs it.
import assert from "node:assert/strict";
import { readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { api, count, json, MAIN, ok, OWN, promptOf, s, serveTable, stopChats, SUB, USERS } from "./model-instructions-starts.test.helper";

serveTable();
const paths = new Map<string, string>();
/** The session file's entries. */
const entriesOf = (path: string) => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; parentId?: string | null; type: string; customType?: string; message?: { role: string; stopReason?: string } });
/** The chat of this kind, started now if no row has yet, with a reply in it. */
async function chatOf(kind: string): Promise<string> {
  const had = paths.get(kind);
  if (had) return had;
  const { path } = await (OWN[kind]?.start ?? USERS[kind]!)();
  await promptOf(path, kind);
  const replied = () => {
    const last = entriesOf(path).filter((e) => e.message).at(-1)?.message;
    return last?.role === "assistant" && last.stopReason === "stop";
  };
  for (const end = Date.now() + 20_000; !replied(); await new Promise((r) => setTimeout(r, 25))) assert.ok(Date.now() < end, `${kind}: its reply was written`);
  paths.set(kind, path);
  return path;
}

/** The route's answer to a fork of the chat through its last reply; `extra`: what else the caller sends. */
const askFork = (path: string, extra: object = {}): Promise<Response> => {
  const reply = entriesOf(path).reverse().find((e) => e.message?.role === "assistant" && e.message.stopReason === "stop")!;
  return api("/api/sessions/fork", json("POST", { path, entryId: reply.id, ...extra }));
};
/** A copy's session file, once the chat's reply has ended. */
async function fork(path: string, extra?: object): Promise<string> {
  for (let i = 0; ; i++) {
    const res = await askFork(path, extra);
    if (res.status === 409 && i < 400) await new Promise((r) => setTimeout(r, 25));
    else return (await ok<{ path: string }>(Promise.resolve(res), "a fork")).path;
  }
}
/** A fork of the chat, and a fork of that one made before it was ever opened. */
async function forksOf(path: string): Promise<string[]> {
  const first = await fork(path);
  return [first, await fork(first)];
}
/** How often each of these chats' next request has the Main chat text and the Subagents text. */
const textsOf = (all: string[], what: string) => Promise.all(all.map(async (p, i) => { const system = await promptOf(p, `${what} (${i + 1})`); return [count(system, MAIN), count(system, SUB)]; }));
/** Sova's own that the route forks for nobody, each with its words. */
const NEVER_FORKED: Record<string, RegExp> = {
  "the Overseer": /^Overseer conversations cannot be forked/,
  "a project overseer": /^Project overseer conversations cannot be forked/,
  "the Project Assistant": /cannot be forked/,
  "a hand-off session": /^Baton conversations cannot be forked/,
};
const forks = new Map<string, string[]>();
/** Every kind, the reviewers' last: made once Sova's one sweep of their chats (promptOf) has most likely passed. */
const KINDS = [...Object.keys(OWN), ...Object.keys(USERS)].sort((a, b) => Number(a.startsWith("a merge reviewer")) - Number(b.startsWith("a merge reviewer")));

/** Each of `forks`' chats by its kind. */
const each = (forks: Map<string, string[]>) => [...forks].flatMap(([kind, all]) => all.map((path) => [`a fork of ${kind}`, path] as const));
/** Each of `forks`' chats opened again from its file: what its texts are, by kind, a few kinds at a time. */
async function reopened(forks: Map<string, string[]>, want: (kind: string) => [number, number], what: string): Promise<void> {
  await stopChats(each(forks));
  const left = [...forks];
  const one = async () => {
    for (let next = left.shift(); next; next = left.shift()) assert.deepEqual(await textsOf(next[1], `${what} ${next[0]}`), [want(next[0]), want(next[0])], next[0]);
  };
  await Promise.all([one(), one(), one()]);
}

describe("a fork is what the chat it came from is, and so is a fork of that fork", () => {
  for (const kind of KINDS)
    test(kind, async () => {
      if (NEVER_FORKED[kind]) {
        const res = await askFork(await chatOf(kind));
        assert.equal(res.status, 400);
        assert.match(((await res.json()) as { error: string }).error, NEVER_FORKED[kind]);
        return;
      }
      forks.set(kind, await forksOf(await chatOf(kind)));
      const want = [kind in USERS ? 1 : 0, 0];
      assert.deepEqual(await textsOf(forks.get(kind)!, `a fork of ${kind}`), [want, want]);
    });

  test("each of them opened again from its file", async () => {
    assert.equal(forks.size, KINDS.length - Object.keys(NEVER_FORKED).length, "the control: every kind that can be forked was");
    await reopened(forks, (kind) => [kind in USERS ? 1 : 0, 0], "a fork of");
  });

  test("a caller can't have an ordinary chat's fork marked as one of Sova's own", async () => {
    const made = await fork(await chatOf("a new chat"), { job: "setup", sovaJob: true, seed: [["sova-chat-job", { v: 1, job: "setup" }]] });
    assert.ok(!entriesOf(made).some((e) => e.customType === "sova-chat-job"));
    assert.deepEqual(await textsOf([made], "that fork"), [[1, 0]]);
  });
});

/** The chat's file as a Sova from before the mark wrote it: the same entries without it. */
function withoutMark(path: string): void {
  const entries = entriesOf(path);
  const mark = entries.find((e) => e.customType === "sova-chat-job");
  assert.ok(mark, `${path} has the mark`);
  const kept = entries.filter((e) => e !== mark).map((e) => (e.parentId === mark.id ? { ...e, parentId: mark.parentId ?? null } : e));
  writeFileSync(path, `${kept.map((e) => JSON.stringify(e)).join("\n")}\n`);
  const old = Date.now() / 1000 - 600; // a file changed just now, by nobody Sova knows, isn't forked
  utimesSync(path, old, old);
}

/** Forked while the chat is closed, so from the file with no mark. */
const olderForks = new Map<string, string[]>();
describe("a chat from before the mark, told by the records, its build or its folder", () => {
  before(async () => {
    const older = Object.keys(OWN).filter((kind) => OWN[kind]!.older);
    for (const kind of older) await chatOf(kind);
    await stopChats(each(forks)); // none is left, these chats' included: each opens in a new process
    for (const kind of older) {
      withoutMark(paths.get(kind)!);
      olderForks.set(kind, await forksOf(paths.get(kind)!));
    }
  });
  for (const [kind, o] of Object.entries(OWN))
    if (o.older)
      test(kind, async () => {
        assert.equal(count(await promptOf(paths.get(kind)!, kind), MAIN), 0);
        assert.ok(!entriesOf(paths.get(kind)!).some((e) => e.customType === "sova-chat-job"), "the control: its file has no mark");
      });
  for (const [kind, o] of Object.entries(OWN))
    if (o.older) test(`${kind}: its fork, and that one's`, async () => assert.deepEqual(await textsOf(olderForks.get(kind)!, `a fork of an older ${kind}`), [[0, 0], [0, 0]]));

  test("each of those forks opened again from its file", async () => {
    await reopened(olderForks, () => [0, 0], "a fork of an older");
  });
});

test("a chat of Sova's own from before the mark, once its records are gone too, counts as an ordinary one, and so does its fork", async () => {
  const path = await chatOf("the Setup chat");
  await stopChats(each(olderForks));
  rmSync(join(s.agentDir, "sova", "setup-chats.json"));
  await s.restart();
  assert.deepEqual(await textsOf([path], "the Setup chat with no record"), [[1, 0]]);
  assert.deepEqual(await textsOf([await fork(path)], "its fork"), [[1, 0]]);
});

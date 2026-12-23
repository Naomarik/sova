// Run: pnpm test:int server/model-instructions-starts.integration.test.ts. Who gets the instructions per model, chat by
// chat: every kind of chat Sova starts for a job of its own, and every kind the user starts, made through the route or
// the function that makes it on a whole hermetic server (model-instructions-starts.test.helper.ts), each in a process of
// its own. What is read is the prompt the model's endpoint was sent, first in the chat's own process and again after
// every chat process was stopped, so the chat opened from its file alone. Their forks, and chats from before their file
// said whose they are, are in model-instructions-forks.integration.test.ts; the starts whose functions need the server's
// own process (a schedule's, an automation's, the Transport agent's, a Lookbook's) in model-instructions-starts.test.ts.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { claudePrompt, count, MAIN, OWN, promptOf, requests, serveTable, stopChats, SUB, type, USERS } from "./model-instructions-starts.test.helper";
import { STAND_IN_MODEL } from "./testing/hermetic-server";

serveTable();
const paths = new Map<string, string>();

describe("a chat Sova starts for a job of its own has no Main chat text", () => {
  for (const [kind, { start }] of Object.entries(OWN))
    test(kind, async () => {
      const { path } = await start();
      assert.ok(path, `${kind}: started`);
      paths.set(kind, path);
      const system = await promptOf(path, kind);
      assert.ok(system.length > 200, "the control: a prompt was read");
      assert.equal(count(system, MAIN) + count(system, SUB), 0);
    });
});

describe("a chat the user starts has it once", () => {
  for (const [kind, start] of Object.entries(USERS))
    test(kind, async () => {
      const { path } = await start();
      paths.set(kind, path);
      const system = await promptOf(path, kind);
      assert.deepEqual([count(system, MAIN), count(system, SUB)], [1, 0]);
    });
});

/** Every chat process stopped, the server left up: each chat's next message opens it from its file. Each of `kinds` is
    shown to have had one that stopped (stop-chats answers as well when it finds none); a reviewer's may be closed
    already, since Sova archives it (promptOf). */
async function stopEach(kinds: readonly string[]): Promise<void> {
  const stdout = await stopChats();
  for (const kind of kinds) assert.ok(stdout.includes(`(${paths.get(kind)})`) || kind.startsWith("a merge reviewer"), `${kind}: its process was stopped`);
}

describe("opened again from its file, in a new process", () => {
  before(async () => {
    await stopEach([...paths.keys()]);
  });
  for (const kind of [...Object.keys(OWN), ...Object.keys(USERS)])
    test(kind, async () => {
      const path = paths.get(kind)!;
      const system = await promptOf(path, kind);
      assert.deepEqual([count(system, MAIN), count(system, SUB)], [kind in USERS ? 1 : 0, 0]);
    });
});

test("a worker has the Subagents text, whoever started it: an ordinary chat, the Setup chat or the connection agent", async () => {
  for (const kind of ["a new chat", "the Setup chat", "the connection agent"]) {
    const task = `work-for-${kind.replaceAll(" ", "-")}`;
    const hit = await type(paths.get(kind)!, `[[call:agent_ops ${JSON.stringify({ op: "spawn", agents: [{ prompt: task }] })}]]`, `${kind}'s worker`, () => requests.find((r) => r.said.trimStart().startsWith(task)));
    assert.deepEqual([count(hit.system, SUB), count(hit.system, MAIN)], [1, 0], kind);
  }
});

test("a team a chat starts: its member, its coordinator and its monitor each have the Subagents text of the model they run on, last", async () => {
  const from = requests.length;
  // The helper profile's own choices for the two Sova adds: Claude Code, on Opus and Haiku.
  const role = (r: string) => `Your role: ${r}`;
  const create = { op: "create", name: "Crew", objective: "Ship", members: [{ role: "dev", prompt: "build", backend: "pi", model: STAND_IN_MODEL, effort: "off" }] };
  const [dev, coordinator, monitor] = await type(paths.get("a new chat")!, `[[call:team_ops ${JSON.stringify(create)}]]`, "a team", () => {
    const got = [requests.slice(from).find((r) => r.said.includes(role("dev")))?.system, claudePrompt(role("coordinator")), claudePrompt(role("monitor"))];
    return got.every((x) => x !== undefined) ? (got as string[]) : undefined;
  });
  for (const [who, system, text] of [["dev", dev!, SUB], ["coordinator", coordinator!, "TEXT-FOR-OPUS-WORKERS"], ["monitor", monitor!, "TEXT-FOR-HAIKU-WORKERS"]] as const) {
    assert.deepEqual([count(system, text), count(system, "TEXT-FOR-")], [1, 1], who);
    assert.match(system, /<\/model_instructions>\s*$/, `${who}: last`);
  }
});

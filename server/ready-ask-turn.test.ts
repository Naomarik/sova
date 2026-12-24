// Run: pnpm test server/ready-ask-turn.test.ts
// The hidden note of a failed answer beside a real turn's start (§app.extensions/ready-ask, "told once"): real pi on a
// scripted model, the real store, card note and way into a run. Only what git says of the branch is a stand-in.
import { scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { ScriptedModel, scriptedModelsJson } from "./harness/pi/testing/scripted-model";
import { piSession } from "./harness/pi/testing/handle";
import { until } from "./test-wait";

const sessionsDir = join(scratchAgentDir, "sessions", "--ready-turn--");
const cwd = join(scratchAgentDir, "cwd");
for (const d of [sessionsDir, cwd, join(scratchAgentDir, "sessions", "live")]) mkdirSync(d, { recursive: true });
writeFileSync(join(scratchAgentDir, "models.json"), JSON.stringify(scriptedModelsJson()));
writeFileSync(join(scratchAgentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));

await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats } = await import("./chat-manager");
const { canonicalPath } = await import("./paths");
const { markOwned } = await import("./write-guard");
const { addWebSession } = await import("./web-sessions");
const { setReadyNoteSource } = await import("./merge-queue/card-note");
const { readyAsks } = await import("./ready-ask-live");
const { ReadyAsks } = await import("./ready-ask");
const { fileLandingStore } = await import("./ready-to-land");

const store = fileLandingStore();
const COMMIT = "1".repeat(40);
const TREE = "/wt/a";
const SUMMARY = "2 promises are broken";
const of = { ext: "guard", path: TREE, commit: COMMIT };
/** What a turn's start asks, over the store the live one writes. */
const asked = new ReadyAsks({
  askers: () => [{ id: "guard", title: "Guard", api: "http://guard", state: "on" }],
  store,
  marks: () => [],
  branch: async (t) => ({ ...t, project: "/p", branch: "feat/a", commit: COMMIT, base: "b".repeat(40) }),
  changed: () => {},
  fetch: async () => { throw new Error("nobody is asked here"); },
  now: Date.now,
});

afterEach(() => setReadyNoteSource(null));
after(() => disposeAllChats());

let n = 0;
async function openChat() {
  const id = `0199eeee-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-12-01T00-00-${String(n).padStart(2, "0")}-000Z_${id}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-01T00:00:00.000Z", cwd })}\n`);
  markOwned(path);
  addWebSession(id);
  const chat = await acquireChat(path, true);
  const model = new ScriptedModel().attach(piSession(chat));
  store.setMark(id, TREE, { branch: "feat/a", commit: COMMIT, at: 1 });
  store.say(id, TREE, "guard", { commit: COMMIT, at: 1, state: "fail", summary: SUMMARY });
  return { id, chat, model };
}
type Chat = Awaited<ReturnType<typeof openChat>>["chat"];
const quiet = (chat: Chat) => until(() => !chat.turnStarting && !chat.harness.isRunning() && chat.queue.size === 0 && !chat.harness.queue.hasQueued(), "the turn's end");

/** The two ways a turn starts. The second never goes through the chat's own send, so nothing says it is starting. */
const starts: Record<string, (chat: Chat, text: string) => void> = {
  "the user's message": (chat, text) => void chat.acceptPrompt(text, undefined, "client"),
  "an extension's message": (chat, text) => void piSession(chat).sendCustomMessage({ customType: "worker-report", content: text, display: true }, { triggerTurn: true }),
};

for (const [by, start] of Object.entries(starts))
  for (const when of ["before the turn's note is made", "once it is made, before the run", "while the reply is written"] as const)
    test(`a turn started by ${by}, the failure told ${when}: the agent reads it once`, async () => {
      const { id, chat, model } = await openChat();
      const tell = () => readyAsks().tell(id, of, `Guard: ${SUMMARY}`);
      let turns = 0;
      setReadyNoteSource(async (session, since, holds) => {
        const first = ++turns === 1;
        if (first) assert.equal(chat.harness.isRunning(), true, "pi counts the chat as running already");
        if (first && when === "before the turn's note is made") await tell();
        const lines = await asked.notes(session, since ? Date.parse(since) : 0, holds);
        if (first && when === "once it is made, before the run") await tell();
        return lines.join("\n") || null;
      });
      if (when === "while the reply is written") model.reply(async () => void (await tell()));
      start(chat, "go on");
      await until(() => model.calls.length >= 1, "the first reply");
      await quiet(chat);
      const read = () => JSON.stringify((model.calls.at(-1)!.context as { messages: unknown[] }).messages).split(SUMMARY).length - 1;
      const inFirst = read();
      if (when === "before the turn's note is made") assert.equal(inFirst, 1, "in that very turn");
      if (when === "while the reply is written") assert.equal(inFirst, 1, "at the run's next step");
      for (const more of ["again", "and again"]) {
        const calls = model.calls.length;
        start(chat, more);
        await until(() => model.calls.length > calls, "the next reply");
        await quiet(chat);
        assert.equal(read(), 1, `once, after "${more}"`);
      }
      assert.deepEqual(store.notesFor(id, Infinity), []);
      assert.equal(store.failedKnown(id, of), true, "told");
    });

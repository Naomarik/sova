// Run: pnpm test:int server/design/describe-thinking.integration.test.ts. A session describing a picture on a Claude
// model, through the real chat host: the router starts it, a chat-runtime host opens it over a link (in this process,
// the driver faked), and the fake `claude` thinks with its text hidden for longer than the describer's quiet time.
// Thinking is a sign of life there too; a Claude Code that says nothing is still given up on.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { Duplex } from "node:stream";
import { after, test } from "node:test";
import { CHAT_WIRE_MIN_PROTO, CHAT_WIRE_PROTO } from "../../shared/chat-runtime-wire";
import { linkPiConfigExtensions } from "../testing/agent-dir";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-describe-thinking-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
const loginDir = join(root, "claude");
const bin = join(root, "bin");
for (const dir of [loginDir, bin, join(agentDir, "sessions", "live")]) mkdirSync(dir, { recursive: true });
writeFileSync(join(loginDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
process.env.CLAUDE_CONFIG_DIR = loginDir;
writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec '${process.execPath}' '${resolve(import.meta.dirname, "..", "..", "scripts", "fake-claude.mjs")}' "$@"\n`);
chmodSync(join(bin, "claude"), 0o755);
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
linkPiConfigExtensions(agentDir);
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false } }));

const { ChatHostRouter } = await import("../chat-host");
const { ChatRuntimeHost } = await import("../chat-runtime/host");
const { Link } = await import("../chat-runtime/link");
const { FakeDriver } = await import("../chat-runtime/fake-driver");
const { disposeAllChats } = await import("../chat-manager");
const { askVision, checkPicture, setDescriberModelsForTest, setDescriberQuietMsForTest } = await import("./describe");
const store = await import("./store");

/** Two ends of an in-memory stream, each write landing on a later turn, as over a socket. */
function pair(): [Duplex, Duplex] {
  const ends: Duplex[] = [];
  for (let i = 0; i < 2; i++)
    ends.push(
      new Duplex({
        allowHalfOpen: false,
        read() {},
        write: (chunk, _enc, cb) => (setImmediate(() => ends[1 - i]!.push(chunk)), cb()),
        final: (cb) => (setImmediate(() => ends[1 - i]!.push(null)), cb()),
      }),
    );
  return [ends[0]!, ends[1]!];
}

const quiet = () => {};
const driver = new FakeDriver();
const hosts = new Map<string, InstanceType<typeof ChatRuntimeHost>>();
const connect = (async (sock: string, o: { epoch: number; build: string; since: number | null; settings: never }) => {
  const spec = driver.started.find((s) => s.env.SOVA_CHAT_SOCK === sock);
  if (!spec || !driver.table.has(spec.unit)) throw new Error(`nothing listens on ${sock}`);
  let host = hosts.get(sock);
  if (!host) hosts.set(sock, (host = new ChatRuntimeHost({ path: spec.env.SOVA_CHAT_PATH!, sessionId: spec.env.SOVA_CHAT_ID!, unit: spec.unit, build: o.build, startedAt: 1, exit: quiet, log: quiet, tickMs: 60_000 })));
  const [a, b] = pair();
  const chatEnd = new Link(a as never, { log: quiet });
  const h = host;
  setImmediate(() => h.onControl(chatEnd, { t: "control", proto: CHAT_WIRE_PROTO, epoch: o.epoch, serverPid: 1, serverStartedAt: 1, build: o.build, since: o.since, settings: o.settings }));
  return { link: new Link(b as never, { log: quiet }), hello: { t: "hello" as const, proto: CHAT_WIRE_PROTO, minProto: CHAT_WIRE_MIN_PROTO, epoch: 0, ...h.hello() } };
}) as never;
const router = new ChatHostRouter(1, "b1", {
  driver,
  connect,
  supervisor: { registryDir: () => join(root, "registry"), deathsFile: () => join(root, "deaths.jsonl"), socketPath: (id: string, suffix?: string) => join(root, `${id}${suffix ?? ""}.sock`), isChatProcess: () => false },
  bun: () => process.execPath,
  resumeCrashed: quiet,
});

after(async () => {
  router.detach();
  await Promise.all([...hosts.values()].map((h) => h.close("operator", { dispose: true }).catch(() => {})));
  await disposeAllChats();
  setDescriberModelsForTest(null);
  rmSync(root, { recursive: true, force: true });
});

/** Why a question about a picture, asked of a model that does `tag`, got no answer. */
async function ask(sessionId: string, tag: string): Promise<string> {
  mkdirSync(store.designDirOf(sessionId), { recursive: true });
  store.changeDesigns(sessionId, (s) => void (s.cwd = root));
  const image = { data: checkPicture({ left: "red", right: "blue" }), mimeType: "image/png" };
  return askVision({ sessionId, path: join(root, `${sessionId}.jsonl`) }, { images: [image], prompt: `What is it? ${tag}` }).then(
    (a) => `answered: ${a.text}`,
    (err: Error) => err.message,
  );
}

test("a describing model that thinks past the quiet time is heard to its answer; one that says nothing is given up on", async () => {
  setDescriberModelsForTest(async () => ["claude-code-cli/claude-haiku-5-5"]);
  // Well above two sign intervals (5 s each), so only a missing sign runs it out, on a loaded machine too.
  setDescriberQuietMsForTest(20_000);
  try {
    const [thinks, silent] = await Promise.all([ask("thinks", "[fake-think 26000]"), ask("silent", "[fake-think-silent 26000]")]);
    // The fake answers when its think ends, and can't see: an answer that came is refused for that, never for silence.
    assert.equal(thinks, "This model didn't show it could see the pictures.");
    assert.equal(silent, "The describing model stopped responding.");
  } finally {
    setDescriberQuietMsForTest(3 * 60_000);
  }
});

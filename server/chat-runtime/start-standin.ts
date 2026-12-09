// A stand-in chat process for start-budget.integration.test.ts: it does NOT listen for the first
// `SOVA_STANDIN_ANSWER_MS` milliseconds of its life (30000 in the test), then serves the link with a
// `hello` saying ready. A real chat process is slow in its boot, not in the kernel's socket; this
// makes the delay exact and observable. Never run against a real state root: the socket is the test's.
import { serveLink } from "./link";

const sock = process.env.SOVA_CHAT_SOCK;
const answerAfter = Number(process.env.SOVA_STANDIN_ANSWER_MS ?? "30000");
if (!sock) throw new Error("start-standin: SOVA_CHAT_SOCK is not set");
if (!Number.isFinite(answerAfter) || answerAfter < 0) throw new Error(`start-standin: SOVA_STANDIN_ANSWER_MS is not a delay (${process.env.SOVA_STANDIN_ANSWER_MS})`);

await new Promise((r) => setTimeout(r, answerAfter));
const server = await serveLink(sock, {
  hello: () => ({ build: "b1", pid: process.pid, startedAt: 1, unit: "u-start-standin", sessionId: `start-standin-${process.pid}`, path: "/start-standin.jsonl", state: "ready", seq: 0 }),
  onControl: () => {},
  log: () => {},
});
process.on("SIGTERM", () => void server.close().finally(() => process.exit(0)));
setInterval(() => {}, 1 << 30);

// A stand-in chat process for start-budget.integration.test.ts: it does NOT listen for the first 30 s
// of its life, then serves the link with a `hello` saying ready. A real chat process is slow in its
// boot, not in the kernel's socket; this makes the delay exact and observable. Never run against a
// real state root: the socket is the test's.
import { serveLink } from "./link";

const sock = process.env.SOVA_CHAT_SOCK;
if (!sock) throw new Error("start-standin: SOVA_CHAT_SOCK is not set");

/** Its answer's delay: the 30 s of a start under the new budget, where the old 10 s socket wait failed it. */
const ANSWER_AFTER_MS = 30_000;
await new Promise((r) => setTimeout(r, ANSWER_AFTER_MS));
const server = await serveLink(sock, {
  hello: () => ({ build: "b1", pid: process.pid, startedAt: 1, unit: "u-start-standin", sessionId: `start-standin-${process.pid}`, path: "/start-standin.jsonl", state: "ready", seq: 0 }),
  onControl: () => {},
  log: () => {},
});
process.on("SIGTERM", () => void server.close().finally(() => process.exit(0)));
setInterval(() => {}, 1 << 30);

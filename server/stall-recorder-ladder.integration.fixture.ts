// A stand-in for the recorder's thread, for stall-recorder.integration.test.ts: it plays the memory ladder to the main
// thread (the second rung, then a re-arm) and writes down each answer, so the test sees the sampler stop, stay
// stopped, and come back. Each step waits on the main thread's answer, never on the clock.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";

const dir = process.env.FIXTURE_DIR!;
const HIGH = 2 ** 50; // past any second rung
const answers: Record<string, unknown>[] = [];
parentPort?.on("message", (msg: { k: string; detail?: Record<string, unknown> }) => {
  if (msg.k === "memory-detail" && msg.detail) answers.push(msg.detail);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** One rung, and the main thread's answer to it. */
async function rung(): Promise<Record<string, unknown>> {
  const n = answers.length;
  parentPort?.postMessage({ k: "memory", rungBytes: HIGH });
  while (answers.length === n) await sleep(10);
  return answers[n]!;
}
/** Rungs until one stops a running sampler: its start is asynchronous, and a rung that came before it ran holds it
    down until a re-arm, so each miss re-arms. */
async function untilStopped(): Promise<{ tries: number }> {
  for (let tries = 1; tries <= 300; tries++) {
    if ((await rung()).samplerStopped) return { tries };
    parentPort?.postMessage({ k: "rearmed" });
    await sleep(50);
  }
  return { tries: -1 };
}

const first = await untilStopped();
// Not re-armed: the sampler stays off whatever rung comes.
const held = (await rung()).samplerStopped ?? null;
parentPort?.postMessage({ k: "rearmed" });
const back = await untilStopped();
writeFileSync(join(dir, "ladder.json"), JSON.stringify({ first, held, back }));

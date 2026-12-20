/**
 * Jev's address answered in this process (the decision chain's outer port), for a proof file that drives the
 * server's own decision chain (server/decide-runtime.ts decisions()): imported before anything builds that chain,
 * which takes `fetch` as it is then. Each check sent to Jev is recorded (its question ids and the key it came with)
 * and answered with no answers; a key check (its model list) passes any key but one holding "rejected". Nothing leaves
 * the process; every other request goes to the real `fetch`. Test code only.
 */
import { JEV_API } from "../decide-jev";

/** The question ids of each check sent to Jev, in order. */
export const jevAsked: string[][] = [];
/** The key each of those checks was sent with. */
export const jevKeys: string[] = [];

const real = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const key = String(new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, "");
  if (url === `${JEV_API}/v1/models`) return key.includes("rejected") ? Response.json({ error: "invalid key" }, { status: 401 }) : Response.json({ data: [] });
  if (url === `${JEV_API}/v1/systemone`) {
    jevKeys.push(key);
    const body = JSON.parse(String(init?.body ?? "{}")) as { questions?: Record<string, unknown> };
    jevAsked.push(Object.keys(body.questions ?? {}));
    return Response.json({ answers: {} });
  }
  return real(input, init);
}) as typeof fetch;

/** How many checks Jev is sent while `run` runs: the chain's breakers reset first, so an earlier unanswered check never holds this one back. */
export async function sentToJev(run: () => Promise<unknown>): Promise<number> {
  (await import("../decide-runtime")).decisionRuntime().chain.resetBreakers();
  const before = jevAsked.length;
  await run();
  return jevAsked.length - before;
}

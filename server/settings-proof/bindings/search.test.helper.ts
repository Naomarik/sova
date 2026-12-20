/**
 * Settings → Search, proven (shared/settings/search.ts). Saved the way the screen saves: PUT /api/settings/search
 * `{ localService }`, Try Again through POST /api/settings/search/local/start. The server's one local search service
 * (server/web/local-service.ts localWebService) is a real LocalService built with a stand-in container engine (a
 * function answering the commands Sova runs, as server/web/local-service.test.ts's) and a stand-in transport to the
 * container, so nothing starts a program or opens a socket. Exa is the outer port: it answers HTTP 500, so a search
 * shows where it falls back to. The places:
 * - search: a chat's search_web (server/web/tools.ts searchTool), run through its own deps: the source it answers
 *   from, or its failure's words;
 * - server: the service's container, as the stand-in engine holds it after that search.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

type RunResult = { code: number | null; stdout: string; stderr: string; missing?: true };
/** A container engine as Sova drives it: docker that works, its image and container kept here. */
interface Engine {
  image: boolean;
  container: { running: boolean; label: string } | null;
  /** While set, a build fails with it (Docker broken; the user fixes it, then presses Try Again). */
  buildFails?: string;
  runner(bin: string, args: readonly string[], opts: { timeoutMs: number; signal?: AbortSignal }): Promise<RunResult>;
}
function standInEngine(over: Partial<Pick<Engine, "image" | "buildFails">> = {}): Engine {
  const ok = (stdout = ""): RunResult => ({ code: 0, stdout, stderr: "" });
  const fail = (stderr: string): RunResult => ({ code: 1, stdout: "", stderr });
  const e: Engine = {
    image: true,
    container: null,
    ...over,
    runner: async (_bin, args) => {
      if (args[0] === "version") return ok("27.1.0\n");
      if (args[0] === "info") return { code: null, stdout: "", stderr: "", missing: true };
      if (args[0] === "container" && args[1] === "inspect") return e.container ? ok(`${e.container.running}|${e.container.label}\n`) : fail("Error: no such container");
      if (args[0] === "rm") return (e.container = null), ok();
      if (args[0] === "image") return e.image ? ok("sha256:abc\n") : fail("Error: No such image");
      if (args[0] === "build") {
        if (e.buildFails) return fail(e.buildFails);
        e.image = true;
        return ok();
      }
      if (args[0] === "run") return (e.container = { running: true, label: args[args.indexOf("--label") + 1]!.split("=")[1]! }), ok("c0ffee\n");
      if (args[0] === "port") return e.container ? ok("127.0.0.1:41000\n") : fail("no such container");
      if (args[0] === "logs") return ok();
      return fail(`unknown command ${args.join(" ")}`);
    },
  };
  return e;
}
/** The container's JSON-RPC: it answers its health check and every search with one hit. */
const standInRpc = async (_endpoint: string, method: string): Promise<unknown> =>
  method === "ping" ? {} : { content: [{ type: "text", text: "1. Bun\n   https://bun.sh/\n   A fast runtime" }] };

let engine: Engine = standInEngine();
/** A fresh service as the server's one (its settings read from the store on first use), on a fresh stand-in engine. */
async function freshService(over: Parameters<typeof standInEngine>[0] = {}): Promise<Engine> {
  const { LocalService, setLocalWebServiceForTests } = await import("../../web/local-service");
  engine = standInEngine(over);
  setLocalWebServiceForTests(new LocalService({ engines: [{ kind: "docker", bin: "docker" }], runner: engine.runner, rpc: standInRpc, healthWaitMs: 0 }));
  return engine;
}
/** Until the service's background job (the image a switch-on builds) has ended. */
async function settled(): Promise<void> {
  const { localWebService } = await import("../../web/local-service");
  for (let i = 0; i < 200 && localWebService().stateNow().busy; i++) await new Promise((r) => setTimeout(r, 5));
}

/** Exa, the outer port: down. */
const exaDown: typeof fetch = Object.assign(async () => new Response("down", { status: 500 }), { preconnect: () => {} }) as typeof fetch;
type SearchTool = ReturnType<typeof import("../../web/tools").searchTool>;
/** A chat's search tool, as a chat's start builds it (Exa its outer port). */
const aSearchTool = async (): Promise<SearchTool> => (await import("../../web/tools")).searchTool({ path: "proof", sessionId: "proof" }, { exaFetch: exaDown });
/** One search through the tool: the source it answered from, or its failure's words. */
async function searchWith(tool: SearchTool): Promise<string> {
  await settled();
  try {
    const out = await tool.execute("call-1", { query: "bun" }, new AbortController().signal, undefined as never, undefined as never);
    return `answered from ${(out.details as { source: string }).source}`;
  } catch (e) {
    return `failed: ${(e as Error).message}`;
  }
}
const OFF = "failed: Exa's search failed (Exa answered HTTP 500). Turning on the local search service in Settings → Search gives Search a second source.";
const LOCAL = "answered from the local search service";
const DOWN = "failed: Exa's search failed (Exa answered HTTP 500), and the local search service is switched on but isn't running (see Settings → Search).";
/** After a search: is the service's container running? */
async function containerAfterSearch(tool: SearchTool): Promise<boolean> {
  await searchWith(tool);
  return engine.container?.running === true;
}

const SEARCH_SETTINGS = {
  "search.local-service": {
    prepare: async () => void (await freshService()),
    save: (v, env) => env.request("/api/settings/search", json("PUT", { localService: v })),
    places: {
      search: {
        seam: "server/web/tools.ts searchTool → searchHits (Exa down): the source a chat's search answers from",
        observe: async () => searchWith(await aSearchTool()),
        expect: (v: boolean) => (v ? LOCAL : OFF),
        // A chat's tool, built before the save, asks the service at each call.
        opened: { take: aSearchTool, observe: (h) => searchWith(h as SearchTool) },
      },
      server: {
        seam: "server/web/local-service.ts LocalService (the server's one) setOn and ready: its container after a search, as the engine holds it",
        observe: async () => containerAfterSearch(await aSearchTool()),
        expect: (v: boolean) => v,
        // The server's one service, as it stood before the save: switched off, it removes its container; on, a search starts it.
        opened: { take: async () => (await import("../../web/local-service")).localWebService(), observe: async () => containerAfterSearch(await aSearchTool()) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

/** Switched on while Docker can't build: the service is in Can't start; then Docker is fixed, and Try Again is what's left. */
async function cantStart(env: ProofEnv): Promise<SearchTool> {
  const e = await freshService({ image: false, buildFails: "Cannot connect to the Docker daemon" });
  const res = await env.request("/api/settings/search", json("PUT", { localService: true }));
  if (!res.ok) throw new Error(`switching it on was refused: ${await res.text()}`);
  await settled();
  e.buildFails = undefined;
  return aSearchTool();
}

/**
 * Try Again while the switch is off: refused in the route's words, and nothing started (the engine runs no container);
 * a press that starts one anyway answers as accepted, so the proof turns red. Then on again, unable to start, as arranged.
 */
async function startWhileOff(env: ProofEnv): Promise<Response> {
  const e = engine;
  await ok(await env.request("/api/settings/search", json("PUT", { localService: false })), "switching it off");
  const res = await env.request("/api/settings/search/local/start", { method: "POST" });
  await settled();
  const started = e.container !== null;
  e.buildFails = "Cannot connect to the Docker daemon";
  e.image = false;
  await ok(await env.request("/api/settings/search", json("PUT", { localService: true })), "switching it on");
  await settled();
  e.buildFails = undefined;
  return started ? new Response("a container started while the service was off", { status: 200 }) : res;
}
const ok = async (res: Response, what: string): Promise<Response> => {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}): ${await res.clone().text()}`);
  return res;
};

const TRY_AGAIN: ActionBinding = {
  press: (env) => env.request("/api/settings/search/local/start", { method: "POST" }),
  refusals: [{ what: "Try Again while the service is off", send: startWhileOff, error: "The local search service is off: turn it on first." }],
  places: {
    search: {
      // Within a failed start's minute a search goes to Exa alone; Try Again starts it now, so the next search falls back to it.
      seam: "POST /api/settings/search/local/start → server/web/search-settings-routes.ts → server/web/local-service.ts startNow; a chat's search after it",
      arrange: cantStart,
      observe: (h) => searchWith(h as SearchTool),
      before: DOWN,
      after: LOCAL,
    },
  },
};

export const SEARCH_BINDINGS = { ...SEARCH_SETTINGS, "search.start": TRY_AGAIN };

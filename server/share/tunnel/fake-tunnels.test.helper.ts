// In-process tunnels for the tests that drive the share tunnel through its routes and wiring: a driver that
// only records each start (its argv and env) and connects at once, cloudflared's metrics answered from
// memory, and no watch, no timer that fires, no program, no port. The Account dashboard's route (what
// /config answers for an Account tunnel) is the test's to set.
import { writeFileSync } from "node:fs";
import type { Driver, UnitSpec, UnitStatus } from "../../project-services/drivers";
import type { MetricsAnswer, TunnelDeps } from "./manager";
import { pidFileOf } from "./units";

export interface FakeTunnels {
  deps: TunnelDeps;
  /** Every start, in order: the unit, argv and env as the driver got them. */
  starts: UnitSpec[];
  /** Every unit stopped, in order. */
  stops: string[];
  /** Where the Account dashboard routes the tunnel's hostname: what an Account tunnel's /config answers. */
  dashboard: { service: string };
}

/** The port a Free tunnel forwards to (its --url), or null for an Account one (the dashboard decides). */
export const urlPort = (spec: UnitSpec): number | null => {
  const i = spec.argv.indexOf("--url");
  return i < 0 ? null : Number(new URL(spec.argv[i + 1]!).port);
};
/** An Account start (a named tunnel: no --url). */
export const isAccount = (spec: UnitSpec): boolean => !spec.argv.includes("--url");

export function fakeTunnels(o: { dir: string; base: TunnelDeps; dashboard: string }): FakeTunnels {
  const starts: UnitSpec[] = [];
  const stops: string[] = [];
  const dashboard = { service: o.dashboard };
  const units = new Map<string, UnitStatus["state"]>();
  /** Per metrics port: the connected tunnel's host and connector. */
  const metrics = new Map<number, { host: string; connectorId: string; account: boolean }>();
  let nextPort = 41000;
  const driver: Driver = {
    id: "detached",
    available: async () => ({ ok: true, detail: "" }),
    start: async (spec) => {
      starts.push(spec);
      units.set(spec.unit, "active");
      const port = Number(spec.argv[spec.argv.indexOf("--metrics") + 1]!.split(":")[1]);
      metrics.set(port, { host: `t${starts.length}-able-baker-charlie.trycloudflare.com`, connectorId: `c${starts.length}`, account: isAccount(spec) });
      // Connected at once: cloudflared's pidfile is there before the manager looks.
      writeFileSync(pidFileOf(spec.unit, o.dir), "123\n");
    },
    stop: async (unit) => {
      stops.push(unit);
      units.set(unit, "inactive");
    },
    status: async (unit) => ({ state: units.get(unit) ?? "missing", pid: null }),
    signal: async () => {},
    owns: () => false,
    pids: () => [],
    logs: async () => [],
    runOnce: async () => ({ code: 0, timedOut: false, ms: 0 }),
    units: async () => [],
  };
  const deps: TunnelDeps = {
    ...o.base,
    now: () => Date.now(),
    sleep: async () => {},
    setTimer: () => ({ cancel: () => {} }),
    chooseDriver: async () => "detached",
    driver: () => driver,
    resolveCloudflared: async () => ({ ok: true, path: "/usr/bin/cloudflared", version: "2026.10.7", source: "path" }),
    metrics: async (port, path): Promise<MetricsAnswer> => {
      const t = metrics.get(port);
      if (!t) return null;
      if (path === "/ready") return { status: 200, body: { status: 200, connectorId: t.connectorId } };
      if (path === "/config") return { status: 200, body: { version: 1, config: { ingress: [{ service: dashboard.service }, { service: "http_status:404" }] } } };
      return { status: 200, body: { hostname: t.host } };
    },
    freePort: async () => ++nextPort,
    verify: async () => ({ ok: true }),
    watch: () => ({ close: () => {} }),
    unitEnv: () => ({ PATH: "/usr/bin" }),
    dir: () => o.dir,
    log: () => {},
  };
  return { deps, starts, stops, dashboard };
}

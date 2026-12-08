// Tests: Sova's app with every route and nothing started (server/app.ts's buildApp: no listener, no
// mesh runtime, no helper process), for route tests through app.request. Import it only after the
// test has set its environment (PI_CODING_AGENT_DIR and friends): the app reads them as it builds.
import type { Hono } from "hono";
import type { Machine } from "./details-collect";

/** A computer that reads as nothing (no files, every command failing): a host's details read through it start no
    tool (pmset, sysctl, termux-battery-status) and read none of the host's own (/proc, /sys), on any platform. */
export const blankMachine: Machine = { platform: process.platform, read: () => null, list: () => [], run: async () => null, now: () => Date.now() };

/** The app, built once per process (buildApp refuses a second build), on the blank machine. */
export async function testApp(): Promise<Hono> {
  const { buildApp } = await import("../app");
  return buildApp({ extensionEntriesOf: async () => [], machine: blankMachine }).app;
}

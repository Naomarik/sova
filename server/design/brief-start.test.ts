// Start on the brief, pressed on the page: the route, the brief and the launch are the real ones, and the worker
// registry is a stand-in that counts the sessions started. A confirmation counts only for the number of designs it named.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { Hono } from "hono";
import type { WorkerHost, WorkerStart } from "../../shared/chat-runtime";
import type { DesignRun } from "../../shared/design";

const agentDir = mkdtempSync(join(tmpdir(), "sova-brief-start-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
after(() => rmSync(agentDir, { recursive: true, force: true }));
const { DESIGN_DIRECTIONS } = await import("../../pi-config/extensions/mode/design-guide.ts");
const { SESSIONS_DIR } = await import("../paths");
const { pageHeaders } = await import("../testing/page");
const { installDesignHost } = await import("./batch");
const { coordinatorTools, installCoordinatorRegistry, startCoordinator } = await import("./coordinator");
const { mountDesignRoutes } = await import("./routes");
const { changeDesigns, runOf } = await import("./store");

/** The design sessions started, by label. */
let started: string[] = [];
let n = 0;
const host = {
  start: async (req: WorkerStart) => {
    if (req.spec.kind === "design") started.push(req.spec.parent.workerId);
    return { chatId: `w${++n}`, sessionId: `w${n}`, sessionFile: join(agentDir, `w${n}.jsonl`), workerId: req.spec.parent.workerId, kind: req.spec.kind, pid: null, state: "open" };
  },
  send: async () => ({ queued: false }),
  stop: async () => {},
  abort: async () => {},
  watch: () => () => {},
  list: async () => [],
} as unknown as WorkerHost;
installDesignHost({ workers: () => host, owner: () => undefined });
installCoordinatorRegistry({ workers: () => host, status: () => "idle" });
const app = new Hono();
mountDesignRoutes(app);

let sid = "";
let run: DesignRun;
let url = "";
const now = () => runOf(sid, run.id)!;
const styles = (count: number) => DESIGN_DIRECTIONS.slice(0, count).map((d) => ({ name: d.name, on: true }));
/** The setup as the pickers would leave it, its brief's version moved on as a saved change moves it. */
const pick = (models: number, directions: number) =>
  changeDesigns(sid, (s) => {
    const r = s.runs.find((x) => x.id === run.id)!;
    r.setup.models = [{ ref: "zai/coord", name: "coord", design: false, coordinator: true, vision: true, route: "tool" }, ...Array.from({ length: models }, (_, i) => ({ ref: `zai/m${i}`, name: `m${i}`, design: true, coordinator: false, vision: true, route: "tool" as const }))];
    r.setup.directions = styles(directions);
    if (r.brief) r.brief.rev++;
  });
const press = async (over: object = {}): Promise<{ status: number; asks: number | null }> => {
  const res = await app.request(url, { method: "POST", headers: { "content-type": "application/json", ...pageHeaders() }, body: JSON.stringify({ rev: now().brief!.rev, ...over }) });
  const b = (await res.json()) as { needsConfirm?: boolean; designs?: number; estimateUsd?: number; askAbove?: number };
  return { status: res.status, asks: b.needsConfirm ? b.designs! : null };
};
const ASKS = (designs: number) => ({ status: 409, asks: designs });
const STARTED = { status: 200, asks: null };

beforeEach(async () => {
  started = [];
  sid = `01a2b3c4-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  const dir = join(SESSIONS_DIR, "--brief-start--");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `2026-12-01T00-00-00-000Z_${sid}.jsonl`);
  writeFileSync(path, "");
  const at = new Date().toISOString();
  run = { id: `run${n}`, phase: "setup", labels: [], createdAt: at, updatedAt: at, setup: { brief: "A landing page", models: [], directions: [] } };
  changeDesigns(sid, (s) => {
    s.runs.push(run);
    s.cwd = agentDir;
    s.parentPath = path;
  });
  pick(13, 1);
  await startCoordinator({ sessionId: sid, path }, now(), agentDir);
  await coordinatorTools(sid).find((t) => t.name === "design_brief")!.execute("c1", { baseRev: 0, summary: "S", prompt: "The whole prompt." }, undefined, undefined, undefined as never);
  url = `/api/design/runs/${run.id}/brief/start?path=${encodeURIComponent(path)}`;
});

test("confirmed for 13 and changed to 60: asked again with 60 and nothing starts; confirming 60 starts 60", async () => {
  assert.deepEqual(await press(), ASKS(13));
  pick(12, 5);
  assert.deepEqual(await press({ confirmDesigns: 13 }), ASKS(60));
  assert.deepEqual([started.length, now().phase, now().confirmedDesigns], [0, "brief", undefined]);
  assert.deepEqual(await press({ confirmDesigns: 60 }), STARTED);
  assert.equal(now().labels.length, 60);
  assert.equal(new Set(started).size, 60);
  assert.equal(started.length, 60);
});

test("confirmed for 60 and changed to fewer: asked again above 12, not at 12", async () => {
  pick(13, 2);
  assert.deepEqual(await press({ confirmDesigns: 60 }), ASKS(26));
  pick(12, 1);
  assert.deepEqual(await press({ confirmDesigns: 60 }), STARTED);
  assert.equal(started.length, 12);
});

test("an older page's yes names no number, so it is asked again, with the number; a number that is none is refused", async () => {
  assert.deepEqual(await press({ confirmSpend: true }), ASKS(13));
  assert.deepEqual(await press({ confirmSpend: true }), ASKS(13));
  for (const confirmDesigns of [true, "13", 13.5, null]) assert.equal((await press({ confirmDesigns })).status, 400);
  assert.equal(started.length, 0);
});

test("a confirmation kept by a Start that never launched counts for its own number alone", async () => {
  changeDesigns(sid, (s) => void Object.assign(s.runs.find((r) => r.id === run.id)!, { confirmedSpend: true }));
  assert.deepEqual(await press(), ASKS(13), "one an older Sova kept named no number");
  changeDesigns(sid, (s) => void (s.runs.find((r) => r.id === run.id)!.confirmedDesigns = 13));
  pick(13, 2);
  assert.deepEqual(await press(), ASKS(26));
  assert.equal(started.length, 0);
  pick(13, 1);
  assert.deepEqual(await press(), STARTED);
  assert.equal(started.length, 13);
});

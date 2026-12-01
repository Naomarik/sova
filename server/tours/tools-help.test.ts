// record_tour's always-present help is a stub pointing at vis_guide tour, which carries the most-missed rules and the
// full login shape; its status passes the tool's abort signal (Stop) to the waiting status (§app.tours/authoring, /recording).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { ToolCtx } from "../../shared/harness";
import type { TourJob } from "../../shared/tour";
import { tourManifestFixture } from "../../shared/tour-fixtures";
import { stateView } from "../harness/state-view";
import { setTourToolRuntime, tourTools, type TourToolJob, type TourToolRuntime } from "./tools";
import { visGuide } from "../../pi-config/extensions/mode/minor.ts";

const AT = "2026-01-02T03:04:05.000Z";
const job = (): TourJob => ({ v: 1, id: "job-demo", tourId: "tour-demo", sessionId: "session-demo", title: "Drafts", phase: "dry-run", completed: 0, total: 2, createdAt: AT, updatedAt: AT });
const context = (): ToolCtx => ({ sessionId: "session-demo", cwd: "/projects/demo", leafId: () => null, branch: () => [], state: () => stateView([]) });
afterEach(() => setTourToolRuntime(undefined));

test("record_tour's help is a stub naming its ops and pointing at vis_guide tour, which carries the most-missed rules and the full login shape", () => {
  const tool = tourTools("session-demo", "/sessions/demo.jsonl")[0]!;
  assert.match(tool.description, /record\(dryRunId, credentials\?\)/);
  assert.match(tool.description, /Call vis_guide with kind "tour" first/);
  const core = visGuide("tour");
  for (const rule of [/ONE screen/, /1440×960/, /390×844/, /exactly one visible control/, /Prefer a role and its exact name/, /BESIDE the script, never inside it/, /up to 5 minutes/, /Never sleep or poll/]) assert.match(core, rule);
  assert.match(visGuide("tour-signin"), /\{account\?,username,password,code\?\}/);
});

test("status hands the tool's abort signal to the runtime", async () => {
  let seen: AbortSignal | undefined;
  const reply = async (): Promise<TourToolJob> => ({ job: job(), steps: 1 });
  const service: TourToolRuntime = { dryRun: reply, record: reply, cancel: reply, check: reply, inspect: async () => ({ result: await reply(), content: [] }), show: async () => tourManifestFixture(),
    status: async (_caller, _id, signal?: AbortSignal) => { seen = signal; return reply(); } };
  setTourToolRuntime(service);
  const stop = new AbortController();
  await tourTools("session-demo", "/sessions/demo.jsonl")[0]!.execute("call", { op: "status", jobId: "job-demo" }, stop.signal, undefined, context());
  assert.equal(seen, stop.signal);
});

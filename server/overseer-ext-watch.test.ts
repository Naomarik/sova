// The Overseer's watch of the extension jobs it started (server/overseer.ts): it runs only while a job is on file.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const { armExtJobWatch, extJobWatchArmed, stopExtJobWatchIfDone } = await import("./overseer");
const { onExtJobWatched, readExtJobs, watchExtJob, writeExtJobs } = await import("./overseer-ext-jobs");
after(dropScratchAgentDir);

test("no job on file: no watch; a job watched arms it; once the last one is told and dropped, it stops", () => {
  const off = onExtJobWatched(armExtJobWatch);
  try {
    armExtJobWatch();
    assert.equal(extJobWatchArmed(), false, "nothing on file: no 5 s watch");
    watchExtJob({ extension: "acme", title: "Acme", command: "ext.acme.launch", label: "Launch Session", job: "j1", toolCallId: "tc-1", conversation: "ov-1", startedAt: Date.now() });
    assert.equal(extJobWatchArmed(), true, "a job watched arms it");
    stopExtJobWatchIfDone();
    assert.equal(extJobWatchArmed(), true, "kept while the job is on file");
    writeExtJobs({ ...readExtJobs(), jobs: [] });
    stopExtJobWatchIfDone();
    assert.equal(extJobWatchArmed(), false, "the last one told: the watch stops");
  } finally {
    off();
    stopExtJobWatchIfDone();
  }
});

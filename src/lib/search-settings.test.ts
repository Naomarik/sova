// Settings → Search's words (src/lib/search-settings.ts): every state of the local search service as
// a chip (a dot and a word) and a line, the engine line, the overall reading, the counts, the failure
// lines, and when the tab looks again or offers Try Again.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LocalSearchState, SearchSettingsInfo } from "../../shared/protocol";
import {
  canRetry,
  engineLine,
  enginePart,
  helperChip,
  localChip,
  localLine,
  localPart,
  overallReading,
  settling,
  sourceChip,
  startFailure,
  switchedAnnouncement,
  switchFailure,
  tallyLine,
} from "./search-settings";

const base: LocalSearchState = { on: true, phase: "ready", engine: { kind: "podman", version: "6.1.4" }, engines: null, container: "sova-sharp-search", busy: false, since: 0 };
const st = (over: Partial<LocalSearchState>): LocalSearchState => ({ ...base, ...over });

test("each state has its chip, its line and its parity part", () => {
  const rows: [Partial<LocalSearchState>, string, string, string, RegExp][] = [
    [{ on: false, phase: "off" }, "off", "neutral", "Off", /^Nothing runs\. Search uses Exa only/],
    [{ phase: "ready", busy: true }, "checking", "info", "Checking", /Checking the container engine/],
    [{ phase: "ready" }, "on", "neutral", "On", /starts at the first search or read that needs it/],
    [{ phase: "building", busy: true }, "building", "info", "Building", /Building its image from the reviewed source/],
    [{ phase: "starting", busy: true }, "starting", "info", "Starting", /Starting its container/],
    [{ phase: "running" }, "running", "success", "Running", /^Running as sova-sharp-search, on this computer only\.$/],
    [{ phase: "cant-start", why: "no container engine found: install Docker or podman" }, "cant-start", "error", "Can't start", /^No container engine found: install Docker or podman\. Search uses Exa only until it can\.$/],
    [
      { phase: "cant-start", why: "no container engine found: install Docker or podman", engine: null, engines: [{ kind: "docker", state: "missing" }] },
      "cant-start",
      "error",
      "Can't start",
      /^It can't start without a container engine Sova can use\. Search uses Exa only until it can\.$/,
    ],
    [{ phase: "cant-start", why: "building the image failed: no space left on device" }, "cant-start", "error", "Can't start", /^Building the image failed: no space left on device\. Search/],
  ];
  for (const [over, part, tone, word, line] of rows) {
    const s = st(over);
    assert.equal(localPart(s), part, JSON.stringify(over));
    assert.deepEqual(localChip(s), { tone, word }, JSON.stringify(over));
    assert.match(localLine(s), line, JSON.stringify(over));
  }
});

test("the engine line and its part: the one in use, none installed, not checked yet, or why each can't be used", () => {
  assert.equal(enginePart(base), "found");
  assert.equal(engineLine(base), "Podman 6.1.4");
  assert.equal(enginePart(st({ engine: null })), "not-checked");
  assert.equal(engineLine(st({ engine: null })), "Not checked yet");
  assert.equal(enginePart(st({ engine: null, engines: [{ kind: "docker", state: "missing" }, { kind: "podman", state: "found" }] })), "found");
  assert.equal(engineLine(st({ engine: null, engines: [{ kind: "docker", state: "missing" }, { kind: "podman", state: "found" }] })), "Podman found. Sova tries it when you turn this on.");
  assert.equal(engineLine(st({ engine: null, engines: [{ kind: "docker", state: "found" }, { kind: "podman", state: "found" }] })), "Docker and Podman found. Sova tries them when you turn this on.");
  assert.equal(enginePart(st({ engine: null, engines: [{ kind: "docker", state: "missing" }, { kind: "podman", state: "missing" }] })), "none");
  assert.equal(engineLine(st({ engine: null, engines: [{ kind: "docker", state: "missing" }, { kind: "podman", state: "missing" }] })), "None found. Install Docker or Podman.");
  assert.equal(enginePart(st({ engine: null, engines: [{ kind: "docker", state: "no-access", why: "permission denied" }, { kind: "podman", state: "missing" }] })), "found");
  assert.equal(
    engineLine(st({ engine: null, engines: [{ kind: "docker", state: "no-access", why: "permission denied" }, { kind: "podman", state: "missing" }] })),
    "Docker can't be used (permission denied) · Podman isn't installed",
  );
});

test("each source's and helper's chip is its availability word", () => {
  assert.deepEqual(sourceChip({ id: "exa", label: "Exa", role: "search, by default", available: true }), { tone: "success", word: "Available" });
  assert.deepEqual(sourceChip({ id: "local", label: "Local search service", role: "search", available: false, why: "turned off" }), { tone: "neutral", word: "Not available" });
  assert.deepEqual(helperChip({ name: "gh", reads: "GitHub issues and pull requests", found: true }), { tone: "success", word: "Found" });
  assert.deepEqual(helperChip({ name: "yt-dlp", reads: "YouTube transcripts", found: false }), { tone: "neutral", word: "Not found" });
});

test("the overall reading and the tally come from the sources and helpers only, never the engine", () => {
  const info = (sources: { available: boolean }[], helpers: { found: boolean }[], local: Partial<LocalSearchState> = {}): SearchSettingsInfo =>
    ({
      settings: { version: 1, localService: true },
      local: st({ engine: null, engines: [{ kind: "docker", state: "missing" }], ...local }),
      sources: sources.map((s, i) => ({ id: ["exa", "local", "claude", "openai"][i] as "exa", label: `S${i}`, role: "r", ...s })),
      helpers: helpers.map((h, i) => ({ name: ["pdftotext", "yt-dlp", "gh"][i] as "gh", reads: "x", ...h })),
      file: "/x/search-settings.json",
    }) as SearchSettingsInfo;

  const allUp = info([{ available: true }, { available: true }, { available: true }, { available: true }], [{ found: true }, { found: false }, { found: true }], { on: true, phase: "running" });
  assert.deepEqual(overallReading(allUp), { tone: "success", word: "Working", text: "Agents can search the web, and every source is available." });
  assert.equal(tallyLine(allUp), "Sources 4 of 4 available · Helper programs 2 of 3 available");

  const gap = info([{ available: true }, { available: false }, { available: true }, { available: false }], [{ found: false }, { found: false }, { found: false }], { on: false, phase: "off" });
  assert.deepEqual(overallReading(gap), { tone: "warn", word: "Working, with gaps", text: "Agents can search the web, but some sources aren't available until the gaps below are fixed." });
  assert.equal(tallyLine(gap), "Sources 2 of 4 available · Helper programs 0 of 3 available");

  // The engine never moves the tally: a missing engine with every source up is still 4 of 4.
  const noEngine = info([{ available: true }, { available: true }, { available: true }, { available: true }], [{ found: true }, { found: true }, { found: true }]);
  assert.equal(tallyLine(noEngine), "Sources 4 of 4 available · Helper programs 3 of 3 available");
});

test("the switch's announcement and failure lines, and Try Again's failure line", () => {
  assert.equal(switchedAnnouncement(true), "Local search service on.");
  assert.equal(switchedAnnouncement(false), "Local search service off.");
  assert.equal(switchFailure(true, "The disk is full."), "Couldn't turn the local search service on. The disk is full.");
  assert.equal(switchFailure(false, "permission denied"), "Couldn't turn the local search service off. permission denied.");
  assert.equal(switchFailure(true, ""), "Couldn't turn the local search service on.");
  assert.equal(startFailure("Cannot connect to the Docker daemon."), "Couldn't start the local search service. Cannot connect to the Docker daemon.");
  assert.equal(startFailure(""), "Couldn't start the local search service.");
});

test("the tab looks again soon only while Sova works on it; Try Again only after Can't start", () => {
  const info = (local: LocalSearchState) => ({ local }) as SearchSettingsInfo;
  assert.equal(settling(undefined), false);
  assert.equal(settling(info(st({ phase: "building", busy: true }))), true);
  assert.equal(settling(info(st({ phase: "ready", busy: true }))), true);
  assert.equal(settling(info(st({ phase: "running" }))), false);
  assert.equal(settling(info(st({ on: false, phase: "off", busy: true }))), false);
  assert.equal(canRetry(st({ phase: "cant-start" })), true);
  assert.equal(canRetry(st({ phase: "cant-start", busy: true })), false);
  assert.equal(canRetry(st({ phase: "running" })), false);
});

// Settings → Search's words (src/lib/search-settings.ts): every state of the local search service as
// a chip (a dot and a word) and a line, the engine line, and when the tab looks again or offers Try Again.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LocalSearchState, SearchSettingsInfo } from "../../shared/protocol";
import { canRetry, engineLine, localChip, localLine, settling } from "./search-settings";

const base: LocalSearchState = { on: true, phase: "ready", engine: { kind: "podman", version: "6.1.4" }, engines: null, container: "sova-sharp-search", busy: false, since: 0 };
const st = (over: Partial<LocalSearchState>): LocalSearchState => ({ ...base, ...over });

test("each state has its chip and its line", () => {
  const rows: [Partial<LocalSearchState>, string, string, RegExp][] = [
    [{ on: false, phase: "off" }, "neutral", "Off", /^Nothing runs\. Search uses Exa only/],
    [{ phase: "ready", busy: true }, "info", "Checking", /Checking the container engine/],
    [{ phase: "ready" }, "neutral", "On", /starts at the first search or read that needs it/],
    [{ phase: "building", busy: true }, "info", "Building", /Building its image from the reviewed source/],
    [{ phase: "starting", busy: true }, "info", "Starting", /Starting its container/],
    [{ phase: "running" }, "success", "Running", /^Running as sova-sharp-search, on this computer only\.$/],
    [{ phase: "cant-start", why: "no container engine found: install Docker or podman" }, "error", "Can't start", /^No container engine found: install Docker or podman\. Search uses Exa only until it can\.$/],
    [{ phase: "cant-start", why: "no container engine found: install Docker or podman", engine: null, engines: [{ kind: "docker", state: "missing" }] }, "error", "Can't start", /^It can't start without a container engine Sova can use\. Search uses Exa only until it can\.$/],
    [{ phase: "cant-start", why: "building the image failed: no space left on device" }, "error", "Can't start", /^Building the image failed: no space left on device\. Search/],
  ];
  for (const [over, tone, word, line] of rows) {
    assert.deepEqual(localChip(st(over)), { tone, word }, JSON.stringify(over));
    assert.match(localLine(st(over)), line, JSON.stringify(over));
  }
});

test("the engine line: the one in use, none installed, or why each can't be used", () => {
  assert.equal(engineLine(base), "Podman 6.1.4");
  assert.equal(engineLine(st({ engine: null })), "Not checked yet");
  assert.equal(engineLine(st({ engine: null, engines: [{ kind: "docker", state: "missing" }, { kind: "podman", state: "found" }] })), "Podman found. Sova tries it when you turn this on.");
  assert.equal(engineLine(st({ engine: null, engines: [{ kind: "docker", state: "found" }, { kind: "podman", state: "found" }] })), "Docker and Podman found. Sova tries them when you turn this on.");
  assert.equal(engineLine(st({ engine: null, engines: [{ kind: "docker", state: "missing" }, { kind: "podman", state: "missing" }] })), "None found. Install Docker or Podman.");
  assert.equal(
    engineLine(st({ engine: null, engines: [{ kind: "docker", state: "no-access", why: "permission denied" }, { kind: "podman", state: "missing" }] })),
    "Docker can't be used (permission denied) · Podman isn't installed",
  );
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

import assert from "node:assert/strict";
import { test } from "node:test";
import { isStarting } from "../../shared/services-view";
import { adoptedLine, archivedVerbs, copyChip, failedBlocks, gaveUp, giveUpHeading, lastTryLine, restarting, START_AGAIN, costLine, usableLine, gbWord, limitHint, limitInputProblem, limitLine, limitSource, placesLine, copyMemory, copyName, createdByWord, endpointNotRunning, entryHref, openEntry, rowVerbs, shareOffered, endpointPort, httpHref, localHref, linkLine, notReadyLine, refusalLine, sentence, SHARE_SENSITIVE, shareBlocked, verbGroups, portLabel } from "./services-view";

test("a copy is named main at slot 0, else by its branch, else by its folder", () => {
  assert.equal(copyName({ slot: 0, branch: "master", checkout: "/p" }), "main");
  assert.equal(copyName({ slot: 2, branch: "feat-x", checkout: "/p/.wt/x" }), "feat-x");
  assert.equal(copyName({ slot: 3, branch: null, checkout: "/p/.wt/detached/" }), "detached");
});

test("memory sums what reports, and says — when nothing does", () => {
  assert.equal(copyMemory([{}, {}]), "—");
  assert.equal(copyMemory([{ rssBytes: 1024 * 1024 }, {}, { rssBytes: 1024 * 1024 }]), copyMemory([{ rssBytes: 2 * 1024 * 1024 }]));
});

test("who made a copy reads as a person or a kind; an unknown tag passes through", () => {
  assert.equal(createdByWord("operator"), "you");
  assert.equal(createdByWord("session:abc"), "a coding session");
  assert.equal(createdByWord("project-overseer:prj_1"), "its overseer");
  assert.equal(createdByWord("overseer:o1"), "the Overseer");
  assert.equal(createdByWord("weird"), "weird");
});

test("the services not ready are named; none when all are", () => {
  const s = (name: string, state: "ready" | "stopped" | "failed") => ({ name, scope: "checkout" as const, kind: "process" as const, state, unit: null, pid: null, ports: {} });
  assert.equal(notReadyLine([s("web", "ready")]), null);
  assert.equal(notReadyLine([s("web", "ready"), s("api", "failed"), s("db", "stopped")]), "api failed · db stopped");
  assert.equal(notReadyLine([s("web", "ready"), { ...s("flaky", "failed"), gaveUp: true as const }]), "flaky failed and stopped retrying; Start runs it again");
  // Retrying within its restart limit, whether between tries (failed) or in one (starting).
  const retry = (name: string, state: "failed" | "starting", n: number) => ({ ...s(name, "failed"), state, restarting: { try: n, of: 5 as const } });
  assert.equal(notReadyLine([s("web", "ready"), retry("api", "failed", 2)]), "api failed · restarting, try 2 of 5");
  assert.equal(notReadyLine([retry("api", "starting", 4), s("db", "stopped")]), "api failed · restarting, try 4 of 5 · db stopped");
  // A give-up with Sova's record is the failed block's, never this line's.
  const gave = { ...s("api", "failed"), gaveUp: true as const, giveUp: { rule: "in-a-row" as const, tries: 5, at: "2026-11-22T10:00:00Z", exit: 1, lines: [] } };
  assert.equal(notReadyLine([s("web", "ready"), gave]), null);
  assert.equal(notReadyLine([gave, retry("worker", "failed", 3)]), "worker failed · restarting, try 3 of 5");
});

test("the chip: Failed over Restarting over Starting, each in its own tone", () => {
  const states = ["running", "degraded", "stopped", "absent"] as const;
  for (const state of states)
    for (const starting of [false, true]) {
      assert.deepEqual(copyChip(state, starting, true, true), { word: "Failed", tone: "error" });
      assert.deepEqual(copyChip(state, starting, true, false), { word: "Failed", tone: "error" });
      assert.deepEqual(copyChip(state, starting, false, true), { word: "Restarting", tone: "warn" });
    }
  assert.deepEqual(copyChip("degraded", true, false, false), { word: "Starting", tone: "info" });
  assert.deepEqual(copyChip("degraded", false, false, false), { word: "Degraded", tone: "warn" });
  assert.equal(restarting([{}, { restarting: { try: 2, of: 5 } }]), true);
  assert.equal(restarting([{}]), false);
});

test("the failed block says which rule gave up, the last try and its exit, and the last 5 lines", () => {
  assert.equal(giveUpHeading("api", { rule: "in-a-row", tries: 5 }), "api failed 5 times in a row and stopped retrying");
  assert.equal(giveUpHeading("api", { rule: "in-an-hour", tries: 10 }), "api failed 10 times in an hour and stopped retrying");
  assert.equal(giveUpHeading("api", { rule: "system-limit", tries: 6 }), "api was stopped by the system limit after 6 tries");
  const at = new Date(2026, 10, 22, 14, 6).getTime();
  assert.equal(lastTryLine({ at: new Date(at).toISOString(), exit: 1 }, at + 60_000), "Last try: 2:06 PM · exit 1");
  assert.equal(lastTryLine({ at: new Date(at).toISOString(), exit: null }, at + 60_000), "Last try: 2:06 PM · exit unknown");
  assert.equal(lastTryLine({ at: new Date(at).toISOString(), exit: 0 }, at + 2 * 86_400_000), "Last try: Nov 22 2:06 PM · exit 0");
  assert.equal(START_AGAIN, "Start runs it again.");
  const lines = ["l1", "l2", "l3", "l4", "l5", "l6"];
  const svcs = [
    { name: "web" },
    { name: "api", gaveUp: true as const, giveUp: { rule: "in-a-row" as const, tries: 5, at: new Date(at).toISOString(), exit: 2, lines } },
    { name: "old", gaveUp: true as const },
  ];
  assert.deepEqual(failedBlocks(svcs, at), [{ service: "api", heading: "api failed 5 times in a row and stopped retrying", lastTry: "Last try: 2:06 PM · exit 2", lines: ["l2", "l3", "l4", "l5", "l6"] }]);
  assert.deepEqual(failedBlocks([{ name: "web" }]), []);
});

test("an HTTP port links on a host over a scheme (http unless said), an IPv6 host bracketed; as written, on localhost", () => {
  assert.equal(httpHref("localhost", { port: 4100, path: "/health" }), "http://localhost:4100/health");
  assert.equal(httpHref("::1", { port: 4100, path: "x" }), "http://[::1]:4100/x");
  assert.equal(httpHref("host.ts.net", { port: 5173, path: "/" }, "https"), "https://host.ts.net:5173/", "a copy served at its Tailscale secure name");
  assert.equal(localHref({ port: 5173, path: "a?b=1" }), "http://localhost:5173/a?b=1");
});

test("a refusal is a sentence without the CLI's hint; needs-confirm and busy say what to do", () => {
  assert.equal(sentence("apply of the main checkout stops it: confirm it (sova-project apply … --confirm)"), "Apply of the main checkout stops it: confirm it.");
  assert.equal(refusalLine({ ok: true }), null);
  assert.equal(refusalLine({ ok: false }), "It didn't finish. Read its logs.");
  const confirm = refusalLine({ ok: false, error: { code: "needs-confirm", message: "x stops the server (sova-project down … --confirm)" } })!;
  assert.match(confirm, /^X stops the server\. Press it again to confirm\.$/);
  assert.equal(refusalLine({ ok: false, error: { code: "busy", message: "another verb is running on this instance (pid 4); try again when it ends" } }), "Another verb is running on this instance (pid 4); try again when it ends.");
  assert.equal(refusalLine({ ok: false, error: { code: "busy", message: "2 sessions are busy" } }), "2 sessions are busy. Try again once they are idle.");
  assert.equal(refusalLine({ ok: false, error: { code: "start-failed", message: "web stopped (exit 1)" } }), "Web stopped (exit 1).");
});

test("Share: an endpoint's port in the copy, the sensitive reason before the engine's, and a link's chip", () => {
  const c = { services: [{ name: "web", scope: "checkout" as const, kind: "process" as const, state: "ready" as const, unit: null, pid: null, ports: { http: 4110 } }] };
  assert.equal(endpointPort(c, "web.http"), 4110);
  assert.equal(endpointPort(c, "web.admin"), null);
  assert.equal(endpointPort(c, "api.http"), null);
  assert.equal(shareBlocked({ share: { endpoints: ["web.http"], refused: null } }, true), SHARE_SENSITIVE);
  assert.equal(shareBlocked({ share: { endpoints: ["web.http"], refused: "Start it first." } }, false), "Start it first.");
  assert.equal(shareBlocked({ share: { endpoints: ["web.http"], refused: null } }, false), null);
  const now = Date.parse("2026-10-03T12:00:00Z");
  assert.equal(linkLine({ endpoint: "web.http", expiresAt: "2026-10-03T17:30:00Z" }, now), "web.http · expires in 5 hours");
  assert.equal(linkLine({ endpoint: "web.http", expiresAt: "2026-10-08T12:00:00Z" }, now), "web.http · expires in 5 days");
});

test("Share waits while the endpoint's service isn't ready, saying so", () => {
  const svc = (state: "ready" | "stopped") => ({ services: [{ name: "web", scope: "checkout" as const, kind: "process" as const, state, unit: null, pid: null, ports: { http: 4110 } }] });
  assert.equal(endpointNotRunning(svc("ready"), "web.http"), null);
  assert.equal(endpointNotRunning(svc("stopped"), "web.http"), "This copy isn't running web: start it first. Sharing never starts anything.");
  assert.match(endpointNotRunning(svc("ready"), "api.http")!, /isn't running api/);
});

test("a row offers what its state allows: Start when stopped or degraded, Stop when running or degraded, never Teardown on main, and never Apply or Reset", () => {
  assert.deepEqual(rowVerbs({ slot: 1, state: "stopped" }), ["up", "teardown"]);
  assert.deepEqual(rowVerbs({ slot: 1, state: "running" }), ["down", "teardown"]);
  assert.deepEqual(rowVerbs({ slot: 1, state: "degraded" }), ["up", "down", "teardown"]);
  assert.deepEqual(rowVerbs({ slot: 0, state: "running" }), ["down"]);
  // A copy that gave up: Stop only while another of its services still runs.
  assert.deepEqual(rowVerbs({ slot: 1, state: "degraded", services: [{ state: "failed", gaveUp: true }] }), ["up", "teardown"]);
  assert.deepEqual(rowVerbs({ slot: 0, state: "degraded", services: [{ state: "failed", gaveUp: true }, { state: "stopped" }] }), ["up"]);
  for (const other of ["ready", "starting", "degraded"] as const)
    assert.deepEqual(rowVerbs({ slot: 1, state: "degraded", services: [{ state: other }, { state: "failed", gaveUp: true }] }), ["up", "down", "teardown"]);
  assert.deepEqual(rowVerbs({ slot: 1, state: "degraded", services: [{ state: "failed" }] }), ["up", "down", "teardown"]);
  // An adopted main runs as a unit of its own: the row offers no verb, and says where it is restarted.
  assert.deepEqual(rowVerbs({ slot: 0, state: "running", adopted: "sova-runtime.service" }), []);
  assert.equal(adoptedLine("sova-runtime.service"), "Runs as sova-runtime.service.");
});

test("Share only on a running copy, never an adopted main; Starting reads in place of Degraded while a service starts", () => {
  assert.equal(shareOffered({ state: "running" }), true);
  assert.equal(shareOffered({ state: "degraded" }), false);
  assert.equal(shareOffered({ state: "stopped" }), false);
  assert.equal(shareOffered({ state: "running", adopted: "u.service" }), false);
  assert.equal(copyChip("degraded", true).word, "Starting");
  assert.equal(copyChip("degraded", false).word, "Degraded");
  assert.deepEqual(copyChip("degraded", false, true), { word: "Failed", tone: "error" });
  assert.equal(gaveUp([{}, { gaveUp: true }]), true);
  assert.equal(gaveUp([{}]), false);
  const svcs = (...st: ("ready" | "starting" | "failed")[]) => st.map((state) => ({ state }));
  assert.equal(isStarting("degraded", svcs("ready", "starting")), true);
  assert.equal(isStarting("degraded", svcs("failed", "starting")), false);
  assert.equal(isStarting("running", svcs("ready")), false);
});

test("a row's verbs are grouped by weight, and every verb it offers lands in exactly one group", () => {
  const states = ["running", "degraded", "stopped", "absent"] as const;
  for (const slot of [0, 2])
    for (const state of states)
      for (const adopted of [undefined, "x.service"]) {
        const verbs = rowVerbs({ slot, state, adopted });
        const g = verbGroups(verbs);
        const all = [...(g.primary ? [g.primary] : []), ...g.quiet, ...g.destructive];
        assert.deepEqual([...all].sort(), [...verbs].sort(), `${slot} ${state} ${adopted}`);
        assert.ok(g.destructive.every((v) => v === "teardown"));
        assert.ok(!g.quiet.some((v) => v === "teardown"));
        // The page offers only Start, Stop and Teardown: Apply and Reset are a chat's, through its own tools.
        assert.ok(verbs.every((v) => v === "up" || v === "down" || v === "teardown"), `${slot} ${state} ${adopted}`);
      }
  assert.equal(verbGroups(rowVerbs({ slot: 1, state: "stopped" })).primary, "up");
  assert.equal(verbGroups(rowVerbs({ slot: 1, state: "degraded" })).primary, "up");
  assert.equal(verbGroups(rowVerbs({ slot: 1, state: "running" })).primary, "down");
  assert.equal(verbGroups(rowVerbs({ slot: 0, state: "running", adopted: "x.service" })).primary, null);
});

test("a port reads as its number for the generic name, else name:number", () => {
  assert.equal(portLabel("port", 4344), "4344");
  assert.equal(portLabel("nrepl", 7860), "nrepl:7860");
});

test("Open follows the entry's own service, never the copy's state: ready offers it, anything else hides it", () => {
  const open = { endpoint: "web.http", port: 4130, path: "/home?x=1" };
  const web = (state: "ready" | "starting" | "degraded" | "failed" | "stopped") => [{ name: "api", state: "failed" as const }, { name: "web", state }];
  // The tab: a degraded or starting copy whose web is ready still offers Open; a running copy whose web isn't never does.
  assert.deepEqual(openEntry({ open, services: web("ready") }), open);
  for (const state of ["starting", "degraded", "failed", "stopped"] as const) assert.equal(openEntry({ open, services: web(state) }), null, state);
  assert.equal(openEntry({ open, services: [{ name: "api", state: "ready" }] }), null, "another service's readiness is not the entry's");
  // Running branches lists no services: the entry says.
  assert.deepEqual(openEntry({ open: { ...open, ready: true } }), { ...open, ready: true });
  assert.equal(openEntry({ open: { ...open, ready: false } }), null);
  assert.equal(openEntry({ services: web("ready") }), null, "no entry declared: nothing extra");
  assert.equal(entryHref("192.0.2.7", open), "http://192.0.2.7:4130/home?x=1");
  assert.equal(entryHref("::1", { port: 4130, path: "/" }), "http://[::1]:4130/");
  assert.equal(entryHref("host.ts.net", open, "https"), "https://host.ts.net:4130/home?x=1");
});

test("with Open on the row, Open is the one plain weight: the state's verb joins the ghost group, the destructive ones stay apart", () => {
  const running = rowVerbs({ slot: 2, state: "degraded" });
  assert.deepEqual(verbGroups(running, true), { primary: null, quiet: ["up", "down"], destructive: ["teardown"] });
  // Without Open the row is as it was: the state's verb plain.
  assert.deepEqual(verbGroups(running), { primary: "up", quiet: ["down"], destructive: ["teardown"] });
  assert.deepEqual(verbGroups(running, false), verbGroups(running));
});

test("the copy limit in words: the opening line, its source, the hint, the input check and the cost line", () => {
  assert.equal(limitLine({ copies: 3, running: 2, value: 12 }), "3 copies on this host, 2 running · up to 12 at once on this machine");
  assert.equal(limitLine({ copies: 1, running: 0, value: 4 }), "1 copy on this host, 0 running · up to 4 at once on this machine");
  assert.equal(limitSource({ source: "machine" }), "set on this machine");
  assert.equal(limitSource({ source: "file" }), "from the project's file");
  assert.equal(limitHint({ file: 4 }), "The project's file says 4.");
  assert.equal(limitHint({ file: null }), "The project's file sets none: 4 applies.");
  for (const bad of ["", "0", "17", "2.5", "x"]) assert.equal(limitInputProblem(bad), "The copy limit is a whole number from 1 to 16.", bad);
  for (const good of ["1", "16", " 12 "]) assert.equal(limitInputProblem(good), null, good);
  const host = { totalBytes: 121e9, availableBytes: 30e9 };
  assert.deepEqual(costLine({ value: 12, host, estimate: { steadyBytes: 2.6e9, peakBytes: 3.9e9, source: "current", at: "2026-10-20T10:00:00Z" } }), {
    text: "Each copy takes about 2.6 GB (up to 3.9 GB at peak), so 12 copies need about 31 GB. This machine: 121 GB, 30 GB available now.",
    warn: true,
  });
  assert.equal(costLine({ value: 4, host, estimate: { steadyBytes: 2.6e9, peakBytes: 3.9e9, source: "current", at: "x" } }).warn, false, "10 GB of 30 available: no warning");
  assert.equal(
    costLine({ value: 1, host, estimate: { steadyBytes: 1.5e9, peakBytes: 1.5e9, source: "older", at: "2026-10-10T10:00:00Z" } }).text,
    "Measured Oct 10 on an older definition: each copy took about 1.5 GB (up to 1.5 GB at peak), so 1 copy needs about 1.5 GB. This machine: 121 GB, 30 GB available now.",
  );
  assert.deepEqual(costLine({ value: 4, host, estimate: null }), { text: "Not measured yet: the Project verbs chat on this tab's setup line measures it. This machine: 121 GB, 30 GB available now.", warn: false });
  assert.equal(gbWord(800e6), "0.8 GB");
  assert.equal(gbWord(40e6), "40 MB");
});

test("the places line: free of usable with what holds the rest; no free count where other programs weren't checked", () => {
  assert.equal(placesLine({ usable: 16, places: { stopped: 2, elsewhere: 3, free: 9 } }), "9 of 16 places free · 2 stopped · 3 used elsewhere");
  assert.equal(placesLine({ usable: 16, places: { stopped: 2, elsewhere: 3 } }), "2 stopped · 3 used elsewhere · Other programs were not checked");
});

test("fewer usable slots than the limit: the tab says what the limit can reach", () => {
  assert.equal(usableLine({ usable: 9, value: 12 }), "Only 9 slots are usable, so at most 9 copies run at once.");
  assert.equal(usableLine({ usable: 1, value: 4 }), "Only 1 slot is usable, so at most 1 copy runs at once.");
  assert.equal(usableLine({ usable: 16, value: 12 }), null);
});

test("an archived project's copies keep Stop and Teardown only", () => {
  assert.deepEqual(archivedVerbs(rowVerbs({ slot: 2, state: "running" })), ["down", "teardown"]);
  assert.deepEqual(archivedVerbs(rowVerbs({ slot: 0, state: "stopped" })), []);
  assert.deepEqual(archivedVerbs(rowVerbs({ slot: 0, state: "running", adopted: "app.service" })), []);
});

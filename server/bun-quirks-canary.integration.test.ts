// Canaries for docs/bun-quirks.md: each asserts that a Bun bug Sova works around STILL EXISTS. They
// run only under Bun (`pnpm test`) and skip on Node. When a Bun upgrade fixes a bug, its
// canary fails: delete the workaround the registry names, then the canary and the registry row.
// The canaries that start a Bun child, open sockets or measure the event loop's delay (generous bound); the in-process ones are bun-quirks-canary.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { after, describe, test } from "node:test";
import { LOOP_PROBE_SAMPLES, samplesSpanIntervals } from "./runtime-quirks";

// A canary is about Bun by definition: the one place outside the launcher that names it.
const skip = typeof (process.versions as Record<string, string | undefined>).bun === "string" ? false : "a Bun canary (pnpm test runs Bun)";
const tmp = mkdtempSync(join(os.tmpdir(), "sova-bun-canary-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

describe("Bun quirk canaries (docs/bun-quirks.md)", { skip }, () => {
  test("resolver-case: ./parts beside parts.ts and Parts.tsx does not load parts.ts", () => {
    const dir = mkdtempSync(join(tmp, "resolver-"));
    writeFileSync(join(dir, "parts.ts"), 'export const which = "parts.ts";\n');
    writeFileSync(join(dir, "Parts.tsx"), 'export const which = "Parts.tsx";\n');
    writeFileSync(join(dir, "main.ts"), 'import { which } from "./parts";\nconsole.log(which);\n');
    const run = () => spawnSync(process.execPath, [join(dir, "main.ts")], { cwd: dir, encoding: "utf8" });
    assert.notEqual(run().stdout.trim(), "parts.ts", "fixed: ./parts loads parts.ts; remove the quirk (PartsView.tsx may stay)");
    // The control: without the case twin, the same import loads parts.ts.
    rmSync(join(dir, "Parts.tsx"));
    assert.equal(run().stdout.trim(), "parts.ts");
  });

  test("fetch-read-size: a streamed fetch body arrives in reads bigger than Node's 64 KiB", async () => {
    const http = createHttpServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(Buffer.alloc(2 * 1024 * 1024, 0x20));
    });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
    const res = await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/`);
    let biggest = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) biggest = Math.max(biggest, part.length);
    http.close();
    assert.ok(biggest > 64 * 1024, `fixed: reads are at most ${biggest} bytes; the slicing fetch (useSlicedProviderReads in server/runtime-quirks.ts) may go`);
  });

  test("event-loop-delay: monitorEventLoopDelay samples exclude the resolution interval", async () => {
    const h = monitorEventLoopDelay({ resolution: 10 });
    h.enable();
    const started = performance.now();
    while (h.count < LOOP_PROBE_SAMPLES && performance.now() - started < 10_000) await new Promise((r) => setTimeout(r, 10));
    h.disable();
    assert.ok(h.count >= LOOP_PROBE_SAMPLES, `the histogram recorded only ${h.count} samples in 10 s`);
    // The probe's own judgement, by the quickest sample: a busy machine's lateness alone can lift
    // the median past the interval, never the quickest of 20.
    assert.equal(samplesSpanIntervals({ count: h.count, min: h.min }, 10), false, `fixed: the quickest sample, ${h.min / 1e6} ms, includes the interval; the drift sampler in server/runtime-quirks.ts may go`);
  });
});

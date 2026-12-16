#!/usr/bin/env node
// typecheck: the repo's whole type check, output-free when it passes (`pnpm run typecheck` and Build's
// first step run it under scripts/checked.mjs). Builtins only.
//
//   node scripts/typecheck.mjs
//
// It runs the pinned TypeScript (this checkout's node_modules) on both projects at once:
// tsconfig.json (server, src, shared) and tsconfig.tools.json (pi-config, scripts). Each project's
// output is printed whole once it ends, so the two never interleave. It exits 0 only when both pass.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const PROJECTS = ["tsconfig.json", "tsconfig.tools.json"];

let tsc;
try {
  tsc = createRequire(path.join(ROOT, "package.json")).resolve("typescript/bin/tsc");
} catch {
  console.error("typecheck.mjs: no TypeScript in this checkout's node_modules (run pnpm install --frozen-lockfile)");
  process.exit(127);
}

// The whole project no longer fits Node's default heap (about 4.3 GB). First, so a size already in NODE_OPTIONS wins.
const env = { ...process.env, NODE_OPTIONS: `--max-old-space-size=8192 ${process.env.NODE_OPTIONS ?? ""}`.trim() };

const runs = PROJECTS.map(
  (project) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [tsc, "--noEmit", "-p", path.join(ROOT, project)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
      const out = [];
      child.stdout.on("data", (b) => out.push(b));
      child.stderr.on("data", (b) => out.push(b));
      for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => child.kill(sig));
      child.on("error", (e) => resolve({ project, code: 127, text: `typecheck.mjs: ${project}: ${e.message}\n` }));
      child.on("close", (code, signal) => resolve({ project, code: signal ? 1 : (code ?? 1), text: Buffer.concat(out).toString() }));
    }),
);

let failed = false;
for (const run of runs) {
  const { project, code, text } = await run;
  if (text) process.stdout.write(text);
  if (code !== 0) {
    failed = true;
    console.error(`typecheck.mjs: ${project} failed (exit ${code})`);
  }
}
process.exit(failed ? 1 : 0);

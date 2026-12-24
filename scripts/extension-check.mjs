#!/usr/bin/env node
// Whether a Sova extension is ready to be shared or brought into Sova: what ties it to one computer or folder, and what
// would lose saved work. Built-ins and Sova's own rules only, on Node 22.19 or later or Bun, with no Sova running.
//
//   node scripts/extension-check.mjs <extension's folder> [--last <folder>] [--ask <path>]…
//        [--landing "<command>" [--passes <project folder>] [--stops <project folder>]]
//
// It runs the extension's program as you, with no sandbox, in throwaway copies (extension-check/copies.mjs). Exit 0:
// nothing to fix in what it checked. 1: something to fix. 2: it couldn't judge, never read as ready.
//
// Only this file loads on an older Node, which can't read Sova's own rules (.ts): it has to say so, and end with 2.
try {
  await import("./extension-check/main.mjs");
} catch (err) {
  const old = err?.code === "ERR_UNKNOWN_FILE_EXTENSION" || err?.code === "ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING" || err instanceof SyntaxError;
  process.stderr.write(`Couldn't judge: ${old ? `this check needs Node 22.19 or later, or Bun. This is Node ${process.versions.node}.` : (err?.stack ?? err)}\n`);
  process.exitCode = 2;
}

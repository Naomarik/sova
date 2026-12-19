/**
 * What a screen's proof files register at run time, without running the proofs: each screen proof file's
 * top-level code is executed in a sandbox where `proveScreen` records the call it would make (and every other
 * import is a stand-in). A dead call (`if (false) await proveScreen(...)`), a function never called, a comment or
 * a substring in a string registers nothing; only a top-level call that actually runs is counted.
 * Used by bindings.test.ts: every screen with a bound action must register at least one button proof at run time,
 * and every split part must have a live proveScreen call. Test code only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

export interface RuntimeProofCall {
  file: string;
  screen: string;
  part: number | undefined;
  only: readonly string[] | undefined;
}

let cached: Promise<readonly RuntimeProofCall[]> | null = null;

/** The `proveScreen` calls the proof files make at run time (top-level executed once, cached). */
export function runtimeProofCalls(): Promise<readonly RuntimeProofCall[]> {
  cached ??= evaluateProofCalls();
  return cached;
}

async function evaluateProofCalls(): Promise<readonly RuntimeProofCall[]> {
  const calls: RuntimeProofCall[] = [];
  const dir = import.meta.dirname;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".test.ts") && f !== "bindings.test.ts").sort()) {
    const source = readFileSync(join(dir, file), "utf8");
    if (!source.includes("proveScreen")) continue;
    // Strip TypeScript syntax, drop the static imports (the sandbox provides the few globals proof files use:
    // assert, after, before, test), and turn dynamic imports into the sandbox's __import.
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }, fileName: file }).outputText;
    const sf = ts.createSourceFile(file, js, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const parts: string[] = [];
    let at = 0;
    for (const st of sf.statements) if (ts.isImportDeclaration(st) || ts.isImportEqualsDeclaration(st)) {
      parts.push(js.slice(at, st.getStart(sf)));
      at = st.getEnd();
    }
    parts.push(js.slice(at));
    const body = parts.join("\n").replace(/\bimport\(/g, "__import(");
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (...args: string[]) => (...values: unknown[]) => Promise<void>;
    // A stand-in for any imported helper: callable, iterable (one sentinel when spread) and property-readable.
    const UNKNOWN = "__proof_registration_unknown__";
    const stand: unknown = new Proxy(function () {}, {
      get: (_t, prop) => (prop === "then" ? undefined : prop === Symbol.iterator ? function* () { yield UNKNOWN; } : stand),
      apply: () => stand,
    });
    const __import = async (spec: string): Promise<unknown> =>
      String(spec).includes("screen-proof.test.helper")
        ? {
            proveScreen: async (...args: unknown[]) => {
              const only = (args[3] as { only?: unknown } | undefined)?.only;
              calls.push({
                file: `server/settings-proof/${file}`,
                screen: String(args[0]),
                part: typeof args[1] === "number" ? args[1] : undefined,
                only: Array.isArray(only) ? only.map(String) : undefined,
              });
            },
          }
        : stand;
    const noop = () => {};
    const assertStub = new Proxy(noop, { get: () => noop });
    const fetchBefore = globalThis.fetch;
    try {
      const run = new AsyncFunction("assert", "after", "before", "test", "__import", "__calls", `return (async () => {\n${body}\n})()`);
      await run(assertStub, noop, noop, noop, __import, calls);
    } catch (err) {
      throw new Error(`proof-registration: ${file} could not be evaluated at run time: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      globalThis.fetch = fetchBefore;
    }
  }
  return calls;
}

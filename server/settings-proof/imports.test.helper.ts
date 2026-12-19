// The imports a source's text makes, in every form, for the read-point scans (server/settings-proof/read-point-*.test.ts):
// a scan that read only `import { … } from` let `import * as`, a re-export and a dynamic import through.

/**
 * The names an import or re-export clause takes: each `{ a, type b as c }` name, `*` for a namespace or `export *`,
 * `default` for a default import. A bare or dynamic import takes `*`.
 */
export function clauseNames(clause: string): string[] {
  const braces = /\{([^}]*)\}/.exec(clause);
  const named = braces ? braces[1]!.split(",").map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!).filter(Boolean) : [];
  const rest = clause.replace(/\{[^}]*\}/, "").replace(/^\s*type\b/, "");
  return [...named, ...(rest.includes("*") ? ["*"] : []), ...(/^\s*[A-Za-z_$][\w$]*\s*(,|$)/.test(rest) ? ["default"] : [])];
}
/** Every module a source's text imports or re-exports, in any form, with the names it takes. */
export function importsOf(text: string): { spec: string; names: string[] }[] {
  return [
    ...[...text.matchAll(/(?:^|[;\s])(?:import|export)\s+((?:type\s+)?[^'";]*?)\s*from\s*["']([^"']+)["']/g)].map((m) => ({ spec: m[2]!, names: clauseNames(m[1]!) })),
    ...[...text.matchAll(/(?:^|[;\s])import\s*["']([^"']+)["']/g)].map((m) => ({ spec: m[1]!, names: ["*"] })),
    ...[...text.matchAll(/\bimport\s*\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => ({ spec: m[1]!, names: ["*"] })),
  ];
}

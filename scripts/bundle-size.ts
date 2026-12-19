#!/usr/bin/env -S node --import tsx
// The first-load size guard: the whole request set a cold first paint needs, gzipped. It is the
// entry script, every chunk the entry statically imports (vendor chunks included), and every
// script/stylesheet index.html names. The build emits that set in assets/sova-chunks.json
// (vite.config.ts's sova-client-assets), so vendor splitting cannot hide bytes from the guard.
//
//   node --import tsx scripts/bundle-size.ts [dist]
//
// pnpm run build runs it after the app build; a first load over the limit fails the build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import ts from "typescript";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { sharedPageBudgetCheck } from "../src/lib/settings-kit/page-budget";

/** The measured first load on this branch (955,589 B gzipped) + 5%: 1,003,369 B. */
export const FIRST_LOAD_LIMIT = 1_003_369;

export interface FirstLoadEntry {
  file: string;
  raw: number;
  gzip: number;
}

export interface FirstLoad {
  files: FirstLoadEntry[];
  raw: number;
  gzip: number;
}

const ASSET = /^\/assets\/[^"]+\.(?:js|css)$/;

/** The first load's files, root-relative as index.html and the build manifest name them. */
export function firstLoadFiles(dist: string): string[] {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const files = new Set<string>();
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)) files.add(match[1]!);
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (existsSync(manifest)) {
    const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { first?: unknown };
    if (Array.isArray(parsed.first)) for (const file of parsed.first) if (typeof file === "string" && ASSET.test(file)) files.add(file);
  }
  return [...files].sort();
}

/** Raw and gzipped bytes of each file, and of the set. A named file that isn't there is an error. */
export function measureFirstLoad(dist: string): FirstLoad {
  const files = firstLoadFiles(dist).map((file) => {
    const path = join(dist, file.replace(/^\//, ""));
    const bytes = readFileSync(path);
    return { file, raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
  });
  return { files, raw: files.reduce((sum, f) => sum + f.raw, 0), gzip: files.reduce((sum, f) => sum + f.gzip, 0) };
}

/** The Settings frame (the dialog's own chunk, what it imports that the first load doesn't hold, and their CSS),
    gzipped: the head, rail, footer and find box's trigger, never a screen. */
export const SETTINGS_FRAME_LIMIT = 20 * 1024;
/** Each chunk the frame loads later (a screen's panel, the find box's index), with what it imports that neither the
    first load nor the frame holds, gzipped. */
export const SETTINGS_LATER_LIMIT = 40 * 1024;
/** The find box's index, loaded on the box's first open (or its trigger's hover or focus): every screen's declarations
    and Kit's pages, so it has a limit of its own. Measured as the files it adds, each gzipped on its own as it is
    served (34 KB as one stream when this was set, 43 KB as its 34 files). */
export const SETTINGS_FIND_LIMIT = 48 * 1024;
export const SETTINGS_FIND_MODULE = "src/lib/settings/find-index.ts";
/** Named per-screen size rulings above SETTINGS_LATER_LIMIT: one screen only, with the user's choice and its reason.
    User size ruling A (2026-12-19): Claude's key box stays drawn as soon as the part opens; Accounts' limit for what
    loads on open is 43 KB. Ruling measured 42.05 KB = entry 27.79 + Claude closure 14.25; current 42.09 KB = entry
    28.03 + Claude closure 14.08; floor 19.64 (kit page 15.03); the default Claude part is the heaviest. Every other
    screen stays at SETTINGS_LATER_LIMIT (40 KB). */
export const SCREEN_SIZE_RULINGS: readonly { screen: string; limit: number; reason: string }[] = [
  {
    screen: "accounts",
    limit: 43 * 1024,
    reason: "User size ruling A (2026-12-19): Claude's key box stays drawn as soon as the part opens; Accounts' limit for what loads on open is 43 KB (ruling measured 42.05 KB = entry 27.79 + Claude closure 14.25; current 42.09 KB = entry 28.03 + Claude closure 14.08; floor 19.64, kit page 15.03; the default Claude part is the heaviest).",
  },
];
/** The only screen rulings authorized: another screen, or any other limit, is refused when the build is measured. */
const AUTHORIZED_SCREEN_RULINGS: Readonly<Record<string, number>> = { accounts: 43 * 1024 };

/** Problems with the per-screen size rulings: only the authorized ruling may go above the default limit, at its exact limit. */
export function screenRulingProblems(rulings: readonly { screen: string; limit: number; reason: string }[] = SCREEN_SIZE_RULINGS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of rulings) {
    if (seen.has(r.screen)) problems.push(`screen size ruling for ${r.screen} is listed twice`);
    seen.add(r.screen);
    const allowed = AUTHORIZED_SCREEN_RULINGS[r.screen];
    if (allowed === undefined)
      problems.push(`screen size ruling for ${r.screen} (${r.limit / 1024} KB) is not authorized: only accounts (43 KB, user size ruling A) may go above ${SETTINGS_LATER_LIMIT / 1024} KB; every other screen stays at ${SETTINGS_LATER_LIMIT / 1024} KB`);
    else if (r.limit !== allowed) problems.push(`screen size ruling for ${r.screen} is ${r.limit / 1024} KB, not its authorized ${allowed / 1024} KB`);
    if (!r.reason.trim()) problems.push(`screen size ruling for ${r.screen} has no reason`);
  }
  return problems;
}

/** The open-load limit for one later chunk: the find index's own, a named screen ruling's, else the default. */
export function laterLimitFor(chunk: { name: string; screen?: string }): number {
  if (chunk.name === SETTINGS_FIND_MODULE) return SETTINGS_FIND_LIMIT;
  return (chunk.screen ? SCREEN_SIZE_RULINGS.find((r) => r.screen === chunk.screen)?.limit : undefined) ?? SETTINGS_LATER_LIMIT;
}
/** The module the Settings frame's chunk is named for. */
export const SETTINGS_FRAME_MODULE = "src/components/SettingsDialog.tsx";
/** The find box's fact readers; the frame loads them lazily, so a screen's new probe-fact reader never grows its chunk. */
export const FIND_FACTS_MODULE = "src/lib/settings/find-facts.ts";

interface ChunkNode {
  module: string | null;
  modules?: string[];
  imports: string[];
  dynamic: string[];
  css: string[];
}

export interface ChunkCost {
  /** The source module the chunk is named for, else its file. */
  name: string;
  files: string[];
  gzip: number;
}

export interface LaterCost extends ChunkCost {
  /** The Settings screen this entry measures, when the screen loader maps the entry to one. */
  screen?: string;
  /** The entry chunk(s) and every chunk they statically import, less what is already loaded. */
  entry: ChunkCost;
  /** The chunks loaded by import() on mount (recursively), less the entry and what is already loaded. */
  onMount: ChunkCost;
}

export interface SettingsLoad {
  frame: ChunkCost;
  later: LaterCost[];
}

/** A dynamic import's target source, marker and whether the call sits at module scope. */
type SourceMarker =
  | { kind: "normal" }
  | { kind: "user-action" }
  | { kind: "on-open"; group: string }
  | { kind: "invalid-on-open" }
  | { kind: "invalid-user-action" };

interface SourceDynamicImport {
  spec: string;
  marker: SourceMarker;
  moduleScope: boolean;
}

/** Reads a dynamic import's comments between the import keyword and its specifier. Only a block comment whose whole
    trimmed body is `user-action`, placed after `import(` and before the specifier, is the user-action marker; a
    near-miss containing both "user" and "action" (including a line comment) is invalid. An on-open one-of marker is
    a block comment whose body is `on-open: one-of <group>`. */
function sourceMarkerOf(between: string): SourceMarker {
  const open = between.indexOf("(");
  let exactUser = false;
  let nearMissUser = false;
  let onOpenAttempt = false;
  let onOpenGroup: string | null = null;
  const comment = /\/\*([\s\S]*?)\*\/|\/\/[^\r\n]*/g;
  for (let match = comment.exec(between); match; match = comment.exec(between)) {
    const block = match[0].startsWith("/*");
    const body = block ? match[1]! : match[0].slice(2);
    const placedInside = open >= 0 && match.index > open;
    if (block && placedInside && body.trim() === "user-action") exactUser = true;
    else if (/user/i.test(body) && /action/i.test(body)) nearMissUser = true;
    if (/on-open/.test(body)) {
      onOpenAttempt = true;
      if (block && placedInside) {
        const group = /^\s*on-open:\s*one-of\s+([A-Za-z0-9][A-Za-z0-9_.-]*)\s*$/.exec(body);
        if (group) onOpenGroup = group[1]!;
      }
    }
  }
  if (nearMissUser) return { kind: "invalid-user-action" };
  if (exactUser) return { kind: "user-action" };
  if (onOpenAttempt) return onOpenGroup ? { kind: "on-open", group: onOpenGroup } : { kind: "invalid-on-open" };
  return { kind: "normal" };
}

/** Reads a source module's dynamic import calls, with their marker and whether each sits outside every function,
    arrow and method body. Every import() counts toward a screen's on-open cost unless its call carries the exact
    user-action block comment (inside a function) or belongs to an on-open one-of group. */
function sourceDynamicImports(file: string, text: string): SourceDynamicImport[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const out: SourceDynamicImport[] = [];
  const visit = (node: ts.Node, inFunction: boolean): void => {
    const inside = inFunction || ts.isFunctionLike(node);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) {
        const between = text.slice(node.expression.end, arg.getStart(sf));
        out.push({ spec: arg.text, marker: sourceMarkerOf(between), moduleScope: !inside });
      }
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(sf, false);
  return out;
}

function moduleChunksOf(graph: Record<string, ChunkNode>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (module: string | null | undefined, chunk: string) => {
    if (!module) return;
    let set = map.get(module);
    if (!set) map.set(module, (set = new Set()));
    set.add(chunk);
  };
  for (const [chunk, node] of Object.entries(graph)) {
    add(node.module, chunk);
    for (const module of node.modules ?? []) add(module, chunk);
  }
  return map;
}

/** Resolve a relative source specifier to a repo module that exists in the build graph. */
function resolveSourceModule(importer: string, spec: string, moduleChunks: Map<string, Set<string>>): string | null {
  const clean = spec.split("?")[0]!;
  if (!clean.startsWith(".")) return moduleChunks.has(clean) ? clean : null;
  const base = posix.normalize(posix.join(posix.dirname(importer), clean));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (moduleChunks.has(candidate)) return candidate;
  }
  return null;
}

/** The registry's shape: each on-open one-of group name mapped to the repo-relative exclusivity test that proves at
    most one member of the group mounts at a time and that references the group name. */
const ON_OPEN_GROUPS_FILE = "scripts/on-open-groups.json";
/** The registry's shape: each user-action import "<file>:<specifier>" mapped to the repo-relative test that mounts
    the screen, shows the chunk is not requested on open, and shows it requested after the named click. */
const USER_ACTION_IMPORTS_FILE = "scripts/user-action-imports.json";
const USER_ACTION_MARKER = "/* user-action */";

function referencesGroup(text: string, group: string): boolean {
  const escaped = group.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}([^A-Za-z0-9_-]|$)`).test(text);
}

interface DynamicEdges {
  /** Dynamic targets each chunk loads only on a user action: every import() call leading there is marked user-action. */
  userAction: Map<string, Set<string>>;
  /** Dynamic targets each chunk loads as one member of an on-open one-of group. */
  oneOf: Map<string, Map<string, string>>;
  problems: string[];
}

function readRegistryObject(sourceRoot: string, fileName: string, what: string, problems: string[]): Record<string, unknown> {
  const path = join(sourceRoot, fileName);
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
    return parsed as Record<string, unknown>;
  } catch (err) {
    problems.push(`${fileName} is not a JSON object ${what}: ${err instanceof Error ? err.message : String(err)}`);
    return {};
  }
}

/** Classifies every dynamic import edge by its source marker, and checks each on-open group and user-action import
    against its registry and test. Unmarked (or unresolved) imports count toward on-open; a user-action marker at
    module scope or with a near-miss spelling is red; group membership needs a registered exclusivity test. */
function dynamicEdges(graph: Record<string, ChunkNode>, moduleChunks: Map<string, Set<string>>, sourceRoot: string): DynamicEdges {
  const userAction = new Map<string, Set<string>>();
  const oneOf = new Map<string, Map<string, string>>();
  const problems: string[] = [];
  const usedGroups = new Set<string>();
  const usedUserActions = new Map<string, { spec: string }>();
  for (const [chunk, node] of Object.entries(graph)) {
    const dynamic = new Set(node.dynamic ?? []);
    if (dynamic.size === 0) continue;
    const normal = new Set<string>();
    const action = new Set<string>();
    const grouped = new Map<string, Set<string>>();
    const modules = [...new Set([node.module, ...(node.modules ?? [])].filter((m): m is string => typeof m === "string"))];
    for (const importer of modules) {
      let text: string;
      try {
        text = readFileSync(join(sourceRoot, importer), "utf8");
      } catch {
        continue;
      }
      for (const imp of sourceDynamicImports(importer, text)) {
        if (imp.marker.kind === "invalid-user-action") {
          problems.push(`near-miss user-action marker in ${importer} for "${imp.spec}": use the exact block comment ${USER_ACTION_MARKER} between the import keyword and the specifier (no other words, hyphens or line comment)`);
          continue;
        }
        if (imp.marker.kind === "invalid-on-open") {
          problems.push(`unknown group in an on-open marker in ${importer}: write a block comment "on-open: one-of <group>" before the specifier, with a group registered in ${ON_OPEN_GROUPS_FILE}`);
          continue;
        }
        if (imp.marker.kind === "user-action") {
          const key = `${importer}:${imp.spec}`;
          if (!usedUserActions.has(key)) usedUserActions.set(key, { spec: imp.spec });
          if (imp.moduleScope) {
            problems.push(`user-action marker on a module-scope import "${imp.spec}" in ${importer}: move the import into a function, arrow or method body that runs on the user action (an import at module scope loads with the module)`);
          }
        }
        const resolved = resolveSourceModule(importer, imp.spec, moduleChunks);
        if (!resolved) continue;
        for (const target of moduleChunks.get(resolved) ?? []) {
          if (!dynamic.has(target)) continue;
          if (imp.marker.kind === "user-action") action.add(target);
          else if (imp.marker.kind === "on-open") {
            usedGroups.add(imp.marker.group);
            let set = grouped.get(target);
            if (!set) grouped.set(target, (set = new Set()));
            set.add(imp.marker.group);
          } else normal.add(target);
        }
      }
    }
    const onlyOnAction = new Set([...action].filter((target) => !normal.has(target)));
    if (onlyOnAction.size) userAction.set(chunk, onlyOnAction);
    const groupMap = new Map<string, string>();
    for (const [target, groups] of grouped) {
      if (normal.has(target) || onlyOnAction.has(target)) continue;
      const [group] = [...groups].sort();
      if (groups.size > 1) {
        problems.push(`dynamic import target ${target} is marked in more than one on-open one-of group (${[...groups].sort().join(", ")}) in ${chunk}: an import belongs to one group`);
      }
      if (group) groupMap.set(target, group);
    }
    if (groupMap.size) oneOf.set(chunk, groupMap);
  }
  const registry = readRegistryObject(sourceRoot, ON_OPEN_GROUPS_FILE, "mapping group names to test paths", problems);
  for (const group of [...usedGroups].sort()) {
    const test = registry[group];
    if (typeof test !== "string" || !test.trim()) {
      problems.push(`on-open group "${group}" is not registered: add "${group}": "<repo-relative test file>" to ${ON_OPEN_GROUPS_FILE} and make that exclusivity test reference "${group}"`);
      continue;
    }
    const testPath = join(sourceRoot, test);
    if (!existsSync(testPath)) {
      problems.push(`on-open group "${group}" test file "${test}" does not exist: add the exclusivity test proving at most one "${group}" member mounts at a time, or fix its path in ${ON_OPEN_GROUPS_FILE}`);
      continue;
    }
    let testText = "";
    try {
      testText = readFileSync(testPath, "utf8");
    } catch {
      /* treated as not referencing the group */
    }
    if (!referencesGroup(testText, group)) {
      problems.push(`on-open group "${group}" test file "${test}" does not reference "${group}": the test must name the group it proves exclusive`);
    }
  }
  const userRegistry = readRegistryObject(sourceRoot, USER_ACTION_IMPORTS_FILE, 'mapping "<file>:<specifier>" to test paths', problems);
  const usedEntries = [...usedUserActions.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [key, info] of usedEntries) {
    const test = userRegistry[key];
    if (typeof test !== "string" || !test.trim()) {
      problems.push(`user-action import "${key}" is not registered: add "${key}": "<repo-relative test file>" to ${USER_ACTION_IMPORTS_FILE}; the test must mount the screen, show the chunk is not requested on open and is requested after the named click`);
      continue;
    }
    const testPath = join(sourceRoot, test);
    if (!existsSync(testPath)) {
      problems.push(`user-action import "${key}" test file "${test}" does not exist: add the test that mounts the screen, shows the chunk is not requested on open and is requested after the named click, or fix its path in ${USER_ACTION_IMPORTS_FILE}`);
      continue;
    }
    let testText = "";
    try {
      testText = readFileSync(testPath, "utf8");
    } catch {
      /* treated as not referencing the specifier */
    }
    if (!testText.includes(info.spec)) {
      problems.push(`user-action import "${key}" test file "${test}" does not reference the specifier "${info.spec}": make the test name the specifier in its open/click check`);
    }
  }
  for (const key of Object.keys(userRegistry).sort()) {
    if (!usedUserActions.has(key)) problems.push(`user-action registry entry "${key}" no longer matches an import marked user-action in the build: remove it from ${USER_ACTION_IMPORTS_FILE} or restore the marker on that import`);
  }
  return { userAction, oneOf, problems };
}

/** The Settings screen loader's direct imports per screen: everything the screen loads when its tab opens. */
function screenEntryModules(sourceRoot: string, moduleChunks: Map<string, Set<string>>): { screen: string; chunks: string[] }[] | null {
  const file = join(sourceRoot, "src/components/settings/screens.tsx");
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf8");
  const importer = "src/components/settings/screens.tsx";
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = false;
  const out: { screen: string; chunks: string[] }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "SCREEN_CHUNKS" &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      found = true;
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const screen = ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name) ? prop.name.text : null;
        if (!screen) continue;
        const chunks = new Set<string>();
        const collect = (n: ts.Node): void => {
          if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
            const arg = n.arguments[0];
            if (arg && ts.isStringLiteralLike(arg)) {
              const module = resolveSourceModule(importer, arg.text, moduleChunks);
              if (module) for (const chunk of moduleChunks.get(module) ?? []) chunks.add(chunk);
            }
          }
          ts.forEachChild(n, collect);
        };
        collect(prop.initializer);
        if (chunks.size) out.push({ screen, chunks: [...chunks].sort() });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found ? out : null;
}

/** The Settings frame and each screen or chunk it loads later, measured by everything it loads when it opens:
    its entry chunk and static imports, plus every import() made on mount (every dynamic import unless marked
    user-action; an `on-open: one-of <group>` group counts its largest member, not the sum), recursively, each file
    counted once. Throws when an on-open group marker is unknown, unregistered, or lacks its exclusivity test.
    Absent when the build's manifest has no chunk graph or no Settings frame chunk. `sourceRoot` is where the
    sources live (the repo root by default). */
export function measureSettings(dist: string, sourceRoot = process.cwd()): SettingsLoad | null {
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifest)) return null;
  const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNode> }).graph;
  if (!graph) return null;
  const root = Object.keys(graph).find((f) => graph[f]!.module === SETTINGS_FRAME_MODULE);
  if (!root) return null;
  const sizes = new Map<string, number>();
  const gz = (file: string) => {
    let n = sizes.get(file);
    if (n === undefined) sizes.set(file, (n = gzipSync(readFileSync(join(dist, file.replace(/^\//, ""))), { level: 9 }).length));
    return n;
  };
  /** A chunk, every chunk it statically imports, and their CSS, less what `have` already holds. */
  const closure = (start: string, have: ReadonlySet<string>): string[] => {
    const out = new Set<string>();
    const visit = (file: string) => {
      if (out.has(file) || have.has(file)) return;
      out.add(file);
      const node = graph[file];
      for (const css of node?.css ?? []) if (!have.has(css)) out.add(css);
      for (const next of node?.imports ?? []) visit(next);
    };
    visit(start);
    return [...out].sort();
  };
  const cost = (name: string, files: string[]): ChunkCost => ({ name, files, gzip: files.reduce((n, f) => n + gz(f), 0) });
  const first = new Set(firstLoadFiles(dist));
  const frameFiles = closure(root, first);
  const loaded = new Set([...first, ...frameFiles]);
  const moduleChunks = moduleChunksOf(graph);
  const edges = dynamicEdges(graph, moduleChunks, sourceRoot);
  if (edges.problems.length) throw new Error(edges.problems.join("; "));
  const rulingProblems = screenRulingProblems();
  if (rulingProblems.length) throw new Error(rulingProblems.join("; "));
  /** A screen's on-open closure from these chunks: static imports, unmarked import()s and each on-open one-of
      group's largest member (with its own static and on-mount closure), recursively, each file counted once. */
  const openFiles = (starts: readonly string[], activeGroups: ReadonlySet<string> = new Set(), have: ReadonlySet<string> = loaded): string[] => {
    const files = new Set<string>();
    const chunks = new Set<string>();
    const groupCandidates = new Map<string, Set<string>>();
    const visit = (file: string) => {
      if (chunks.has(file) || have.has(file)) return;
      chunks.add(file);
      files.add(file);
      const node = graph[file];
      if (!node) return;
      for (const css of node.css ?? []) if (!have.has(css)) files.add(css);
      for (const next of node.imports ?? []) visit(next);
      const onAction = edges.userAction.get(file);
      const groupMap = edges.oneOf.get(file);
      for (const next of node.dynamic ?? []) {
        if (onAction?.has(next)) continue;
        const group = groupMap?.get(next);
        if (group && !activeGroups.has(group)) {
          let set = groupCandidates.get(group);
          if (!set) groupCandidates.set(group, (set = new Set()));
          set.add(next);
        } else visit(next);
      }
    };
    for (const start of starts) visit(start);
    for (const [group, candidates] of groupCandidates) {
      if (activeGroups.has(group)) continue;
      const nextActive = new Set([...activeGroups, group]);
      let bestFiles: string[] | null = null;
      let bestGzip = -1;
      let bestTarget = "";
      for (const target of [...candidates].sort()) {
        // The member adds only what is not already counted: its static import back to the entry chunk must not
        // walk the entry chunk's own imports and on-open groups again (that would count every member).
        const memberFiles = openFiles([target], nextActive, new Set([...have, ...chunks, ...files]));
        const memberGzip = memberFiles.reduce((n, f) => n + gz(f), 0);
        if (memberGzip > bestGzip || (memberGzip === bestGzip && target < bestTarget)) {
          bestGzip = memberGzip;
          bestFiles = memberFiles;
          bestTarget = target;
        }
      }
      for (const file of bestFiles ?? []) files.add(file);
    }
    return [...files].sort();
  };
  const dynamicRoots = [...new Set(frameFiles.flatMap((f) => graph[f]?.dynamic ?? []))].filter((f) => !loaded.has(f) && graph[f]);
  const screens = screenEntryModules(sourceRoot, moduleChunks);
  const assigned = new Set<string>();
  const groups: { name: string; screen?: string; roots: string[] }[] = [];
  if (screens) {
    for (const entry of screens) {
      const roots = entry.chunks.filter((f) => dynamicRoots.includes(f));
      if (roots.length === 0) continue;
      const first = roots[0]!;
      groups.push({ name: graph[first]?.module ?? first, screen: entry.screen, roots });
      for (const rootFile of roots) assigned.add(rootFile);
    }
  }
  for (const rootFile of dynamicRoots) if (!assigned.has(rootFile)) groups.push({ name: graph[rootFile]?.module ?? rootFile, roots: [rootFile] });
  const later: LaterCost[] = groups
    .map(({ name, screen, roots }): LaterCost => {
      const entryFiles = [...new Set(roots.flatMap((r) => closure(r, loaded)))].sort();
      const files = openFiles(roots);
      const entrySet = new Set(entryFiles);
      const onMountFiles = files.filter((file) => !entrySet.has(file));
      const entry = cost(name, entryFiles);
      const onMount = cost(name, onMountFiles);
      return { name, ...(screen ? { screen } : {}), files, gzip: entry.gzip + onMount.gzip, entry, onMount };
    })
    .sort((a, b) => b.gzip - a.gzip);
  return { frame: cost(SETTINGS_FRAME_MODULE, frameFiles), later };
}


/** The find box's fact readers that ride in the Settings frame's static closure: the frame chunk and what it imports,
    never a chunk it loads later by import(). Empty when the frame keeps the readers lazy. */
export function findFactsInFrame(dist: string): string[] {
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifest)) return [];
  const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNode> }).graph;
  if (!graph) return [];
  const root = Object.keys(graph).find((f) => graph[f]!.module === SETTINGS_FRAME_MODULE);
  if (!root) return [];
  const seen = new Set<string>();
  const found = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const node = graph[file];
    if (!node) return;
    for (const module of [node.module, ...(node.modules ?? [])]) if (module === FIND_FACTS_MODULE) found.add(FIND_FACTS_MODULE);
    for (const next of node.imports) visit(next);
  };
  visit(root);
  return [...found];
}

/** The typing fixture (server/typing-fixture/) is test-only: it must never ride in the app's build, behind a flag
    or not. Answers the production build's chunk modules and asset files that hold it: any module under
    server/typing-fixture/ (whether the chunk is named for it or folded into another chunk), a module named for it,
    or its mount marker. */
export function fixtureInBuild(dist: string): string[] {
  const found = new Set<string>();
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (existsSync(manifest)) {
    const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNode> }).graph;
    for (const node of Object.values(graph ?? {})) {
      if (!node) continue;
      for (const module of [node.module, ...(node.modules ?? [])]) {
        if (typeof module !== "string") continue;
        if (module.startsWith("server/typing-fixture/") || /typing[-_]?fixture/i.test(module)) found.add(module);
      }
    }
  }
  const assets = join(dist, "assets");
  if (existsSync(assets)) {
    for (const file of readdirSync(assets)) {
      if (!file.endsWith(".js")) continue;
      if (/__typingFixture/.test(readFileSync(join(assets, file), "utf8"))) found.add(`/assets/${file}`);
    }
  }
  return [...found].sort();
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dist = resolve(process.argv[2] ?? join(import.meta.dirname, "..", "dist"));
  const load = measureFirstLoad(dist);
  console.log(`first load: ${load.files.length} files · ${kb(load.raw)} raw · ${kb(load.gzip)} gzipped`);
  for (const f of load.files) console.log(`  ${f.file} · ${kb(f.raw)} raw · ${kb(f.gzip)} gzipped`);
  let over = false;
  if (load.gzip > FIRST_LOAD_LIMIT) {
    console.error(`bundle-size: the first load is ${kb(load.gzip)} gzipped, over the ${kb(FIRST_LOAD_LIMIT)} limit. Move the new code off the first path or raise the limit in scripts/bundle-size.ts with the reason.`);
    over = true;
  }
  let settings: SettingsLoad | null = null;
  let settingsFailed = false;
  try {
    settings = measureSettings(dist);
  } catch (err) {
    console.error(`bundle-size: ${err instanceof Error ? err.message : String(err)}`);
    over = true;
    settingsFailed = true;
  }
  if (!settings) {
    if (!settingsFailed) console.error(`bundle-size: the build names no Settings frame chunk (${SETTINGS_FRAME_MODULE} in assets/sova-chunks.json's graph), so its size can't be checked.`);
    over = true;
  } else {
    const kb1 = (n: number) => `${(n / 1024).toFixed(1)} KB`;
    console.log(`settings frame: ${kb1(settings.frame.gzip)} gzipped (limit ${kb(SETTINGS_FRAME_LIMIT)}) · ${settings.frame.files.length} files`);
    if (settings.frame.gzip > SETTINGS_FRAME_LIMIT) {
      console.error(`bundle-size: the Settings frame is ${kb1(settings.frame.gzip)} gzipped, over its ${kb(SETTINGS_FRAME_LIMIT)} limit: ${settings.frame.files.join(", ")}. Load what it gained with the screen or the find box that needs it.`);
      over = true;
    }
    for (const c of settings.later) {
      const limit = laterLimitFor(c);
      console.log(`  later: ${c.screen ? `${c.screen} · ` : ""}${c.name} · ${kb1(c.gzip)} gzipped (${kb1(c.entry.gzip)} entry + ${kb1(c.onMount.gzip)} on mount)`);
      if (c.gzip > limit) {
        const what = c.name === SETTINGS_FIND_MODULE ? "the find box's index" : c.screen ? `screen ${c.screen} (open: ${c.entry.files.length} entry files + ${c.onMount.files.length} on-mount files)` : "a chunk the Settings frame loads later";
        console.error(`bundle-size: ${c.name}'s open load is ${kb1(c.gzip)} gzipped, over the ${kb(limit)} limit for ${what}: ${c.files.join(", ")}.`);
        over = true;
      }
    }
  }
  const readers = findFactsInFrame(dist);
  if (readers.length) {
    console.error(`bundle-size: the Settings frame's chunk holds the find box's fact readers (${readers.join(", ")}): load find-facts.ts lazily so each screen's new probe-fact reader stays out of the frame chunk.`);
    over = true;
  }
  const fixtures = fixtureInBuild(dist);
  if (fixtures.length) {
    console.error(`bundle-size: the typing fixture is test-only, but the production build holds it (${fixtures.join(", ")}): keep server/typing-fixture/ out of the app's import graph.`);
    over = true;
  }
  if (!sharedPageBudgetCheck(dist)) over = true;
  if (over) process.exit(1);
}

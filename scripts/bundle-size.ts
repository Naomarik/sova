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

/** A dynamic import's target source, and whether its call is marked user-action or belongs to an on-open one-of group. */
interface SourceDynamicImport {
  spec: string;
  marker: { kind: "normal" } | { kind: "user-action" } | { kind: "one-of"; group: string } | { kind: "invalid" };
}

/** Reads a source module's dynamic import calls. Every import() counts toward a screen's on-open cost unless its
    call (between the import keyword and its specifier) carries a block-comment marker:
    - `user-action` loads only on a user action and never counts toward open;
    - `on-open: one-of <group>` is one of a mutually exclusive group that loads on open: the screen counts the
      largest member of the group (plus its own on-mount closure), not the sum of all members;
    - an on-open marker naming no valid group is an unknown-group problem (reported by dynamicEdges). */
function sourceDynamicImports(file: string, text: string): SourceDynamicImport[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const out: SourceDynamicImport[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) {
        const between = text.slice(node.expression.end, arg.getStart(sf));
        let marker: SourceDynamicImport["marker"] = { kind: "normal" };
        if (/user-action/.test(between)) marker = { kind: "user-action" };
        else if (/on-open/.test(between)) {
          const match = /\/\*\s*on-open:\s*one-of\s+([A-Za-z0-9][A-Za-z0-9_.-]*)\s*\*\//.exec(between);
          marker = match ? { kind: "one-of", group: match[1]! } : { kind: "invalid" };
        }
        out.push({ spec: arg.text, marker });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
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

/** Classifies every dynamic import edge by its source marker, and checks each on-open group against the registry.
    Unmarked (or unresolved) imports count toward on-open; a marker alone never suffices: the group must be
    registered with an existing test file that references the group name. */
function dynamicEdges(graph: Record<string, ChunkNode>, moduleChunks: Map<string, Set<string>>, sourceRoot: string): DynamicEdges {
  const userAction = new Map<string, Set<string>>();
  const oneOf = new Map<string, Map<string, string>>();
  const problems: string[] = [];
  const usedGroups = new Set<string>();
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
        if (imp.marker.kind === "invalid") {
          problems.push(`unknown group in an on-open marker in ${importer}: write a block comment "on-open: one-of <group>" before the specifier, with a group registered in ${ON_OPEN_GROUPS_FILE}`);
          continue;
        }
        const resolved = resolveSourceModule(importer, imp.spec, moduleChunks);
        if (!resolved) continue;
        for (const target of moduleChunks.get(resolved) ?? []) {
          if (!dynamic.has(target)) continue;
          if (imp.marker.kind === "user-action") action.add(target);
          else if (imp.marker.kind === "one-of") {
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
  // Validate every group marker against the registry and its exclusivity test.
  let registry: Record<string, unknown> = {};
  const regPath = join(sourceRoot, ON_OPEN_GROUPS_FILE);
  if (existsSync(regPath)) {
    try {
      const parsed = JSON.parse(readFileSync(regPath, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
      registry = parsed as Record<string, unknown>;
    } catch (err) {
      problems.push(`${ON_OPEN_GROUPS_FILE} is not a JSON object mapping group names to test paths: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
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
      const limit = c.name === SETTINGS_FIND_MODULE ? SETTINGS_FIND_LIMIT : SETTINGS_LATER_LIMIT;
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
  if (over) process.exit(1);
}

// How the installed Claude Code CLI's own model table differs from Sova's Claude catalog
// (pi-config/extensions/claude-code/catalog.ts, §app.claude-code-provider/catalog). Dev only, $0:
// it reads the CLI binary's bundled table (no model call, no network) and prints what to change. A
// compiled Claude Code (2.1.340 on) holds no table text, only its strings: then it lists the model ids
// this CLI knows and Sova doesn't ship, and the ones Sova ships that this CLI lacks.
// Sova follows the table by itself (server/claude-table.ts); this shows a person what it would see. Run with `pnpm run claude:catalog`
// (Node strips the catalog's types), or `-- --bundle <path to a claude binary>`.
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseClaudeProgram } from "../pi-config/extensions/claude-code/bundle-table.ts";
import { CLAUDE_MODELS, compareClaudeVersions, latestClaude, parseClaudeId } from "../pi-config/extensions/claude-code/catalog.ts";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** The newest installed CLI binary (the native installer keeps one file per version). */
function bundlePath() {
  const given = arg("--bundle");
  if (given) return realpathSync(given);
  const dir = join(homedir(), ".local", "share", "claude", "versions");
  const versions = readdirSync(dir).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && statSync(join(dir, v)).isFile());
  versions.sort((a, b) => a.split(".").map(Number).reduce((d, n, i) => d || n - Number(b.split(".")[i]), 0));
  if (!versions.length) throw new Error(`No Claude Code binary under ${dir}; pass --bundle <path>.`);
  return join(dir, versions.at(-1));
}

const path = bundlePath();
const parsed = parseClaudeProgram(readFileSync(path));
if (!parsed.ok) throw new Error(`Can't read this CLI's table: ${parsed.reason}`);
const lines = [];
if (parsed.table.ids) {
  const ids = new Set(parsed.table.ids);
  console.log(`Claude Code program: ${path} (version ${parsed.table.cliVersion ?? "unknown"}, compiled: ${ids.size} model ids, no fields)`);
  for (const entry of CLAUDE_MODELS) if (!ids.has(entry.id)) lines.push(`- ${entry.id} (${entry.name}): not in this CLI; Sova hides it while this Claude Code is installed`);
  const newest = new Map();
  for (const m of CLAUDE_MODELS) if (!newest.has(m.family) || compareClaudeVersions(m.version, newest.get(m.family)) > 0) newest.set(m.family, m.version);
  for (const id of ids) {
    const parts = parseClaudeId(id);
    const floor = parts && newest.get(parts.family);
    if (floor && compareClaudeVersions(parts.version, floor) > 0) lines.push(`+ ${id} (${parts.name}): this CLI knows it, the catalog doesn't; add it by hand (window, output cap and efforts from Anthropic's model page)`);
  }
  console.log(lines.length ? lines.join("\n") : "The catalog agrees with this CLI's model ids.");
  process.exit(0);
}
const { latest } = parsed.table;
const models = new Map(parsed.table.rows.map((row) => [row.id, row]));
console.log(`Claude Code bundle: ${path} (${models.size} models)`);
for (const entry of CLAUDE_MODELS) {
  const b = models.get(entry.id);
  if (!b) {
    lines.push(`- ${entry.id} (${entry.name}): not in this CLI's table`);
    continue;
  }
  if (b.name !== entry.name) lines.push(`~ ${entry.id}: name ${entry.name} → ${b.name}`);
  if (b.window !== entry.window) lines.push(`~ ${entry.id}: window ${entry.window} → ${b.window}`);
  if (b.maxOutput !== undefined && b.maxOutput !== entry.maxOutput) lines.push(`~ ${entry.id}: maxOutput ${entry.maxOutput} → ${b.maxOutput}`);
  const api = b.firstParty && b.firstParty !== entry.id ? [b.firstParty] : [];
  if (JSON.stringify(api) !== JSON.stringify(entry.apiIds)) lines.push(`~ ${entry.id}: apiIds ${JSON.stringify(entry.apiIds)} → ${JSON.stringify(api)}`);
}
for (const [family, id] of Object.entries(latest)) {
  const ours = ["opus", "sonnet", "fable", "haiku"].includes(family) ? latestClaude(family).id : undefined;
  if (ours && ours !== id) lines.push(`! ${family}: the CLI's latest is ${id}; the catalog's current is ${ours}`);
  if (!CLAUDE_MODELS.some((m) => m.id === id)) {
    const b = models.get(id);
    lines.push(`+ ${id}${b ? ` (${b.name}, window ${b.window}, maxOutput ${b.maxOutput ?? "?"}${b.firstParty && b.firstParty !== id ? `, apiIds ["${b.firstParty}"]` : ""})` : ""}: the CLI's latest ${family}, not in the catalog`);
  }
}
console.log(lines.length ? lines.join("\n") : "The catalog agrees with this CLI.");

/**
 * The Antigravity backend's hard lines that a reading of the code can hold (Google's terms §6, which the user's
 * Antigravity access depends on): no Sova code calls a Google endpoint (only the unmodified `agy` program talks to
 * Google), and the Antigravity code never touches a sign-in (no keyring, no token file, nothing that moves the sign-in
 * to a file, nothing of the user's own ~/.gemini), never presents itself as another client, and never makes a web
 * request of its own (agy is reached over its stdio, Sova's tools over a unix socket). What only running shows
 * (clientInfo, the stripped environment, no retry after a crash) is in the files beside this one.
 *
 * A scan, so each rule also proves it catches a stand-in broken the way the rule forbids.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const PRODUCT_DIRS = ["server", "shared", "src", "pi-config"];
const CODE = /\.(ts|tsx|mts|mjs|js|cjs|sh)$/;
const SKIP_DIR = new Set(["node_modules", "dist", ".cache", "tests", "testing", "fixtures", "golden"]);
const isTest = (rel: string) => /\.test\.|\.test\.helper\.|\.fixture\.|\.d\.(m?)ts$/.test(rel);

/** Every product code file under PRODUCT_DIRS (tests, fixtures and test harnesses left out), root-relative. */
function productFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIR.has(name) || name.startsWith(".")) continue;
      const abs = join(dir, name);
      const st = statSync(abs);
      if (st.isDirectory()) walk(abs);
      else if (CODE.test(name)) {
        const rel = relative(ROOT, abs);
        if (!isTest(rel)) out.push(rel);
      }
    }
  };
  for (const d of PRODUCT_DIRS) walk(join(ROOT, d));
  return out.sort();
}

/** The Antigravity backend's own code: every product file named for it. */
const isAntigravityFile = (rel: string) => /antigravity|(^|\/)agy[-._]/i.test(rel);

/** `src` without its comments (strings kept), so a comment saying what the code never does is not read as code. */
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const end = src.indexOf("*/", i + 2); i = end < 0 ? src.length : end + 2; continue; }
    out += c;
    i++;
  }
  return out;
}

/** Google hosts that serve models, sign-in or Antigravity's backend. Fonts and the browser's push service are not. */
const GOOGLE_HOST = /\b(?:[a-z0-9-]+\.)*(?:googleapis\.com|cloudcode-pa\.[a-z.]+|generativelanguage\.[a-z.]+|accounts\.google\.com|aiplatform\.[a-z.]+|googleusercontent\.com)\b/gi;
const ALLOWED_HOSTS = new Set(["fonts.googleapis.com", "fcm.googleapis.com"]);

/** Each finding is "<rule>: <match>". Applied to every product file. */
function googleHostFindings(code: string): string[] {
  return [...code.matchAll(GOOGLE_HOST)].map((m) => m[0].toLowerCase()).filter((h) => !ALLOWED_HOSTS.has(h)).map((h) => `Google endpoint: ${h}`);
}

/** What the Antigravity code itself never does (comments left out). */
const ANTIGRAVITY_RULES: Array<[string, RegExp]> = [
  ["keyring", /org\.freedesktop\.secrets|secret-tool|\bkeytar\b|libsecret|SecretService|find-generic-password|\bKeychain\b/i],
  ["sign-in file", /oauth_creds|google_accounts|credentials\.json|application_default_credentials|mcp-oauth-tokens|\btoken\.json\b/i],
  // Setting one, never naming it to withhold it: `X: …`, `X = …`, `["X"] = …` (a comparison `=== "X"` is fine).
  ["moves the sign-in to a file", /\b(?:SSH_CONNECTION|SSH_CLIENT|SSH_TTY|AGY_ACP_FORCE_FILE_STORAGE)\b["']?\]?\s*(?::|=(?!=))/],
  ["the user's own ~/.gemini", /["'`/]\.gemini\b/],
  ["poses as another client", /["'`]zed["'`]/i],
  ["a web request of its own", /\bfetch\s*\(|\bXMLHttpRequest\b|\bnode:https?\b|["'`]https?["'`]\s*\)|\bWebSocket\s*\(/],
  ["an environment dump", /JSON\.stringify\(\s*process\.env\s*\)|console\.\w+\(\s*process\.env\s*\)/],
];

function antigravityFindings(source: string): string[] {
  const code = stripComments(source);
  return ANTIGRAVITY_RULES.filter(([, re]) => re.test(code)).map(([rule]) => rule);
}

test("the rules catch code that breaks them, and not a comment that names what is never done", () => {
  assert.deepEqual(googleHostFindings(`await fetch("https://cloudcode-pa.googleapis.com/v1internal:generateContent")`), ["Google endpoint: cloudcode-pa.googleapis.com"]);
  assert.deepEqual(googleHostFindings(`const u = "https://oauth2.googleapis.com/token"`), ["Google endpoint: oauth2.googleapis.com"]);
  assert.deepEqual(googleHostFindings(`link("https://fonts.googleapis.com/css2")`), []);
  const broken: Record<string, string> = {
    keyring: `spawnSync("secret-tool", ["lookup", "service", "antigravity"])`,
    "sign-in file": `readFileSync(join(dir, "oauth_creds.json"))`,
    "moves the sign-in to a file": `env.AGY_ACP_FORCE_FILE_STORAGE = "1"`,
    "the user's own ~/.gemini": `const dir = join(homedir(), ".gemini")`,
    "poses as another client": `clientInfo: { name: "zed" }`,
    "a web request of its own": `await fetch(url)`,
    "an environment dump": `log(JSON.stringify(process.env))`,
  };
  for (const [rule, code] of Object.entries(broken)) assert.deepEqual(antigravityFindings(code), [rule], rule);
  assert.deepEqual(antigravityFindings(`// never reads ~/.gemini, never "zed", never fetch() Google\n/* no secret-tool, no oauth_creds */\nconst x = 1;`), []);
  assert.deepEqual(antigravityFindings(`const url = "a//b"; // fetch("x")\nconst flag = "--gemini-dir";`), []);
  assert.deepEqual(antigravityFindings(`if (name === "SSH_CONNECTION" || name.startsWith("AGY_ACP_")) return true;`), [], "withholding one is the point");
  for (const set of [`env["SSH_CONNECTION"] = "x"`, `spawn(agy, [], { env: { ...env, SSH_TTY: "/dev/pts/1" } })`]) assert.deepEqual(antigravityFindings(set), ["moves the sign-in to a file"], set);
});

test("no Sova code names a Google model, sign-in or Antigravity endpoint: only agy talks to Google", () => {
  const findings = productFiles().flatMap((f) => googleHostFindings(stripComments(readFileSync(join(ROOT, f), "utf8"))).map((x) => `${f}: ${x}`));
  assert.deepEqual(findings, []);
});

test("the Antigravity code never touches a sign-in, the user's ~/.gemini, another client's name, or the web", () => {
  const files = productFiles().filter(isAntigravityFile);
  assert.ok(files.includes("shared/antigravity.ts"), `the scan found the Antigravity code: ${files.join(", ")}`);
  const findings = files.flatMap((f) => antigravityFindings(readFileSync(join(ROOT, f), "utf8")).map((rule) => `${f}: ${rule}`));
  assert.deepEqual(findings, []);
});

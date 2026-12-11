// The one starter every walkthrough in scripts/e2e uses: its own private server and its own browser,
// with nothing taken from outside this checkout and the computer's installed browser.
//
//   const run = await startWalkthrough({ label: "e2e-focus" });   // { base, port, agent, browser, chromium, stop }
//   try { … } finally { await run.stop(); }
//
// Server: a private hermetic one (./self-hosted.mjs: scratch agent dir, free port, the app this
// checkout built with `pnpm run build`), unless SOVA_E2E_PORT names one already running; then
// SOVA_E2E_AGENT names its agent dir (default <checkout>/.agent). `fakeClaude` gives the private one
// scripts/fake-claude.mjs as its `claude`; `serverEnv` adds settings to it (say a quicker tick);
// `seed(agent)` writes files into its agent dir before it starts (never run for SOVA_E2E_PORT's).
// Either way the server must write its files under that agent dir, never ~/.pi.
//
// Browser: this checkout's own playwright-core, launching the installed Chrome or Chromium directly
// (a fresh temporary profile): SOVA_E2E_CHROMIUM when set, else the one the tours find
// (server/tours/browser.ts discoverTourBrowser: SOVA_TOUR_BROWSER, then chromium,
// chromium-browser, google-chrome-stable, google-chrome on PATH). SOVA_E2E_CDP, a browser already
// running (CDP URL), is used instead. `browserArgs` adds switches to the launch.
//
// Setup that fails prints why and exits 2, after stopping what it started. `stop()` closes the
// browser and stops the private server (see self-hosted.mjs); it is idempotent.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tokenHeaders } from "../sova-token.mjs";
import { selfHosted } from "./self-hosted.mjs";

const ROOT = resolve(import.meta.dirname, "../..");

const logTail = (file) => {
  try {
    return readFileSync(file, "utf8").split("\n").slice(-30).join("\n");
  } catch {
    return "(none)";
  }
};

/** The browser this computer has installed, found as the tours find theirs. */
export async function installedBrowser() {
  if (process.env.SOVA_E2E_CHROMIUM) return process.env.SOVA_E2E_CHROMIUM;
  const { discoverTourBrowser } = await import("../../server/tours/browser.ts");
  return discoverTourBrowser();
}

export async function startWalkthrough({ label = "e2e", fakeClaude = false, serverEnv = {}, browserArgs = [], seed = null } = {}) {
  let self = null;
  let browser = null;
  let stopped = null;
  const stop = () =>
    (stopped ??= (async () => {
      await browser?.close().catch(() => {});
      await self?.stop();
    })());
  const fail = async (what, err) => {
    console.error(`${what}: ${String(err?.message ?? err)}`);
    await stop();
    process.exit(2);
  };
  // A walkthrough that throws outside its checks (a fixture that won't list) still stops what this started.
  const crash = (err) => {
    console.error(err?.stack ?? String(err));
    if (self) console.error(`--- server log (last lines) ---\n${logTail(self.log)}`);
    void stop().finally(() => process.exit(1));
  };
  process.once("uncaughtException", crash);
  process.once("unhandledRejection", crash);

  if (!process.env.SOVA_E2E_PORT) self = await selfHosted({ label, fakeClaude, env: serverEnv, seed }).catch((err) => fail("self-hosted server", err));
  // The private server mints its own token; a pinned one would be refused.
  if (self) delete process.env.SOVA_TOKEN;
  const agent = self ? self.agent : resolve(process.env.SOVA_E2E_AGENT ?? join(ROOT, ".agent"));
  const port = self ? self.port : Number(process.env.SOVA_E2E_PORT);
  const base = `http://127.0.0.1:${port}`;

  const realPi = join(homedir(), ".pi");
  if (agent === realPi || agent.startsWith(realPi + "/")) await fail("preflight", `${agent} is under ~/.pi: refusing to seed the real state`);
  try {
    const r = await fetch(`${base}/api/settings/decisions`, { headers: tokenHeaders(agent) });
    if (!r.ok) throw new Error(`GET /api/settings/decisions: ${r.status}`);
    const d = await r.json();
    if (!String(d.file).startsWith(agent + "/")) throw new Error(`the server on ${port} writes ${d.file}, not into ${agent}: name its agent dir in SOVA_E2E_AGENT, or unset SOVA_E2E_PORT to host one`);
  } catch (err) {
    await fail("preflight", err);
  }

  const { chromium } = createRequire(join(ROOT, "package.json"))("playwright-core");
  try {
    if (process.env.SOVA_E2E_CDP) browser = await chromium.connectOverCDP(process.env.SOVA_E2E_CDP);
    else browser = await chromium.launch({ executablePath: await installedBrowser(), headless: true, args: ["--no-sandbox", ...browserArgs] });
  } catch (err) {
    await fail("browser", err);
  }
  return { base, port, agent, browser, chromium, self: !!self, stop };
}

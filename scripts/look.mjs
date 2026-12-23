#!/usr/bin/env node
// A picture of an extension's page inside Sova, for the agent that is building it (Development mode's reload tool and
// Create's extensions guide name this file). Any Chromium or Chrome of this computer, headless, on a profile of its own,
// over its DevTools port: nothing to install, and no sign-in, since Sova lets a browser on its own computer in.
// `chromium --screenshot` stalls on Sova's page, which never goes quiet. Runs on Node 22 or Bun.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const USAGE = `node look.mjs <address> <picture.png> [width] [height] [--click <css selector>]
  <address>  "$SOVA_URL/#/ext/<id>", or "$SOVA_URL/#/ext/<id>/<view>" for a page that shows the view its hash names (#/<view>)
  size       1280 800 unless given; 390 844 is a phone
  --click    first click this in the extension's own page, never in Sova's`;

const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const args = process.argv.slice(2);
const at = args.indexOf("--click");
const click = at < 0 ? undefined : args.splice(at, 2)[1];
const [url, out, width = "1280", height = "800"] = args;
if (!url || !out || args.length > 4 || (at >= 0 && !click) || !(+width > 0 && +height > 0)) stop(USAGE);

const name = ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find((n) => spawnSync(n, ["--version"]).status === 0);
if (!name) stop("No Chromium or Chrome here.");
const profile = mkdtempSync(join(tmpdir(), "look-"));
const browser = spawn(name, ["--headless", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { detached: true, stdio: ["ignore", "ignore", "pipe"] });
process.on("exit", () => {
  try {
    process.kill(-browser.pid, "SIGKILL"); // The browser and every process it started.
  } catch {
    // gone
  }
  rmSync(profile, { recursive: true, force: true, maxRetries: 9 });
});
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(1));
browser.on("exit", () => stop("The browser stopped."));
setTimeout(() => stop("The browser took over 30 seconds."), 30_000);

const port = await new Promise((ok) => {
  let said = "";
  browser.stderr.on("data", (d) => {
    const m = /ws:\/\/[^:]+:(\d+)/.exec((said += d));
    if (m) ok(m[1]);
  });
});
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
const socket = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((ok) => {
  socket.onopen = ok;
});
const answers = [];
socket.onmessage = (e) => {
  const m = JSON.parse(e.data);
  answers[m.id]?.(m.result ?? {});
};
const ask = (method, params) => new Promise((ok) => socket.send(JSON.stringify({ id: answers.push(ok) - 1, method, params })));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

await ask("Emulation.setDeviceMetricsOverride", { width: +width, height: +height, deviceScaleFactor: 1, mobile: +width < 600 });
const { errorText } = await ask("Page.navigate", { url });
if (errorText) stop(`Can't open it: ${errorText}`);
await wait(6000);
if (click) {
  // Only ever inside the extension's frame: Sova's own controls are the person's.
  const expression = `(() => {
    const page = document.querySelector("iframe.ext-frame")?.contentDocument;
    if (!page) return "No extension's page is open there, so nothing was clicked.";
    let el;
    try { el = page.querySelector(${JSON.stringify(click)}); } catch { return "That isn't a CSS selector, so nothing was clicked."; }
    if (!el) return "Nothing in the extension's page matches it, so nothing was clicked.";
    el.click();
    return "";
  })()`;
  const { result } = await ask("Runtime.evaluate", { expression, returnByValue: true });
  if (result?.value !== "") stop(result?.value ?? "The click failed.");
  await wait(1000);
}
writeFileSync(out, Buffer.from((await ask("Page.captureScreenshot")).data, "base64"));
process.exit();

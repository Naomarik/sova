// Run: pnpm test:int -- server/forms-voice-browser.integration.test.ts
// Settings → Voice in a real Chrome: a running ButtonRow action is aria-disabled + aria-busy, never natively
// disabled, so keyboard focus stays on its button while its POST is held (Kit 119). The /api/voice status is stubbed
// so the ready face draws with one ready model; the Repair POST is held until the focus check is done.
import assert from "node:assert/strict";
import { test } from "node:test";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser({ width: 1440, height: 960 });
const skip = h.skip;

test("Voice: a running action keeps keyboard focus on its ButtonRow (aria-disabled, never natively disabled)", { skip, timeout: 120_000 }, async () => {
  const page = h.page;
  await page.setViewportSize({ width: 1440, height: 960 });
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let done!: () => void;
  const finished = new Promise<void>((r) => (done = r));
  let posts = 0;
  const voice = {
    state: "ready",
    platform: { os: "linux", arch: "x64" },
    gpu: { backend: "cpu" },
    cpuPrebuilt: false,
    runtime: { running: true, starting: false, crashedOut: false },
    model: { id: "ggml-large-v3-turbo-q5_0", bytes: 574_000_000 },
    log: { seq: 0, lines: [] },
    models: [{ id: "ggml-large-v3-turbo-q5_0", label: "large-v3-turbo", quant: "q5_0", bytes: 574_000_000, languages: "multi", engine: "whisper", recommended: true, state: "ready", active: true, tunable: true }],
    activeModel: "ggml-large-v3-turbo-q5_0",
    devices: [],
    installed: { backend: "cpu", whisper: "whisper-server", model: "ggml-large-v3-turbo-q5_0", selftestMs: 100, selftestText: "ok", installedAt: 1 },
    device: { id: "dev-00000001", label: "Linux · Chrome", app: false, known: true, settings: { beamSize: 1, temperatureInc: 0.2, prompt: "list", vad: false, vadThreshold: 0.5, vadSpeechPadMs: 30 }, source: "default", canRevert: false },
    calibration: { sentences: [], clips: [], minClips: 4, scores: [] },
    diskBytes: 1_000_000_000,
    diskFree: 8_000_000_000,
  };
  const pattern = /\/api\/voice(?:\/|\?|$)/;
  await page.route(pattern, async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.url().includes("/api/voice/repair")) {
      posts++;
      await held;
      await route.fulfill({ status: 409, json: { error: "Repair refused." } });
      done();
      return;
    }
    if (req.method() === "GET") return route.fulfill({ json: voice });
    return route.continue();
  });
  try {
    await page.goto("about:blank");
    await page.goto(`${h.s.base}/#/settings/voice`);
    await page.locator("#settings-panel-voice .settings-page-title").waitFor({ timeout: 30_000 });
    const repair = page.locator('[data-item="voice.repair"] button');
    await repair.waitFor({ timeout: 15_000 });
    await repair.focus();
    await repair.click();
    await until("the repair POST is sent", async () => posts === 1, 10_000);
    const at = await page.evaluate(() => {
      const el = document.querySelector<HTMLButtonElement>('[data-item="voice.repair"] button')!;
      return { focused: document.activeElement === el, disabled: el.disabled, ariaDisabled: el.getAttribute("aria-disabled"), busy: el.getAttribute("aria-busy") };
    });
    assert.deepEqual(at, { focused: true, disabled: false, ariaDisabled: "true", busy: "true" });
  } finally {
    release();
    if (posts > 0) await finished;
    await page.unroute(pattern);
  }
});

// Run: pnpm test -- src/lib/settings-r2-voice.test.ts
// Rule R2's per-setting tests for Settings → Voice: generated from its declarations (shared/settings/voice.ts) and run
// through the screen's own immediate form (src/lib/settings-forms/voice.ts) over the in-process app, with the owner
// re-read from the scratch store (voice-settings: <state root>/voice/settings.json), never the GET route. No socket.
// The model switch's route (POST /api/voice/models/<id>/use) runs on the server's one voice service, made here with
// its stand-ins for the speech server's self-test (it answers at once), every catalog model's sparse file in place and
// the host probe blank, so Use This Model switches through the real route and the owner reads the new model back.
// voice.device-settings is a composite (exempt by declaration: its G3 editor is the calibration flow, saved by
// calibration's own routes; the form still holds it).
// Time (R6): 4.0-5.4 s fresh at load 85 (about 2.5-3 s quiet): about 85% is importing server/app.ts for the in-process
// app (testApp); a switch's wait polls the route a few times (milliseconds with the stand-in self-test).
import { mkdirSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

const { VoiceService, setVoiceServiceForTests } = await import("../../server/voice/service");
const { voicePaths, modelFileOf } = await import("../../server/voice/install");
const { CATALOG, VAD_MODEL } = await import("../../server/voice/pins");
const { FAKE } = await import("../../server/voice/voice-devices-test-fixtures");

/** The voice folder of whichever scratch agent dir the runner is on now, every model's sparse file placed. */
function ensurePaths() {
  const p = voicePaths();
  mkdirSync(p.models, { recursive: true });
  for (const m of [...CATALOG, VAD_MODEL]) {
    const f = modelFileOf(p, m);
    try {
      statSync(f);
    } catch {
      writeFileSync(f, "");
      truncateSync(f, m.bytes);
    }
  }
  const bin = join(p.dir, "fake-transcribe-host");
  try {
    statSync(bin);
  } catch {
    writeFileSync(bin, "");
  }
  Object.assign(process.env, { SOVA_VOICE_WHISPER_BIN: FAKE, SOVA_VOICE_WHISPER_GPU: "1", SOVA_VOICE_TRANSCRIBE_BIN: bin });
  return p;
}

const service = new VoiceService({
  paths: ensurePaths,
  probe: () => ({ platform: "linux", arch: "x64", exists: () => false, readFile: () => "ID=arch\n", list: () => [], which: (c) => (c === "cc" ? "/usr/bin/cc" : null), glibc: () => "2.41", run: () => null, cores: () => 4 }),
  selfTest: async () => ({ ms: 300, firstMs: 900, text: "Sova worktree type check", gpu: true }),
});
setVoiceServiceForTests(service);
after(() => setVoiceServiceForTests(null));

await r2Suite("voice", FORMS.voice);

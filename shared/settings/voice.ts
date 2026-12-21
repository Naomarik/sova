/**
 * Settings → Voice: dictation on this host. One file, `<voice dir>/settings.json` (server/voice/settings.ts), holds the
 * two settings: the one model the whole host dictates with, and each device's decoding settings per model (what a
 * calibration saved, or a results row the person chose); beside them the self-test record of each downloaded model,
 * the owner's own. Everything else on the screen is a button that does something on the host (set up, repair,
 * download, calibrate, delete) or what the host reports.
 */
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** The models the host may dictate with (server/voice/pins.ts CATALOG), the first the default. */
export const VOICE_MODEL_IDS = [
  "ggml-large-v3-turbo-q5_0",
  "parakeet-tdt-0.6b-v2-q8_0",
  "ggml-large-v3-turbo-q8_0",
  "ggml-large-v3-q5_0",
  "ggml-distil-large-v3.5",
  "ggml-large-v3-turbo",
] as const;

/** A button that does its work on the host, through Settings → Voice's route. */
const onHost = (note: string, module: string): Followers => [{ context: "voice", when: "at-once", note, by: ["server/voice/service.ts", module] }];

export const VOICE = screen("voice", {
  "voice.model": setting<(typeof VOICE_MODEL_IDS)[number]>({
    id: "voice.model",
    kind: "choice",
    label: "Model",
    words: ["Use This Model", "In Use", "whisper", "parakeet", "dictation", "speech to text"],
    choices: VOICE_MODEL_IDS,
    default: "ggml-large-v3-turbo-q5_0",
    store: "voice-settings",
    key: "activeModel",
    save: "immediate",
    followers: [
      { context: "voice", when: "at-once", note: "dictation and the microphone test transcribe with it: the engine starts on it", by: ["server/voice/service.ts"] },
      { context: "voice", when: "at-once", note: "setup and Repair fetch and self-test it", by: ["server/voice/install.ts"] },
      { context: "voice", when: "at-once", note: "calibration runs on it, and the model in use can't be deleted", by: ["server/voice/calibration.ts", "server/voice/models.ts"] },
    ],
  }),
  "voice.device-settings": setting<Record<string, unknown>>({
    id: "voice.device-settings",
    kind: "composite",
    label: "This device's settings",
    words: ["calibration", "decoding", "beam", "voice detection", "Use These Settings", "Revert to Previous"],
    // No device calibrated: each dictates with the defaults.
    default: {},
    // Read whole, every field checked and defaulted by its owner.
    ownerParse: true,
    store: "voice-settings",
    key: "devices",
    save: "immediate",
    parts: [
      { key: "entry", label: "Use These Settings" },
      { key: "revert", label: "Revert to Previous" },
    ],
    followers: [
      { context: "voice", when: "next-request", note: "a device's next clip is decoded with its settings for the model in use", by: ["server/voice/service.ts"] },
      { context: "voice", when: "at-once", note: "a calibration keeps its best row only when it beats the device's current settings", by: ["server/voice/calibration.ts"] },
    ],
  }),
  "voice.setup": action({
    id: "voice.setup",
    label: "Set Up Voice",
    words: ["install", "whisper.cpp", "Check Again", "Use CPU Instead", "Retry", "GPU", "CPU"],
    effects: onHost("the engine built and the model fetched and self-tested, picking up where a stopped setup left off; dictation works once it's done", "server/voice/install.ts"),
  }),
  "voice.cancel-setup": action({
    id: "voice.cancel-setup",
    label: "Cancel Setup",
    words: ["stop setup"],
    effects: onHost("setup stops; everything done so far is kept", "server/voice/install.ts"),
  }),
  "voice.repair": action({
    id: "voice.repair",
    label: "Repair",
    words: ["whisper-server", "self-test", "check files"],
    effects: onHost("every file checked again, a bad one fetched again, and the self-test run", "server/voice/install.ts"),
  }),
  "voice.uninstall": action({
    id: "voice.uninstall",
    label: "Uninstall Voice",
    words: ["remove voice", "voice folder"],
    confirm: "Uninstall voice? {The voice folder and its size} goes away: whisper.cpp, {the models on disk}, the calibration clips, and the logs. System packages stay installed.",
    effects: onHost("the voice folder goes; dictation is off until it's set up again", "server/voice/install.ts"),
  }),
  "voice.test-mic": action({
    id: "voice.test-mic",
    label: "Test Microphone",
    words: ["microphone", "Heard"],
    effects: onHost("up to 3 seconds transcribed on the host, inserted nowhere", "server/voice/runtime.ts"),
  }),
  "voice.download-model": action({
    id: "voice.download-model",
    label: "Download",
    words: ["model", "Cancel Download", "Check Again", "Retry"],
    store: "voice-settings",
    effects: onHost("the model's file fetched and checked, ready to be used", "server/voice/models.ts"),
  }),
  "voice.delete-model": action({
    id: "voice.delete-model",
    label: "Delete Model",
    words: ["model", "disk"],
    store: "voice-settings",
    confirm: "Delete {model}? Its {size} file goes away. Its calibration results stay, in case you download it again.",
    effects: onHost("the model's file goes; its calibration results stay", "server/voice/models.ts"),
  }),
  "voice.calibrate": action({
    id: "voice.calibrate",
    label: "Calibrate This Device",
    words: ["Calibrate Again", "Record Sentence", "Next Sentence", "Record Again", "Skip Sentence", "Cancel Calibration", "clips"],
    effects: onHost("this device's recorded sentences kept on the host, for a calibration", "server/voice/calibration.ts"),
  }),
  "voice.find-best": action({
    id: "voice.find-best",
    label: "Find Best Settings",
    words: ["Score This Model", "Stop Calibration", "calibration", "word error"],
    store: "voice-settings",
    effects: onHost("every setting tried on this device's clips; the best saved for the device and model when it beats the current ones", "server/voice/calibration.ts"),
  }),
  "voice.delete-clips": action({
    id: "voice.delete-clips",
    label: "Delete Clips",
    words: ["calibration clips", "recorded sentences"],
    confirm: "Delete this device's clips? Its {count} recorded {sentences} and their results go. Its saved settings stay.",
    effects: onHost("the device's clips and results go; its saved settings stay", "server/voice/calibration.ts"),
  }),
  "voice.forget-device": action({
    id: "voice.forget-device",
    label: "Forget",
    words: ["other devices", "device"],
    store: "voice-settings",
    confirm: "Forget {device}? Its settings and calibration clips go. It dictates with the defaults until it's calibrated again.",
    effects: onHost("the device's settings and clips go; it dictates with the defaults", "server/voice/calibration.ts"),
  }),
  "voice.status": fact({ id: "voice.status", label: "Voice", words: ["Ready", "engine", "Vulkan", "Metal", "CUDA", "setup steps", "log", "packages"], source: "probe" }),
  "voice.models": fact({ id: "voice.models", label: "Models", words: ["downloaded", "disk", "free space", "Recommended"], source: "probe" }),
});

// Reviewed: buttons on this screen's settings' or actions' parts that change only the page, by item id.
export const LOCAL_PARTS: Readonly<Record<string, string>> = {
  "VOI-075": "src/components/VoiceCalibration.tsx: Done dismisses an unchanged result",
  "VOI-077": "src/components/VoiceCalibration.tsx: a score row opens its clips' comparison, a read",
  "VOI-011": "src/components/VoiceSetup.tsx: Show Log and Hide Log fold the setup log",
  "VOI-015": "src/components/VoiceSetup.tsx: Copy Command copies the packages' command",
  "VOI-029": "src/components/VoiceSetup.tsx: Uninstall Voice opens the question; its Uninstall uninstalls",
  "VOI-062": "src/components/VoiceCalibration.tsx: Next Sentence shows the next sentence to read",
  "VOI-064": "src/components/VoiceCalibration.tsx: Skip Sentence moves past a sentence with no clip",
  "VOI-065": "src/components/VoiceCalibration.tsx: Cancel Calibration leaves the recording steps; clips already kept stay",
};

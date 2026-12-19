// The live-state setters and getters only click-loaded code uses (actions, writes, confirm and outcome panels):
// kept out of the screen's first chunk; they share the one live signal through stateNow/setStateKey.
import { stateNow, setStateKey } from "./merge-queue-state";

export const setBusy = (v: boolean): void => setStateKey("busy", v);
export const setConfirmBusy = (v: boolean): void => setStateKey("confirmBusy", v);
export const setSwitchBusy = (v: boolean): void => setStateKey("switchBusy", v);
export const setSwitchOutcome = (v: string | null): void => setStateKey("switchOutcome", v);
export const setSwitchRefused = (v: string | null): void => setStateKey("switchRefused", v);
export const setSetupRunning = (v: boolean): void => setStateKey("setupRunning", v);
export const setSetupOpened = (v: string | null): void => setStateKey("setupOpened", v);
export const setSetupError = (v: string | null): void => setStateKey("setupError", v);
export const setSaveError = (v: string | null): void => setStateKey("saveError", v);
export const setPendingBusy = (v: boolean): void => setStateKey("pendingBusy", v);
export const setPendingError = (v: string | null): void => setStateKey("pendingError", v);
export const switchBusyNow = (): boolean => stateNow("switchBusy");

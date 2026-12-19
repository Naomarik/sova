/**
 * Settings → Profiles' user-action chunks (Frame's user-action rule, scripts/user-action-imports.json): the Starts tab
 * body loads after the When a Chat Starts tab opens it, and the open-row worker details load after a role row's
 * toggle. Each import is the exact marked form inside a function; nothing on open loads them.
 */
import { createSignal } from "solid-js";

const [startsBody, setStartsBody] = createSignal<unknown>(null);
const [workerDetails, setWorkerDetails] = createSignal<unknown>(null);

/** The loaded Starts tab body, or null until its user action loads it. */
export const startsBodyNow = startsBody;
/** The loaded worker details body, or null until a row toggle loads it. */
export const workerDetailsNow = workerDetails;

/** Registers a loaded Starts tab body (the loader's own, or the render check's precompiled one). */
export const registerStartsBody = (component: unknown): void => void setStartsBody(() => component);
/** Registers loaded worker details (the loader's own, or the render check's precompiled one). */
export const registerWorkerDetails = (component: unknown): void => void setWorkerDetails(() => component);
/** Forgets both loaded bodies (the unit DOM test mounts a fresh screen for its second address). */
export const resetProfilesLazy = (): void => {
  setStartsBody(() => null);
  setWorkerDetails(() => null);
};

export const loadStartsBody = async () => {
  const m = await import(/* user-action */ "./profiles-starts-body");
  registerStartsBody(m.StartsView);
  return m;
};

export const loadWorkerDetails = async () => {
  const m = await import(/* user-action */ "./profiles-worker-details");
  registerWorkerDetails(m.WorkerDetails);
  return m;
};

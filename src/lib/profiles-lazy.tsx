/**
 * Settings → Profiles' user-action chunks (Frame's user-action rule, scripts/user-action-imports.json): the Starts tab
 * body loads after the When a Chat Starts tab opens it, and the open-row worker details load after a role row's
 * toggle. Each import is the exact marked form inside a function; nothing on open loads them.
 */
import { createSignal } from "solid-js";

const [startsBody, setStartsBody] = createSignal<unknown>(null);
const [workerDetails, setWorkerDetails] = createSignal<unknown>(null);
const [profilesEdits, setProfilesEdits] = createSignal<null | typeof import("./profiles-edits")>(null);
const [profilesEditHelpers, setProfilesEditHelpers] = createSignal<null | typeof import("./profiles-edit-helpers")>(null);

/** The loaded Starts tab body, or null until its user action loads it. */
export const startsBodyNow = startsBody;
/** The loaded worker details body, or null until a row toggle loads it. */
export const workerDetailsNow = workerDetails;

/** The loaded edit-part stages, or null until an edit button is first pressed. */
export const profilesEditsNow = profilesEdits;
/** The loaded click/Save helper module, or null until the click that uses it. */
export const profilesEditHelpersNow = profilesEditHelpers;
/** Registers loaded Starts tab body (the loader's own, or the render check's precompiled one). */
export const registerStartsBody = (component: unknown): void => void setStartsBody(() => component);
/** Registers loaded worker details (the loader's own, or the render check's precompiled one). */
export const registerWorkerDetails = (component: unknown): void => void setWorkerDetails(() => component);
/** Forgets every loaded user-action module (the unit DOM test mounts a fresh screen / checks each load). */
export const resetProfilesLazy = (): void => {
  setStartsBody(() => null);
  setWorkerDetails(() => null);
  setProfilesEdits(() => null);
  setProfilesEditHelpers(() => null);
};

export const loadProfilesEdits = async () => {
  const m = await import(/* user-action */ "./profiles-edits");
  setProfilesEdits(() => m);
  return m;
};

export const loadProfilesEditHelpers = async () => {
  const m = await import(/* user-action */ "./profiles-edit-helpers");
  setProfilesEditHelpers(() => m);
  return m;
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

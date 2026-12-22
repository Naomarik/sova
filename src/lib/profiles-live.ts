import { createSignal } from "solid-js";
import type { ActionBinding, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { OFF_KEY, type ProfilesListing } from "../../shared/profiles";
import type { SubagentProfilesInfo } from "../../shared/subagent-profiles";
import type { DelegateOptions, DelegateSettingsInfo, ModelInfo, WorkerChoice } from "../../shared/protocol";
import type { TeamDefaultsInfo } from "../../shared/team-defaults";
import { PROFILES } from "../../shared/settings/profiles";
import { clearProfilesRequest, profilesRequest, settingsSection, clearSettingsSection } from "./settings-nav";
import type { Cells } from "./settings-kit/cells";
import { clearActionErrors, createAction } from "./settings-kit/actions";
import { route } from "./settings-kit/http";
import { loadModels, modelList } from "./models";
import { editableDraftOf, listGroups, type ProfilesDraft } from "./profiles-settings";
import { mergedDraft } from "./profiles-parts";
import { setProfilesQuery } from "./settings-forms/profiles";
import {
  profilesCopiesNow,
  profilesLibraryNow,
  profilesListingNow,
  profilesModelsNow,
  profilesOptionsNow,
  profilesOpenRowsNow,
  profilesPickedNow,
  profilesTeamDefaultsNow,
  resetProfilesVisit,
  setProfilesActionError,
  setProfilesCopies,
  setProfilesDelegateSettings,
  setProfilesFocusSpec,
  setProfilesLibraryInfo,
  setProfilesMoreOpen,
  setProfilesListing,
  setProfilesModels,
  setProfilesOpenRows,
  setProfilesPart,
  setProfilesOptions,
  setProfilesOptionsError,
  setProfilesOptionsLoading,
  setProfilesPicked,
  setProfilesRestore,
  setProfilesTeamDefaults,
} from "./profiles-state";

/** What Settings → Profiles' live factory needs: the one form, its transport and its cells. */
export interface ProfilesLiveDeps {
  form: FormBinding<any>;
  transport: Transport;
  cells: Cells;
}

/** The screen's one live source: every read, every draft edit and the three declared actions go through it. */
export interface ProfilesLive {
  form: FormBinding<any>;
  actions: { hide: ActionBinding; approve: ActionBinding; restore: ActionBinding };
  open(): Promise<void>;
  /** Try Again: redo every side read the screen does on open, once each, without resetting the visit. */
  reload(): Promise<void>;
  close(): void;
  loadLibrary(): Promise<void>;
  loadOptions(): Promise<void>;
  currentDraft(): ProfilesDraft;
  ready(): boolean;
  pick(key: string | null): void;
  toggleRow(key: string): void;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");

const [screenCwd, setScreenCwd] = createSignal<string | null>(null);
let queryPath: string | null = null;
/** The folder the screen was last asked to read for (reactive: the Approve button follows it). */
export const profilesScreenCwd = (): string | null => screenCwd();

/** Sets the folder and chat path the screen reads for (the form's read uses the same query). */
export function setProfilesScreenQuery(cwd: string | null, path: string | null): void {
  setScreenCwd(cwd);
  queryPath = path;
  setProfilesQuery({ cwd, path });
}

/** One live factory over a form, its transport and its cells: the page uses the singleton, tests a stand-in. */
export function createProfilesLive(deps: ProfilesLiveDeps): ProfilesLive {
  const { form, transport, cells } = deps;
  /** The draft as it was read (yours and the built-ins), for the list's built-in edits and footprints. */
  const savedNow = (): ProfilesDraft | null => {
    const l = profilesListingNow();
    return l ? editableDraftOf(l.joined ?? [], l.defaultProfile?.key ?? OFF_KEY) : null;
  };
  /** What belongs to the open profile (open rows, the refused line, the focused Spec writer, action errors): cleared on switching. */
  const clearItem = (): void => {
    setProfilesOpenRows([]);
    setProfilesActionError(null);
    setProfilesFocusSpec(false);
    setProfilesMoreOpen(false);
    if (source.actions) clearActionErrors([source.actions.hide, source.actions.approve]);
  };

  /** Bumped on every visit's start and end, so an open still reading after the screen was left changes nothing. */
  let visit = 0;
  /** The delegate, team and model reads: the side reads after the library and options on open and on Try Again. */
  const readRest = async (refreshModels = false): Promise<void> => {
    const cachedModels = refreshModels ? null : modelList();
    await Promise.all([
      route<DelegateSettingsInfo>(transport, "/api/settings/delegate").then((a) => void setProfilesDelegateSettings(a.ok ? a.body : undefined)),
      route<TeamDefaultsInfo>(transport, "/api/settings/team").then((a) => void setProfilesTeamDefaults(a.ok ? a.body : undefined)),
      cachedModels
        ? Promise.resolve(setProfilesModels(cachedModels))
        : loadModels(async () => {
            const a = await route<ModelInfo[]>(transport, "/api/models");
            if (!a.ok) throw new Error(a.message);
            return a.body;
          }).then(
            (list) => void setProfilesModels(list),
            () => void setProfilesModels(null),
          ),
    ]);
  };
  const source: ProfilesLive = {
    form,
    actions: {} as ProfilesLive["actions"],
    async open() {
      const gen = ++visit;
      resetProfilesVisit();
      // The way-in: a chat's mode menu (gears, Manage Profiles…, Configure Spec) asks for a profile and a part.
      const ask = profilesRequest();
      if (ask) {
        if (ask.profile && ask.profile !== OFF_KEY && ask.profile !== "off") {
          // The opener may name the joined key, the profile's id, or its helper library ("library:<id>").
          const wire = profilesListingNow()?.joined ?? [];
          const asked = ask.profile;
          const hit = wire.find((w) => w.key === asked || w.id === asked) ?? (asked.startsWith("library:") ? wire.find((w) => w.libraryId === asked.slice("library:".length)) : undefined);
          setProfilesPicked(hit?.key ?? asked);
        }
        if (ask.part) setProfilesPart(ask.part);
        // "Configure Spec" (the section address "spec") opens the Spec writer's row, in the Models part.
        if (settingsSection() === "spec") {
          clearSettingsSection();
          setProfilesPart("models");
          setProfilesOpenRows(["spec"]);
          setProfilesFocusSpec(true);
        }
        clearProfilesRequest();
      }
      // A section address naming Starts opens that part directly (its body loads on open).
      if (settingsSection() === "starts") setProfilesPart("start");
      await Promise.all([source.loadLibrary(), source.loadOptions()]);
      if (gen !== visit) return;
      await readRest();
    },
    async reload() {
      const gen = visit;
      await Promise.all([source.loadLibrary(), source.loadOptions()]);
      if (gen !== visit) return;
      await readRest(true);
    },
    close() {
      visit++;
      resetProfilesVisit();
      clearActionErrors(Object.values(source.actions));
    },
    async loadLibrary() {
      const path = queryPath;
      const a = await route<SubagentProfilesInfo>(transport, `/api/settings/subagents${path ? `?path=${encodeURIComponent(path)}` : ""}`);
      setProfilesLibraryInfo(a.ok ? a.body : null);
    },
    async loadOptions() {
      setProfilesOptionsLoading(true);
      setProfilesOptionsError(false);
      try {
        const a = await route<DelegateOptions>(transport, "/api/settings/delegate/options");
        if (a.ok) setProfilesOptions(a.body);
        else setProfilesOptionsError(true);
      } catch {
        setProfilesOptionsError(true);
      } finally {
        setProfilesOptionsLoading(false);
      }
    },
    currentDraft() {
      const y = form.field("profiles.yours" as never).value();
      const h = form.field("profiles.helpers" as never).value();
      const d = form.field("profiles.default" as never).value() as string | null | undefined;
      return mergedDraft(y, h, d);
    },
    ready() {
      return form.loaded() && !form.saving();
    },
    pick(key) {
      // Cleared first: a row of the picked profile that holds something Save waits for opens as it is picked.
      clearItem();
      setProfilesPicked(key);
    },
    toggleRow(key) {
      const open = new Set(profilesOpenRowsNow());
      if (open.has(key)) open.delete(key);
      else open.add(key);
      setProfilesOpenRows([...open]);
    },
  };

  source.actions = profilesActionsFor(source.form, transport, cells);
  return source;
}

interface ActionTargets {
  hide: { key: string; hidden: boolean; name: string } | null;
  approve: { cwd: string | null; payload: { id: string; grant: string[]; overseerMayStart: boolean }; name: string } | null;
  restore: { file: string } | null;
}
const targetsByForm = new WeakMap<FormBinding<any>, ActionTargets>();
const targetsOf = (form: FormBinding<any>): ActionTargets => {
  let t = targetsByForm.get(form);
  if (!t) targetsByForm.set(form, (t = { hide: null, approve: null, restore: null }));
  return t;
};
export function aimHideFor(form: FormBinding<any>, key: string, hidden: boolean, name: string): void {
  targetsOf(form).hide = { key, hidden, name };
}
export function aimApproveFor(form: FormBinding<any>, cwd: string | null, payload: { id: string; grant: string[]; overseerMayStart: boolean }, name: string): void {
  targetsOf(form).approve = { cwd, payload, name };
}
export function aimRestoreFor(form: FormBinding<any>, file: string): void {
  targetsOf(form).restore = { file };
}

const actionCache = new WeakMap<FormBinding<any>, ProfilesLive["actions"]>();
/** The screen's three declared actions bound to a form (its read/save/loading state drives their disabled state). */
export function profilesActionsFor(form: FormBinding<any>, transport: Transport = pageTransportForActions, cells: Cells = solidCellsForActions): ProfilesLive["actions"] {
  const cached = actionCache.get(form);
  if (cached) return cached;
  const readingOrSaving = (): string | null => (!form.loaded() ? "Not read yet." : form.saving() ? "Saving…" : null);
  const hide = createAction(
    PROFILES["profiles.hide"],
    async (t): Promise<SaveOutcome> => {
      const target = targetsOf(form).hide;
      if (!target) return { status: "failed", message: "No profile is chosen.", partial: false };
      const cwd = profilesScreenCwd();
      const a = await route<ProfilesListing>(t, "/api/profiles/hidden", { method: "POST", body: { key: target.key, hidden: target.hidden, ...(cwd ? { cwd } : {}) } });
      if (!a.ok) return { status: a.outcome, message: `Couldn't change ${target.name}. ${messageOf(a.message)}`, partial: false, ...(a.status ? { http: a.status } : {}) };
      setProfilesListing(a.body);
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
    { disabled: readingOrSaving },
  );
  const approve = createAction(
    PROFILES["profiles.approve"],
    async (t): Promise<SaveOutcome> => {
      const target = targetsOf(form).approve;
      if (!target || !target.cwd) return { status: "failed", message: "No project folder is open.", partial: false };
      const a = await route<ProfilesListing>(t, "/api/profiles/approve", { method: "POST", body: { cwd: target.cwd, ...target.payload } });
      if (!a.ok) return { status: a.outcome, message: `Couldn't approve ${target.name}. ${messageOf(a.message)}`, partial: false, ...(a.status ? { http: a.status } : {}) };
      setProfilesListing(a.body);
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
    { disabled: readingOrSaving },
  );
  const restore = createAction(
    PROFILES["profiles.restore-library"],
    async (t): Promise<SaveOutcome> => {
      const target = targetsOf(form).restore;
      if (!target) return { status: "failed", message: "No previous library to restore.", partial: false };
      const a = await route<SubagentProfilesInfo>(t, "/api/settings/subagents/restore", { method: "POST", body: { file: target.file } });
      if (!a.ok) return { status: a.outcome, message: messageOf(a.message), partial: false, ...(a.status ? { http: a.status } : {}) };
      setProfilesLibraryInfo(a.body);
      setProfilesRestore({ restoredFile: target.file });
      await form.load();
      const lib = await route<SubagentProfilesInfo>(t, "/api/settings/subagents");
      if (lib.ok) setProfilesLibraryInfo(lib.body);
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
    {
      busy: "Restoring…",
      disabled: () => (!form.loaded() ? "Not read yet." : form.dirty() ? "Save or discard your Profiles changes first" : form.saving() ? "Saving…" : null),
    },
  );
  const actions = { hide, approve, restore };
  actionCache.set(form, actions);
  return actions;
}
import { pageTransport as pageTransportForActions, solidCells as solidCellsForActions } from "./settings-kit/solid";

export { clone, messageOf };

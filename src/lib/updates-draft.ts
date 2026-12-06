import type { UpdateSource, UpdatesSettings, UpdatesState } from "../../shared/protocol";
import { putUpdatesSettings } from "./api";
import { createDraftStore } from "./settings-draft";
import { sameSource, setUpdatesState } from "./updates";
import { BRANCH_RULE } from "../../shared/branch-name";
import { problemOf } from "../../shared/form-rules";

/**
 * Settings → General's Updates form: Update
 * from, Check for updates automatically and Upgrade automatically, staged and written by the
 * dialog's Save Changes. A branch source keeps its typed name in the draft; the server looks it up
 * in Sova's repository when it saves, and a refusal is the form's failed save. A release source keeps
 * its tag ("v0.18.2"), picked from the releases this copy can install; holding one saves Upgrade
 * automatically off, whatever the switch held before.
 */
export interface UpdatesDraft {
  source: UpdateSource["kind"];
  branch: string;
  /** The release a release source holds ("" until one is picked). */
  tag: string;
  autoCheck: boolean;
  /** The switch as the user left it; a release source saves it off (`holdsAutoOff`). */
  autoUpgrade: boolean;
}

export const toUpdatesDraft = (s: UpdatesSettings): UpdatesDraft => ({
  source: s.source.kind,
  branch: s.source.kind === "branch" ? s.source.branch : "",
  tag: s.source.kind === "release" ? s.source.tag : "",
  autoCheck: s.autoCheck,
  autoUpgrade: s.autoUpgrade,
});

/** Holding a release keeps Upgrade automatically off: the switch shows off and can't be turned on. Pure. */
export const holdsAutoOff = (d: Pick<UpdatesDraft, "source">): boolean => d.source === "release";

const sourceOf = (d: UpdatesDraft): UpdateSource =>
  d.source === "branch" ? { kind: "branch", branch: d.branch.trim() } : d.source === "release" ? { kind: "release", tag: d.tag } : { kind: d.source };

export const fromUpdatesDraft = (d: UpdatesDraft): UpdatesSettings => ({
  source: sourceOf(d),
  autoCheck: d.autoCheck,
  autoUpgrade: holdsAutoOff(d) ? false : d.autoUpgrade,
});

export function sameUpdates(d: UpdatesDraft, s: UpdatesSettings): boolean {
  const x = fromUpdatesDraft(d);
  return sameSource(x.source, s.source) && x.autoCheck === s.autoCheck && x.autoUpgrade === s.autoUpgrade;
}

/** Why the draft can't be saved, naming the form, or null. Pure. */
export function updatesProblem(d: UpdatesDraft): string | null {
  // The server's own check (it says the same sentence), so Save waits instead of failing.
  const why = d.source === "branch" ? problemOf(BRANCH_RULE, d.branch) : d.source === "release" && !d.tag ? "Choose a release." : null;
  return why ? `Updates: ${why}` : null;
}

/**
 * The server's settings moved under a kept draft (another tab saved, a poll read them): every field
 * the user left alone follows the server, every field they changed stays theirs. Pure.
 */
export function rebaseUpdates(draft: UpdatesDraft, base: UpdatesSettings, fresh: UpdatesSettings): UpdatesDraft {
  const was = toUpdatesDraft(base);
  const now = toUpdatesDraft(fresh);
  const sourceTouched = draft.source !== was.source || (draft.source === "branch" && draft.branch.trim() !== was.branch) || (draft.source === "release" && draft.tag !== was.tag);
  return {
    source: sourceTouched ? draft.source : now.source,
    branch: sourceTouched ? draft.branch : now.branch,
    tag: sourceTouched ? draft.tag : now.tag,
    autoCheck: draft.autoCheck !== was.autoCheck ? draft.autoCheck : now.autoCheck,
    autoUpgrade: draft.autoUpgrade !== was.autoUpgrade ? draft.autoUpgrade : now.autoUpgrade,
  };
}

const store = createDraftStore<UpdatesDraft, UpdatesSettings, UpdatesState>({
  tab: "general",
  label: "Updates",
  toDraft: toUpdatesDraft,
  same: sameUpdates,
  rebase: rebaseUpdates,
  problem: updatesProblem,
  write: async (draft) => {
    const result = await putUpdatesSettings(fromUpdatesDraft(draft));
    setUpdatesState(result);
    return { saved: result.settings, result };
  },
});

export const updatesDraft = store.draft;
export const setUpdatesDraft = store.setDraft;
export const setUpdatesSaved = store.setSaved;
export const updatesSaving = store.saving;
export const updatesSaveError = store.error;

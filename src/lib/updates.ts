import { createEffect, createSignal, on, onCleanup } from "solid-js";
import type { InstallKind, UpdateCheckResult, UpdateJob, UpdateRelease, UpdateSource, UpdatesSettings, UpdatesState, UpdateTarget } from "../../shared/protocol";
import type { PartSpec } from "../../shared/settings-kit";
import { attentionFor, settingsName, type SettingsAttention } from "./settings-nav";
import { getUpdates } from "./api";
import { calendarDay, relativeTime } from "./format";
import { socketReconnects } from "./socket";
import { pollEvery } from "./request-gate";

/**
 * This machine's updates as the page knows them: one copy for the Settings section,
 * the dot on the Settings buttons. (A page learns that Sova changed under it from the stale-tab
 * banner, App.tsx's hello check, not from here.) Read at load, every 10 minutes while the page is visible, after every
 * reconnect, and every 1.5 s while a check or an upgrade runs.
 */

const [state, setState] = createSignal<UpdatesState | null>(null);
export const updatesState = state;
export const setUpdatesState = (s: UpdatesState | null) => setState(() => s);

/** The last check found an update this copy can install: the dot on Settings. */
export const updateAvailable = (): boolean => !!state()?.available;

/** The one answer every dot on and in Settings reads: the tabs that carry it, each with the reason.
    The gear (and the spine's Settings button) shows its dot while any tab does. */
export const settingsAttention = (): SettingsAttention => attentionFor(updateAvailable());
/** The gear's dot: some tab needs a look. */
export const settingsNeedsLook = (): boolean => Object.keys(settingsAttention()).length > 0;
/** The gear's name, from the same answer. */
export const settingsLabel = (): string => settingsName(settingsAttention());

export async function refreshUpdates(): Promise<UpdatesState | null> {
  try {
    const s = await getUpdates();
    setUpdatesState(s);
    return s;
  } catch {
    return null;
  }
}

/** Something runs that the section should follow closely. */
export const busy = (s: UpdatesState | null): boolean => !!s && (s.checking || s.job?.state === "running");

/** Watch for the page's lifetime: call once, inside the app's root. */
export function watchUpdates(): void {
  void refreshUpdates();
  const slow = pollEvery(() => {
    if (!document.hidden) return refreshUpdates();
  }, 10 * 60_000);
  onCleanup(slow);
  createEffect(on(socketReconnects, () => void refreshUpdates(), { defer: true }));
  // Close following while a check or an upgrade runs (the restart drops the server for a moment).
  createEffect(() => {
    if (!busy(state())) return;
    const fast = pollEvery(() => refreshUpdates(), 1500);
    onCleanup(fast);
  });
}

/** The same source: the same kind, and the same branch or release. Pure. */
export const sameSource = (a: UpdateSource, b: UpdateSource): boolean =>
  a.kind === b.kind && (a.kind !== "branch" || (b.kind === "branch" && a.branch === b.branch)) && (a.kind !== "release" || (b.kind === "release" && a.tag === b.tag));

/** The source as the section names it. */
export function sourceName(s: UpdateSource): string {
  return s.kind === "stable" ? "Stable" : s.kind === "master" ? "master" : s.kind === "release" ? s.tag : s.branch;
}

/** The button that names the act: "Upgrade to v0.3.3", "Switch to master". Pure. */
export function upgradeLabel(source: UpdateSource, target: UpdateTarget, running: UpdatesState["running"]): string {
  if (source.kind === "stable" || source.kind === "release") return `Upgrade to ${target.label}`;
  const on = running.branch === target.label;
  return on ? `Upgrade to Latest ${target.label}` : `Switch to ${target.label}`;
}

/** What runs, as the section's first line says it: "Sova v0.3.2 · stable release", "master · 86 changes past v0.3.2". Pure. */
export function runningLine(r: UpdatesState["running"]): string {
  if (!r.head) return "Sova, not from a git checkout";
  if (r.version) return `Sova ${r.version} · ${r.kind === "installer" ? "stable release" : "release"}`;
  const where = r.branch ?? "detached";
  if (r.baseVersion && r.pastBase !== null) return `${where} · ${r.pastBase} ${r.pastBase === 1 ? "change" : "changes"} past ${r.baseVersion}`;
  return where;
}

export const KIND_LABEL: Record<UpdatesState["running"]["kind"], string> = {
  installer: "Installed copy",
  developer: "Developer copy",
  "check-only": "Check only",
};

/** What the last check found, in a sentence (the button and the notes are separate). Pure. */
export function resultLine(result: UpdateCheckResult, source: UpdateSource): string {
  switch (result.state) {
    case "up-to-date":
      // Holding a release: one quiet line, naming the newest release only when it's newer.
      if (source.kind === "release") return result.newest && result.newest !== source.tag ? `Holding ${source.tag}. ${result.newest} is the newest release.` : `You're on ${source.tag}, the release you chose.`;
      return `Up to date with ${sourceName(source)}.`;
    case "back":
      return `You chose ${result.target.label}, which is older than this copy.`;
    // The held release was withdrawn: the banner says why; the line says where it can move.
    case "hold-withdrawn":
      return result.target ? `${result.target.label} is the newest release you can move to.` : "Choose another release under Update from.";
    case "ahead":
      return result.message;
    case "diverged":
      return result.message;
    // A withdrawn release isn't "ahead": the banner says what happened and why; the line says where it goes back to.
    case "withdrawn":
      return `${sourceName(source)} is back on ${result.target.label}.`;
    case "available": {
      const t = result.target;
      if (source.kind === "release") return `You chose ${source.tag}, which is newer than this copy.`;
      if (t.version) return `Update available: ${t.version}`;
      if (t.count !== null) return `${t.count} new ${t.count === 1 ? "commit" : "commits"}${t.subject ? ` · latest: ${t.subject}` : ""}`;
      return `Update available: ${t.label}`;
    }
  }
}

/** The banner's title on a withdrawn release: "v0.10.0 was withdrawn: <why>." */
export const withdrawnTitle = (r: { tag: string; why: string }): string => `${r.tag} was withdrawn: ${r.why.trim().replace(/[.]$/, "")}.`;

/** How long a finished upgrade's outcome stays in the section. */
export const RECENT_JOB_MS = 24 * 60 * 60 * 1000;

/** The job finished within RECENT_JOB_MS of `now`. Pure. */
export const recentJob = (job: UpdateJob, now: number): boolean => job.state !== "running" && now - Date.parse(job.endedAt ?? job.startedAt) < RECENT_JOB_MS;

/** A successful upgrade's one quiet line, for a day: "Upgraded to v0.18.0 2h ago." ("Went back to …" after going back); null for any other job. Pure. */
export function upgradedLine(job: UpdateJob | null, now: number): string | null {
  if (!job || job.state !== "succeeded" || !recentJob(job, now)) return null;
  return `${job.back ? "Went back" : "Upgraded"} to ${job.to.label} ${relativeTime(job.endedAt ?? job.startedAt, now)}.`;
}

/** The go-back button on a withdrawn release, or to the release you chose: "Go Back to v0.9.0". */
export const goBackLabel = (target: UpdateTarget): string => `Go Back to ${target.label}`;

/**
 * What the section's button installs, from the last check's result: an update, a rewritten source,
 * the release before a withdrawn one, a move off a withdrawn hold, or going back (`back`, behind the
 * strong confirm, on an installed copy only). The dot (`available`) gates every offer but those of a
 * held release: moving forward to it and going back to it are offered with no dot. Pure.
 */
export function offerOf(st: Pick<UpdatesState, "available" | "running" | "settings">, r: UpdateCheckResult | null): { target: UpdateTarget; back: boolean } | null {
  if (!r) return null;
  if (r.state === "back") return st.running.kind === "installer" && st.running.canUpgrade ? { target: r.target, back: true } : null;
  if (r.state === "available" && st.settings.source.kind === "release") return st.running.canUpgrade ? { target: r.target, back: false } : null;
  if (!st.available) return null;
  if (r.state === "hold-withdrawn") return r.target ? { target: r.target, back: false } : null;
  return r.state === "available" || r.state === "diverged" || r.state === "withdrawn" ? { target: r.target, back: false } : null;
}

/** Why going back isn't offered on this kind of copy, or null on an installed copy. Pure. */
export function goBackWhyNot(kind: InstallKind): string | null {
  if (kind === "installer") return null;
  if (kind === "developer") return "This is a developer copy, so it goes back with git, not from here.";
  return "This copy only checks, so it doesn't move to another release from here.";
}

/** One release in the Release list: "v0.19.0 · Oct 14 · newest", "v0.18.1 · withdrawn". Pure. */
export function releaseOptionLabel(r: UpdateRelease, now = Date.now()): string {
  const parts = [r.tag];
  if (r.date) parts.push(calendarDay(r.date, now).replace(/^\w{3} /, ""));
  if (r.newest) parts.push("newest");
  if (r.running) parts.push("runs now");
  if (r.withdrawn) parts.push("withdrawn");
  return parts.join(" · ");
}

/**
 * The Release box's rows: the listed releases (a withdrawn one can't be chosen), and always one for
 * `tag`, the release the form holds, so the box names it whatever arrives first. Saved settings that
 * hold v0.18.2 can come before the list (a server that just started, a list being read), and a list
 * can lack the tag (another tab saved it, a list older than the save): with no row of its own the
 * box would draw blank, or show the list's first release while the form holds another. Pure.
 */
export function releaseChoices(list: readonly UpdateRelease[] | null | undefined, tag: string, now = Date.now()): { tag: string; label: string; disabled: boolean }[] {
  const rows = (list ?? []).map((r) => ({ tag: r.tag, label: releaseOptionLabel(r, now), disabled: !!r.withdrawn }));
  if (tag && !rows.some((r) => r.tag === tag)) rows.push({ tag, label: tag, disabled: false });
  return rows;
}

/** The Branch part of Settings → General's Update from: a branch name git takes. */
export const BRANCH_PART: PartSpec<{ kind: string; branch?: string; tag?: string }, string> = {
  key: "branch-name",
  label: "Branch",
  kind: "text",
  rule: { kind: "custom", label: "Branch", issue: (raw) => (!raw ? "Name the branch." : /\s|\.\.|^[-/]|[~^:?*[\\]/.test(raw) ? `${raw} isn't a branch name git takes.` : null) },
  read: (w) => (w?.kind === "branch" ? (w.branch ?? "") : ""),
  toValue: (_, branch) => ({ kind: "branch", branch }),
};

/** The Release part of Settings → General's Update from: its choices come at render time from the page's release-choices view (Kit 67). */
export const TAG_PART: PartSpec<{ kind: string; branch?: string; tag?: string }, string> = {
  key: "tag",
  label: "Release",
  kind: "choice",
  choices: [],
  choicesFrom: "release-choices",
  read: (w) => (w?.kind === "release" && w.tag ? w.tag : undefined),
  toValue: (_, tag) => ({ kind: "release", tag }),
};

/**
 * The release list as dynamic choices (Kit 67): the live listed releases this copy can hold, in the list's order,
 * with releaseOptionLabel's words; none while the list is unread, failed or empty. A stored tag outside it is drawn
 * by ChoiceFromRow as its own raw, selected #outside option.
 */
export const releaseTagChoices = (): { value: string; label: string }[] => {
  const list = updatesState()?.releases;
  if (!list || list.error || list.releases.length === 0) return [];
  return releaseChoices(list.releases, "")
    .filter((r) => !r.disabled)
    .map((r) => ({ value: r.tag, label: r.label }));
};

/** The PUT body of Settings → General's Updates form: holding a release saves Upgrade automatically off, whatever the switch held. */
export const updatesBodyOf = (next: {
  "general.update-source": { kind: string; branch?: string; tag?: string };
  "general.auto-check": boolean;
  "general.auto-upgrade": boolean;
}): UpdatesSettings => ({
  source: next["general.update-source"] as UpdatesSettings["source"],
  autoCheck: next["general.auto-check"],
  autoUpgrade: next["general.update-source"].kind === "release" ? false : next["general.auto-upgrade"],
});

/** The sentence list joined the way a person says it: "v0.19.0", "v0.19.0 and v0.18.3", "a, b, and c". Pure. */
export const sayList = (xs: string[]): string => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")}, and ${xs[xs.length - 1]}`);

/**
 * The confirm before going back, as its paragraphs: what you leave, what may not survive, what is
 * saved first, the restart and its put-back, and Upgrade automatically switched off. A target older
 * than holding a release says what happens once there. Pure.
 */
export function goBackConfirm(input: { target: string; running: string | null; leaving: string[]; predates: boolean }): string[] {
  const { target, running, leaving } = input;
  const n = leaving.length;
  const out = [
    n === 0
      ? `Settings saved by newer versions may not be read by ${target}, and may be dropped.`
      : `Going back to ${target} leaves ${n === 1 ? "the release" : `${n} releases`}: ${sayList(leaving)}. Settings saved by ${n === 1 ? "it" : "them"} may not be read by ${target}, and may be dropped.`,
    `We save a copy of your settings files first; chats aren't copied or changed. Sova restarts once ${target} is built, and if it doesn't start within a minute we put ${running ?? "this version"} back. Upgrade automatically is switched off.`,
  ];
  if (input.predates) out.push(`${target} doesn't know about holding a release: once there, Update from shows Stable releases and offers updates again. Keeping Upgrade automatically off is what holds you there.`);
  return out;
}

import { createEffect, createSignal, For, Show } from "solid-js";
import type { UpdateCheckResult, UpdatesState, UpdateStep, UpdateTarget } from "../../shared/protocol";
import { applyUpdate, checkUpdates, getUpdateNotes, listUpdateReleases } from "../lib/api";
import { relativeTime } from "../lib/format";
import { openMarkdown } from "../lib/markdown-viewer";
import { announce, toast } from "../lib/ui-state";
import {
  goBackConfirm,
  goBackLabel,
  goBackWhyNot,
  KIND_LABEL,
  offerOf,
  recentJob,
  refreshUpdates,
  releaseChoices,
  resultLine,
  runningLine,
  sameSource,
  setUpdatesState,
  sourceName,
  upgradedLine,
  settingsAttention,
  upgradeLabel,
  updatesState,
  withdrawnTitle,
} from "../lib/updates";
import { upgradeConfirmText } from "../lib/restart";
import { holdsAutoOff, setUpdatesDraft, setUpdatesSaved, updatesDraft, updatesSaveError, updatesSaving, type UpdatesDraft } from "../lib/updates-draft";
import { BRANCH_RULE } from "../../shared/branch-name";
import { Select, TextField, Toggle } from "./form";
import { Banner } from "./ui";
import { sentence } from "./WorkerSlotRow";

/**
 * Settings → General's **Updates · this machine**: what runs, the last check and what
 * it found, Check Now, the upgrade button with its one confirm and its progress, then the Updates
 * form (Update from, with the Release a held release names, Check for updates automatically, Upgrade
 * automatically), staged and written by the dialog's Save Changes (updates-draft.ts). Going back to
 * an older release you chose asks a stronger confirm than an upgrade, and only an installed copy
 * offers it.
 */

const STEPS: { step: UpdateStep; label: string }[] = [
  { step: "downloading", label: "Downloading" },
  { step: "installing", label: "Installing" },
  { step: "building", label: "Building" },
  { step: "restarting", label: "Restarting" },
  { step: "verifying", label: "Checking" },
];

export function UpdatesSettingsSection() {
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [acting, setActing] = createSignal<"check" | "apply" | null>(null);
  const [listing, setListing] = createSignal(false);
  const [listError, setListError] = createSignal<string | null>(null);
  const [readingNotes, setReadingNotes] = createSignal(false);
  const [actionError, setActionError] = createSignal<string | null>(null);
  const [confirming, setConfirming] = createSignal(false);

  // The section reads afresh when it opens; the form is seeded from what's saved.
  void refreshUpdates().then((s) => {
    if (!s) setLoadError("Couldn't read this machine's update settings.");
  });
  createEffect(() => {
    const s = updatesState();
    if (s) setUpdatesSaved(s.settings);
  });

  const s = () => updatesState();
  const edit = (patch: Partial<UpdatesDraft>) => {
    const d = updatesDraft();
    if (d) setUpdatesDraft({ ...d, ...patch });
  };
  /** The last check, when it compared what runs now against the saved source. */
  const current = () => {
    const st = s();
    const c = st?.lastCheck;
    if (!st || !c) return null;
    return sameSource(c.source, st.settings.source) && c.head === st.running.head ? c : null;
  };
  const result = (): UpdateCheckResult | null => {
    const c = current();
    return c?.ok && c.result ? c.result : null;
  };
  const offered = () => {
    const st = s();
    return st ? offerOf(st, result()) : null;
  };
  /** Going back to the release you chose: offered only where this copy may (an installed copy). */
  const back = () => {
    const r = result();
    return offered()?.back && r?.state === "back" ? r : null;
  };
  const offer = (): UpdateTarget | null => offered()?.target ?? null;
  const running = () => s()?.job?.state === "running";
  /** What runs is a withdrawn release: the check says so instead of "ahead". */
  const withdrawn = () => {
    const r = result();
    return r?.state === "withdrawn" ? r : null;
  };
  /** The release you hold was withdrawn: said so with its reason, and a move offered, never made. */
  const holdWithdrawn = () => {
    const r = result();
    return r?.state === "hold-withdrawn" ? r : null;
  };
  const offerLabel = (t: UpdateTarget, st: UpdatesState) =>
    back() || withdrawn() ? goBackLabel(t) : holdWithdrawn() ? `Move to ${t.label}` : upgradeLabel(st.settings.source, t, st.running);

  const checkNow = async () => {
    setActing("check");
    setActionError(null);
    try {
      const next = await checkUpdates();
      setUpdatesState(next);
      const c = next.lastCheck;
      announce(c?.ok && c.result ? resultLine(c.result, next.settings.source) : (c?.error ?? "Checked."));
    } catch (err) {
      setActionError(sentence(err instanceof Error ? err.message : String(err)));
    } finally {
      setActing(null);
    }
  };

  const upgrade = async (sha: string, goingBack: boolean) => {
    setActing("apply");
    setActionError(null);
    try {
      setUpdatesState(await applyUpdate(sha, goingBack));
      setConfirming(false);
      announce(goingBack ? "Going back started." : "The upgrade started.");
    } catch (err) {
      setActionError(sentence(err instanceof Error ? err.message : String(err)));
    } finally {
      setActing(null);
    }
  };

  /** Release Notes: read now, shown in the reading window; focus comes back to the button. */
  const openNotes = async (opener: HTMLElement) => {
    setReadingNotes(true);
    try {
      const n = await getUpdateNotes();
      openMarkdown({ title: n.title, subtitle: n.subtitle, markdown: n.markdown, opener });
    } catch (err) {
      toast(`Couldn't read the release notes. ${sentence(err instanceof Error ? err.message : String(err))}`);
    } finally {
      setReadingNotes(false);
    }
  };

  /** The Release list: read when "A specific release" is picked and none was listed yet. */
  const listReleases = async () => {
    if (listing()) return;
    setListing(true);
    setListError(null);
    try {
      setUpdatesState(await listUpdateReleases());
    } catch (err) {
      setListError(sentence(err instanceof Error ? err.message : String(err)));
    } finally {
      setListing(false);
    }
  };
  /** Update from changed: picking "A specific release" lists the releases if needed, and starts on the one that runs. */
  /** Holding starts on the release that runs, when it's one you can choose. */
  const startOnRunning = () => {
    const d = updatesDraft();
    const here = s()?.releases?.releases.find((r) => r.running && !r.withdrawn);
    if (d?.source === "release" && !d.tag && here) edit({ tag: here.tag });
  };
  const pickSource = (v: UpdatesDraft["source"]) => {
    edit({ source: v });
    startOnRunning();
  };
  // "A specific release" with no list yet (just picked, or saved on a server that just started): list it once.
  let listed = false;
  createEffect(() => {
    if (updatesDraft()?.source !== "release" || !s() || s()!.releases || listed) return;
    listed = true;
    void listReleases().then(startOnRunning);
  });

  /** Under Release: why the list is empty or short, and, on a copy that can't go back, why. */
  const releaseHint = (st: UpdatesState): string => {
    if (listing()) return "Listing the releases this copy can install…";
    if (listError()) return `Couldn't list the releases. ${listError()}`;
    if (st.releases?.error) return `Couldn't list the releases: ${st.releases.error}`;
    if (st.releases && st.releases.releases.length === 0) return "No release this copy can install was found.";
    const why = goBackWhyNot(st.running.kind);
    const base = "The 10 newest releases this copy can install. Saving holds the one you choose; it installs nothing.";
    return why ? `${base} ${why}` : base;
  };

  const checkedLine = (st: UpdatesState) => {
    const c = st.lastCheck;
    if (st.checking || acting() === "check") return "Checking…";
    if (!c) return st.checksOff ? "Checks are off on this server." : "Not checked yet.";
    const when = relativeTime(c.at);
    if (!c.ok) return `Checked ${when}: ${c.error ?? "the check failed."}`;
    if (!current()) return `Not checked against ${sourceName(st.settings.source)} yet.`;
    return `Checked ${when}.`;
  };

  return (
    <section class="settings-updates" aria-labelledby="settings-updates-title">
      <h3 class="settings-type-title" id="settings-updates-title">
        Updates · this machine
        <Show when={settingsAttention().general}>
          <span class="update-dot" aria-hidden="true" />
        </Show>
      </h3>
      <Show when={loadError() && !s()}>
        <Banner tone="error" title={loadError()!} body="Nothing was changed. Close and open Settings to try again." />
      </Show>
      <Show when={s()}>
        {(st) => (
          <>
            <div class="settings-updates-running">
              <span class="settings-updates-version">{runningLine(st().running)}</span>
              <Show when={st().running.head}>
                <code class="settings-updates-sha">{st().running.head!.slice(0, 7)}</code>
              </Show>
              <span class="chip">{KIND_LABEL[st().running.kind]}</span>
            </div>
            <Show when={withdrawn()}>
              {(w) => (
                <Banner
                  tone="warn"
                  title={withdrawnTitle(w())}
                  body={`This copy runs a release that was taken back ${relativeTime(w().at)}. Nothing changes on its own${offer() ? `; ${goBackLabel(w().target)} moves it to the release before.` : "."}`}
                />
              )}
            </Show>
            <Show when={holdWithdrawn()}>
              {(w) => (
                <Banner
                  tone="warn"
                  title={withdrawnTitle(w())}
                  body={`You chose to hold this release. It was taken back ${relativeTime(w().at)}. Nothing changes on its own${offer() ? `; Move to ${w().target!.label} installs that release and holds it instead.` : "."}`}
                />
              )}
            </Show>
            <Show when={!st().running.canUpgrade && st().running.whyNot}>
              <p class="field-hint">{st().running.whyNot}</p>
            </Show>

            <div class="settings-updates-status" aria-live="polite">
              <p class="settings-updates-checked">{checkedLine(st())}</p>
              <Show when={upgradedLine(st().job, Date.now())}>{(line) => <p class="settings-updates-checked">{line()}</p>}</Show>
              <Show when={st().job?.back && st().job!.state !== "running" && recentJob(st().job!, Date.now()) && st().job!.settingsCopy}>
                {(path) => (
                  <p class="field-hint">
                    Your settings from before going back are saved in <code>{path()}</code>.
                  </p>
                )}
              </Show>
              <Show when={!st().checking && acting() !== "check" && result()}>
                {(r) => <p class="settings-updates-result">{resultLine(r(), st().settings.source)}</p>}
              </Show>
              <Show when={result()?.state === "back" && !back() && goBackWhyNot(st().running.kind)}>{(why) => <p class="field-hint">{why()}</p>}</Show>
              <Show when={st().autoRefusal}>
                <p class="field-hint">Upgrade automatically didn't start: {st().autoRefusal}</p>
              </Show>
            </div>

            <Show when={running() ? null : offer()}>
              {(t) => (
                <div class="settings-updates-offer">
                  <Show when={t().notesUrl && !(t().version && st().notesAvailable)}>
                    <a class="settings-updates-link" href={t().notesUrl!} target="_blank" rel="noreferrer">
                      {t().version ? "Release Notes" : "See the Changes"}
                    </a>
                  </Show>
                  <Show
                    when={confirming()}
                    fallback={
                      <button type="button" class="button button-primary" disabled={acting() !== null} onClick={() => setConfirming(true)}>
                        {offerLabel(t(), st())}
                      </button>
                    }
                  >
                    <Show
                      when={back()}
                      fallback={
                        <div class="settings-updates-confirm" role="group" aria-label="Confirm the upgrade">
                          <For each={upgradeConfirmText(t().label)}>{(line) => <p>{line}</p>}</For>
                          <div class="button-row">
                            <button type="button" class="button button-primary" disabled={acting() !== null} onClick={() => void upgrade(t().sha, false)}>
                              {acting() === "apply" ? "Starting…" : "Upgrade Now"}
                            </button>
                            <button type="button" class="button button-ghost" disabled={acting() !== null} onClick={() => setConfirming(false)}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      }
                    >
                      {(b) => (
                        <div class="settings-updates-confirm settings-updates-confirm-back" role="group" aria-label={`Confirm going back to ${t().label}`}>
                          <For each={goBackConfirm({ target: t().label, running: st().running.version, leaving: b().leaving, predates: b().predates })}>{(line) => <p>{line}</p>}</For>
                          <div class="button-row">
                            <button type="button" class="button button-destructive" disabled={acting() !== null} onClick={() => void upgrade(t().sha, true)}>
                              {acting() === "apply" ? "Starting…" : "Go Back Now"}
                            </button>
                            <Show when={st().notesAvailable}>
                              <button type="button" class="button" disabled={readingNotes() || acting() !== null} onClick={(e) => void openNotes(e.currentTarget)}>
                                Read Their Notes
                              </button>
                            </Show>
                            <button type="button" class="button button-ghost" disabled={acting() !== null} onClick={() => setConfirming(false)}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </Show>
                  </Show>
                </div>
              )}
            </Show>

            <Show when={st().job}>
              {(job) => (
                <Show
                  when={job().state === "running"}
                  fallback={
                    <Show when={job().state !== "succeeded" && recentJob(job(), Date.now())}>
                      <Banner
                        tone={job().state === "rolled-back" ? "warn" : "error"}
                        title={job().detail ?? job().state}
                        body={
                          <>
                            {job().auto ? "Started by Upgrade automatically. " : ""}Log: <code>{job().logPath}</code>
                          </>
                        }
                      />
                    </Show>
                  }
                >
                  <div class="settings-updates-progress" role="status">
                    <p>
                      {job().back ? "Going back to" : "Upgrading to"} {job().to.label}
                      {job().step === "rolling-back" ? " · putting the previous version back" : ""}
                    </p>
                    <ol class="settings-updates-steps">
                      <For each={STEPS}>
                        {(x) => {
                          const at = () => STEPS.findIndex((y) => y.step === job().step);
                          const mine = STEPS.findIndex((y) => y.step === x.step);
                          return (
                            <li classList={{ done: mine < at(), now: mine === at() }} aria-current={mine === at() ? "step" : undefined}>
                              {x.label}
                            </li>
                          );
                        }}
                      </For>
                    </ol>
                  </div>
                </Show>
              )}
            </Show>

            <div class="button-row">
              <button type="button" class="button button-sm" disabled={acting() !== null || st().checking || st().checksOff || !st().running.head || running()} onClick={() => void checkNow()}>
                {acting() === "check" || st().checking ? "Checking…" : "Check Now"}
              </button>
              <Show when={st().notesAvailable}>
                <button type="button" class="button button-sm" disabled={readingNotes()} onClick={(e) => void openNotes(e.currentTarget)}>
                  Release Notes
                </button>
              </Show>
            </div>
            <Show when={actionError()}>
              <Banner tone="error" title={actionError()!} body="Nothing was changed." />
            </Show>

            <Show when={updatesDraft()}>
              {(d) => (
                <div class="settings-updates-form">
                  <Select
                    id="updates-source"
                    class="settings-field"
                    label="Update from"
                    hint="Always Sova's own repository. Changing it installs nothing."
                    value={d().source}
                    options={[
                      { value: "stable", label: "Stable releases" },
                      { value: "master", label: "Latest changes (master)" },
                      { value: "branch", label: "A branch" },
                      { value: "release", label: "A specific release" },
                    ]}
                    disabled={updatesSaving()}
                    onChange={(v) => pickSource(v as UpdatesDraft["source"])}
                  />
                  <Show when={d().source === "release"}>
                    <Select
                      id="updates-release"
                      class="settings-field"
                      label="Release"
                      hint={releaseHint(st())}
                      value={d().tag}
                      disabled={updatesSaving() || !st().releases?.releases.length}
                      onChange={(v) => edit({ tag: v })}
                    >
                      <Show when={!d().tag}>
                        <option value="" disabled selected>
                          {listing() ? "Listing releases…" : "Choose a release"}
                        </option>
                      </Show>
                      <For each={releaseChoices(st().releases?.releases, d().tag)}>
                        {(r) => (
                          <option value={r.tag} disabled={r.disabled} selected={r.tag === d().tag}>
                            {r.label}
                          </option>
                        )}
                      </For>
                    </Select>
                  </Show>
                  <Show when={d().source === "branch"}>
                    <TextField
                      id="updates-branch"
                      class="settings-field"
                      inputClass="input-mono"
                      label="Branch"
                      hint="Save Changes looks it up in Sova's repository."
                      rule={BRANCH_RULE}
                      value={d().branch}
                      placeholder="feat/name"
                      spellcheck={false}
                      autocomplete="off"
                      disabled={updatesSaving()}
                      onInput={(v) => edit({ branch: v })}
                    />
                  </Show>
                  <Toggle
                    class="settings-updates-toggle"
                    label="Check for updates automatically"
                    hint="Once a day, whether or not Sova is open in a browser."
                    checked={d().autoCheck}
                    disabled={updatesSaving()}
                    onChange={(on) => edit({ autoCheck: on })}
                  />
                  <Toggle
                    class="settings-updates-toggle"
                    label="Upgrade automatically"
                    hint={holdsAutoOff(d()) ? "Off while you hold a release." : "When a check finds an update, we install it and restart Sova. Chats keep running and move to the new code when they're idle."}
                    checked={holdsAutoOff(d()) ? false : d().autoUpgrade}
                    disabled={updatesSaving() || !st().running.canUpgrade || holdsAutoOff(d())}
                    onChange={(on) => edit({ autoUpgrade: on })}
                  />
                </div>
              )}
            </Show>
            <Show when={updatesSaveError()}>
              {(e) => <Banner tone="error" title="Couldn't save the update settings." body={`${sentence(e().message)} Your saved settings are unchanged.`} />}
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}

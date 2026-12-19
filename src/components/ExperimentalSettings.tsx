import { createEffect, createResource, Show } from "solid-js";
import { getWebSettings } from "../lib/api";
import {
  ALIGN_WORKER_CARD_HINT,
  ANTIGRAVITY_HINT,
  ANTIGRAVITY_RISK,
  BRIEFING_MODE_HINT,
  BRIEFING_MODE_OPTIONS,
  briefingModeDraft,
  experimentalDraft,
  experimentalFormOf,
  experimentalSaveError,
  experimentalSaving,
  setAlignWorkerCardDraft,
  setAntigravityDraft,
  setBriefingModeDraft,
  setExperimentalSaved,
  setTeamBriefingDraft,
  TEAM_BRIEFING_HINT,
  teamBriefingDraft,
} from "../lib/experimental-draft";
import { Select, Toggle } from "./form";
import { Banner } from "./ui";

/**
 * Experimental: unfinished features, each off until it is turned on. Antigravity (Google) with its risk under it
 * (shared/antigravity.ts), then Team briefing with how a coordinator briefs under it while it is on
 * (§app/team-briefing/switch, §app/team-briefing/mode), then Hand a chat's plan to its workers
 * (§chat.alignment/worker-handoff). Slim tools, the earlier setting, is retired: every main chat Sova hosts gets the
 * slim tools. Staged and saved by the dialog's footer like every server-backed form (experimental-draft.ts).
 */
export function ExperimentalPanel() {
  const [settings, { refetch }] = createResource(async () => experimentalFormOf(await getWebSettings()));
  createEffect(() => {
    const s = settings.error ? undefined : settings();
    if (s) setExperimentalSaved(s);
  });
  return (
    <>
      <p class="settings-intro">Unfinished features, off until you turn them on.</p>
      <Show when={settings.error}>
        <Banner
          tone="error"
          title="Couldn't read the experimental settings."
          body="Nothing was changed."
          action={
            <button type="button" class="button button-sm" onClick={() => void refetch()}>
              Try Again
            </button>
          }
        />
      </Show>
      <Show when={experimentalDraft()}>
        {(d) => (
          <>
            <Toggle
              switch
              class="settings-field"
              label="Antigravity (Google)"
              hint={
                <>
                  {ANTIGRAVITY_HINT}
                  <br />
                  {ANTIGRAVITY_RISK}
                </>
              }
              checked={d().antigravity}
              disabled={experimentalSaving()}
              onChange={(on) => setAntigravityDraft(on)}
            />
            <Show when={teamBriefingDraft() !== null}>
              <Toggle
                switch
                class="settings-field"
                label="Team briefing"
                hint={TEAM_BRIEFING_HINT}
                checked={teamBriefingDraft() === true}
                disabled={experimentalSaving()}
                onChange={(on) => setTeamBriefingDraft(on)}
              />
            </Show>
            {/* The order only exists while the switch is on: off, it is kept as it was for when it is turned back on
                (§app.team-briefing/mode). */}
            <Show when={teamBriefingDraft() === true && briefingModeDraft()}>
              {(mode) => (
                <Select
                  class="settings-field"
                  label="How the coordinator briefs"
                  hint={`${BRIEFING_MODE_HINT[mode()]} A team keeps the order it started with.`}
                  value={mode()}
                  disabled={experimentalSaving()}
                  options={BRIEFING_MODE_OPTIONS}
                  onChange={(v) => setBriefingModeDraft(v === "one" ? "one" : "all")}
                />
              )}
            </Show>
            <Toggle
              switch
              class="settings-field"
              label="Hand a chat's plan to its workers"
              hint={ALIGN_WORKER_CARD_HINT}
              checked={d().alignWorkerCard}
              disabled={experimentalSaving()}
              onChange={(on) => setAlignWorkerCardDraft(on)}
            />
          </>
        )}
      </Show>
      <Show when={experimentalSaveError()}>
        {(e) => (
          <Banner
            tone="error"
            title="Couldn't save the experimental settings."
            body={`${e().message}.${e().partial ? "" : " Your saved choice is unchanged."}`}
          />
        )}
      </Show>
    </>
  );
}

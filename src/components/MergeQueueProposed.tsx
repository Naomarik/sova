// Settings → Merge Queue's Proposed changes: the list of staged project-file edits, the screen's own confirm
// ("Confirm the save"), its outcome with the PR/MR link, and the save-error line. Its own lazily loaded module (the
// panel appears only when something is staged, waiting or failed, or a save just reported its outcome).
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack, type JSX } from "solid-js";
import type { FieldBinding, FormBinding } from "../../shared/settings-kit";
import { PROJECT_IDS, projectChangesOf, type ProjectIds } from "../lib/merge-queue-diff";
import { hasOriginOf } from "../lib/merge-queue-form";
import { changeLines, saveConfirmWords } from "../lib/merge-queue-settings";
import { projectLockNow } from "../lib/settings-forms/merge-queue";
import { readLineId } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { createActionPart } from "../lib/settings-kit/action-part";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import * as S from "../lib/merge-queue-state";
import { setSaveError } from "../lib/merge-queue-state-lazy";
import { mergeQueueLive } from "../lib/merge-queue-live";
import { mergeQueueHeldOf } from "../lib/merge-queue-screen";

const sentence = (t: string): string => (/[.?!]$/.test(t) ? t : `${t}.`);


export function Proposed(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element | null {
  const form = () => ctx.forms.find((f) => (f.spec.settings as readonly string[]).includes("merge-queue.land"));
  const held = () => (form() ? mergeQueueHeldOf(form()!) : null);
  const fld = (id: ProjectIds) => form()?.field(id as never) as FieldBinding<any> | undefined;
  const readLine = readLineId("merge-queue");
  const busy = () => form()?.saving() === true || S.busyNow() || S.confirmBusyNow();
  const confirming = () => held()?.confirming() === true;
  const view = () => S.viewNow();
  const settings = () => S.settingsNow();
  const target = () => view()?.target ?? settings()?.landing.target ?? "the target";
  const values = (kind: "value" | "saved"): Record<string, unknown> | null => {
    const out: Record<string, unknown> = {};
    for (const id of PROJECT_IDS) {
      const v = kind === "value" ? fld(id)?.value() : fld(id)?.saved();
      if (v === undefined) return null;
      out[id] = v;
    }
    return out;
  };
  const changes = () => {
    const n = values("value");
    const s = values("saved");
    return n && s ? projectChangesOf(n as never, s as never) : null;
  };
  const problem = () => form()?.problem() ?? null;
  const cw = () => {
    const ch = changes();
    const s = settings();
    if (!ch || !s) return null;
    return saveConfirmWords(ch, s, { running: !!view()?.current, pushesAfter: (values("value")?.["merge-queue.push"] as boolean | undefined) === true && hasOriginOf(view()) });
  };
  const count = () => {
    const ch = changes();
    const s = settings();
    if (!ch || !s) return 0;
    try {
      return changeLines(ch, s).length;
    } catch {
      return 0;
    }
  };
  const how = () => settings()?.how?.effective ?? "local";
  const byRequest = () => how() !== "local";
  const verb = () => (how() === "github-pr" ? "Open a PR" : how() === "gitlab-mr" ? "Open an MR" : "Push a Branch");
  const triggerLabel = () => (byRequest() ? `${verb()}…` : `Save to ${target()}…`);
  // Kit 125 (contract change 30): the ButtonRow opener carries the action part of the label it shows (Open a PR / Open
  // an MR / Push a Branch); the root carries merge-queue.save-project itself. The outcome link's #open-link stays on
  // its own anchor (a local link, never a ButtonRow opener).
  const triggerPart = () => (how() === "github-pr" ? "open-pr" : how() === "gitlab-mr" ? "open-mr" : how() === "push-branch" ? "push-branch" : undefined);
  // The confirm press is a declared part of merge-queue.save-project (Kit 143) drawn through ButtonRow: its mark is
  // the method/state variant (`#commit`, `#when-it-finishes`, `#open-pr`, `#open-mr`, `#push-branch`), its word comes
  // from the declaration's 142 label template filled through values (101), and its press runs the screen's own
  // confirm save (q2). While busy the commit part runs with "Saving…".
  const pressKey = (): "commit" | "when-it-finishes" | "open-pr" | "open-mr" | "push-branch" =>
    busy()
      ? "commit"
      : !!view()?.current && !byRequest()
        ? "when-it-finishes"
        : how() === "github-pr"
          ? "open-pr"
          : how() === "gitlab-mr"
            ? "open-mr"
            : how() === "push-branch"
              ? "push-branch"
              : "commit";
  const saveParts = createMemo(() => {
    const decl = MERGE_QUEUE["merge-queue.save-project"];
    const run = async () => {
      await mergeQueueLive.confirmProjectSave();
      return { status: "saved" as const, notes: [] };
    };
    const mk = (key: "commit" | "when-it-finishes" | "open-pr" | "open-mr" | "push-branch", values?: Readonly<Record<string, string>>) => {
      const inner = createActionPart(decl, key, run, pageTransport, solidCells, {
        ...(values ? { values } : {}),
        disabled: () => (ctx.reading() ? "Not read yet." : locked() ? (projectLockNow() ?? "Locked.") : null),
      });
      return { ...inner, running: () => inner.running() || busy() };
    };
    return {
      commit: mk("commit", { target: target() }),
      "when-it-finishes": mk("when-it-finishes"),
      "open-pr": mk("open-pr"),
      "open-mr": mk("open-mr"),
      "push-branch": mk("push-branch"),
    };
  });
  const pressPart = () => saveParts()[pressKey()];
  const overrideLast = () => {
    const o = S.mergeQueueOverride();
    return !!o && Object.hasOwn(o, "lastSave");
  };
  const outcome = () => {
    const o = S.lastSaveNow();
    if (!o) return null;
    return overrideLast() || form()?.said() !== null ? o : null;
  };
  const locked = () => projectLockNow() !== null;
  createEffect(() => {
    // Clear a save outcome when the form becomes dirty; read it untracked so its own write never re-runs this effect
    // (setLastSave writes the live state anew, and Proposed sits in a Show that tracks what it reads: tracking it
    // here remounted Proposed in a loop, and reading it after a save while the form is still dirty cleared the outcome).
    if (form()?.dirty() && untrack(() => S.lastSaveNow()) !== null) S.setLastSave(null);
  });
  // A new edit clears a failed save's reason; a re-read (which changes no field) keeps it.
  let lastValues = "";
  createEffect(() => {
    const key = JSON.stringify(values("value"));
    if (lastValues === "") lastValues = key;
    else if (key !== lastValues) {
      lastValues = key;
      if (S.saveErrorNow() !== null) setSaveError(null);
    }
  });
  const show = () =>
    confirming() || changes() !== null || problem() !== null || outcome() !== null || form()?.error() !== null || S.saveErrorNow() !== null;
  // On a phone the panel is one folded bar above the sections (design J); on a desk it is the open right column.
  const [open, setOpen] = createSignal(typeof window === "undefined" || window.innerWidth > 780);
  onMount(() => {
    const mq = window.matchMedia("(max-width: 780px)");
    const apply = () => setOpen(!mq.matches);
    apply();
    mq.addEventListener("change", apply);
    onCleanup(() => mq.removeEventListener("change", apply));
  });
  if (!show()) return null;
  return (
    <details class="mq-proposed" open={open()}>
      <summary class="mq-proposed-summary">Proposed changes · {count()} change{count() === 1 ? "" : "s"}</summary>
    <div class="mq-proposed-body" role="region" aria-label="Save to the project file">
      <Show when={form()?.error() === null ? S.saveErrorNow() : null}>
        {(message) => <SaveErrorOverride message={message()} />}
      </Show>
      <Show when={confirming() && changes() && !problem()}>
        <div class="confirm" role="group" aria-label="Confirm the save" data-item="merge-queue.save-project#confirm">
          <p class="field-label">Confirm the save</p>
          <Show when={cw()}>
            {(w) => (
              <>
                <p class="text-body">
                  {w().lead}
                  <span class="text-mono">{w().file}</span>
                  {w().tail}
                </p>
                <ul class="confirm-list">
                  <For each={w().lines}>{(l) => <li>{l}</li>}</For>
                </ul>
                <p class="text-caption text-muted">{w().applies}</p>
              </>
            )}
          </Show>
          <div class="confirm-actions">
            <ButtonRow action={pressPart()} label={busy() ? "Saving…" : undefined} size="sm" look="primary" />
            <button type="button" data-local="cancel-confirm" class="button button-sm button-ghost" data-item="merge-queue.save-project#cancel" disabled={busy() || ctx.reading()} aria-describedby={ctx.reading() ? readLine : undefined} onClick={() => mergeQueueLive.cancelConfirm()}>
              Cancel
            </button>
          </div>
        </div>
      </Show>
      <Show when={!confirming() || problem()}>
        <div class="mq-proposed-count" data-item="merge-queue.save-project#count">
          <Show when={problem()} fallback={<p class="text-body">{count()} change{count() === 1 ? "" : "s"} to the project file.</p>}>
            {(p) => <p class="field-error">{p()}</p>}
          </Show>
          <div class="set-actions">
            <ButtonRow action={mergeQueueLive.saveTrigger} label={triggerLabel()} name={byRequest() ? verb() : undefined} part={triggerPart()} size="sm" look="primary" />
            <button type="button" data-local="discard-changes" class="button button-sm button-ghost" data-item="merge-queue.save-project#discard" disabled={busy() || ctx.reading()} aria-describedby={ctx.reading() ? readLine : undefined} onClick={() => mergeQueueLive.discardProject()}>
              Discard Changes
            </button>
          </div>
        </div>
      </Show>
      <Show when={changes() === null && problem() === null ? outcome() : null}>
        {(o) => (
          <p class="text-caption" role="status" data-item="merge-queue.save-project#outcome">
            {o().text}
            <Show when={o().link}>
              {(l) => (
                <>
                  {" "}
                  <a data-item="merge-queue.save-project#open-link" href={l().href} target="_blank" rel="noopener noreferrer">
                    {l().label}
                  </a>
                </>
              )}
            </Show>
          </p>
        )}
      </Show>
    </div>
    </details>
  );
}

/** The screen's save-error line: shown once the form's own banner has been cleared by a re-read (one banner at a time). */
function SaveErrorOverride(props: { message: string }): JSX.Element {
  return (
    <div data-item="frame:merge-queue#save-error" role="alert">
      <p class="text-body">Couldn't save the queue settings.</p>
      <p class="text-caption">{sentence(props.message)} Nothing changed on {S.viewNow()?.target ?? "the target"}.</p>
    </div>
  );
}


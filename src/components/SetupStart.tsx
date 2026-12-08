import { createSignal, For, Show, useContext } from "solid-js";
import type { SetupStart } from "../../shared/setup-start";
import { getSetupChat } from "../lib/api";
import { CardContext } from "../lib/card-controls";
import { clockTime } from "../lib/format";
import { paneScopedId, usePaneScope } from "../lib/pane-scope";
import { createPoll } from "../lib/poll";
import { openingHealth, openingLines, setupChoices, setupToldLabel, type SetupOpening } from "../lib/setup-chat";
import { announce } from "../lib/ui-state";
import { useThreadRows } from "./thread-rows";
import { Icon } from "./ui";
import "./PlaybookCard.css";
import "./SetupStart.css";

/**
 * How a Setup chat opened (§app.project-setup/chat): one line, "Setup chat started from {place}", with what Sova told
 * the chat folded under Show What the Chat Was Told (its hidden note, or an older chat's long first message). Until the
 * user's first message, the opening (§app.project-setup/opening) stands under it.
 */
export function SetupStartRow(props: { start: SetupStart; text: string; time?: string }) {
  const rows = useThreadRows();
  const [open, setOpen] = createSignal(false);
  return (
    <div class="setup-start stack-2">
      <div class="pb-mark">
        <details class="toolcard" onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary class="toolcard-summary">
            <Icon name="chevron-right" small class="icon-twist" />
            <Icon name="chat" small />
            <span class="toolcard-name">{props.start.line}</span>
            <span class="toolcard-arg">{setupToldLabel(open())}</span>
            <Show when={props.time}>{(t) => <span class="toolcard-wake-time">{clockTime(t())}</span>}</Show>
          </summary>
          <div class="toolcard-body">
            <div class="toolcard-section">
              <pre class="toolcard-output">{props.text}</pre>
            </div>
          </div>
        </details>
      </div>
      <Show when={!rows.hasUserRow() && props.start.projectId}>{(id) => <SetupOpeningCard projectId={id()} />}</Show>
    </div>
  );
}

/** The current setup in a few lines, 30-day landing health, and choices that fill the message box: read from the
    project's Setup read (GET /api/projects/:pid/setup), never the chat's words. */
function SetupOpeningCard(props: { projectId: string }) {
  const poll = createPoll(() => getSetupChat(props.projectId), 30_000, { cacheKey: `project:${props.projectId}:setup` });
  const cards = useContext(CardContext);
  const scope = usePaneScope();
  const fill = (text: string) => {
    if (!cards) return;
    cards.stage(text);
    announce(`Put in the message box: ${text}`);
    queueMicrotask(() => document.getElementById(paneScopedId(scope, "composer-input"))?.focus());
  };
  return <Show when={poll.data()?.opening}>{(o) => <SetupOpeningView opening={o()} {...(cards ? { fill } : {})} />}</Show>;
}

/** The opening as drawn. `fill` absent (a view that can't write in the chat): the choices are listed, not offered. */
export function SetupOpeningView(props: { opening: SetupOpening; fill?: (text: string) => void }) {
  return (
    <section class="card setup-opening stack-2" aria-label="Current setup">
      <ul class="setup-opening-lines">
        <For each={openingLines(props.opening)}>{(l) => <li>{l}</li>}</For>
      </ul>
      <Show when={openingHealth(props.opening)}>{(h) => <p class="text-caption setup-opening-health">{h()}</p>}</Show>
      <Show
        when={props.fill}
        fallback={
          <ul class="text-caption setup-opening-choices-list">
            <For each={setupChoices(props.opening.project)}>{(c) => <li>{c.label}</li>}</For>
          </ul>
        }
      >
        {(fill) => (
          <div class="button-row setup-opening-choices" role="group" aria-label="Choices: each fills the message box">
            <For each={setupChoices(props.opening.project)}>
              {(c) => (
                <button type="button" class="button button-sm" title="Puts these words in the message box; nothing is sent until you send" onClick={() => fill()(c.text)}>
                  {c.label}
                </button>
              )}
            </For>
          </div>
        )}
      </Show>
    </section>
  );
}

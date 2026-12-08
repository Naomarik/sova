import { createEffect, createResource, For, on, Show, type JSX } from "solid-js";
import { hoursWords } from "../../shared/merge-digest";
import { getMergeHistorySummary } from "../lib/api";
import { relativeTime } from "../lib/format";
import { mergeChanged } from "../lib/merge-queue-client";
import { causeWords, decisionWords, WEEK_DAYS, weekFigures } from "../lib/merge-week";
import { pipelineHref } from "../lib/projects-route";
import { Icon } from "./ui";

/**
 * The Merge Queue tab's week (§app.merge-queue/health): branches landed, how many needed more than one Land, Land to
 * landed and the hours cards waited on you, each a figure that opens to its branches and what happened to each. Read
 * from the queue's counted history (§app.merge-queue/history-summary), the same count merge.history answers; drawn
 * only once it has been read.
 */
export function MergeQueueWeek(props: { projectId: string }) {
  const [digest, { refetch }] = createResource(() => props.projectId, (id) => getMergeHistorySummary(id, WEEK_DAYS).catch(() => undefined));
  createEffect(on(mergeChanged, () => refetch(), { defer: true }));
  const branchHref = (branch: string) => pipelineHref(props.projectId, "queue", "stories", branch);
  return (
    <Show when={digest()}>
      {(d) => {
        const f = () => weekFigures(d());
        return (
          <section class="mq-week" aria-labelledby="mq-week-title">
            <h3 id="mq-week-title" class="mq-week-title">
              {f().heading}
            </h3>
            <Show when={!f().empty} fallback={<p class="text-caption text-muted mq-week-none">{f().empty}</p>}>
              <div class="mq-week-figures">
                <Figure label={f().landed}>
                  <ul class="mq-week-list">
                    <For each={d().landed.list.items}>
                      {(l) => (
                        <li>
                          <a class="text-mono" href={branchHref(l.branch)}>
                            {l.branch}
                          </a>{" "}
                          · {relativeTime(l.at)}
                        </li>
                      )}
                    </For>
                    <More n={d().landed.list.more} />
                  </ul>
                </Figure>
                <Figure label={f().repeat}>
                  <Show when={d().repeatLands.list.items.length} fallback={<p class="text-caption text-muted">Every branch landed on its first Land.</p>}>
                    <ul class="mq-week-list">
                      <For each={d().repeatLands.list.items}>
                        {(r) => (
                          <li>
                            <a class="text-mono" href={branchHref(r.branch)}>
                              {r.branch}
                            </a>{" "}
                            · {r.lands} Lands{r.landed ? "" : " · still waiting"}: {r.extra.map((x) => causeWords(x.after, x.detail, r.landed)).join("; ")}
                          </li>
                        )}
                      </For>
                      <More n={d().repeatLands.list.more} />
                    </ul>
                  </Show>
                </Figure>
                <Show when={f().landTime}>
                  {(line) => (
                    <Figure label={line()}>
                      <ul class="mq-week-list">
                        <For each={f().waits}>{(w) => <li>{w.line}</li>}</For>
                      </ul>
                    </Figure>
                  )}
                </Show>
                <Figure label={f().waited}>
                  <Show when={d().waitedOnYou.list.items.length} fallback={<p class="text-caption text-muted">No card waited on you.</p>}>
                    <ul class="mq-week-list">
                      <For each={d().waitedOnYou.list.items}>
                        {(w) => (
                          <li>
                            <a class="text-mono" href={branchHref(w.branch)}>
                              {w.branch}
                            </a>{" "}
                            · {decisionWords(w.kind)} · {hoursWords(w.ms)}
                            {w.open ? " · still waiting" : ""}
                          </li>
                        )}
                      </For>
                      <More n={d().waitedOnYou.list.more} />
                    </ul>
                  </Show>
                </Figure>
              </div>
            </Show>
          </section>
        );
      }}
    </Show>
  );
}

/** One figure, opening to what is behind it (native details: one click, no script needed to read it). */
function Figure(props: { label: string; children: JSX.Element }) {
  return (
    <details class="disclosure mq-week-item">
      <summary class="disclosure-summary">
        <Icon name="chevron-right" small class="icon-twist" />
        <span class="disclosure-label">{props.label}</span>
      </summary>
      <div class="mq-week-body">{props.children}</div>
    </details>
  );
}

function More(props: { n: number }) {
  return (
    <Show when={props.n > 0}>
      <li class="text-muted">and {props.n} more</li>
    </Show>
  );
}

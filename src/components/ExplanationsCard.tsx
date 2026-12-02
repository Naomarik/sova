import { Show } from "solid-js";
import type { ExplanationInfo } from "../../shared/protocol";
import { explanationsGlance } from "../lib/explanations";
import { explanationsHref } from "../lib/insights";
import { relativeTime, stampTime } from "../lib/format";
import { CountChip } from "./ui";
import "../extensions.css";

/**
 * The overview's Explanations section (§chat.transcript/landing-page): one card in the Mesh card's
 * shape, always shown, leading to #/explanations — the way in on a phone (list → Overview → here).
 */
export function ExplanationsCard(props: { explanations: ExplanationInfo[] | undefined; now: number }) {
  const glance = () => explanationsGlance(props.explanations ?? []);
  return (
    <section class="explain-section" aria-labelledby="explain-section-title">
      <h2 class="explain-section-head" id="explain-section-title">
        Explanations
      </h2>
      <ul class="ext-grid ext-grid-full">
        <li>
          <a class="card ext-card" href={explanationsHref()}>
            <div class="ext-card-head">
              <span class="icon ext-card-icon" style={{ "--icon": "url(/icons/file.svg)" }} aria-hidden="true" />
              <h3 class="ext-card-title">Explanations</h3>
              <Show when={props.explanations}>
                <CountChip>
                  <span class="text-num">{glance().count}</span>
                </CountChip>
              </Show>
            </div>
            <p class="ext-card-body">
              <Show when={props.explanations} fallback="Reading explanations…">
                <Show
                  when={glance().latest}
                  fallback={
                    <>
                      No explanations yet. Run <code>/explain</code> in a session to write one.
                    </>
                  }
                >
                  {(l) => (
                    <>
                      Latest · {l().topic} ·{" "}
                      <span title={stampTime(l().createdAt, props.now)}>{relativeTime(l().createdAt, props.now)}</span>
                    </>
                  )}
                </Show>
              </Show>
            </p>
          </a>
        </li>
      </ul>
    </section>
  );
}

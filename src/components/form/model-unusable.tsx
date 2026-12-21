/**
 * Settings kit (SUM-019/182): a model row's plain-data warning state (`RowCopy.unusable`), drawn as a warn banner
 * under `<of ?? id>#unusable` while the screen passes it (Summaries' "neither model can run" warning). Own module,
 * handed to ModelRowShell as `unusable` by the rows that may draw it, so a row without it (Overseer's explorer row)
 * never loads it. Own module, never the shared page chunk.
 */
import type { JSX } from "solid-js";
import type { RowCopy } from "../../../shared/settings-kit";
import { Banner } from "../ui";

export function UnusableBanner(props: { id: string; copy?: RowCopy<unknown> }): JSX.Element | undefined {
  const u = props.copy?.unusable;
  return u ? (
    <div data-item={`${u.of ?? props.id}#unusable`}>
      <Banner tone="warn" title={u.title} body={u.body} />
    </div>
  ) : undefined;
}

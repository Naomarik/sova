// Fixture for item 68's tests (src/lib/settings-kit-folds.test.ts): the kit's fold, group, reset and button drawers
// together, a status view for fold summaries, two exclusive fold members sharing the alignment.style choice field,
// and a probe component standing in for an in-progress sign-in (its onMount/onCleanup count mounts and cancels).
import { createComponent, createSignal, For, onCleanup, onMount } from "solid-js";
import { BUTTON_ITEM_DRAWER } from "../../components/form/button-item";
import { FOLD_DRAWER } from "../../components/form/fold";
import { foldView } from "../../components/form/fold-view";
import { GROUP_DRAWER } from "../../components/form/group";
import { RESET_ITEM_DRAWER } from "../../components/form/reset-button";

export const FIXTURE_DRAWERS = { fold: FOLD_DRAWER, group: GROUP_DRAWER, reset: RESET_ITEM_DRAWER, button: BUTTON_ITEM_DRAWER };
export const FIXTURE_ROW_DRAWERS = FIXTURE_DRAWERS;
export const FIXTURE_VIEWS = { status: () => "Open by default" };
export const FIXTURE_R1_WORDS = { readFailed: "Couldn't read the alignment settings." };
export const FIXTURE_R1_VIEWS = FIXTURE_VIEWS;
export const FIXTURE_R1_DRAWERS = FIXTURE_DRAWERS;
export const FOLD_VIEW = foldView;
const [ask, setAsk] = createSignal<{ tab: string; id: string } | null>(null);
export const FIXTURE_ASK = { ask, setAsk };

const alive: Record<string, number> = {};
const cancelled: Record<string, number> = {};
export const PROBE = {
  alive: (name = "signin") => alive[name] ?? 0,
  cancelled: (name = "signin") => cancelled[name] ?? 0,
  reset: () => {
    for (const k of Object.keys(alive)) delete alive[k];
    for (const k of Object.keys(cancelled)) delete cancelled[k];
  },
};
export function Probe(props: { name?: string }) {
  const name = () => props.name ?? "signin";
  onMount(() => {
    alive[name()] = (alive[name()] ?? 0) + 1;
    onCleanup(() => {
      alive[name()] = (alive[name()] ?? 0) - 1;
      cancelled[name()] = (cancelled[name()] ?? 0) + 1;
    });
  });
  return <span data-item={`probe-${props.name ?? "signin"}`}>signing in</span>;
}

const MEMBERS = [
  { id: "providers.0", label: "Claude", value: "default" },
  { id: "providers.1", label: "OpenAI", value: "pm" },
];

/** Two exclusive fold group members sharing one choice field (Alignment's alignment.style), each with a probe. */
export function TwoMembers(props: Record<string, unknown>) {
  return (
    <For each={MEMBERS}>
      {(m) =>
        foldView({
          view: props.view as never,
          id: m.id,
          sectionId: "choices",
          kind: "group",
          fold: { summary: m.label, exclusive: { field: "alignment.style", value: m.value } },
          group: { legend: m.label, items: [] },
          where: undefined,
          renderItems: () => createComponent(Probe, { name: m.id }),
          prefix: m.id,
        }) as never
      }
    </For>
  );
}

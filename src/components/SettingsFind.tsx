import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { SearchEntry } from "../lib/settings/search";
import { FIND_LABEL } from "../lib/settings/find-label";
import { chunkCache } from "../lib/settings/chunk-cache";
import { PAGE_GROUPS, PAGES, PAGES_BY_ID } from "../lib/settings/pages";
import { readSettingsFacts } from "../lib/settings/find-facts";
import type { SettingsFacts } from "../lib/settings/find-world";
import type { findSettings } from "../lib/settings/find-index";
import type { SettingsTab } from "../lib/settings-nav";
import { enterRow, findKey } from "../lib/settings/find-keys";
import { SearchField } from "./form";
import { Icon } from "./ui";

/** One row of the find box: a screen to open, or a setting on one. */
interface FindOption {
  /** The option's element id (the input's aria-activedescendant). */
  key: string;
  label: string;
  /** Under the label: a hit's group or screen; the empty list's rows sit under their group and need none. */
  desc?: string;
  end?: string;
  screen: SettingsTab;
  section?: string;
  /** The declaration a find hit names: its row is scrolled to and focused in its section. */
  item?: string;
}

/** The search index (the declarations, Kit's pages and the sections), loaded when the box first opens or its trigger
    is pointed at, never with the dialog: the frame stays small. */
const findIndex = chunkCache({ index: () => import("../lib/settings/find-index") });

const screenDesc = (screen: SettingsTab) => PAGE_GROUPS.find((g) => g.id === PAGES_BY_ID[screen].group)!.label;

/** A search hit as a row: a screen reads its group; a section or a setting, the screen (and section) it is on. */
function hitOption(hit: SearchEntry, i: number): FindOption {
  const page = PAGES_BY_ID[hit.screen];
  const section = hit.kind === "section" ? undefined : hit.sectionTitle;
  const item = hit.item ?? hit.id;
  return {
    key: `settings-find-hit-${i}`,
    label: hit.label,
    desc: hit.kind === "screen" ? screenDesc(hit.screen) : `In ${page.title}${section ? ` · ${section}` : ""}`,
    screen: hit.screen,
    ...(hit.section ? { section: hit.section } : {}),
    ...(item ? { item } : {}),
  };
}

/**
 * "Find a setting · all 22" in the dialog's head (design J): a trigger, and under it a popover with a
 * search box. Empty, it lists the 22 screens in their five groups; typed into, it lists what the
 * search index (lib/settings/search.ts) finds, best first. Arrow keys move, Enter opens (the row stepped to,
 * else the first match; on the empty list only a row stepped to), Esc closes the popover first, wherever focus
 * is in the dialog; `/` anywhere in the dialog but where the user is typing opens it.
 */
export function SettingsFind(props: {
  /** The screen showing: its row in the empty list says Open. */
  current: SettingsTab;
  /** The screens holding unsaved changes: their rows say Changed. */
  unsaved: ReadonlySet<SettingsTab>;
  /** A row was chosen: open its screen, at its section (and its row, for a declaration hit) when it names one. */
  onPick(screen: SettingsTab, section?: string, item?: string): void;
}) {
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [active, setActive] = createSignal(-1);
  let trigger!: HTMLButtonElement;
  let box!: HTMLDivElement;

  /** What the server says now of the facts the declarations' conditions name; none known until the box first opens. */
  const [facts, setFacts] = createSignal<SettingsFacts>({ values: {}, holds: {} });
  /** The index once loaded; "failed" when its chunk didn't come (the box's next open asks again). */
  const [index, setIndex] = createSignal<typeof findSettings | "failed" | null>(null);
  const hits = createMemo(() => {
    const find = index();
    return typeof find === "function" ? find(query(), facts()).map(hitOption) : [];
  });
  /** The empty list: every screen, in its group. */
  const groups = createMemo(() =>
    PAGE_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      options: PAGES.filter((p) => p.group === g.id).map(
        (p): FindOption => ({
          key: `settings-find-screen-${p.id}`,
          label: p.title,
          end: props.unsaved.has(p.id) ? "Changed" : p.id === props.current ? "Open" : undefined,
          screen: p.id,
        }),
      ),
    })),
  );
  const typed = () => query().trim() !== "";
  /** The rows in the order arrow keys step through them. */
  const options = () => (typed() ? hits() : groups().flatMap((g) => g.options));
  const foot = () => {
    if (!typed()) return `${PAGES.length} screens in ${PAGE_GROUPS.length} groups. Arrow keys move, Enter opens, Esc closes.`;
    if (index() === "failed") return "Couldn't load the search. Close the box and open it again to try again.";
    if (index() === null) return "Loading the search…";
    const n = hits().length;
    if (n === 0) return `Nothing matches “${query().trim()}”. Clear the box to see all ${PAGES.length}.`;
    return `${n} ${n === 1 ? "match" : "matches"}. Enter opens the first.`;
  };

  const show = () => {
    setQuery("");
    setActive(-1);
    setOpen(true);
    void readSettingsFacts().then(setFacts);
    if (typeof index() !== "function") {
      if (index() === "failed") setIndex(null);
      findIndex.load("index").then(
        (m) => setIndex(() => m.findSettings),
        () => setIndex("failed"),
      );
    }
    document.getElementById("settings-find-q")?.focus();
  };
  const hide = (refocus: boolean) => {
    if (!open()) return;
    setOpen(false);
    if (refocus) trigger.focus();
  };
  const move = (delta: number) => {
    const n = options().length;
    if (n === 0) return;
    const next = (active() + delta + n) % n;
    setActive(next);
    document.getElementById(options()[next]!.key)?.scrollIntoView({ block: "nearest" });
  };
  const pick = (o: FindOption | undefined) => {
    if (!o) return;
    setOpen(false);
    props.onPick(o.screen, o.section, o.item);
  };

  onMount(() => {
    // A press outside the box and its trigger closes it, leaving focus where the press put it.
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (open() && !box.contains(t) && !trigger.contains(t)) hide(false);
    };
    // On the dialog itself, so both keys are met before the dialog's own Esc and the app's own `/` (Search
    // sessions, which fires under a modal), and stopped here.
    // Esc closes the box first, even once Tab has taken focus out of it; `/` opens it unless the user is typing
    // where the key was pressed (lib/settings/find-keys.ts).
    const keys = (e: KeyboardEvent) => {
      const act = findKey({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, target: e.target as HTMLElement | null }, open());
      if (!act) return;
      e.preventDefault();
      e.stopPropagation();
      if (act === "close") hide(true);
      else show();
    };
    const dialog = trigger.closest<HTMLElement>(".settings-modal");
    document.addEventListener("mousedown", down);
    dialog?.addEventListener("keydown", keys);
    onCleanup(() => {
      document.removeEventListener("mousedown", down);
      dialog?.removeEventListener("keydown", keys);
    });
  });

  const Option = (o: FindOption, i: () => number) => (
    <div
      class="popover-item settings-find-option"
      classList={{ "popover-item-detail": !!o.desc }}
      role="option"
      id={o.key}
      aria-selected={active() === i()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => pick(o)}
    >
      <span class="popover-item-text">
        <span class="popover-item-label">{o.label}</span>
        <Show when={o.desc}>
          <span class="popover-item-desc">{o.desc}</span>
        </Show>
      </span>
      <Show when={o.end}>
        <span class="popover-item-end">{o.end}</span>
      </Show>
    </div>
  );

  return (
    <>
      <button
        type="button"
        class="settings-find-trigger"
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls="settings-find"
        aria-keyshortcuts="/"
        data-item="frame:shell#search"
        ref={trigger}
        onPointerEnter={() => findIndex.preload("index")}
        onFocus={() => findIndex.preload("index")}
        onClick={() => (open() ? hide(true) : show())}
      >
        <Icon name="search" small />
        <span class="settings-find-trigger-label">{FIND_LABEL}</span>
        <kbd aria-hidden="true">/</kbd>
      </button>
      <div class="popover settings-find" id="settings-find" hidden={!open()} ref={box}>
        <SearchField
          class="settings-find-input"
          id="settings-find-q"
          label="Find a setting"
          role="combobox"
          aria-expanded={open()}
          aria-controls="settings-find-list"
          aria-autocomplete="list"
          aria-activedescendant={active() >= 0 ? options()[active()]?.key : undefined}
          spellcheck={false}
          placeholder="Try “phone”, “model”, or “theme”"
          value={query()}
          onInput={(raw) => {
            setQuery(raw);
            setActive(typed() && hits().length > 0 ? 0 : -1);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(enterRow(options(), active(), typed()));
            }
          }}
        />
        <div class="settings-find-list" id="settings-find-list" role="listbox" aria-label="Settings">
          <Show
            when={typed()}
            fallback={
              <div class="settings-find-groups">
                <For each={groups()}>
                  {(g, gi) => (
                    <div role="group" aria-label={g.label}>
                      <div class="popover-label" aria-hidden="true">
                        {g.label}
                      </div>
                      <For each={g.options}>
                        {(o, oi) =>
                          Option(o, () =>
                            groups()
                              .slice(0, gi())
                              .reduce((n, x) => n + x.options.length, oi()),
                          )
                        }
                      </For>
                    </div>
                  )}
                </For>
              </div>
            }
          >
            <For each={hits()}>{(o, i) => Option(o, i)}</For>
          </Show>
        </div>
        <p class="settings-find-foot" role="status">
          {foot()}
        </p>
      </div>
    </>
  );
}

import { createMemo, createSignal, For, type JSX, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { ExplanationInfo, SessionSummary, TranscriptItem } from "../../shared/protocol";
import type { DocumentUse } from "../../shared/document-files";
import { designGrid } from "./DesignCard";
import { DesignGallery } from "./DesignGallery";
import { DesignPageAssets } from "./DesignBriefImages";
import { designCardTargets } from "../lib/design-rows";
import { useDesignStore } from "../lib/design-store";
import { explainCaption, explainHref, explainInterrupted, explainState } from "../lib/explain";
import { relativeTime } from "../lib/format";
import { filePress, galleryEmpty, galleryOf, type GalleryDrawing, type GalleryFile, type GalleryImage, shownFolder } from "../lib/gallery";
import type { IconName } from "../lib/icon-names";
import { type JumpTarget, jumpToTarget } from "../lib/jump";
import { hostOf } from "../lib/mesh";
import { attachmentUrl, shortName, transcriptImageUrl } from "../lib/path-attachments";
import { remoteIdentity } from "../lib/remote-status";
import { openSessionFile } from "../lib/session-file";
import { absoluteTime } from "../lib/spend";
import { copyText, openLightbox, toast } from "../lib/ui-state";
import { KINDS } from "../vis/registry";
import { isDrawer } from "./SessionTimeline";
import { Banner, Chip, Icon } from "./ui";
import "./SessionGallery.css";

/** A section shows this many of its newest items, then Show All. */
const FIRST = 12;

/** Which sections are folded, per chat, for as long as the page is open: a tab switch keeps them. */
const folded = new Map<string, Set<string>>();

/** The section's items, each kept mounted (its focus, its loaded picture) while its key stays in the list. */
function Section<T>(props: {
  path: string;
  title: string;
  items: readonly T[];
  keyOf(item: T): string;
  /** "tiles": a grid of pictures; else rows on one card. */
  as?: "tiles";
  children: (item: () => T) => JSX.Element;
}) {
  const [all, setAll] = createSignal(false);
  const shown = () => (all() ? props.items : props.items.slice(0, FIRST));
  const byKey = createMemo(() => new Map(shown().map((x) => [props.keyOf(x), x])));
  let list!: HTMLUListElement;
  const showAll = () => {
    const from = shown().length;
    setAll(true);
    // The button that had focus is gone: the first item it brought takes it.
    queueMicrotask(() => list.children[from]?.querySelector<HTMLElement>("button, a")?.focus());
  };
  return (
    <Show when={props.items.length > 0}>
      <Fold path={props.path} title={props.title} count={props.items.length}>
        <ul ref={list} class={props.as === "tiles" ? "gallery-tiles" : "list gallery-list"} aria-label={props.title}>
          <For each={[...byKey().keys()]}>{(key) => <Show when={byKey().get(key)}>{(item) => props.children(item as () => T)}</Show>}</For>
        </ul>
        <Show when={shown().length < props.items.length}>
          <button type="button" class="button button-sm gallery-all" onClick={showAll}>
            Show All {props.items.length}
          </button>
        </Show>
      </Fold>
    </Show>
  );
}

/** A section's heading with its count, which folds it. */
function Fold(props: { path: string; title: string; count: number; children: JSX.Element }) {
  const closed = () => folded.get(props.path)?.has(props.title) ?? false;
  return (
    <details
      class="gallery-fold"
      open={!closed()}
      onToggle={(e) => {
        const set = folded.get(props.path) ?? new Set();
        if (e.currentTarget.open) set.delete(props.title);
        else set.add(props.title);
        folded.set(props.path, set);
      }}
    >
      <summary class="gallery-fold-head">
        <Icon name="chevron-right" small class="icon-twist" />
        <h3 class="text-eyebrow gallery-fold-title">{props.title}</h3>
        <Show when={props.count > 0}>
          <span class="chip chip-count">{props.count}</span>
        </Show>
      </summary>
      <div class="gallery-fold-body">{props.children}</div>
    </details>
  );
}

const times = (n: number) => (n > 1 ? `×${n}` : "");
const line = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/** Where a picture was, as its tile says it and as its name in full. */
function imageWords(img: GalleryImage): { source: string; alt: string } {
  const name = img.name ? shortName(img.name) : "";
  const f = img.from;
  switch (f.kind) {
    case "you":
      return { source: "You", alt: line("Image in your message", name) };
    case "message":
      return { source: "Message", alt: line("Image in a message", name) };
    case "reply":
      return { source: "Reply", alt: line("Image in a reply", name) };
    case "report":
      return { source: "Report", alt: line("Image in a report", name) };
    case "tool":
      return { source: f.tool, alt: line(`Image from ${f.tool}`, name) };
    default:
      return { source: "Note", alt: line("Image in a note", name) };
  }
}

const DRAWING_ICON: Record<string, IconName> = {
  flow: "network",
  state: "network",
  sequence: "arrow-right",
  tree: "branch",
  chart: "activity",
  timeline: "clock",
  steps: "check-double",
  wireframe: "panel-collapse",
  matrix: "grid",
  code: "code",
  svg: "pencil",
};
const drawingKind = (d: GalleryDrawing): string => KINDS[d.kind]?.label ?? d.kind;

const USE_WORD: Record<DocumentUse, string> = { written: "Written", read: "Read", named: "Named by you" };
const usesLine = (f: GalleryFile): string => line(...(["written", "read", "named"] as const).map((u) => f.uses[u] > 0 && [USE_WORD[u], times(f.uses[u])].filter(Boolean).join(" ")));

/** A link's address without its scheme, as a browser's bar shows it. */
const shownAddress = (url: string): string => url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "");

/**
 * The Gallery tab: what this chat showed or made, by kind, newest first, each one press from its place in the chat.
 * The kinds come from the pane's one read of the chat (lib/gallery.ts); the Lookbook's designs and page assets are
 * the design store's. Every item has Show in Chat; pressing the item itself opens it, or does the same where there
 * is nothing to open.
 */
export function SessionGallery(props: {
  path: string;
  /** The pane's light rows: null until its first read lands. */
  items: readonly TranscriptItem[] | null;
  /** Why that first read failed. */
  failed: string | null;
  explanations: readonly ExplanationInfo[];
  /** The insight (which brings the explanations) hasn't settled. */
  pending: boolean;
  summary: SessionSummary | undefined;
  /** The chat has workers: the foot says where their items are. */
  workers: boolean;
  now: number;
  /** Closes the pane: a jump from the drawer band would otherwise land behind it. */
  onClose(): void;
}) {
  const designs = useDesignStore(props.path, hostOf(props.path));
  const lookbook = () => (designs.view()?.runs.length ?? 0) > 0;
  const cwd = createMemo(() => props.summary?.remoteCwd ?? props.summary?.cwd);
  /** An ssh chat's own folder is a local stand-in, `<some folder><its folder on the target>`. */
  const standIn = createMemo(() => {
    const s = props.summary;
    return s?.remoteCwd && s.cwd.endsWith(s.remoteCwd) ? s.cwd.slice(0, -s.remoteCwd.length) : undefined;
  });
  const gallery = createMemo(() => galleryOf(props.items ?? [], props.explanations, cwd(), standIn()));
  /** Nothing to show, and nothing still on its way that could change that. */
  const empty = () => props.items !== null && !props.pending && (designs.view() !== null || designs.error() !== null) && !lookbook() && galleryEmpty(gallery());
  /** The chat's files are on another computer: they lead to their place, and don't open. */
  const elsewhere = () => !!hostOf(props.path) || !!remoteIdentity(props.summary ?? { cwd: "" });

  /** `target` undefined: the item has no place in the conversation on screen. */
  const jump = (target: JumpTarget | undefined) => {
    const missing = () => toast("That message isn't in the transcript on screen.");
    if (!target) return missing();
    // A jump that waits for older rows still closes the drawer: the thread is where it lands.
    if (jumpToTarget(target, props.path, missing) === "missing") return;
    if (isDrawer()) props.onClose();
  };
  const when = (at: string | undefined) => (at ? relativeTime(at, props.now) : "");
  const atTitle = (at: string | undefined) => (at ? absoluteTime(at, props.now) : undefined);

  /** Pictures the browser couldn't draw (a format the server doesn't send, a file since deleted), by item. */
  const [broken, setBroken] = createSignal<ReadonlySet<string>>(new Set());
  const srcOf = (img: GalleryImage): string | null =>
    !img.picture || broken().has(img.key) ? null : "file" in img.picture ? attachmentUrl(img.picture.file) : transcriptImageUrl(props.path, img.picture.rowId, img.picture.index);
  const view = (img: GalleryImage, opener: HTMLElement) => {
    const steps = gallery().images.flatMap((x) => {
      const src = srcOf(x);
      return src ? [{ key: x.key, src, alt: imageWords(x).alt, jump: () => jump(x.target) }] : [];
    });
    const at = steps.findIndex((x) => x.key === img.key);
    if (at < 0) return jump(img.target);
    openLightbox(steps, at, opener);
  };

  const ShowInChat = (p: { target: JumpTarget | undefined; what: string }) => (
    <button type="button" class="button button-sm button-ghost gallery-jump" aria-label={`Show in Chat: ${p.what}`} onClick={() => jump(p.target)}>
      Show in Chat
    </button>
  );
  /** Each Lookbook run's card in the chat; null: the host doesn't say which card is which run's. */
  const cards = createMemo(() => designCardTargets(props.items ?? []));
  /** A design's or a page asset's Show in Chat: its run's card. */
  const cardJump = (runId: string | undefined, what: string) => (
    <Show when={props.items !== null && cards()}>
      <ShowInChat target={runId === undefined ? undefined : cards()?.get(runId)} what={what} />
    </Show>
  );
  /** A row: its main part, pressed, opens the item (`href`, `onOpen`); beside it, its actions. */
  const Row = (p: { icon: IconName; title: string; /** What the icon says, for a reader that doesn't see it. */ kind?: string; hint?: string; meta: JSX.Element; name?: string; target: JumpTarget; href?: string; onOpen?(): void; extra?: JSX.Element; external?: boolean }) => (
    <li class="gallery-row">
      <Dynamic
        component={p.href ? "a" : "button"}
        type={p.href ? undefined : "button"}
        href={p.href}
        target={p.external ? "_blank" : undefined}
        rel={p.external ? "noopener noreferrer" : undefined}
        class="list-row list-row-interactive gallery-open"
        title={p.hint}
        onClick={p.href ? undefined : () => (p.onOpen ? p.onOpen() : jump(p.target))}
      >
        <Icon name={p.icon} />
        <span class="list-main">
          <Show when={p.kind}>
            <span class="visually-hidden">{p.kind}: </span>
          </Show>
          <span class="list-title">
            {p.title}
            <Show when={p.external}>
              <span class="visually-hidden"> (opens in a new tab)</span>
            </Show>
          </span>
          {p.meta}
        </span>
      </Dynamic>
      {p.extra}
      <ShowInChat target={p.target} what={p.name ?? p.title} />
    </li>
  );
  const Meta = (p: { text: string; at?: string }) => (
    <span class="list-meta" title={atTitle(p.at)}>
      {line(p.text, when(p.at))}
    </span>
  );

  return (
    <div class="session-panel-scroll session-gallery" tabindex="0" aria-busy={props.items === null && !props.failed ? "true" : undefined}>
      <Show when={props.items === null && props.failed}>
        {(message) => <Banner tone="error" title="Couldn't read this chat for its gallery." body={`Nothing was changed. ${message()}`} />}
      </Show>
      <Show when={empty()}>
        <div class="empty subagents-empty">
          <p class="empty-title">0 images, drawings or files in this chat yet.</p>
          <p class="empty-body">They show up here as you and the agent add them.</p>
        </div>
      </Show>

      <Show when={lookbook()}>
        <Fold path={props.path} title="Lookbook" count={designGrid(designs.view()).length}>
          <DesignGallery path={props.path} showInChat={cardJump} />
          <DesignPageAssets path={props.path} showInChat={cardJump} />
        </Fold>
      </Show>

      <Section path={props.path} title="Images" items={gallery().images} keyOf={(x) => x.key} as="tiles">
        {(img) => {
          const words = () => imageWords(img());
          const name = () => (img().name ? shortName(img().name!) : "");
          const label = () => line(words().alt, img().count > 1 && `seen ${img().count} times`);
          return (
            <li class="gallery-tile">
              <button
                type="button"
                class="thumb gallery-thumb"
                aria-label={label()}
                aria-haspopup={srcOf(img()) ? "dialog" : undefined}
                title={img().name}
                onClick={(e) => view(img(), e.currentTarget)}
              >
                <Show
                  when={srcOf(img())}
                  fallback={
                    <span class="gallery-none">
                      <Icon name="image" />
                      No picture
                    </span>
                  }
                >
                  {(src) => <img src={src()} alt="" loading="lazy" decoding="async" onError={() => setBroken((s) => new Set(s).add(img().key))} />}
                </Show>
              </button>
              <p class="gallery-tile-name" title={img().name}>
                {name() || words().source}
              </p>
              <p class="gallery-tile-meta" title={atTitle(img().at)}>
                {line(times(img().count), !!name() && words().source, when(img().at))}
              </p>
              <ShowInChat target={img().target} what={label()} />
            </li>
          );
        }}
      </Section>

      <Section path={props.path} title="Drawings" items={gallery().drawings} keyOf={(x) => x.key}>
        {(d) => (
          <Row
            icon={DRAWING_ICON[d().kind] ?? "mode-vis"}
            title={d().title ?? drawingKind(d())}
            hint={d().title}
            kind={d().title && drawingKind(d())}
            meta={<Meta text={d().align ? `On Alignment ${d().align}` : "In a reply"} at={d().at} />}
            target={d().target}
          />
        )}
      </Section>

      <Section path={props.path} title="Tours" items={gallery().tours} keyOf={(x) => x.key}>
        {(t) => <Row icon="compass" title={t().title} hint={t().title} meta={<Meta text={`${t().steps} ${t().steps === 1 ? "step" : "steps"}`} at={t().at} />} target={t().target} />}
      </Section>

      <Section path={props.path} title="Explanations" items={gallery().explanations} keyOf={(x) => x.info.id}>
        {(x) => (
          <li class="gallery-row">
            <ExplainBody item={x().info} now={props.now} />
            <ShowInChat target={x().target} what={x().info.topic} />
          </li>
        )}
      </Section>

      <Section path={props.path} title="Files" items={gallery().files} keyOf={(x) => x.key}>
        {(f) => {
          const cut = () => f().path.lastIndexOf("/");
          const opens = () => filePress(f(), elsewhere()) === "open";
          return (
            <Row
              icon="file"
              title={f().path.slice(cut() + 1)}
              hint={f().path}
              meta={
                <>
                  <span class="list-meta text-mono gallery-folder">
                    <bdi>{shownFolder(f().path, cwd())}</bdi>
                  </span>
                  <Meta text={usesLine(f())} at={f().at} />
                </>
              }
              target={f().target}
              onOpen={opens() ? () => void openSessionFile(props.path, f().path) : undefined}
              extra={
                <Show when={!opens()}>
                  <button type="button" class="button button-icon button-ghost gallery-copy" aria-label={`Copy Path: ${f().path.slice(cut() + 1)}`} title="Copy Path" onClick={() => void copyText(f().path, "Copied path.")}>
                    <Icon name="copy" />
                  </button>
                </Show>
              }
            />
          );
        }}
      </Section>

      <Section path={props.path} title="Links" items={gallery().links} keyOf={(x) => x.key}>
        {(l) => <Row icon="link" title={shownAddress(l().url)} hint={l().url} meta={<Meta text={times(l().count)} at={l().at} />} target={l().target} href={l().url} external />}
      </Section>

      <Show when={props.workers && props.items !== null}>
        <p class="usage-note text-muted">Workers' pictures and drawings are in each worker's transcript, on the Agents tab.</p>
      </Show>
    </div>
  );
}

/**
 * One explanation, in ExplainCard's three states: ok links out; failed (`error`) wrote no page, so
 * it is not a link and states its reason; noted (`note`) links out and carries the note.
 */
function ExplainBody(props: { item: ExplanationInfo; now: number }) {
  const state = () => explainState(props.item);
  const body = () => (
    <span class="list-main">
      <span class="list-title">{props.item.topic}</span>
      <Show when={props.item.summary}>
        <span class="explain-row-summary">{props.item.summary}</span>
      </Show>
      <span class="list-meta">{explainCaption(props.item, props.now)}</span>
      <Show when={state() === "failed"}>
        <span class="explain-row-state">{props.item.error}</span>
      </Show>
      <Show when={state() === "noted"}>
        <span class="explain-row-state text-muted">{props.item.note}</span>
      </Show>
    </span>
  );
  return (
    <Show
      when={state() !== "failed"}
      fallback={
        <div class="list-row explain-row gallery-open">
          {body()}
          <Show when={explainInterrupted(props.item)} fallback={<Chip tone="error">Failed</Chip>}>
            <Chip tone="warn">Interrupted</Chip>
          </Show>
        </div>
      }
    >
      <a class="list-row list-row-interactive explain-row gallery-open" href={explainHref(props.item.id)}>
        <span class="visually-hidden">Explanation: </span>
        {body()}
      </a>
    </Show>
  );
}

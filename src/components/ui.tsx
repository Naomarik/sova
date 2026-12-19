import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import type { IconName } from "../lib/icon-names";

export type { IconName };

/** A shipped SVG as a mask over currentColor (base.css `span.icon`). Decorative unless labelled. */
export function Icon(props: { name: IconName; small?: boolean; class?: string }) {
  return (
    <span
      class={`icon${props.small ? " icon-sm" : ""}${props.class ? ` ${props.class}` : ""}`}
      style={{ "--icon": `url(/icons/${props.name}.svg)` }}
      aria-hidden="true"
    />
  );
}

export type Tone = "info" | "warn" | "error" | "success";

const TONE_ICON: Record<Tone, IconName> = {
  info: "info",
  warn: "alert-circle",
  error: "alert-circle",
  success: "info",
};

export function Banner(props: {
  tone: Tone;
  title: JSX.Element;
  body?: JSX.Element;
  action?: JSX.Element;
  icon?: IconName;
  /** "compact": one tight row, for a standing line above a transcript. */
  size?: "compact";
}) {
  return (
    <div class={`banner banner-${props.tone}${props.size === "compact" ? " banner-compact" : ""}`} role={props.tone === "error" ? "alert" : "status"}>
      <Icon name={props.icon ?? TONE_ICON[props.tone]} class="banner-icon" />
      <div class="banner-main">
        <p class="banner-title">{props.title}</p>
        <Show when={props.body}>
          <p class="banner-body">{props.body}</p>
        </Show>
      </div>
      <Show when={props.action}>
        <div class="banner-action">{props.action}</div>
      </Show>
    </div>
  );
}

export function Chip(props: {
  tone?: Tone | "accent";
  live?: boolean;
  count?: boolean;
  children: JSX.Element;
  title?: string;
}) {
  return (
    <span
      class={`chip${props.tone ? ` chip-${props.tone}` : ""}${props.live ? " chip-live" : ""}${props.count ? " chip-count" : ""}`}
      title={props.title}
    >
      <i class="chip-dot" />
      {props.children}
    </span>
  );
}

/** A neutral aggregate ("3 working"): no dot, no pulse. A link when `href` is set. */
export function CountChip(props: { href?: string; title?: string; children: JSX.Element }) {
  return (
    <Show
      when={props.href}
      fallback={
        <span class="chip chip-count" title={props.title}>
          {props.children}
        </span>
      }
    >
      <a class="chip chip-count" href={props.href} title={props.title}>
        {props.children}
      </a>
    </Show>
  );
}

/**
 * Wordless placeholder shapes for a part still loading (the design system's skeleton): `lines` bars,
 * the last one shorter. Shown only after ~300 ms, so a read that answers at once never flashes one.
 */
export function Placeholder(props: { lines?: number; class?: string; label?: string }) {
  const [shown, setShown] = createSignal(false);
  const t = setTimeout(() => setShown(true), 300);
  onCleanup(() => clearTimeout(t));
  return (
    <div class={`placeholder${props.class ? ` ${props.class}` : ""}`} aria-busy="true" aria-label={props.label}>
      <Show when={shown()}>
        <For each={Array.from({ length: props.lines ?? 3 }, (_, i) => i)}>{(i) => <span class="skeleton skeleton-line" style={i === (props.lines ?? 3) - 1 && i > 0 ? { width: "60%" } : undefined} />}</For>
      </Show>
    </div>
  );
}

/** Copy button whose icon turns into a check for 1.5s after a successful copy. */
export function CopyButton(props: {
  label: string;
  text: () => string;
  onCopy(text: string): Promise<boolean>;
  iconOnly?: boolean;
  /** What the copy is for, on hover. Default: none on the labelled button, the label when icon-only. */
  title?: string;
}) {
  const [copied, setCopied] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  const click = async (e: MouseEvent) => {
    e.preventDefault(); // inside a <summary>-less card section; never toggles anything
    if (await props.onCopy(props.text())) {
      setCopied(true);
      clearTimeout(timer);
      timer = setTimeout(() => setCopied(false), 1500);
    }
  };
  return (
    <Show
      when={props.iconOnly}
      fallback={
        <button type="button" class="button button-sm button-ghost" data-local="Copy" title={props.title} onClick={click}>
          <Icon name={copied() ? "check" : "copy"} small />
          {props.label}
        </button>
      }
    >
      <button type="button" class="button button-icon button-ghost" data-local="Copy" aria-label={props.label} title={props.title ?? props.label} onClick={click}>
        <Icon name={copied() ? "check" : "copy"} />
      </button>
    </Show>
  );
}

export { trapFocus } from "../lib/trap-focus";


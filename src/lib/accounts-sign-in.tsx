/** Shared presentation for Claude's code and OpenAI's device and browser steps. */
import { onMount, type JSX } from "solid-js";
import { Icon } from "../components/ui";

/** Reveal only the new step, once. Leave focus and the rest of Settings alone. */
export function revealSignIn(step: HTMLDivElement, fromLoginRow = false): void {
  onMount(() => {
    const panel = step.closest?.(".settings-panel");
    if (!panel || !step.getClientRects().length) return;
    const view = panel.getBoundingClientRect();
    const box = step.getBoundingClientRect();
    // The intro can scroll away while sign-in starts. OpenAI's trigger is in the preceding row.
    const form = step.closest(".accounts-add");
    const trigger = form?.previousElementSibling?.matches('[data-login="openai"]') ? form.previousElementSibling : form;
    if (!fromLoginRow && trigger && trigger.getBoundingClientRect().top >= view.bottom) return;
    // On short screens keep the instructions rather than jumping straight to the buttons.
    if (box.bottom > view.bottom && box.top > view.top) {
      panel.scrollTop += Math.ceil(Math.min(box.bottom - view.bottom, box.top - view.top));
    }
  });
}

export function SignInLink(p: { url: string; label?: string; openai?: boolean; copied: boolean; copy: (url: string) => void }): JSX.Element {
  return (
    <p class="accounts-flow-url">
      <a
        href={p.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={p.label ?? (p.openai ? "Open OpenAI's sign-in page" : "Open Claude's sign-in page")}
        classList={{ "text-mono": !p.label }}
      >
        {p.label ?? p.url}
      </a>
      <button type="button" class="button button-sm" data-local={p.openai ? "Copy OpenAI Link" : "Copy Link"} onClick={() => p.copy(p.url)}>
        <Icon name={p.copied ? "check" : "copy"} small /> {p.copied ? "Copied" : "Copy Link"}
      </button>
    </p>
  );
}

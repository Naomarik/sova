// The turn-off confirm's Escape handler, loaded with the click-only QueueNote chunk.
/** The turn-off confirm's Escape: cancels it and keeps Settings open (never the default that closes the dialog).*/
export function confirmKeyDown(
  e: { key: string; defaultPrevented?: boolean; preventDefault(): void; stopPropagation(): void },
  cancel: () => void,
): void {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  e.preventDefault();
  e.stopPropagation();
  cancel();
}


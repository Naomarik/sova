import { createEffect, createResource, on } from "solid-js";
import type { OverseerQuickAction, OverseerSettingsInfo } from "../../shared/protocol";
import { getOverseerSettings } from "./api";
import { type SettingsTab, settingsOpenAt } from "./settings-nav";

/** A read of the Overseer's settings as the page holds it: its latest answer, or why it failed. */
export interface OverseerSettingsRead {
  (): OverseerSettingsInfo | undefined;
  readonly error?: unknown;
}

/** The quick actions the Overseer's composer offers from a read of its settings: none while that read failed. Pure. */
export const offeredQuickActions = (read: OverseerSettingsRead): OverseerQuickAction[] => (read.error ? [] : (read()?.settings.quickActions ?? []));

/**
 * When the Overseer's page reads its settings again: when the Settings dialog closes (`open` is the tab it
 * is open at, null once closed), the one place they are edited besides the head's own control. Pure.
 */
export const rereadsOn = (open: SettingsTab | null): boolean => open === null;

/**
 * The Overseer page's read of its settings file, for the composer's quick actions and the head's
 * proactivity: read at mount, and again whenever the Settings dialog closes. `setSettings` adopts an
 * answer a save returned.
 */
export function createOverseerSettingsRead(read: () => Promise<OverseerSettingsInfo> = getOverseerSettings) {
  const [settings, { refetch, mutate }] = createResource(read);
  createEffect(on(settingsOpenAt, (open) => rereadsOn(open) && void refetch(), { defer: true }));
  return { settings, setSettings: mutate, quickActions: () => offeredQuickActions(settings) };
}

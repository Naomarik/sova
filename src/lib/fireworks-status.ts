import { createSignal, onCleanup } from "solid-js";
import type { FireworksCheckStatus } from "../../shared/protocol";
import { getFireworksCheck, runFireworksCheck } from "./api";
import { awaitingFirstCheck, CHECK_START_MS } from "./fireworks-check";
import { loadModels } from "./models";

const POLL_MS = 2_000;
const IDLE_MS = 30_000;

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the reader asks the server for; a test passes its own. */
export interface FireworksStatusIo {
  read(): Promise<FireworksCheckStatus>;
  check(): Promise<FireworksCheckStatus>;
  reloadModels(): Promise<unknown>;
}

/**
 * The Fireworks check as a Settings screen follows it: read on mount, every 2 s while one runs or a saved key's
 * first is due, else every 30 s. When a check's findings change, the shared model list is read again first, so the
 * rows, the picker and the line move together. Lives as long as the component that made it.
 */
export function createFireworksStatus(io: FireworksStatusIo = { read: getFireworksCheck, check: runFireworksCheck, reloadModels: loadModels }) {
  const [status, setStatus] = createSignal<FireworksCheckStatus>();
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [asking, setAsking] = createSignal(false);
  const [askError, setAskError] = createSignal<string | null>(null);
  const [now, setNow] = createSignal(Date.now());
  /** When this screen began waiting for a key's first check to start. */
  const [due, setDue] = createSignal(Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  /** Only the newest read counts: an answer about the old key can't land over the new key's. */
  let seq = 0;

  const starting = () => awaitingFirstCheck(status()) && now() - due() < CHECK_START_MS;
  const checking = () => asking() || !!status()?.checking || starting();
  const findings = (s: FireworksCheckStatus | undefined) => (s ? JSON.stringify([s.hasKey, s.checkedAt, s.models.map((m) => [m.ref, m.state])]) : "");

  const arm = () => {
    clearTimeout(timer);
    if (!gone) timer = setTimeout(() => void refresh(), checking() ? POLL_MS : IDLE_MS);
  };
  const take = async (mine: number, next: FireworksCheckStatus) => {
    if (gone || mine !== seq) return;
    const changed = findings(next) !== findings(status());
    // The first read counts as a change: the page may hold a model list from before the key was saved.
    if (changed) await io.reloadModels().catch(() => undefined);
    if (gone || mine !== seq) return;
    setLoadError(null);
    setStatus(next);
  };
  const refresh = async (): Promise<void> => {
    const mine = ++seq;
    try {
      await take(mine, await io.read());
    } catch (e) {
      if (mine === seq) setLoadError(said(e));
    } finally {
      if (mine === seq) {
        setNow(Date.now());
        arm();
      }
    }
  };
  const checkNow = async (): Promise<void> => {
    if (asking()) return;
    setAsking(true);
    setAskError(null);
    const mine = ++seq;
    clearTimeout(timer);
    try {
      await take(mine, await io.check());
    } catch (e) {
      setAskError(said(e));
    } finally {
      setAsking(false);
      setNow(Date.now());
      if (mine === seq) arm();
    }
  };
  /** The key in use changed here: its own findings replace what is shown, and its first check is due. */
  const keyChanged = () => {
    setDue(Date.now());
    setAskError(null);
    void refresh();
  };
  onCleanup(() => {
    gone = true;
    clearTimeout(timer);
  });
  void refresh();

  return { status, loadError, askError, checking, now, refresh, checkNow, keyChanged };
}
export type FireworksStatus = ReturnType<typeof createFireworksStatus>;

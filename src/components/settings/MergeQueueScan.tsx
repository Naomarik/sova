import { createMemo, createSignal, Show } from "solid-js";
import { Choice } from "../form";
import { SCAN_HINT, SCAN_LABEL, SCAN_LEVELS, scanClearedWords, scanInEffectWords, scanSavedWords, type ScanLevel, type ScanSetting } from "../../lib/merge-queue-scan";
import { clearScanOverride, saveScan } from "../../lib/merge-queue-requests-client";
import { announce, toast } from "../../lib/ui-state";
import "./MergeQueueLandHow.css";

/**
 * The Landing group's row "Scan for private names and secrets", under Private names: three positions (names and
 * secrets, secrets only, off), the one in effect and where it comes from, and Clear Override when this computer's
 * choice wins over the project file's. Picking another position asks where to keep it (this computer, or the project
 * file as one commit) before anything changes. Only the user's own click here passes; the server refuses every other
 * caller. `readOnly`: the project's queue is switched off: the position shows, nothing changes it.
 */
export function MergeQueueScan(props: { project: string; target: string; scan: ScanSetting; editBlocked?: string; readOnly?: boolean; onSaved(): void }) {
  const s = () => props.scan;
  const [picked, setPicked] = createSignal<ScanLevel | null>(null);
  const [where, setWhere] = createSignal<"computer" | "project">("computer");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [said, setSaid] = createSignal<string | null>(null);
  const chosen = createMemo(() => picked() ?? s().effective);
  const changed = () => picked() !== null && picked() !== s().effective;
  const name = () => `mq-scan-${props.project}`;
  const projectBlocked = () => (where() === "project" ? props.editBlocked : undefined);

  const done = (m: string) => {
    setSaid(m);
    toast(m);
    announce(m);
    setPicked(null);
    props.onSaved();
  };
  const fail = (m: string) => {
    setError(m);
    announce(m);
  };

  const save = async () => {
    const mode = picked();
    if (!mode || busy()) return;
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      const w = where();
      const r = await saveScan(props.project, mode, w);
      if (!r.ok) return fail(r.message);
      done(w === "computer" ? scanSavedWords(mode, { where: "computer" }) : scanSavedWords(mode, { where: "project", ...r.body, target: props.target }));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (busy()) return;
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      const r = await clearScanOverride(props.project);
      if (!r.ok) return fail(r.message);
      done(scanClearedWords(s()));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="mq-landhow mq-scan" role="group" aria-labelledby={`${name()}-label`} data-effective={s().effective} data-from={s().from}>
      <div class="mqs-row mq-landhow-head">
        <span class="mqs-label" id={`${name()}-label`}>
          Scan for private names and secrets
        </span>
        <span class="mqs-value" data-testid="scan-in-effect">
          {scanInEffectWords(s())}
        </span>
        <Show when={s().from === "computer" && !props.readOnly} fallback={<span class="chip mqs-tag">{s().from === "computer" ? "This computer" : "Project file"}</span>}>
          <button type="button" class="button button-sm button-ghost" disabled={busy()} aria-busy={busy() ? "true" : undefined} onClick={() => void clear()}>
            Clear Override
          </button>
        </Show>
      </div>
      <Choice
        labelledBy={`${name()}-label`}
        class="mq-scan-choices"
        value={chosen()}
        options={SCAN_LEVELS.map((m) => ({ value: m, label: SCAN_LABEL[m], hint: SCAN_HINT[m] }))}
        disabled={busy() || !!props.readOnly}
        onChange={(m) => {
          setPicked(m === s().effective ? null : (m as ScanLevel));
          setError(null);
          setSaid(null);
        }}
      />
      <Show when={changed()}>
        <div class="mq-landhow-save" role="group" aria-label="Where to keep it">
          <Choice
            cards
            label="Keep it"
            class="mq-landhow-where"
            value={where()}
            options={[
              { value: "computer", label: "This computer only", hint: "Applies from the next run and wins over the project file. Nothing is committed." },
              { value: "project", label: "Project file", hint: `Shared with everyone who runs Sova on this repo. Saved as one commit on ${props.target}.` },
            ]}
            disabled={busy()}
            onChange={(w) => setWhere(w as "computer" | "project")}
          />
          <Show when={projectBlocked()}>{(m) => <p class="text-caption mq-landhow-warn">{m()}</p>}</Show>
          <div class="button-row">
            <button type="button" class="button button-sm button-primary" disabled={busy() || !!projectBlocked()} aria-busy={busy() ? "true" : undefined} onClick={() => void save()}>
              {where() === "computer" ? "Save on This Computer" : "Save to Project File"}
            </button>
            <button type="button" class="button button-sm button-ghost" disabled={busy()} onClick={() => setPicked(null)}>
              Cancel
            </button>
          </div>
        </div>
      </Show>
      <Show when={error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
      <Show when={said()}>{(m) => <p class="text-caption text-muted" role="status">{m()}</p>}</Show>
    </div>
  );
}

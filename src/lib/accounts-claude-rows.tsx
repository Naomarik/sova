/** Settings → Accounts' Claude-only rows: the account block, a login row, its rename box and the pin select. */
import { createEffect, createSignal, For, Show, Suspense, lazy, type JSX } from "solid-js";
import type { ClaudeLoginRow, ClaudePoolLogin } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx } from "./accounts-runtime";
import { factsOf, loginFacts, Standing } from "./accounts-view";
import { addedText, loginName, sharedQuotaText } from "./claude-login-groups";
import { holderChip, movingText, poolActions } from "./claude-pool";
import * as claudeSlice from "./accounts-slice-claude";
import { partOf } from "./accounts-part-utils";
import { closeSettings } from "./settings-nav";
import { Select } from "../components/form";
import { ButtonRow, SwitchRow } from "../components/form/rows";
import { loadClaudeRename } from "./accounts-lazy";
import { Chip } from "../components/ui";

const [renameFocus, setRenameFocus] = createSignal<string | null>(null);

export interface RenameProps {
  ctx: AccountsEditorCtx;
  edit: EditorProps<any>;
  l: ClaudeLoginRow;
  called: string;
  name: string;
  onDone: () => void;
}
const LazyRename = lazy(async () => ({ default: await loadClaudeRename() }));

export function makeClaudeRows(ctx: AccountsEditorCtx, edit: EditorProps<any>, renameBox?: (p: RenameProps) => JSX.Element) {
  const { live, form, ui, claudeBusyNow } = ctx;
  const [renaming, setRenaming] = ui.renaming;

  const AccountBlock = (p: {
    identity: ClaudeLoginRow["identity"];
    count: number;
    index: number;
    total: number;
    usage?: string;
    onMove: (by: -1 | 1) => void;
    children: JSX.Element;
  }): JSX.Element => {
    const title = () => p.identity?.email ?? "Unknown account";
    const factsLine = () => [p.identity?.orgName, p.identity?.planLabel, sharedQuotaText(p.count)].filter(Boolean).join(" · ");
    return (
      <li class="accounts-account">
        <div class="accounts-account-head">
          <div class="accounts-login-text" data-item="accounts.pool-order#account">
            <span class="accounts-account-name">{title()}</span>
            <Show when={factsLine()}>
              <span class="accounts-login-fact">{factsLine()}</span>
            </Show>
            <Show when={p.usage}>{(u) => <span class="accounts-login-fact text-num">{u()}</span>}</Show>
          </div>
          <Show when={p.total > 1}>
            <span class="accounts-login-actions" data-item="accounts.pool-order#order">
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${title()} up`} disabled={claudeBusyNow() || p.index === 0} onClick={() => p.onMove(-1)}>
                Up
              </button>
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${title()} down`} disabled={claudeBusyNow() || p.index === p.total - 1} onClick={() => p.onMove(1)}>
                Down
              </button>
            </span>
          </Show>
        </div>
        <ol class="accounts-account-logins">{p.children}</ol>
      </li>
    );
  };

  const PinSelect = (props: { l: ClaudeLoginRow; name: string }): JSX.Element => {
    const part = () =>
      partOf(edit, "accounts.pool-logins", `pin:${props.l.id}`, {
        label: `Always give ${props.name}${props.l.identity?.email ? ` of ${props.l.identity.email}` : ""} to`,
        kind: "text",
        read: (whole: Record<string, { pin?: string | null }> | undefined) => whole?.[props.l.id]?.pin ?? "",
        toValue: (whole: Record<string, { pin?: string | null }> | undefined, v: string) => ({ ...(whole ?? {}), [props.l.id]: { ...(whole?.[props.l.id] ?? {}), pin: v || null } }),
      });
    const devices = () => live.claude.get()?.pool?.devices ?? [];
    const p = () => ({
      label: `Always give ${props.name} to`,
      hideLabel: true,
      class: "accounts-pin",
      disabled: claudeBusyNow(),
      value: String(part().value() ?? ""),
      onChange: (v: string) => {
        part().input(v);
        void form.save();
      },
    });
    return (
      <span data-item="accounts.pool-logins" aria-labelledby={`pool-pin-title-${props.l.id}`}>
        <span class="visually-hidden" id={`pool-pin-title-${props.l.id}`}>
          Always give to
        </span>
        <Select {...p()}>
          <option value="">No pin</option>
          <For each={devices()}>{(d) => <option value={d.id}>Pin to {d.label}</option>}</For>
        </Select>
      </span>
    );
  };

  const LoginRow = (props: {
    l: ClaudeLoginRow;
    groupLogins: ClaudeLoginRow[];
    pooled: boolean;
    index: number;
    count: number;
    onMove: (by: -1 | 1) => void;
  }): JSX.Element => {
    let renameButton: HTMLButtonElement | undefined;
    const l = props.l;
    const naming = () => renaming() === l.id;
    const setNaming = (on: boolean) => setRenaming(on ? l.id : null);
    createEffect(() => {
      if (renameFocus() === l.id && !naming()) {
        setRenameFocus(null);
        const focus = (n = 0): void => {
          const b = typeof document === "undefined" ? null : document.querySelector<HTMLButtonElement>(`[data-login="${l.id}"] [data-local="Rename Login"]`);
          if (!b || b.disabled) return void (n < 20 && setTimeout(() => focus(n + 1), 10));
          b.focus();
        };
        focus();
      }
    });
    const name = () => loginName(loginFacts(l), props.groupLogins.map(loginFacts));
    const called = () => (l.identity?.email ? `${name()} of ${l.identity.email}` : name());
    const acts = () => claudeSlice.loginAction(ctx, l.id, props.pooled);
    const usedBy = () => live.claude.get()?.usedBy?.[l.id];
    const reservedFor = () =>
      l.reservedFor ??
      live.claude.get()?.logins.find((x) => x.id === l.id)?.reservedFor ??
      live.claude.get()?.elsewhere.find((x) => x.id === l.id)?.reservedFor;
    const poolLogin = (): ClaudePoolLogin | undefined => live.claude.get()?.pool?.logins.find((p) => p.id === l.id);
    const actsOf = () => (poolLogin() ? poolActions(poolLogin()!) : { returnable: false, pinnable: false, signIn: false, openMesh: false });
    const where = () => (poolLogin() ? holderChip(poolLogin()!, live.claude.get()?.pool?.self ?? "") : null);
    const usePart = () =>
      partOf(edit, "accounts.claude-logins", `use:${l.id}`, {
        label: `Use ${called()}`,
        kind: "switch",
        read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === l.id)?.enabled ?? false,
        toValue: (whole: ClaudeLoginRow[] | undefined, v: boolean) => (whole ?? []).map((r) => (r.id === l.id ? { ...r, enabled: v } : r)),
      });

    return (
      <li class="accounts-login" data-login={l.id}>
        <div class="accounts-login-text">
          <Show
            when={naming()}
            fallback={
              <span class="accounts-login-title" data-item="accounts.claude-logins#name">
                <span class="accounts-login-name">{name()}</span>
                <Show when={addedText(l.addedAt)}>{(a) => <span class="accounts-login-fact">{a()}</span>}</Show>
              </span>
            }
          >
            {(_v) => {
              const onDone = () => {
                setNaming(false);
                setRenameFocus(l.id);
              };
              return renameBox ? (
                renameBox({ ctx, edit, l, called: called(), name: name(), onDone })
              ) : (
                <Suspense fallback={<p class="accounts-part-loading" role="status">Loading…</p>}>
                  <LazyRename ctx={ctx} edit={edit} l={l} called={called()} name={name()} onDone={onDone} />
                </Suspense>
              );
            }}
          </Show>
          <Show when={factsOf(l) && l.id !== "default"}>
            <span class="accounts-login-fact">{factsOf(l)}</span>
          </Show>
          <Show when={poolLogin() && movingText(poolLogin()!)}>
            {(m) => (
              <span class="accounts-login-fact" data-item="accounts.pool-logins#moving">
                {m()}
              </span>
            )}
          </Show>
          <Show when={usedBy()?.length}>
            <span class="accounts-login-fact" data-item="accounts.claude-logins#used-by">
              Used by: {usedBy()!.join(", ")}
            </span>
          </Show>
          <Show when={reservedFor()}>
            {(r) => (
              <span class="accounts-login-fact" data-item="accounts.claude-logins#used-by">
                Reserved for {r().label}
              </span>
            )}
          </Show>
        </div>
        <span class="accounts-login-chips" data-item="accounts.claude-logins#standing">
          <Show when={where()}>{(w) => <Chip tone={w().tone} title={w().title}><span data-item="accounts.pool-logins#where" title={w().title}>{w().text}</span></Chip>}</Show>
          <Standing login={l} />
        </span>
        <div class="accounts-login-actions" data-item="accounts.claude-logins#rename">
          <Show when={!naming()}>
            <button type="button" class="button button-sm button-ghost" data-local="Rename Login" aria-label={`Rename ${called()}`} disabled={claudeBusyNow()} ref={renameButton} onClick={() => setNaming(true)}>
              Rename
            </button>
          </Show>
          <Show when={props.pooled && actsOf().pinnable}>
            <PinSelect l={l} name={name()} />
          </Show>
          <Show when={props.pooled && actsOf().returnable}>
            <ButtonRow action={acts().ret} label="Return" title={`${live.claude.get()?.pool?.devices.find((d) => d.id === poolLogin()?.holder.device)?.label ?? poolLogin()?.holder.device} returns it to the keeper after its current turn.`} />
          </Show>
          <Show when={props.pooled && actsOf().openMesh}>
            <button
              type="button"
              class="button button-sm"
              data-local="Open Mesh"
              data-item="accounts.pool-logins#open-mesh"
              title={`The Mesh page, where ${live.claude.get()?.pool?.devices.find((d) => d.id === poolLogin()?.holder.device)?.label ?? poolLogin()?.holder.device}'s Sync logins switch is.`}
              onClick={() => {
                closeSettings();
                location.hash = "#/mesh";
              }}
            >
              Open Mesh
            </button>
          </Show>
          <Show when={props.pooled && actsOf().signIn}>
            <ButtonRow action={acts().signInAgain} label="Sign In Again" />
          </Show>
          <Show when={props.count > 1}>
            <span data-item="accounts.claude-order#move">
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${called()} up`} disabled={claudeBusyNow() || props.index === 0} onClick={() => props.onMove(-1)}>
                Up
              </button>
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${called()} down`} disabled={claudeBusyNow() || props.index === props.count - 1} onClick={() => props.onMove(1)}>
                Down
              </button>
            </span>
          </Show>
          <span data-item="accounts.claude-logins" aria-labelledby={`login-use-title-${l.id}`}>
            <span class="visually-hidden" id={`login-use-title-${l.id}`}>
              Claude Logins
            </span>
            <span class="accounts-login-toggle">
              <SwitchRow field={usePart()} copy={{}} />
            </span>
          </span>
          <Show when={l.standing.state !== "ready"}>
            <ButtonRow action={acts().clear} />
          </Show>
          <Show when={l.id !== "default"}>
            <ButtonRow
              action={acts().remove}
              label="Remove"
              name={`Remove ${called()}`}
              look="destructive"
              confirmCopy={props.pooled ? { confirm: "Remove Login", cancel: "Cancel", parts: { question: "pool-confirm" } } : { confirm: "Remove Login", cancel: "Cancel" }}
              confirmAction={undefined}
            />
          </Show>
        </div>
      </li>
    );
  };

  return { AccountBlock, LoginRow, PinSelect };
}

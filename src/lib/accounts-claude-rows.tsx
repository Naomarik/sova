/** Settings → Accounts' Claude-only rows: the account block, a login row, its rename box and the pin select. */
import { createEffect, createSignal, For, Show, Suspense, lazy, type JSX } from "solid-js";
import type { ClaudeLoginRow, ClaudePoolLogin } from "../../shared/protocol";
import type { EditorProps, PartBinding, ReorderCopy, RowCopy } from "../../shared/settings-kit";
import type { AccountsLive } from "./settings-forms/accounts";
import type { AccountsEditorCtx } from "./accounts-runtime";
import { factsOf, loginFacts, Standing } from "./accounts-view";
import { addedText, loginName, sharedQuotaText } from "./claude-login-groups";
import { holderChip, movingText, poolActions } from "./claude-pool";
import * as claudeSlice from "./accounts-slice-claude";
import { partOf } from "./accounts-part-utils";
import { closeSettings } from "./settings-nav";
import { ButtonRow } from "../components/form/button-row";
import { SwitchRow } from "../components/form/rows";
import { loadClaudeRename } from "./accounts-lazy";
import { ReorderButtons } from "../components/form/reorder";
import { ChoiceSelectRow } from "../components/form/choice-select";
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

type OrderId = "accounts.claude-order" | "accounts.pool-order";

/** The pin choice part over accounts.pool-logins, used by PinSelect and its test: choices are no pin and the pool's devices. */
export function pinPart(edit: EditorProps<any>, live: AccountsLive, l: ClaudeLoginRow, name: string): PartBinding<string | null> {
  const choices: readonly (string | null)[] = [null, ...(live.claude.get()?.pool?.devices ?? []).map((d) => d.id)];
  return partOf(edit, "accounts.pool-logins", `pin:${l.id}`, {
    label: `Always give ${name}${l.identity?.email ? ` of ${l.identity.email}` : ""} to`,
    kind: "choice",
    choices,
    read: (whole: Record<string, { pin?: string | null }> | undefined) => whole?.[l.id]?.pin ?? null,
    toValue: (whole: Record<string, { pin?: string | null }> | undefined, v: string | null) => ({ ...(whole ?? {}), [l.id]: { ...(whole?.[l.id] ?? {}), pin: v } }),
  });
}

const orderIds = (whole: unknown, id: OrderId): string[] => {
  const raw = id === "accounts.claude-order" ? ((whole as { order?: string[] } | undefined)?.order ?? []) : ((whole as string[] | undefined) ?? []);
  return raw.filter((x) => x !== "default");
};
const withOrderIds = (whole: unknown, id: OrderId, ids: string[]): unknown =>
  id === "accounts.claude-order" ? { ...((whole as object | undefined) ?? {}), order: [...ids, "default"] } : ids;
export const accountKeyOf = (live: AccountsLive, lid: string, pooled: boolean): string => {
  const c = live.claude.get();
  const row = pooled ? c?.pool?.logins.find((x) => x.id === lid) : c?.logins.find((x) => x.id === lid);
  return row?.identity?.accountUuid ?? lid;
};
/** The accounts of one order setting as a list part: each entry is an account key; a pick expands back to login ids. */
export function accountOrderPart(edit: EditorProps<any>, live: AccountsLive, id: OrderId): PartBinding<string[]> {
  const pooled = id === "accounts.pool-order";
  return partOf(edit, id, "order-accounts", {
    label: "Account order",
    kind: "list",
    read: (whole: unknown) => {
      const keys: string[] = [];
      for (const lid of orderIds(whole, id)) {
        const k = accountKeyOf(live, lid, pooled);
        if (!keys.includes(k)) keys.push(k);
      }
      return keys;
    },
    toValue: (whole: unknown, keys: string[]) => {
      const byKey = new Map<string, string[]>();
      for (const lid of orderIds(whole, id)) {
        const k = accountKeyOf(live, lid, pooled);
        const list = byKey.get(k);
        if (list) list.push(lid);
        else byKey.set(k, [lid]);
      }
      return withOrderIds(whole, id, keys.flatMap((k) => byKey.get(k) ?? []));
    },
  });
}
/** One account's logins as a list part: a pick swaps only inside that account and writes the whole order. */
export function loginOrderPart(edit: EditorProps<any>, live: AccountsLive, id: OrderId, account: string): PartBinding<string[]> {
  const pooled = id === "accounts.pool-order";
  return partOf(edit, id, `order-logins:${account}`, {
    label: "Login order",
    kind: "list",
    read: (whole: unknown) => orderIds(whole, id).filter((lid) => accountKeyOf(live, lid, pooled) === account),
    toValue: (whole: unknown, next: string[]) => {
      const ids: string[] = [];
      let inserted = false;
      for (const lid of orderIds(whole, id)) {
        if (accountKeyOf(live, lid, pooled) === account) {
          if (!inserted) {
            ids.push(...next);
            inserted = true;
          }
        } else ids.push(lid);
      }
      return withOrderIds(whole, id, ids);
    },
  });
}

export function makeClaudeRows(ctx: AccountsEditorCtx, edit: EditorProps<any>, renameBox?: (p: RenameProps) => JSX.Element) {
  const { live, ui, claudeBusyNow } = ctx;
  const [renaming, setRenaming] = ui.renaming;

  const orderCopy = (mark: string): ReorderCopy => edit.copy?.[mark] as ReorderCopy;
  const orderControls = (pooled: boolean, accountBlock: boolean, index: number, count: number, item: string, account = ""): JSX.Element => {
    const id: OrderId = pooled ? "accounts.pool-order" : "accounts.claude-order";
    const part = pooled ? "order" : "move";
    const mark = `${id}#${part}`;
    return <ReorderButtons field={accountBlock ? accountOrderPart(edit, live, id) : loginOrderPart(edit, live, id, account)} index={index} count={count} item={item} copy={orderCopy(mark)} part={part} />;
  };

  const AccountBlock = (p: {
    identity: ClaudeLoginRow["identity"];
    count: number;
    index: number;
    total: number;
    usage?: string;
    pooled: boolean;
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
            <span class="accounts-login-actions">{orderControls(p.pooled, true, p.index, p.total, title())}</span>
          </Show>
        </div>
        <ol class="accounts-account-logins">{p.children}</ol>
      </li>
    );
  };

  const PinSelect = (props: { l: ClaudeLoginRow; name: string }): JSX.Element => {
    const copy = (): RowCopy<string | null> => ({
      as: "select",
      choices: { null: { label: "No pin" }, ...Object.fromEntries((live.claude.get()?.pool?.devices ?? []).map((d) => [d.id, { label: `Pin to ${d.label}` }])) },
    });
    return (
      <span data-item="accounts.pool-logins" aria-labelledby={`pool-pin-title-${props.l.id}`}>
        <span class="visually-hidden" id={`pool-pin-title-${props.l.id}`}>
          Always give to
        </span>
        <ChoiceSelectRow field={pinPart(edit, live, props.l, props.name)} copy={copy()} />
      </span>
    );
  };

  const LoginRow = (props: {
    l: ClaudeLoginRow;
    groupLogins: ClaudeLoginRow[];
    pooled: boolean;
    index: number;
    count: number;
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
            {orderControls(props.pooled, false, props.index, props.count, called(), accountKeyOf(live, l.id, props.pooled))}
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

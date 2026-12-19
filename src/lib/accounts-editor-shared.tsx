/**
 * Settings → Accounts' shared part drawing (the eight provider parts, §2–§6): the pieces every provider's body uses —
 * the key row, a login row, an account block, the rename box, the pin select and the Other provider picker — built
 * over the factory's context (AccountsEditorCtx). Loaded by the editor module of whichever provider part opens.
 */
import { createSignal, For, onMount, Show, type JSX } from "solid-js";
import { ANTIGRAVITY_PROVIDER, type AntigravityInfo } from "../../shared/antigravity";
import type { AccountSetup } from "../../shared/account-setup";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginFlowState,
  ClaudeLoginRow,
  ClaudePoolLogin,
  FireworksCheckStatus,
  OpenAiAccountInfo,
  OpenAiLoginFlow,
  ProviderKeyRow,
  ProviderKeysInfo,
} from "../../shared/protocol";
import type { ActionBinding, EditorProps, FactBinding, FieldBinding, FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { LOGIN_NAME_RULE } from "../../shared/account-limits";
import { CLAUDE_MISSING } from "../../shared/account-setup";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { settingsPath } from "../../shared/settings-screen-names";
import { accountSetup, addLoginWords } from "./account-setup";
import { ANTIGRAVITY_INTRO, antigravityChip, antigravityFacts, antigravityLine, bucketLabel, bucketReset, checkButton, checkedText, usageError, usageMeta, usedPct } from "./antigravity-account";
import { accountGroups, addedText, loginName, moveAccount, moveLogin, sharedQuotaText } from "./claude-login-groups";
import { accountUsage, holderChip, keysOnlyNote, movingText, poolActions } from "./claude-pool";
import { awaitingFirstCheck, CHECK_START_MS, COMMAND_KEY_LINE, fireworksLine, warnsNoModels } from "./fireworks-check";
import { modelList } from "./models";
import { enabledCount, modelPolicy } from "./model-policy";
import { EXPIRED_TEXT, failedText, introText, sectionNote, signedInFacts, standingOf } from "./openai-login";
import { ACCOUNT_TAB_LABELS, chipOf, lastCheckedText, maskKey, sourceText, tabMark, type ChipTone } from "./provider-keys";
import { closeSettings, openSettings, type AccountTab } from "./settings-nav";
import { clearFormSaveError } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { movedLoginRow, takeBackError, takingBack } from "./take-back";
import { Dot, Standing, factsOf, loginFacts, nameOf, type AccountsEditorCtx } from "./accounts-screen";
import type { AccountPart } from "./settings-forms/accounts";
import { withKeyRow } from "./settings-forms/accounts";
import { ClaudeInstallCommand } from "../components/ConnectAccountCard";
import { Select, TextField } from "../components/form";
import { ButtonRow, SwitchRow, TextRow } from "../components/form/rows";
import { Banner, Chip } from "../components/ui";

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
const message = (err: unknown) => sentence(err instanceof Error ? err.message : String(err));

/** The parts bound for this screen: one spec object per part key across renders (a form refuses a second spec). */
const partSpecCache = new Map<string, PartSpec<any, any>>();

/** The shared drawing pieces for one part body over its factory context and the editor props. */
export function makeEditorShared(ctx: AccountsEditorCtx, editorProps: EditorProps<any>) {
  const { live, form, cliFact, ui, open, setOpenPart, claudeBusyNow, loginAction, keyActionFor, takeBackFor, addLogin, openaiSignIn, openaiSignOut, antiCheck, keyRow, movePoolOrder, moveLocalOrder, copyClaudeUrl, copyOpenaiUrl, cancelClaudeFlow, cancelOpenAiFlow, maybeFirstOpenKey, readFireworks, scheduleFireworks } = ctx;
    const {
    claudeFlow: [claudeFlow, setClaudeFlow],
    claudeCode: [claudeCode, setClaudeCode],
    claudeCopied: [claudeCopied],
    flowTarget: [flowTarget, setFlowTarget],
    openaiFlow: [openaiFlow, setOpenaiFlow],
    openaiAnswer: [openaiAnswer, setOpenaiAnswer],
    openaiCopied: [openaiCopied],
    openaiAnswering: [openaiAnswering],
    usage: [usage],
    keyShown: [keyShown, setKeyShown],
    keyRefused: [keyRefused, setKeyRefused],
    keyError: [keyError, setKeyError],
    keyBusy: [keyBusy, setKeyBusy],
    keyReplacing: [keyReplacing, setKeyReplacing],
    keyCopied: [keyCopied],
    keyCopyFailed: [keyCopyFailed],
    antiBusy: [antiBusy],
    antiError: [antiError],
    actionError: [actionError],
    fireworks: [fireworks],
    renaming: [renaming, setRenaming],
    now: [now, setNow],
  } = ui;
    const fields = editorProps.fields as Record<string, { value(): any; pick(v: any): void }>;
  const claude = () => live.claude.get();
  const pool = () => claude()?.pool;
  const info = () => live.keys.get();
  const oa = () => live.openai.get();
  const anti = () => live.anti.get();
  const localLogins = () => {
    const c = claude();
    const rows = (c?.logins ?? []).filter((l) => l.id !== "default");
    return c?.pool ? rows.filter((l) => l.reservedFor && !c.pool!.logins.some((p) => p.id === l.id)) : rows;
  };
  const own = () => claude()?.logins.find((l) => l.id === "default");
  const ownOut = () => own()?.signedIn === false && (accountSetup()?.claude.signedIn === false || !!pool()?.logins.length || localLogins().some((l) => l.signedIn && !l.reservedFor));
  const ownShares = () => {
    const uuid = own()?.identity?.accountUuid;
    if (!uuid) return null;
    const others = pool()?.logins ?? localLogins();
    return others.some((l) => l.identity?.accountUuid === uuid) ? (own()!.identity?.email ?? null) : null;
  };
  const mark = (t: string): { "data-item": string } => ({ "data-item": t });
  const tabRow = (p: AccountPart): { tone: ChipTone; words: string } => {
    if (p === "antigravity") {
      const c = antigravityChip(anti()?.status);
      return { tone: c.tone === "info" ? undefined : c.tone, words: c.text };
    }
    return tabMark(p as AccountTab, info() ?? undefined);
  };
  const choose = (p: AccountPart) => setOpenPart(open() === p ? null : p);
  const keeperProps = () => ({
    id: "accounts-keeper",
    label: "Keeper",
    hideLabel: true,
    class: "accounts-keeper-field",
    value: String(fields["accounts.pool-keeper"]?.value() ?? ""),
    disabled: claudeBusyNow(),
    onChange: (v: string) => fields["accounts.pool-keeper"]?.pick(v || null),
  });
    const partOf = (p: EditorProps<any> | null, id: string, key: string, spec: Omit<PartSpec<any, any>, "key">): PartBinding<any> => {
    const ck = `${id}#${key}`;
    let s = partSpecCache.get(ck);
    if (!s) {
      s = { key, ...spec } as PartSpec<any, any>;
      partSpecCache.set(ck, s);
    }
    return (p ?? editorProps).part(id as never, s as never) as PartBinding<any>;
  };
  const openSection = (p: AccountPart): boolean => open() === p;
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

  const LoginRow = (props: {
    l: ClaudeLoginRow;
    groupLogins: ClaudeLoginRow[];
    pooled: boolean;
    index: number;
    count: number;
    onMove: (by: -1 | 1) => void;
    onOrder: (ids: string[]) => void;
  }): JSX.Element => {
    let renameButton: HTMLButtonElement | undefined;
    const l = props.l;
    const naming = () => renaming() === l.id;
    const setNaming = (on: boolean) => setRenaming(on ? l.id : null);
    const name = () => loginName(loginFacts(l), props.groupLogins.map(loginFacts));
    const called = () => (l.identity?.email ? `${name()} of ${l.identity.email}` : name());
    const acts = () => loginAction(l.id, props.pooled);
    const usedBy = () => live.claude.get()?.usedBy?.[l.id];
    const reservedFor = () =>
      l.reservedFor ??
      live.claude.get()?.logins.find((x) => x.id === l.id)?.reservedFor ??
      live.claude.get()?.elsewhere.find((x) => x.id === l.id)?.reservedFor;
    const poolLogin = (): ClaudePoolLogin | undefined => live.claude.get()?.pool?.logins.find((p) => p.id === l.id);
    const actsOf = () => (poolLogin() ? poolActions(poolLogin()!) : { returnable: false, pinnable: false, signIn: false, openMesh: false });
    const where = () => (poolLogin() ? holderChip(poolLogin()!, live.claude.get()?.pool?.self ?? "") : null);
    const usePart = () => partOf(editorProps, "accounts.claude-logins", `use:${l.id}`, {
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
            <RenameBox l={l} called={called()} onDone={() => { setNaming(false); queueMicrotask(() => renameButton?.focus()); }} />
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
            <button type="button" class="button button-sm" data-local="Open Mesh" data-item="accounts.pool-logins#open-mesh" title={`The Mesh page, where ${live.claude.get()?.pool?.devices.find((d) => d.id === poolLogin()?.holder.device)?.label ?? poolLogin()?.holder.device}'s Sync logins switch is.`} onClick={() => { closeSettings(); location.hash = "#/mesh"; }}>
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

  const RenameBox = (props: { l: ClaudeLoginRow; called: string; onDone: () => void }): JSX.Element => {
    // The rename box edits a per-login label part: Save Name saves the form, Escape or Cancel closes it.
    const part = () => partOf(editorProps, "accounts.claude-logins", `label:${props.l.id}`, {
      label: `Name of ${props.called}`,
      kind: "text",
      rule: LOGIN_NAME_RULE,
      read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === props.l.id)?.label ?? "",
      toValue: (whole: ClaudeLoginRow[] | undefined, v: string) => (whole ?? []).map((r) => (r.id === props.l.id ? { ...r, label: v.trim() || undefined } : r)),
    });
    const submit = () => {
      if (part().problem()) return;
      void form.save().then(() => props.onDone());
    };
    return (
      <div
        class="accounts-rename"
        data-item="accounts.claude-logins#rename"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            props.onDone();
          } else if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div data-item="accounts.claude-logins#rename-keys">
          <TextRow field={part()} copy={{ placeholder: props.called }} />
        </div>
        <span class="button-row">
          <button type="button" class="button button-primary button-sm" disabled={claudeBusyNow() || !!part().problem()} onClick={submit}>
            Save Name
          </button>
          <button type="button" class="button button-ghost button-sm" data-local="Cancel Rename" onClick={props.onDone}>
            Cancel
          </button>
        </span>
      </div>
    );
  };

  const PinSelect = (props: { l: ClaudeLoginRow; name: string }): JSX.Element => {
    const part = () =>
      partOf(editorProps, "accounts.pool-logins", `pin:${props.l.id}`, {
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

  /** One provider's API key row (§6 Provider API keys). */
  const KeyRow = (props: { provider: string; title: string; lead?: string; row: ProviderKeyRow | undefined; info: ProviderKeysInfo }): JSX.Element => {
    const info = () => props.info;
    const r = () => live.keys.get()?.rows.find((x) => x.provider === props.provider) ?? props.row;
    const acts = () => keyActionFor(props.provider);
    const chip = () => chipOf(r() ?? { status: "nokey" }, !!keyRefused()[props.provider]);
    const editing = () => !r()?.saved || !!keyReplacing()[props.provider];
    const shown = () => keyShown()[props.provider] ?? null;
    const busy = () => keyBusy()[props.provider] ?? null;
    const keyBusyNow = (): boolean => !!busy() || acts().remove.running() || acts().test.running();
    const keyPart = () =>
      partOf(editorProps, "accounts.api-keys", props.provider, {
        label: `Paste the ${r()?.name ?? props.provider} key`,
        kind: "text",
        secret: true,
        read: () => "",
        toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), [props.provider]: v }),
        inForce: () =>
          r()?.otherSignIn
            ? { value: "", stored: undefined, why: "overridden" as const, from: `${r()!.name} holds a sign-in of another kind on this computer, so no key can be saved over it here.` }
            : undefined,
      });
    const masked = () => shown() ?? (r()!.command ? "A command saved on this computer" : maskKey(r()!.last4));
    const show = () => keyRow.show(props.provider);
    const copy = () => keyRow.copy(props.provider);
    const save = async () => {
      const p = keyPart();
      if (!p.text().trim()) return;
      setKeyBusy((s) => ({ ...s, [props.provider]: "save" }));
      setKeyRefused((s) => ({ ...s, [props.provider]: null }));
      setKeyError((s) => ({ ...s, [props.provider]: null }));
      try {
        // The Save button commits the kit's own secret part through the form (the same save Enter runs).
        const out = await form.save();
        if (out.status === "refused" || out.status === "failed") clearFormSaveError(form);
        setNow(Date.now());
      } finally {
        setKeyBusy((s) => ({ ...s, [props.provider]: null }));
      }
    };
    const hideShown = () => keyRow.hide(props.provider);
    const cancelReplace = () => {
      setKeyReplacing((s) => ({ ...s, [props.provider]: false }));
      keyPart().input("");
      setKeyRefused((s) => ({ ...s, [props.provider]: null }));
      setKeyError((s) => ({ ...s, [props.provider]: null }));
      clearFormSaveError(form);
    };
    // A key in use that was never checked (saved before, or from the environment) is checked once on opening.
    onMount(() => maybeFirstOpenKey(props.provider));
    const fw = () => fireworks();
    const fwChecking = (): boolean => {
      const f = fw();
      const starting = awaitingFirstCheck(f.status) && Date.now() - f.due < CHECK_START_MS;
      return !!f.status?.checking || starting;
    };
    const none = () => warnsNoModels(fw().status) && !fwChecking();
    const modelsCount = () => {
      const list = modelList();
      const pol = modelPolicy();
      if (!list || !pol) return null;
      const mine = list.filter((m) => m.provider === r()?.provider);
      return mine.length ? { n: enabledCount(pol, mine), m: mine.length } : null;
    };

    return (
      <div class="accounts-key" data-testid={`key-row-${props.provider}`}>
        <div class="accounts-key-head">
          <h4 class="accounts-key-title" data-item="accounts.api-keys#chip">
            {props.title}{" "}
            <span data-item={keyRefused()[props.provider] ? "accounts.api-keys#refused" : undefined}>
              <Chip tone={chip().tone}>{chip().text}</Chip>
            </span>
          </h4>
        </div>
        <Show when={props.lead}>{(l) => <p class="field-hint" data-item="accounts.api-keys#billing">{l()}</p>}</Show>
        <Show when={r()?.envName}>
          <p class="field-hint" data-item="accounts.api-keys#in-use">
            Key in use: {sourceText(r()!)}
            {r()!.source === "saved" && r()!.envSet ? `. The saved key wins over ${r()!.envName}.` : ""}
          </p>
        </Show>
        <Show when={r()?.otherSignIn}>
          <p class="field-hint" data-item="accounts.api-keys#other-sign-in">
            {r()!.name} holds a sign-in of another kind on this computer, so no key can be saved over it here.
          </p>
        </Show>
        <Show
          when={editing()}
          fallback={
            <div class="accounts-key-field">
              <div data-item="accounts.api-keys#masked" title={masked()}>
                <TextField
                  {...{
                    label: `${r()!.name} key`,
                    hideLabel: true,
                    inputClass: "input-mono",
                    readOnly: true,
                    value: masked(),
                    onInput: () => {},
                  }}
                />
              </div>
              <span class="button-row" data-item="accounts.api-keys#show">
                <Show when={r()!.saved && !r()!.command && info().revealAllowed}>
                  <Show
                    when={shown()}
                    fallback={
                      <button type="button" class="button button-sm" data-local="Show Key" disabled={keyBusyNow()} onClick={() => void show()}>
                        Show
                      </button>
                    }
                  >
                    <button type="button" class="button button-sm" data-local="Copy Key" onClick={() => void copy()}>
                      {keyCopied()[props.provider] ? "Copied" : "Copy"}
                    </button>
                    <button type="button" class="button button-sm button-ghost" data-local="Hide Key" onClick={hideShown}>
                      Hide
                    </button>
                  </Show>
                </Show>
                <Show when={!acts().remove.asking()}>
                  <button
                    type="button"
                    class="button button-sm"
                    data-local="Replace Key"
                    data-item="accounts.api-keys#replace"
                    disabled={keyBusyNow()}
                    onClick={() => {
                      hideShown();
                      setKeyReplacing((s) => ({ ...s, [props.provider]: true }));
                    }}
                  >
                    Replace
                  </button>
                </Show>
                <ButtonRow action={acts().remove} label="Remove" look="destructive" confirmCopy={{ confirm: "Remove Key", cancel: "Cancel" }} />
              </span>
              <Show when={r()!.saved && !r()!.command && !info().revealAllowed}>
                <p class="field-hint" data-item="accounts.api-keys#show-here-only">
                  Keys can only be read back on this computer.
                </p>
              </Show>
            </div>
          }
        >
          <div class="accounts-key-field">
            <div data-item="accounts.api-keys" aria-labelledby={`key-paste-title-${props.provider}`}>
              <span class="visually-hidden" id={`key-paste-title-${props.provider}`}>
                API key
              </span>
              <TextRow field={keyPart()} copy={{ placeholder: "Paste the key" }} />
            </div>
            <span class="button-row" data-item="accounts.api-keys#save">
              <button type="button" class="button button-sm button-primary" disabled={!keyPart().text().trim() || keyBusyNow() || !!r()?.otherSignIn} onClick={() => void save()}>
                {busy() === "save" ? (r()?.checkable ? "Checking…" : "Saving…") : "Save"}
              </button>
              <Show when={keyReplacing()[props.provider]}>
                <button type="button" class="button button-sm button-ghost" data-local="Cancel Replace" data-item="accounts.api-keys#cancel" onClick={cancelReplace}>
                  Cancel
                </button>
              </Show>
            </span>
          </div>
        </Show>
        <Show when={keyRefused()[props.provider]}>
          {(why) => (
            <p class="field-error" data-item="accounts.api-keys#refused">
              {sentence(why())} Nothing was saved; {r()?.saved ? "the saved key stays" : "no key is saved"}.
            </p>
          )}
        </Show>
        <Show when={keyError()[props.provider]}>
          {(e) => (
            <p class="field-error" data-item="accounts.api-keys#action-failed" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={keyCopyFailed()[props.provider]}>
          {(e) => (
            <p class="field-error" data-item="accounts.api-keys#copy-failed" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={r()?.checkable && r()?.source !== "none"}>
          <div class="accounts-key-check">
            <p class="field-hint" aria-live="polite" data-item="accounts.test-key#last-check">
              {busy() === "test" ? "Checking…" : r()!.command ? "A command key isn't checked." : lastCheckedText(r()!.lastCheck, now())}
              <Show when={busy() !== "test" && r()!.lastCheck?.result !== "accepted" && r()!.lastCheck?.reason}>{(why) => ` · ${why()}`}</Show>
            </p>
            <ButtonRow action={acts().test} />
          </div>
        </Show>
        <Show when={r()?.provider === FIREWORKS_PROVIDER && r()?.source !== "none" && (r()!.command || fw().status?.hasKey || fw().loadError)}>
          <div class="fireworks-findings">
            <Show when={none()}>
              <div data-item="accounts.test-key#fireworks-none">
                <Banner
                  tone="warn"
                  title="This key can use no Fireworks models."
                  body={`Fireworks accepts the key but refused every model Sova checked. ${settingsPath("models")} lists each one with the reason.`}
                  action={
                    <button type="button" class="button button-sm" data-local="Open Models" onClick={() => openSettings("models")}>
                      Open Models
                    </button>
                  }
                />
              </div>
            </Show>
            <p class="field-hint" aria-live="polite" data-item="accounts.test-key#fireworks-check">
              <Show when={!r()!.command} fallback={COMMAND_KEY_LINE}>
                <Show when={fw().status || !fw().loadError} fallback={<>Couldn't load Fireworks' last check: {sentence(fw().loadError ?? "")}</>}>
                  <Show when={!fw().askError} fallback={<>Couldn't check: {sentence(fw().askError ?? "")}</>}>
                    {fw().status ? fireworksLine(fw().status, now(), fwChecking()) : ""}
                  </Show>
                </Show>
              </Show>{" "}
              <Show when={!r()!.command && !fw().status && fw().loadError}>
                <button type="button" class="button-link" data-local="Try Again" onClick={() => void readFireworks().finally(scheduleFireworks)}>
                  Try Again
                </button>{" "}
              </Show>
              <Show when={!none()}>
                <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
                  Open Models
                </button>
              </Show>
            </p>
            <Show when={fw().status?.usOnly}>
              <p class="field-hint" data-item="accounts.test-key#fireworks-us">
                This account uses US-hosted models only.
              </p>
            </Show>
          </div>
        </Show>
        <Show when={info().meshSharesLogins}>
          <p class="field-hint" data-item="accounts.api-keys#shared">
            Shared with the computers in your mesh that get logins.{" "}
            <button type="button" class="button-link" data-local="Mesh settings" onClick={() => openSettings("mesh")}>
              Mesh settings
            </button>
          </p>
        </Show>
        <Show when={r() && !r()!.providerEnabled}>
          <p class="field-hint" data-item="accounts.api-keys#provider-off">
            {r()!.name} is switched off in {settingsPath("models")}, so its models aren't offered.{" "}
            <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
              Open Models
            </button>
            <Show when={modelsCount()}>{(c) => <span> · Models Policy · {c().n} of {c().m} enabled</span>}</Show>
          </p>
        </Show>
      </div>
    );
  };


  const OtherProvider = (p: { info: ProviderKeysInfo }): JSX.Element => {
    const firstSaved = () => p.info.rows.find((r) => r.tab === "other" && r.saved)?.provider ?? "";
    const [picked, setPicked] = createSignal<string>(firstSaved());
    const row = (): ProviderKeyRow | undefined => {
      const id = picked();
      if (!id) return undefined;
      const known = p.info.rows.find((r) => r.provider === id);
      if (known) return known;
      const o = p.info.others.find((x) => x.id === id);
      return o ? { provider: o.id, name: o.name, tab: "other", saved: false, source: "none", envSet: false, status: "nokey", checkable: false, providerEnabled: true } : undefined;
    };
    const pProps = { label: "Provider", value: picked(), onChange: (v: string) => setPicked(v) };
    return (
      <div data-item="frame:accounts#scope">
        <Select {...pProps}>
          <option value="">Choose a provider</option>
          <For each={p.info.others}>
            {(o) => <option value={o.id}>{p.info.rows.some((r) => r.provider === o.id && r.saved) ? `${o.name} · key saved` : o.name}</option>}
          </For>
        </Select>
        <Show when={row()}>
          {(r) => (
            <div data-item="accounts.api-keys#other-row">
              <KeyRow provider={r().provider} title={`${r().name} API key`} info={p.info} row={r()} />
            </div>
          )}
        </Show>
      </div>
    );
  };
  return { live, form, cliFact, ui, open, setOpenPart, claudeBusyNow, loginAction, keyActionFor, takeBackFor, addLogin, openaiSignIn, openaiSignOut, antiCheck, keyRow, movePoolOrder, moveLocalOrder, copyClaudeUrl, copyOpenaiUrl, cancelClaudeFlow, cancelOpenAiFlow, maybeFirstOpenKey, readFireworks, scheduleFireworks, claudeFlow, setClaudeFlow, claudeCode, setClaudeCode, claudeCopied, flowTarget, setFlowTarget, openaiFlow, setOpenaiFlow, openaiAnswer, setOpenaiAnswer, openaiCopied, openaiAnswering, usage, keyShown, setKeyShown, keyRefused, setKeyRefused, keyError, setKeyError, keyBusy, setKeyBusy, keyReplacing, setKeyReplacing, keyCopied, keyCopyFailed, antiBusy, antiError, actionError, fireworks, renaming, setRenaming, now, setNow, fields, claude, pool, info, oa, anti, localLogins, own, ownOut, ownShares, mark, tabRow, choose, keeperProps, openSection, partOf, AccountBlock, LoginRow, RenameBox, PinSelect, KeyRow, OtherProvider };
}


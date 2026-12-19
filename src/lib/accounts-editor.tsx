/**
 * Settings → Accounts' editor (§6 Provider API keys, §2–§5 Claude logins): the eight provider parts, their bodies,
 * the shared API-key row, the sign-in steps and the Other provider picker. Split from its factory
 * (src/lib/accounts-screen.tsx) so the page loads this drawing as its own chunk when the screen opens; the factory
 * hands it every signal, binding and row handler it draws over (AccountsEditorCtx).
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

/** Draw one Accounts editor render over its factory's context. */
export function drawAccountsEditor(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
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

  let ep: EditorProps<any> | null = null;
  const partOf = (props: EditorProps<any> | null, id: string, key: string, spec: Omit<PartSpec<any, any>, "key">): PartBinding<any> => {
    const ck = `${id}#${key}`;
    let s = partSpecCache.get(ck);
    if (!s) {
      s = { key, ...spec } as PartSpec<any, any>;
      partSpecCache.set(ck, s);
    }
    return (props ?? ep!).part(id as never, s as never) as PartBinding<any>;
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
    const usePart = () => partOf(ep, "accounts.claude-logins", `use:${l.id}`, {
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
    const part = () => partOf(ep, "accounts.claude-logins", `label:${props.l.id}`, {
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
      partOf(ep, "accounts.pool-logins", `pin:${props.l.id}`, {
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
      partOf(ep, "accounts.api-keys", props.provider, {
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

  ep = props;
    ep = props;
    const fields = props.fields as Record<string, { value(): any; pick(v: any): void }>;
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

    const Summary = (p: { part: AccountPart }): JSX.Element => {
      const m = () => tabRow(p.part);
      const isOpen = () => openSection(p.part);
      return (
        <summary
          class="accounts-part-summary"
          onClick={(e) => {
            e.preventDefault();
            choose(p.part);
          }}
        >
          <span class="accounts-part-twisty" aria-hidden="true">{isOpen() ? "▾" : "▸"}</span>
          <span class="accounts-part-name">{ACCOUNT_TAB_LABELS[p.part]}</span>
          <span class="accounts-part-mark" data-item="accounts.tab#marks" aria-label={m().words ? `${ACCOUNT_TAB_LABELS[p.part]}: ${m().words}` : ACCOUNT_TAB_LABELS[p.part]}>
            <Dot tone={m().tone} />
            <span>{m().words}</span>
          </span>
        </summary>
      );
    };

    const Part = (p: { part: AccountPart; children: JSX.Element }): JSX.Element => (
      <details class="disc boxed accounts-part" data-part={p.part} open={openSection(p.part)}>
        <Summary part={p.part} />
        <div class="disc-body" hidden={!openSection(p.part)}>
          <Show when={openSection(p.part)}>{p.children}</Show>
        </div>
      </details>
    );

    const tabF = (): FieldBinding<string> => props.fields["accounts.tab"] as FieldBinding<string>;
    const tabAtOnce = () => {
      const at = tabF().atOnce();
      return at?.state === "failed" ? sentence(at.failure.message) : null;
    };
    return (
      <div
        class="accounts-panel"
        data-item="accounts.tab"
        data-testid="accounts-panel"
        aria-labelledby="accounts-tab-label"
        aria-busy={!tabF().form.loaded() && tabF().form.loadError() === null ? "true" : undefined}
        aria-describedby={tabF().dirty() ? "accounts-tab-changed" : undefined}
      >
        <span class="visually-hidden" id="accounts-tab-label">
          Provider
        </span>
        <Show when={tabF().dirty()}>
          <span class="visually-hidden" id="accounts-tab-changed">
            Changed
          </span>
        </Show>
        <Show when={tabAtOnce()}>
          {(m) => (
            <span class="field-error row-failed" role="alert" data-item="accounts.tab#failed">
              {m()}
            </span>
          )}
        </Show>
        <div class="accounts-parts" data-item="accounts.tab#keys">
          <div data-item="accounts.tab#opens" class="visually-hidden">
            Opens on the part a link asked for, else the part last open in this browser, else Claude.
          </div>
          <div data-item="accounts.tab#phone" class="visually-hidden">
            The provider parts stack vertically at phone width.
          </div>
          <div data-item="accounts.tab#kept-alive" class="visually-hidden">
            A sign-in section stays alive once opened; a shown key hides when its part closes.
          </div>

          <Part part="claude">
            <Show when={claude()}>
              {/* ACC-010 / ACC-009: the Claude part's intro (pool intro while the mesh is on). */}
              <Show
                when={pool()}
                fallback={
                  <div data-item="accounts.claude-logins#intro">
                    <h4 class="settings-type-title">Claude Logins</h4>
                    <p class="field-hint">
                      Every Claude process on <strong>{claude()?.device.label ?? "this device"}</strong> runs on the first ready login in this order. When one hits a usage limit or its sign-in fails, the work moves to the next.
                    </p>
                  </div>
                }
              >
                <p class="field-hint" data-item="accounts.pool-logins#intro">
                  Every device on the mesh shares these logins, one device at a time. A device that needs Claude borrows a free one from the keeper, and gives it back after a usage limit, when you ask, or, on a device other than the keeper, after 30 minutes idle unless a chat there picked it. Claude Code's own login on each device is its last resort.
                </p>
              </Show>
              <Show when={claude()!.error}>
                <p class="field-error" data-item="accounts.claude-logins#unreadable">
                  The Claude accounts file can't be read, so every Claude process uses Claude Code's own login. {claude()!.error}
                </p>
              </Show>
              <div data-item={claudeBusyNow() ? "accounts.claude-logins#busy" : undefined}>
              {/* Pool (§3 Shared logins) */}
              <Show when={pool()}>
                {(pl) => (
                  <>
                    <div class="accounts-keeper" data-item="accounts.pool-keeper">
                      <label class="field-label" for="accounts-keeper">Keeper</label>
                      <Select {...keeperProps()}>
                        <Show when={!pl()!.keeper.id}>
                          <option value="">Choose a device</option>
                        </Show>
                        <For each={pl()!.devices}>
                          {(d) => (
                            <option value={d.id}>
                              {d.label}
                              {d.self ? " (this device)" : d.up ? "" : " (offline)"}
                            </option>
                          )}
                        </For>
                      </Select>
                      <p class="field-hint" data-item="accounts.pool-keeper#about">
                        <Show
                          when={pl().keeper.id && !pl().keeper.up}
                          fallback="Keeps every free login and never runs Claude on them. A device borrows from it when it needs Claude."
                        >
                          {pl().keeper.label} is offline: no device can borrow until it's back. Devices holding a login keep working.
                        </Show>
                      </p>
                    </div>
                    <Show when={keysOnlyNote(pl())}>
                      {(n) => (
                        <div data-item="accounts.pool-logins#keys-only">
                          <Banner tone="info" title={n().title} body={n().body} />
                        </div>
                      )}
                    </Show>
                    <Show when={pl().logins.length > 0} fallback={<p class="field-hint" data-item="accounts.pool-logins#empty">No logins in the pool yet. Add one below: it starts on this device; away from the keeper it goes back when it's idle.</p>}>
                      <ol class="accounts-accounts" data-testid="claude-pool">
                        <For each={accountGroups(pl().logins, loginFacts)}>
                          {(group, gi) => (
                            <AccountBlock
                              identity={group.logins[0]!.identity}
                              count={group.logins.length}
                              index={gi()}
                              total={accountGroups(pl().logins, loginFacts).length}
                              usage={accountUsage(group.logins, now())}
                              onMove={(by) => {
                                const ids = moveAccount(accountGroups(pl().logins, loginFacts), gi(), by, loginFacts);
                                if (ids) void movePoolOrder(ids);
                              }}
                            >
                              <For each={group.logins}>
                                {(l, li) => (
                                  <LoginRow
                                    l={l as unknown as ClaudeLoginRow}
                                    groupLogins={group.logins as unknown as ClaudeLoginRow[]}
                                    pooled
                                    index={li()}
                                    count={group.logins.length}
                                    onMove={(by) => {
                                      const ids = moveLogin(accountGroups(pl().logins, loginFacts), gi(), li(), by, loginFacts);
                                      if (ids) void movePoolOrder(ids);
                                    }}
                                    onOrder={() => {}}
                                  />
                                )}
                              </For>
                            </AccountBlock>
                          )}
                        </For>
                      </ol>
                    </Show>
                  </>
                )}
              </Show>

              {/* Local logins (mesh off, and reserved ones with the pool on) */}
              <Show when={localLogins().length > 0}>
                <ol class="accounts-accounts" data-testid="claude-logins">
                  <For each={accountGroups(localLogins(), loginFacts)}>
                    {(group, gi) => (
                      <AccountBlock
                        identity={group.logins[0]!.identity}
                        count={group.logins.length}
                        index={gi()}
                        total={accountGroups(localLogins(), loginFacts).length}
                        onMove={(by) => {
                          const ids = moveAccount(accountGroups(localLogins(), loginFacts), gi(), by, loginFacts);
                          if (ids) void moveLocalOrder(ids);
                        }}
                      >
                        <For each={group.logins}>
                          {(l, li) => (
                            <LoginRow
                              l={l}
                              groupLogins={group.logins}
                              pooled={false}
                              index={li()}
                              count={group.logins.length}
                              onMove={(by) => {
                                const ids = moveLogin(accountGroups(localLogins(), loginFacts), gi(), li(), by, loginFacts);
                                if (ids) void moveLocalOrder(ids);
                              }}
                              onOrder={() => {}}
                            />
                          )}
                        </For>
                      </AccountBlock>
                    )}
                  </For>
                </ol>
              </Show>

              </div>

              {/* This device's own login (ACC-038..040) */}
              <Show when={own()}>
                {(l) => (
                  <div data-item="accounts.claude-order#own-login">
                    <h4 class="accounts-own-title">This device's own login</h4>
                    <ol class="accounts-logins">
                      <li class="accounts-login" data-login="default">
                        <div class="accounts-login-text">
                          <span class="accounts-login-name">{nameOf(l())}</span>
                          <span class="accounts-login-fact">{factsOf(l())}</span>
                          <Show when={ownShares()}>{(email) => <span class="accounts-login-fact">Same account as {email()} above: they share one quota.</span>}</Show>
                          <Show when={claude()?.usedBy?.default?.length}>
                            <span class="accounts-login-fact">Used by: {claude()!.usedBy!.default!.join(", ")}</span>
                          </Show>
                        </div>
                        <Standing login={l()} ownOut={ownOut()} />
                        <div class="accounts-login-actions" data-item="accounts.claude-order" aria-labelledby="own-login-order-title">
                          <span class="visually-hidden" id="own-login-order-title">
                            Login order
                          </span>
                          <span class="accounts-login-toggle">
                            <SwitchRow
                              field={partOf(props, "accounts.claude-logins", `use:default`, {
                                label: `Use ${nameOf(l())}`,
                                kind: "switch",
                                read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === "default")?.enabled ?? true,
                                toValue: (whole: ClaudeLoginRow[] | undefined, v: boolean) => (whole ?? []).map((r) => (r.id === "default" ? { ...r, enabled: v } : r)),
                              })}
                              copy={{}}
                            />
                          </span>
                          <Show when={l().standing.state !== "ready"}>
                            <ButtonRow action={loginAction("default", false).clear} />
                          </Show>
                        </div>
                      </li>
                    </ol>
                  </div>
                )}
              </Show>
              <Show when={claude()?.claudeOwnLoginUnreadable}>
                <p class="field-hint" data-item="accounts.claude-order#keychain">On macOS, add your Claude login under {settingsPath("accounts")} → Claude.</p>
              </Show>
              <Show when={claude()?.reservationsUnreadable}>
                <p class="field-error" role="alert" data-item="accounts.claude-logins#reservations-unreadable">
                  Login reservations on this Sova can't be read right now, so chats here don't run. Fix or remove login-reservations.json.
                </p>
              </Show>
              <Show when={!pool() && (claude()?.elsewhere.length ?? 0) > 0}>
                <p class="field-hint" data-item="accounts.claude-order#other-devices">
                  {claude()!.elsewhere.length} other {claude()!.elsewhere.length === 1 ? "login belongs" : "logins belong"} to another device and {claude()!.elsewhere.length === 1 ? "isn't" : "aren't"} used here.
                </p>
              </Show>
              <Show when={claude()?.handedOver?.length}>
                <div data-item="accounts.take-back#list">
                  <h4 class="accounts-own-title">Logins moved to another Sova</h4>
                  <ul class="accounts-logins" data-testid="claude-moved">
                    <For each={claude()!.handedOver!}>
                      {(login) => {
                        const row = () => movedLoginRow(login);
                        return (
                          <li class="accounts-login" data-login={login.id} data-item="accounts.take-back" aria-busy={takingBack(login)}>
                            <div class="accounts-login-text">
                              <span class="accounts-login-name">{row().name}</span>
                              <span class="accounts-login-fact">{row().facts}</span>
                              <span class="accounts-login-fact">{row().state}</span>
                              <Show when={takingBack(login)}>
                                <span class="accounts-login-fact">Waiting for {row().sova}. A reply using this login there finishes first, so this can take up to 3 minutes.</span>
                              </Show>
                              <Show when={row().offer && takeBackError(login)}>{(e) => <span class="field-error" role="alert">{sentence(e())}</span>}</Show>
                            </div>
                            <Show when={row().offer}>
                              <div class="accounts-login-actions" data-item="accounts.take-back">
                                <ButtonRow action={takeBackFor(login.id)} label={takingBack(login) ? "Taking Back…" : "Take Back"} />
                              </div>
                            </Show>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </div>
              </Show>

              <Show when={actionError() ?? (form.error() ? sentence(form.error()!.message) : null)}>
                {(e) => (
                  <p class="field-error" role="alert" data-item="accounts.claude-logins#action-failed">
                    {e()}
                  </p>
                )}
              </Show>

              {/* Add a login (§5) */}
              <fieldset class="settings-delegate-profile accounts-add">
                <legend class="settings-delegate-legend">{flowTarget() && claudeFlow() ? "Sign a login in again" : "Add a login"}</legend>
                <Show
                  when={claudeFlow()}
                  fallback={
                    <>
                      <p class="field-hint" data-item="accounts.add-login#intro">{addLoginWords(!!pool())}</p>
                      <Show
                        when={accountSetup()?.claude.program === false}
                        fallback={
                          <div data-item="accounts.add-login">
                            <ButtonRow action={addLogin} />
                          </div>
                        }
                      >
                        <div data-item="accounts.add-login#not-installed">
                          <p class="field-hint">{CLAUDE_MISSING} Run this in a terminal:</p>
                          <ClaudeInstallCommand />
                        </div>
                      </Show>
                    </>
                  }
                >
                  {(f) => (
                    <div class="accounts-flow" aria-live="polite">
                      <Show when={f().state === "starting"}>
                        <p class="field-hint" data-item="accounts.add-login#starting">Starting Claude Code's sign-in…</p>
                      </Show>
                      <Show when={f().state === "waiting" || f().state === "finishing"}>
                        <div data-item="accounts.add-login#code">
                          <p class="field-hint">Open this link in any browser, sign in, then paste the code the page shows.</p>
                          <Show when={(f() as { url?: string }).url}>
                            {(url) => (
                              <p class="accounts-flow-url">
                                <a href={url()} target="_blank" rel="noopener noreferrer" class="text-mono">{url()}</a>
                                <button type="button" class="button button-sm button-ghost" data-local="Copy Link" onClick={() => void copyClaudeUrl(url())}>{claudeCopied() ? "Copied" : "Copy Link"}</button>
                              </p>
                            )}
                          </Show>
                          <div data-item="accounts.add-login#code-keys">
                            <TextField
                              {...{
                                label: "Code",
                                inputClass: "input-mono",
                                value: claudeCode(),
                                error: (f() as { error?: string }).error,
                                autocomplete: "off",
                                spellcheck: false,
                                disabled: f().state === "finishing",
                                onInput: setClaudeCode,
                                onKeyDown: (e: KeyboardEvent) => {
                                  if (e.key === "Enter") void addLogin.press(async () => true);
                                },
                              }}
                            />
                          </div>
                          <span class="button-row">
                            <button type="button" class="button button-sm button-ghost" disabled={false} onClick={() => void cancelClaudeFlow()}>Cancel</button>
                            <ButtonRow action={addLogin} label={f().state === "finishing" ? "Signing In…" : "Finish Sign-In"} />
                          </span>
                        </div>
                      </Show>
                      <Show when={f().state === "done"}>
                        <div data-item="accounts.add-login#done">
                          <p class="push-status">
                            <Chip tone="success">{flowTarget() ? "Signed in again" : "Added"}</Chip>
                            <span>{nameOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}{factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login) ? ` · ${factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}` : ""}</span>
                          </p>
                          <Show when={(f() as Extract<ClaudeLoginFlowState, { state: "done" }>).sharedAccount}>
                            <p class="field-hint">This account is already here, so the two share usage limits: the new login only helps when the other one's sign-in fails.</p>
                          </Show>
                          <button type="button" class="button button-sm" data-local="Done Claude Sign-In" onClick={() => setClaudeFlow(null)}>Done</button>
                        </div>
                      </Show>
                      <Show when={f().state === "failed"}>
                        <div data-item="accounts.add-login#failed">
                          <p class="field-error">{sentence((f() as { error: string }).error)} Nothing was added.</p>
                          <span class="button-row">
                            <button type="button" class="button button-sm button-ghost" data-local="Close Claude Sign-In" onClick={() => setClaudeFlow(null)}>Close</button>
                            <ButtonRow action={addLogin} label="Try Again" />
                          </span>
                        </div>
                      </Show>
                    </div>
                  )}
                </Show>
              </fieldset>

              {/* The Claude Code CLI line (ACC-045) */}
              <p class="settings-intro" data-item="accounts.claude-cli">
                {cliFact.loading() ? "Checking for the Claude Code CLI…" : cliFact.error() ?? cliFact.text() ?? ""}
              </p>
            </Show>
            <Show when={info()}>
              <KeyRow provider="anthropic" title="Anthropic API key" lead="Pay-as-you-go: billed per token by Anthropic, apart from any Claude subscription." info={info()!} row={undefined} />
            </Show>
          </Part>

          <Part part="openai">
            <div data-item="accounts.openai-sign-in#intro">
              <h4 class="settings-type-title">OpenAI</h4>
              <p class="field-hint">{introText(oa() ?? undefined)}</p>
            </div>
            <Show when={oa()}>
              {(i) => {
                const standing = () => standingOf(i(), usage(), now());
                const note = () => sectionNote(i());
                const facts = () => signedInFacts(i(), usage(), now());
                return (
                  <>
                    <div data-item="accounts.openai" class="accounts-login" data-login="openai">
                      <div class="accounts-login-text">
                        <span class="accounts-login-name">{i().email ?? "ChatGPT subscription"}</span>
                        <Show when={standing() === "signed-in" && facts().length}>
                          <span class="accounts-login-fact">{facts().join(" · ")}</span>
                        </Show>
                        <Show when={note()}>{(n) => <span class="accounts-login-fact">{n()}</span>}</Show>
                      </div>
                      <Chip tone={standing() === "signed-in" ? "success" : standing() === "sign-in-again" ? "error" : undefined}>
                        {standing() === "signed-out" ? "Not signed in" : standing() === "sign-in-again" ? "Sign in again" : "Signed in"}
                      </Chip>
                      <div class="accounts-login-actions">
                        <Show when={!openaiFlow()}>
                          <Show when={standing() !== "signed-in"}>
                            <ButtonRow action={openaiSignIn} />
                          </Show>
                          <Show when={i().signedIn}>
                            <ButtonRow action={openaiSignOut} label="Sign Out" look="destructive" confirmCopy={{ confirm: "Sign Out of OpenAI", cancel: "Cancel" }} />
                          </Show>
                        </Show>
                      </div>
                    </div>
                    <Show when={openaiFlow()}>
                      {(f) => (
                        <fieldset class="settings-delegate-profile accounts-add" data-testid="openai-sign-in">
                          <legend class="settings-delegate-legend">Sign in to OpenAI</legend>
                          <div class="accounts-flow" aria-live="polite">
                            <Show when={f().state === "starting"}>
                              <div data-item="accounts.openai-sign-in#starting">
                                <p class="field-hint">Starting OpenAI's sign-in…</p>
                                <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                              </div>
                            </Show>
                            <Show when={f().state === "code"}>
                              {(() => {
                                const c = f() as Extract<OpenAiLoginFlow, { state: "code" }>;
                                return (
                                  <div data-item="accounts.openai-sign-in#by-code">
                                    <p class="field-hint">Open this link on any device, sign in, and enter this code.</p>
                                    <p class="accounts-flow-code text-mono" aria-label="Sign-in code">{c.userCode}</p>
                                    <p class="accounts-flow-url">
                                      <a href={c.url} target="_blank" rel="noopener noreferrer" class="text-mono">{c.url}</a>{" "}
                                      <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(c.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
                                    </p>
                                    <p class="field-hint">We'll finish here once OpenAI accepts the code.</p>
                                    <span class="button-row">
                                      <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                    </span>
                                  </div>
                                );
                              })()}
                            </Show>
                            <Show when={f().state === "browser"}>
                              {(() => {
                                const b = f() as Extract<OpenAiLoginFlow, { state: "browser" }>;
                                return (
                                  <div data-item="accounts.openai-sign-in#by-browser">
                                    <Show when={b.refused}><p class="field-hint">{sentence(b.refused ?? "")}</p></Show>
                                    <p class="field-hint">Open this link, sign in, then paste the address the page ends on.</p>
                                    <p class="accounts-flow-url">
                                      <a href={b.url} target="_blank" rel="noopener noreferrer">Open OpenAI's sign-in page</a>{" "}
                                      <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(b.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
                                    </p>
                                    <div data-item="accounts.openai-sign-in#address-keys">
                                      <TextField
                                        {...{
                                          label: "Address after signing in",
                                          inputClass: "input-mono",
                                          placeholder: "http://localhost:1455/auth/callback?code=…",
                                          value: openaiAnswer(),
                                          error: b.error ? sentence(b.error) : null,
                                          autocomplete: "off",
                                          spellcheck: false,
                                          disabled: openaiAnswering(),
                                          onInput: setOpenaiAnswer,
                                          onKeyDown: (e: KeyboardEvent) => {
                                            if (e.key === "Enter" && openaiAnswer().trim() && !openaiAnswering()) void openaiSignIn.press(async () => true);
                                          },
                                        }}
                                      />
                                    </div>
                                    <span class="button-row">
                                      <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                      <ButtonRow action={openaiSignIn} label="Finish Sign-In" />
                                    </span>
                                  </div>
                                );
                              })()}
                            </Show>
                            <Show when={f().state === "finishing"}>
                              <div data-item="accounts.openai-sign-in#done">
                                <p class="field-hint">Signing in…</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "done"}>
                              <div data-item="accounts.openai-sign-in#done">
                                <p class="push-status">
                                  <Chip tone="success">Signed in</Chip>
                                  <Show when={(f() as Extract<OpenAiLoginFlow, { state: "done" }>).email}>{(e) => <span>{e()}</span>}</Show>
                                </p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm" data-local="Done OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Done</button>
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "expired"}>
                              <div data-item="accounts.openai-sign-in#expired">
                                <p class="field-error">{EXPIRED_TEXT}</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                                  <ButtonRow action={openaiSignIn} label="Try Again" />
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "failed"}>
                              <div data-item="accounts.openai-sign-in#failed">
                                <p class="field-error">{failedText((f() as { error: string }).error)}</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                                  <ButtonRow action={openaiSignIn} label="Try Again" />
                                </span>
                              </div>
                            </Show>
                          </div>
                        </fieldset>
                      )}
                    </Show>
                    <div data-item="accounts.openai-sign-in#other-tab" class="visually-hidden">
                      A sign-in another tab started shows its step here; closing Settings cancels it.
                    </div>
                  </>
                );
              }}
            </Show>
            <Show when={info()}>
              <KeyRow provider="openai" title="OpenAI API key" lead="Pay-as-you-go: billed per token by OpenAI, apart from your ChatGPT subscription." info={info()!} row={undefined} />
            </Show>
          </Part>

          <Part part="antigravity">
            <div data-item="accounts.antigravity#intro">
              <h4 class="settings-type-title">Antigravity</h4>
              <p class="field-hint">{ANTIGRAVITY_INTRO}</p>
            </div>
            <Show when={anti()}>
              {(i) => {
                const chip = () => antigravityChip(i().status);
                const line = () => antigravityLine(i().status);
                const button = () => checkButton(i(), antiBusy());
                const modelCount = () => (modelList() ?? []).filter((m) => m.provider === ANTIGRAVITY_PROVIDER).length;
                const Words = (p: { text: string }): JSX.Element => (
                  <For each={p.text.split("`")}>
                    {(part, k) => (k() % 2 === 1 ? <code>{part}</code> : <>{part}</>)}
                  </For>
                );
                return (
                  <>
                    <div data-item="accounts.antigravity">
                      <div data-item="accounts.antigravity#status" class="accounts-login" data-login="antigravity">
                        <div class="accounts-login-text">
                          <span class="accounts-login-name">Google's Antigravity program</span>
                          <Show when={antigravityFacts(i().status, modelCount()).length}>
                            <span class="accounts-login-fact">{antigravityFacts(i().status, modelCount()).join(" · ")}</span>
                          </Show>
                          <Show when={line()}>
                            {(l) => (
                              <span class="accounts-login-fact">
                                <Words text={l()} />
                              </span>
                            )}
                          </Show>
                          <Show when={checkedText(i().status, now())}>{(c) => <span class="accounts-login-fact">{c()}</span>}</Show>
                        </div>
                        <Chip tone={chip().tone === "info" ? undefined : chip().tone}>{chip().text}</Chip>
                        <div class="accounts-login-actions">
                          <div data-item="accounts.antigravity-check">
                            <ButtonRow action={antiCheck} label={button().label} />
                          </div>
                        </div>
                      </div>
                    </div>
                    <Show when={antiError()}>{(e) => <p class="field-error" role="alert">{e()}</p>}</Show>
                    <Show when={line()}>{(l) => <p class="field-hint" data-item="accounts.antigravity#what-to-do">{l()}</p>}</Show>
                    <Show when={i().usage}>
                      {(u) => (
                        <Show when={u().groups.length > 0 || !!u().error}>
                          <section class="antigravity-usage" aria-labelledby="settings-antigravity-usage" data-item="accounts.antigravity#usage">
                            <h4 class="settings-type-title" id="settings-antigravity-usage">
                              Usage limits
                            </h4>
                            <For each={u().groups}>
                              {(g) => (
                                <div class="antigravity-usage-group" role="group" aria-label={g.name}>
                                  <p class="accounts-login-name">{g.name}</p>
                                  <Show when={g.models}>{(m) => <p class="accounts-login-fact">{m()}</p>}</Show>
                                  <For each={g.buckets}>
                                    {(b) => {
                                      const pct = () => usedPct(b);
                                      return (
                                        <div class="meter">
                                          <p class="meter-head">
                                            <span class="meter-label">{bucketLabel(b)}</span>
                                            <span class="meter-value">
                                              {pct()}%<span class="meter-of"> used</span>
                                            </span>
                                          </p>
                                          <div class="meter-track" aria-hidden="true">
                                            <span
                                              class={`meter-fill${pct() >= 100 ? " meter-fill-error" : pct() >= 80 ? " meter-fill-warn" : ""}`}
                                              style={{ "--meter-pct": `${Math.min(100, pct())}%` }}
                                            />
                                          </div>
                                          <Show when={bucketReset(b, now())}>{(r) => <p class="meter-context" title={b.resetsAt}>{r()}</p>}</Show>
                                        </div>
                                      );
                                    }}
                                  </For>
                                </div>
                              )}
                            </For>
                            <Show when={usageError(i())}>{(e) => <p class="field-hint">{e()}</p>}</Show>
                            <Show when={usageMeta(i(), now())}>{(m) => <p class="field-hint">{m()}</p>}</Show>
                          </section>
                        </Show>
                      )}
                    </Show>
                  </>
                );
              }}
            </Show>
          </Part>

          <For each={["ollama-cloud", "deepseek", "zai", "fireworks"] as const}>
            {(p) => (
              <Part part={p}>
                <Show when={info()?.rows.find((r) => r.provider === p || r.tab === p)}>
                  {(row) => <KeyRow provider={row().provider} title={`${row().name} API key`} info={info()!} row={row()} />}
                </Show>
              </Part>
            )}
          </For>

          <Part part="other">
            <div data-item="accounts.api-keys#other-intro">
              <h4 class="settings-type-title">Other provider</h4>
              <p class="field-hint">Save a key for any other provider your chats can use. Sova saves it as given and doesn't check it.</p>
            </div>
            <Show when={info()}>
              {(i) => <OtherProvider info={i()} />}
            </Show>
          </Part>
        </div>
      </div>
    );
}

/** Settings → Accounts: the Claude part — logins, pool, moved logins, add a login, and the Anthropic key row. */
import { For, Show, Suspense, lazy, type JSX } from "solid-js";
import type { ClaudeLoginRow } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import { CLAUDE_MISSING } from "../../shared/account-setup";
import { settingsPath } from "../../shared/settings-screen-names";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import { accountSetup, addLoginWords } from "./account-setup";
import { nameOf, sentence } from "./accounts-text";
import { factsOf, loginFacts, Standing } from "./accounts-view";
import { accountGroups, moveAccount, moveLogin } from "./claude-login-groups";
import { accountUsage, keysOnlyNote } from "./claude-pool";
import { movedLoginRow, takeBackError, takingBack } from "./take-back";
import * as claudeSlice from "./accounts-slice-claude";
import * as keysSlice from "./accounts-slice-keys";
import { makeClaudeRows } from "./accounts-claude-rows";
import { KeyRow } from "./accounts-key-row";
import { fieldsOf, partOf } from "./accounts-part-utils";
import { ClaudeInstallCommand } from "../components/ConnectAccountCard";
import { Select } from "../components/form";
import { ButtonRow, SwitchRow } from "../components/form/rows";
import { Banner, Chip } from "../components/ui";

const LazyFlow = lazy(async () => {
  const m = await import(/* user-action */ "./accounts-claude-flow");
  return { default: m.ClaudeFlowPanel };
});

export const slice: PartSlice = {
  ...claudeSlice,
  keyTestRun: keysSlice.keyTestRun,
  keyRemoveRun: keysSlice.keyRemoveRun,
  keyShowRun: keysSlice.keyShowRun,
  keyCopyRun: keysSlice.keyCopyRun,
};

export function ClaudeBody(props: EditorProps<any>, ctx: AccountsEditorCtx, flowPanel?: (p: { ctx: AccountsEditorCtx }) => JSX.Element): JSX.Element {
  const { live, form, cliFact, ui, claudeBusyNow, loginAction } = ctx;
  const fields = fieldsOf(props);
  const rows = makeClaudeRows(ctx, props);
  const { AccountBlock, LoginRow } = rows;
  const [claudeFlow] = ui.claudeFlow;
  const [flowTarget] = ui.flowTarget;
  const [actionError] = ui.actionError;
  const [now] = ui.now;
  const claude = () => live.claude.get();
  const pool = () => claude()?.pool;
  const info = () => live.keys.get();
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
  const keeperProps = () => ({
    id: "accounts-keeper",
    label: "Keeper",
    hideLabel: true,
    class: "accounts-keeper-field",
    value: String(fields["accounts.pool-keeper"]?.value() ?? ""),
    disabled: claudeBusyNow(),
    onChange: (v: string) => fields["accounts.pool-keeper"]?.pick(v || null),
  });

  return (
    <>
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
                            if (ids) claudeSlice.movePool(ctx, ids);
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
                                  if (ids) claudeSlice.movePool(ctx, ids);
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
                      if (ids) claudeSlice.moveLocal(ctx, ids);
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
                            if (ids) claudeSlice.moveLocal(ctx, ids);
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
                          <ButtonRow action={ctx.takeBackFor(login.id)} label={takingBack(login) ? "Taking Back…" : "Take Back"} />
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
                      <ButtonRow action={ctx.addLogin} />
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
            {(_f) =>
              flowPanel ? (
                flowPanel({ ctx })
              ) : (
                <Suspense fallback={<p class="accounts-part-loading" role="status">Loading…</p>}>
                  <LazyFlow ctx={ctx} />
                </Suspense>
              )
            }
          </Show>
        </fieldset>

        {/* The Claude Code CLI line (ACC-045) */}
        <p class="settings-intro" data-item="accounts.claude-cli">
          {cliFact.loading() ? "Checking for the Claude Code CLI…" : cliFact.error() ?? cliFact.text() ?? ""}
        </p>
      </Show>
      <Show when={info()}>
        <KeyRow ctx={ctx} edit={props} provider="anthropic" title="Anthropic API key" lead="Pay-as-you-go: billed per token by Anthropic, apart from any Claude subscription." info={info()!} row={undefined} />
      </Show>
    </>
  );
}

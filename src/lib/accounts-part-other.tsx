/** Settings → Accounts: one provider part's editor body (split from src/lib/accounts-editor.tsx). */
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
import { makeEditorShared } from "./accounts-editor-shared";

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

export function OtherBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const shared = makeEditorShared(ctx, props);
  const { live, form, cliFact, ui, open, setOpenPart, claudeBusyNow, loginAction, keyActionFor, takeBackFor, addLogin, openaiSignIn, openaiSignOut, antiCheck, keyRow, movePoolOrder, moveLocalOrder, copyClaudeUrl, copyOpenaiUrl, cancelClaudeFlow, cancelOpenAiFlow, maybeFirstOpenKey, readFireworks, scheduleFireworks, claudeFlow, setClaudeFlow, claudeCode, setClaudeCode, claudeCopied, flowTarget, setFlowTarget, openaiFlow, setOpenaiFlow, openaiAnswer, setOpenaiAnswer, openaiCopied, openaiAnswering, usage, keyShown, setKeyShown, keyRefused, setKeyRefused, keyError, setKeyError, keyBusy, setKeyBusy, keyReplacing, setKeyReplacing, keyCopied, keyCopyFailed, antiBusy, antiError, actionError, fireworks, renaming, setRenaming, now, setNow, fields, claude, pool, info, oa, anti, localLogins, own, ownOut, ownShares, mark, tabRow, choose, keeperProps, openSection, partOf, AccountBlock, LoginRow, RenameBox, PinSelect, KeyRow, OtherProvider } = shared;
  return (
    <>
            <div data-item="accounts.api-keys#other-intro">
              <h4 class="settings-type-title">Other provider</h4>
              <p class="field-hint">Save a key for any other provider your chats can use. Sova saves it as given and doesn't check it.</p>
            </div>
            <Show when={info()}>
              {(i) => <OtherProvider info={i()} />}
            </Show>
    </>
  );
}

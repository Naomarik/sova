// The same tool-free, provider-limited one-shot ports as the session namer.
// Do not open a chat, restore history, or instantiate a project tool loadout.
import { randomUUID } from 'node:crypto';
import { claudeCliId } from '../pi-config/extensions/claude-code/catalog.ts';
import { fixedSettingsJson } from '../pi-config/extensions/claude-code/fixed-settings.ts';
import { withUsagePurpose } from '../pi-config/extensions/llm-inflight/attribution.ts';
import { instructions, type Packet, validateReply } from '../pi-config/extensions/spec/core/review-packet.mjs';
import { modelCapabilities } from '../shared/antigravity';
import type { WorkerChoice } from '../shared/protocol';
import { DecisionError } from './decide';
import type { ReviewControl } from './spec-independent-review';
import { claudeRun, parseClaudeEnvelope, piText, type Fail, type LlmProviderDeps, type LlmRuntime } from './decide-llm';

const fail: Fail = failure => new DecisionError(failure, `The independent reviewer could not finish (${failure}). Check the review model and retry.`);
const timeout = 300_000;

// Only the host knows the pending call. Even an answer for the same assignments
// from a different attempt cannot satisfy its challenge. No submission endpoint.
export async function askReviewer(packet: Packet, choice: WorkerChoice, deps: LlmProviderDeps, control?: ReviewControl) {
  const session = randomUUID();
  const challenge = randomUUID();
  const prompt = `{"challenge":"${challenge}","packet":${packet.json}}`;
  const { backend, model, effort } = choice;
  if (deps.denial?.(choice)) throw fail('unavailable', 'model disabled');
  const signal = control?.signal;
  signal?.throwIfAborted();
  if (control) {
    const bytes = Buffer.byteLength(prompt) + Buffer.byteLength(instructions);
    if (control.remaining < 1 || (control.bytes !== undefined && control.bytes < bytes)) throw new Error('Spec review budget reached. Continue from Spec.');
    control.remaining--;
    if (control.bytes !== undefined) control.bytes -= bytes;
  }
  let actual: string | undefined;
  let text: string;
  if (backend === 'pi') {
    if (!deps.runtime || !modelCapabilities(model).backgroundJobs || model.startsWith('claude-code/')) throw fail('unavailable', 'no isolated route');
    const runtime = await deps.runtime();
    const isolated: LlmRuntime = {
      getModel: (provider, id) => runtime.getModel(provider, id),
      hasConfiguredAuth: provider => runtime.hasConfiguredAuth(provider),
      async completeSimple(selected, context, options) {
        const out = await runtime.completeSimple(selected, context, { ...options as object, sessionId: session });
        if (out.stopReason !== 'stop' || out.content.some(part => !['text', 'thinking'].includes(part.type))) {
          throw fail('malformed-answer', 'incomplete review');
        }
        actual = out.responseModel;
        return out;
      },
    };
    signal?.throwIfAborted();
    const result = await piText(choice, { systemPrompt: instructions, prompt, signal, maxTokens: reasoning => reasoning ? 16384 : 8192 },
      { runtime: async () => isolated, agentDir: deps.agentDir }, timeout, fail);
    text = result.text;
  } else if (backend === 'claude-code') {
    // Empty private cwd, no project settings, builtins, skills or MCP servers.
    const stdout = await claudeRun([
      '-p', '--model', claudeCliId(model), '--tools', '', '--setting-sources', '', '--settings', fixedSettingsJson(),
      '--disable-slash-commands', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--no-session-persistence',
      '--session-id', session, '--output-format', 'json', ...(effort ? ['--effort', effort] : []),
    ], prompt, deps, timeout, fail, signal, { systemPrompt: instructions });
    const envelope = JSON.parse(stdout);
    if (envelope?.subtype !== 'success' || envelope.session_id !== session || envelope.is_error !== false || typeof envelope.result !== 'string') {
      throw fail('malformed-answer', 'no final review');
    }
    actual = parseClaudeEnvelope(stdout, fail).usage?.model;
    text = envelope.result;
  } else throw fail('unavailable', 'unknown backend');
  signal?.throwIfAborted();
  let answer;
  try { answer = JSON.parse(text); } catch { throw fail('malformed-answer', 'bad review'); }
  if (answer?.challenge !== challenge) throw fail('malformed-answer', 'stale review');
  const { challenge: _, ...reply } = answer;
  const route = `${backend}/${model} · ${effort || 'default'}${actual && actual !== model ? ` (${actual})` : ''}`;
  return { ...validateReply(packet, reply), session, route, packet: packet.digest };
}

export async function callReviewModel(packet: Packet, sessionId: string | undefined, control: ReviewControl) {
  const { specReviewRoute } = await import('./spec-review-route');
  const { modelDenial, readModelPolicy } = await import('./model-policy');
  const { primary, fallback } = await specReviewRoute(sessionId);
  const deps: LlmProviderDeps = {
    denial: choice => modelDenial(readModelPolicy(), choice.backend === 'pi' ? choice.model : `claude-code/${choice.model}`),
    runtime: async () => (await import('./chat-handle')).getModelRuntime() as unknown as Promise<LlmRuntime>,
    env: (await import('./claude-accounts')).claudeLoginEnv,
  };
  for (const choice of [primary, fallback]) {
    if (!choice) continue;
    try {
      const result = await withUsagePurpose('spec-review', () => askReviewer(packet, choice, deps, control));
      const usedFallback = choice !== primary;
      const label = choice.model === primary.model ? 'same-model fallback' : 'fallback';
      return { ...result, fallback: usedFallback, route: usedFallback ? `${result.route} · ${label}` : result.route };
    } catch (err) {
      control.signal.throwIfAborted();
      if (control.remaining <= 0 && !(err instanceof DecisionError)) throw err;
      // Never send the batch to a second model to overrule a finding or
      // authenticate a malformed response. No raw provider output in status.
      if (!(err instanceof DecisionError) || err.failure === 'malformed-answer') break;
    }
  }
  throw new Error('No complete independent review was received. Check the reviewer model and context size, then retry.');
}

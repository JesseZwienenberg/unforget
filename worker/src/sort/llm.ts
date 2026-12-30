import type { TokenUsage } from '../../../shared/src/cost';
import type { Env } from '../env';
import { buildRequest, MODEL, TOOL_NAME, type PromptInput } from './prompt';
import { extractToolInput } from './output';

export interface ModelAnswer {
  /** The raw tool input, not yet validated. */
  output: unknown;
  /** Tokens the call used, as reported by the API. */
  tokens: Omit<TokenUsage, 'calls'>;
}
export type SorterAnswer = ModelAnswer;

/** Sends one capture to the model. Throws on any failure. */
export type Sorter = (input: PromptInput, timeoutMs: number) => Promise<SorterAnswer>;

function tokens(response: unknown): ModelAnswer['tokens'] {
  const u = ((response as { usage?: Record<string, unknown> })?.usage ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return {
    inputTokens: n(u.input_tokens),
    outputTokens: n(u.output_tokens),
    cacheWriteTokens: n(u.cache_creation_input_tokens),
    cacheReadTokens: n(u.cache_read_input_tokens),
  };
}

async function post(env: Env, request: Record<string, unknown>, timeoutMs: number, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

/** One Messages API call with a forced tool; returns that tool's input. Throws on any failure. */
export async function callModel(env: Env, request: Record<string, unknown>, toolName: string, timeoutMs: number, fetchFn: typeof fetch = fetch): Promise<ModelAnswer> {
  const body = await post(env, request, timeoutMs, fetchFn);
  return { output: extractToolInput(body, toolName), tokens: tokens(body) };
}

/** The smallest question there is (about $0.00001): throws when the sorter's model can't be used. */
export async function probeModel(env: Env, timeoutMs: number, fetchFn: typeof fetch = fetch): Promise<void> {
  await post(env, { model: MODEL, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }, timeoutMs, fetchFn);
}

export function createSorter(env: Env, fetchFn: typeof fetch = fetch): Sorter {
  return (input, timeoutMs) => callModel(env, buildRequest(input), TOOL_NAME, timeoutMs, fetchFn);
}

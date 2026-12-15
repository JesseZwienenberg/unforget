// Runs the tidy eval set (long recordings) against the real Anthropic API and reports misses.
// Started with the sorting eval: the "Eval sorting" workflow, or the label "eval" on a pull request.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { callModel } from '../worker/src/sort/llm';
import { parseTidyOutput } from '../worker/src/tidy/output';
import { tidyText, type Tidied } from '../worker/src/tidy/parts';
import { buildTidyRequest, TIDY_TOOL_NAME } from '../worker/src/tidy/prompt';
import { TIDY_CASES, VERY_LONG, type TidyCase } from './tidy';

const PARALLEL = 4;
const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } as never;

interface Variant {
  name: string;
  change: Record<string, unknown>;
  price: [number, number, number, number];
}
const HAIKU: Variant['price'] = [0.1, 0.5, 0.125, 0.01];
const SONNET: Variant['price'] = [2, 10, 2.5, 0.2];
const auto = { tool_choice: { type: 'auto' } };
const VARIANTS: Variant[] = [
  { name: 'haiku, high', change: { output_config: { effort: 'high' } }, price: HAIKU },
  { name: 'haiku, high (2)', change: { output_config: { effort: 'high' } }, price: HAIKU },
  { name: 'haiku, xhigh', change: { output_config: { effort: 'xhigh' } }, price: HAIKU },
  { name: 'haiku, max', change: { output_config: { effort: 'max' } }, price: HAIKU },
  { name: 'sonnet, low', change: { model: 'claude-sonnet-5-5', output_config: { effort: 'low' }, ...auto }, price: SONNET },
  { name: 'sonnet, medium', change: { model: 'claude-sonnet-5-5', output_config: { effort: 'medium' }, ...auto }, price: SONNET },
];

const flat = (text: string) =>
  ` ${text
    .normalize('NFD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()} `;
const has = (text: string, words: string) => flat(text).includes(flat(words));

interface Result {
  variant: string;
  case: TidyCase;
  done: Tidied | null;
  fixed: number;
  missed: string[];
  lost: string[];
  /** Changes that were accepted but not asked for. */
  other: string[];
  sentences: number;
  ms: number;
  usd: number;
  tokens: number[];
  error?: string;
}

async function run(v: Variant, c: TidyCase): Promise<Result> {
  const started = Date.now();
  let usd = 0;
  const tokens = [0, 0, 0, 0];
  const blank = { variant: v.name, case: c, done: null, fixed: 0, missed: c.fix.map((f) => f.was), lost: [], other: [], sentences: 0 };
  try {
    const done = await tidyText(
      c.heard,
      async (input) => {
        const answer = await callModel(env, { ...buildTidyRequest(input), ...v.change }, TIDY_TOOL_NAME, 120_000);
        const t = answer.tokens;
        [t.inputTokens, t.outputTokens, t.cacheWriteTokens, t.cacheReadTokens].forEach((n, i) => {
          tokens[i]! += n;
          usd += (n * v.price[i]!) / 1e6;
        });
        return parseTidyOutput(answer.output);
      },
      c.names,
    );
    const text = done.text ?? c.heard;
    const missed = c.fix.filter((f) => !f.now.some((n) => has(text, n))).map((f) => `${f.was} (${f.now[0]})`);
    const expected = c.fix.map((f) => flat(f.was));
    const other = done.fixed.filter(([was, now]) => was.replace(/\W/g, '').toLowerCase() !== now.replace(/\W/g, '').toLowerCase() && !expected.some((e) => e.includes(flat(was)) || flat(was).includes(e))).map((f) => f.join(' → '));
    return {
      variant: v.name, case: c, done, fixed: c.fix.length - missed.length, missed, lost: c.keep.filter((k) => !has(text, k)), other,
      sentences: text.split(/[.!?…]+["'”’)]*(?:\s|$)/).filter((s) => s.trim()).length, ms: Date.now() - started, usd, tokens,
    };
  } catch (err) {
    return { ...blank, ms: Date.now() - started, usd, tokens, error: err instanceof Error ? err.message : String(err) };
  }
}

it('tidy eval set against the real model', { timeout: 1_500_000 }, async () => {
  const jobs = VARIANTS.flatMap((v) => [...TIDY_CASES, VERY_LONG].map((c) => [v, c] as const));
  const results: Result[] = [];
  for (let i = 0; i < jobs.length; i += PARALLEL) results.push(...(await Promise.all(jobs.slice(i, i + PARALLEL).map(([v, c]) => run(v, c)))));

  const lines = ['## Tidy eval', '', '| Variant | Put right | Words lost | Other changes | Put back | As heard | Short sentences | Median s | Very long s | Cost of all |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
  for (const v of VARIANTS) {
    const r = results.filter((x) => x.variant === v.name);
    const sum = (f: (x: Result) => number) => r.reduce((n, x) => n + f(x), 0);
    const times = r.filter((x) => x.case !== VERY_LONG).map((x) => x.ms).sort((a, b) => a - b);
    lines.push(
      `| ${v.name} | ${sum((x) => x.fixed)} of ${sum((x) => x.case.fix.length)} | ${sum((x) => x.lost.length)} | ${sum((x) => x.other.length)} | ${sum((x) => x.done?.refused.length ?? 0)} | ${sum((x) => (x.done?.text ? 0 : 1))} | ${r.filter((x) => x.sentences < x.case.sentences).length} | ${(times[Math.floor(times.length / 2)]! / 1000).toFixed(1)} | ${(r.find((x) => x.case === VERY_LONG)!.ms / 1000).toFixed(1)} | $${sum((x) => x.usd).toFixed(4)} |`,
    );
  }
  lines.push('');
  for (const r of results) {
    const bits = [
      r.error ? `error: ${r.error.slice(0, 200)}` : '',
      r.missed.length ? `missed: ${r.missed.join('; ')}` : '',
      r.lost.length ? `lost: ${r.lost.join('; ')}` : '',
      r.other.length ? `other: ${r.other.join('; ')}` : '',
      r.done?.refused.length ? `put back: ${r.done.refused.map((x) => x.join(' → ')).join('; ')}` : '',
      r.sentences < r.case.sentences ? `${r.sentences} sentences` : '',
    ].filter(Boolean);
    lines.push(`- **${r.variant}** · ${r.case.name} (${(r.ms / 1000).toFixed(1)} s, ${r.done?.calls ?? 0} calls, out ${r.tokens[1]}): ${bits.join(' · ') || 'ok'}`);
  }
  const report = lines.join('\n');
  console.log(report);
  for (const r of results) console.log(`TEXT ${JSON.stringify({ variant: r.variant, case: r.case.name, text: r.done?.text ?? null })}`);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/tidy.md', report + '\n');
  writeFileSync('evals/out/tidy.json', JSON.stringify(results.map((r) => ({ ...r, case: r.case.name })), null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
  expect(results.every((r) => !r.error), 'no errors').toBe(true);
});

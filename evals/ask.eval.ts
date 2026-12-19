// Runs the "Ask Unforget" eval set against the real Anthropic API and reports misses.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval ask" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/src/settings';
import { createAsker, parseAskOutput } from '../worker/src/ask/answer';
import { ASK_CASES, ASK_ITEMS, ASK_NOW, type AskCase } from './ask';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;

interface Result {
  case: AskCase;
  answer: string | null;
  ids: string[];
  /** What the model wrote, when code turned it down. */
  refused?: string;
  ok: boolean;
  error?: string;
  ms: number;
}

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, '');
const digits = (s: string) => s.replace(/(\d)[ .-]+(?=\d)/g, '$1');

function judge(c: AskCase, answer: string | null, ids: string[]): boolean {
  if (c.from === null) return answer === null && ids.length === 0;
  if (!answer || !c.from.some((id) => ids.includes(id))) return false;
  if (c.notFrom?.some((id) => ids.includes(id))) return false;
  const text = plain(digits(answer));
  return (c.has ?? []).every((w) => text.includes(plain(w))) && !(c.lacks ?? []).some((w) => text.includes(plain(w)));
}

async function run(c: AskCase, asker: ReturnType<typeof createAsker>): Promise<Result> {
  const started = Date.now();
  try {
    const { output } = await asker({ question: c.question, items: ASK_ITEMS, now: new Date(ASK_NOW), settings: DEFAULT_SETTINGS }, 30_000);
    const { answer, itemIds } = parseAskOutput(output, ASK_ITEMS);
    const wrote = (output as { answer?: unknown } | null)?.answer;
    const refused = answer === null && typeof wrote === 'string' && wrote ? wrote : undefined;
    return { case: c, answer, ids: itemIds, refused, ok: judge(c, answer, itemIds), ms: Date.now() - started };
  } catch (err) {
    return { case: c, answer: null, ids: [], ok: false, error: err instanceof Error ? err.message : String(err), ms: Date.now() - started };
  }
}

it('Ask Unforget eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const asker = createAsker({ ANTHROPIC_API_KEY: key } as never);

  const results: Result[] = [];
  for (let i = 0; i < ASK_CASES.length; i += PARALLEL) {
    results.push(...(await Promise.all(ASK_CASES.slice(i, i + PARALLEL).map((c) => run(c, asker)))));
  }

  const passed = results.filter((r) => r.ok).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const cell = (s: string) => s.replace(/\|/g, '\\|');
  const got = (r: Result) => {
    if (r.error) return `error: ${r.error.slice(0, 80)}`;
    if (r.answer) return `${r.answer} ← ${r.ids.join(', ')}`;
    if (r.refused) return `(turned down by code: ${r.refused}) ← ${r.ids.join(', ')}`;
    return r.ids.length ? `(no answer) ← ${r.ids.join(', ')}` : 'not found';
  };
  const report = [
    `## Ask Unforget eval: ${passed} of ${results.length} correct`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms.`,
    '',
    '| Question | Expected from | Got | Note |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.ok ? '' : '❌ '}${cell(r.case.question)} | ${r.case.from ? r.case.from.join(' or ') : 'not found'} | ${cell(got(r))} | ${r.case.note ?? ''} |`),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/ask.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

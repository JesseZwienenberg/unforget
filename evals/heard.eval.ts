// Runs the short recordings (heard.ts) against the real Anthropic API and reports the misheard words
// that stay and the right ones that change. Started by hand, and it costs money: see
// .github/workflows/eval.yml (the label "eval heard" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { costUsd } from '../shared/src/cost';
import { asMeant, createListener, type Listener } from '../worker/src/sort/misheard';
import { HEARD_CASES, HEARD_KNOWN, type HeardCase } from './heard';

/** Of all the spots to put right. Measured 16 Dec: 53 of 62 (and about half when the sorter still did it on the side). */
const PUT_RIGHT_NEEDED = 0.78;
/** Recordings without a misheard word that may come out changed. Measured 16 Dec: none or one of 42. */
const CHANGED_ALLOWED = 2;
const PARALLEL = 5;

interface Result {
  case: HeardCase;
  text: string;
  ok: boolean;
  ms: number;
  error?: string;
}

const flat = (text: string) => ` ${text.normalize('NFD').toLowerCase().replace(/\p{M}|['’]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

it('short recordings against the real model', { timeout: 600_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const listener = createListener({ ANTHROPIC_API_KEY: key } as never);
  let usd = 0;
  const ask: (input: Parameters<Listener>[0]) => Promise<unknown> = async (input) => {
    const { output, tokens } = await listener(input, 30_000);
    usd += costUsd(tokens);
    return output;
  };
  const run = async (c: HeardCase): Promise<Result> => {
    const started = Date.now();
    const wanted = c.heard ? [c.meant!].flat().map((m) => flat(c.text).replace(flat(c.heard!), flat(m))) : [flat(c.text)];
    try {
      const text = await asMeant(c.text, ask, HEARD_KNOWN);
      return { case: c, text, ok: wanted.includes(flat(text)), ms: Date.now() - started };
    } catch (err) {
      return { case: c, text: c.text, ok: !c.heard, ms: Date.now() - started, error: err instanceof Error ? err.message : 'failed' };
    }
  };
  const results: Result[] = [];
  for (let i = 0; i < HEARD_CASES.length; i += PARALLEL) results.push(...(await Promise.all(HEARD_CASES.slice(i, i + PARALLEL).map(run))));

  const misheard = results.filter((r) => r.case.heard);
  const right = misheard.filter((r) => r.ok).length;
  const changed = results.filter((r) => !r.case.heard && !r.ok);
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const line = (r: Result) => `| ${r.case.heard ? `${r.case.heard} → ${[r.case.meant!].flat()[0]}` : '(every word was right)'} | ${r.error ? `error: ${r.error}` : r.text === r.case.text ? 'as heard' : r.text} |`;
  const report = [
    `## Short recordings: ${right} of ${misheard.length} misheard spots put right, ${changed.length} of ${results.length - misheard.length} right texts changed`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, nine in ten within ${times[Math.floor(times.length * 0.9)]} ms, slowest ${times.at(-1)} ms. Cost $${usd.toFixed(3)}, $${(usd / results.length).toFixed(5)} each.`,
    '',
    '| Spot | Came out as |',
    '| --- | --- |',
    ...[...misheard.filter((r) => !r.ok), ...changed].map(line),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/heard.md', report);
  writeFileSync('evals/out/heard.json', JSON.stringify(results, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(right / misheard.length, 'misheard spots put right').toBeGreaterThanOrEqual(PUT_RIGHT_NEEDED);
  expect(changed.length, 'right texts changed').toBeLessThanOrEqual(CHANGED_ALLOWED);
});

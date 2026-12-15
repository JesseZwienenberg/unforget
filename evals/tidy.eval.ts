// Runs the tidy eval set (long recordings) against the real Anthropic API and reports misses.
// Started with the sorting eval: the "Eval sorting" workflow, or the label "eval" on a pull request.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { costUsd, SONNET_USD_PER_MTOK } from '../shared/src/cost';
import { createTidier } from '../worker/src/tidy/apply';
import { parseTidyOutput } from '../worker/src/tidy/output';
import { tidyText, type Tidied } from '../worker/src/tidy/parts';
import { TIDY_CASES, VERY_LONG, type TidyCase } from './tidy';

/** Of all the spots to put right. */
const PUT_RIGHT_NEEDED = 0.85;
const PARALLEL = 4;

interface Result {
  case: TidyCase;
  done: Tidied | null;
  problems: string[];
  missed: number;
  ms: number;
  usd: number;
}

const flat = (text: string) =>
  ` ${text
    .normalize('NFD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()} `;
const has = (text: string, words: string) => flat(text).includes(flat(words));
const pairs = (list: [string, string][]) => list.map((spot) => spot.join(' → ')).join('; ');

async function run(c: TidyCase, tidier: ReturnType<typeof createTidier>): Promise<Result> {
  const started = Date.now();
  let usd = 0;
  try {
    const done = await tidyText(
      c.heard,
      async (input) => {
        const { output, tokens } = await tidier(input, 60_000);
        usd += costUsd(tokens, SONNET_USD_PER_MTOK);
        return parseTidyOutput(output);
      },
      { names: c.names ?? [], corrected: c.corrected ?? [] },
    );
    const text = done.text ?? c.heard;
    const missed = c.fix.filter((f) => !f.now.some((n) => has(text, n)));
    const lost = c.keep.filter((k) => !has(text, k));
    const sentences = text.split(/[.!?…]+["'”’)]*(?:\s|$)/).filter((s) => s.trim()).length;
    const problems = [
      done.text === null ? 'not used: strayed too far' : '',
      missed.length ? `missed: ${missed.map((f) => `${f.was} (${f.now[0]})`).join('; ')}` : '',
      lost.length ? `lost: ${lost.join('; ')}` : '',
      sentences < c.sentences ? `only ${sentences} sentences` : '',
    ].filter(Boolean);
    return { case: c, done, problems, missed: missed.length, ms: Date.now() - started, usd };
  } catch (err) {
    return { case: c, done: null, problems: [`error: ${err instanceof Error ? err.message : String(err)}`], missed: c.fix.length, ms: Date.now() - started, usd };
  }
}

it('tidy eval set against the real model', { timeout: 600_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const tidier = createTidier({ ANTHROPIC_API_KEY: key } as never);

  const cases = [...TIDY_CASES, VERY_LONG];
  const results: Result[] = [];
  for (let i = 0; i < cases.length; i += PARALLEL) results.push(...(await Promise.all(cases.slice(i, i + PARALLEL).map((c) => run(c, tidier)))));

  const spots = cases.reduce((n, c) => n + c.fix.length, 0);
  const right = spots - results.reduce((n, r) => n + r.missed, 0);
  const words = cases.reduce((n, c) => n + c.heard.split(/\s+/).length, 0);
  const usd = results.reduce((n, r) => n + r.usd, 0);
  const times = results.filter((r) => r.case !== VERY_LONG).map((r) => r.ms).sort((a, b) => a - b);
  // Every message is listed, with what was changed: whether that is what was meant is for a reader.
  const report = [
    `## Tidy eval: ${right} of ${spots} spots put right`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, the very long one ${results.find((r) => r.case === VERY_LONG)!.ms} ms. Cost $${usd.toFixed(3)}, about $${((usd / words) * 150).toFixed(4)} a minute of talking.`,
    '',
    '| Message | Problems | Put right | Put back |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.case.name} | ${r.problems.join(' · ') || 'ok'} | ${pairs(r.done?.fixed ?? [])} | ${pairs(r.done?.refused ?? [])} |`),
    '',
  ].join('\n');
  console.log(report);
  for (const r of results) console.log(`TEXT ${JSON.stringify({ case: r.case.name, calls: r.done?.calls, ms: r.ms, usd: r.usd, text: r.done?.text ?? null })}`);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/tidy.md', report);
  writeFileSync('evals/out/tidy.json', JSON.stringify(results.map((r) => ({ ...r, case: r.case.name })), null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(right / spots, 'spots put right').toBeGreaterThanOrEqual(PUT_RIGHT_NEEDED);
  expect(results.every((r) => r.done?.text), 'every message used').toBe(true);
  expect(results.flatMap((r) => r.problems.filter((p) => p.startsWith('lost'))), 'words lost').toEqual([]);
});

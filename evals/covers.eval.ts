// Runs the cover title eval set against the real Anthropic API and reports misses.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval covers" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { wordCount } from '../shared/src/headline';
import { createCoverer } from '../worker/src/cover/apply';
import { inventedTimeWords, parseCoverOutput } from '../worker/src/cover/output';
import { COVER_CASES, type CoverCase } from './covers';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;

interface Result {
  case: CoverCase;
  cover: string | null;
  problems: string[];
  ms: number;
}

async function run(c: CoverCase, coverer: ReturnType<typeof createCoverer>): Promise<Result> {
  const started = Date.now();
  try {
    const { output } = await coverer({ text: c.text, list: c.list, topic: c.topic ?? null }, 30_000);
    // A cover with an invented day is rejected by code (and retried); the eval lists it as a miss.
    const raw = output && typeof output === 'object' ? String((output as { title?: unknown }).title ?? '') : '';
    const invented = inventedTimeWords(raw, c.text);
    if (invented.length) return { case: c, cover: raw, problems: [`invents a time: ${invented.join(', ')}`], ms: Date.now() - started };
    const cover = parseCoverOutput(output, c.text);
    const lower = cover.toLowerCase();
    const problems: string[] = [];
    const words = wordCount(cover);
    if (words < 1 || words > 5) problems.push(`${words} words`);
    const leaked = c.mustNot.filter((piece) => lower.includes(piece));
    if (leaked.length) problems.push(`gives away: ${leaked.join(', ')}`);
    if (c.anyOf && !c.anyOf.some((piece) => lower.includes(piece))) problems.push(`expected one of ${c.anyOf.join(', ')}`);
    return { case: c, cover, problems, ms: Date.now() - started };
  } catch (err) {
    return { case: c, cover: null, problems: [`error: ${err instanceof Error ? err.message : String(err)}`], ms: Date.now() - started };
  }
}

it('cover eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const coverer = createCoverer({ ANTHROPIC_API_KEY: key } as never);

  const results: Result[] = [];
  for (let i = 0; i < COVER_CASES.length; i += PARALLEL) {
    results.push(...(await Promise.all(COVER_CASES.slice(i, i + PARALLEL).map((c) => run(c, coverer)))));
  }

  const passed = results.filter((r) => r.problems.length === 0).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  // Every cover is listed, not only the misses: whether Jesse would recognise it is a matter of taste.
  const report = [
    `## Cover eval: ${passed} of ${results.length} correct`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms.`,
    '',
    '| Kind | Note | Cover | Problems |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.case.list}${r.case.topic ? `: ${r.case.topic}` : ''} | ${r.case.text.slice(0, 60).replace(/\|/g, '/')} | ${r.cover ?? '–'} | ${r.problems.join('; ') || 'ok'} |`),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/covers.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

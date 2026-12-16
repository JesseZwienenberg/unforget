// Runs the title eval set against the real Anthropic API and reports mismatches.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval titles" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { wordCount } from '../shared/src/headline';
import { createTitler } from '../worker/src/headline/apply';
import { parseHeadlineOutput } from '../worker/src/headline/output';
import { TITLE_CASES, type TitleCase } from './titles';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;

interface Result {
  case: TitleCase;
  title: string | null;
  problems: string[];
  ms: number;
}

async function run(c: TitleCase, titler: ReturnType<typeof createTitler>): Promise<Result> {
  const started = Date.now();
  try {
    const { output } = await titler({ text: c.text, topic: c.topic, list: c.list }, 30_000);
    const title = parseHeadlineOutput(output);
    const problems: string[] = [];
    const words = wordCount(title);
    if (words < 2 || words > 6) problems.push(`${words} words`);
    if (!c.anyOf.some((piece) => title.toLowerCase().includes(piece))) problems.push(`expected one of ${c.anyOf.join(', ')}`);
    if (c.topic && title.toLowerCase() === c.topic.toLowerCase()) problems.push('only the topic');
    return { case: c, title, problems, ms: Date.now() - started };
  } catch (err) {
    return { case: c, title: null, problems: [`error: ${err instanceof Error ? err.message : String(err)}`], ms: Date.now() - started };
  }
}

it('title eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const titler = createTitler({ ANTHROPIC_API_KEY: key } as never);

  const results: Result[] = [];
  for (let i = 0; i < TITLE_CASES.length; i += PARALLEL) {
    results.push(...(await Promise.all(TITLE_CASES.slice(i, i + PARALLEL).map((c) => run(c, titler)))));
  }

  const passed = results.filter((r) => r.problems.length === 0).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  // Every title is listed, not only the misses: whether a title is good is also a matter of taste.
  const report = [
    `## Title eval: ${passed} of ${results.length} correct`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms.`,
    '',
    '| Kind | Note | Title | Problems |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.case.list ? `to-do (${r.case.list})` : `thought: ${r.case.topic ?? '–'}`} | ${r.case.text.slice(0, 60).replace(/\|/g, '/')}… | ${r.title ?? '–'} | ${r.problems.join('; ') || 'ok'} |`),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/titles.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

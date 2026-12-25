// Runs the short recordings that get their sentences (sentences.ts) against the real Anthropic API.
// Started by hand, and it costs money (well under a cent): see .github/workflows/eval.yml (the
// label "eval sentences" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { costUsd } from '../shared/src/cost';
import { spokenWords } from '../worker/src/tidy/check';
import { createTidier } from '../worker/src/tidy/apply';
import { parseTidyOutput } from '../worker/src/tidy/output';
import { tidyText } from '../worker/src/tidy/parts';
import { SENTENCES_CASES, type SentencesCase } from './sentences';

/** The model is asked everything twice: once right may be luck. */
const ROUNDS = 2;
const PARALLEL = 5;
/** Of all answers. */
const RIGHT_NEEDED = 0.85;

interface Result {
  case: SentencesCase;
  text: string;
  problems: string[];
  changed: string[];
  ms: number;
}

/** Without commas and colons: whether one stands there is a matter of taste. */
const loose = (text: string) => text.replace(/[,:;]/g, '').replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

it('sentences for short recordings, against the real model', { timeout: 600_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const tidier = createTidier({ ANTHROPIC_API_KEY: key } as never);
  let usd = 0;
  const run = async (c: SentencesCase): Promise<Result> => {
    const started = Date.now();
    try {
      const done = await tidyText(c.heard, async (input) => {
        const { output, tokens } = await tidier({ ...input, short: true }, 30_000);
        usd += costUsd(tokens);
        return parseTidyOutput(output);
      });
      const text = done.text ?? c.heard;
      const points = text.split('\n\n').filter((p) => /^\d\. /.test(p)).length;
      const sentences = text.replace(/^\d\. /gm, '').split(/[.!?…:]+["'”’)]*(?:\s|$)/).filter((s) => s.trim()).length;
      const problems = [
        done.text === null ? 'not used: strayed too far' : '',
        ...c.has.filter((part) => !loose(text).includes(loose(part))).map((part) => `not there: ${part}`),
        sentences < c.sentences ? `only ${sentences} sentences` : '',
        points !== (c.points ?? 0) ? `${points} points` : '',
        Math.abs(spokenWords(text).length - spokenWords(c.heard).length) > 1 ? 'words came or went' : '',
      ].filter(Boolean);
      return { case: c, text, problems, changed: done.fixed.map((f) => f.join(' → ')), ms: Date.now() - started };
    } catch (err) {
      return { case: c, text: c.heard, problems: [`error: ${err instanceof Error ? err.message : 'failed'}`], changed: [], ms: Date.now() - started };
    }
  };
  const all = Array.from({ length: ROUNDS }, () => SENTENCES_CASES).flat();
  const results: Result[] = [];
  for (let i = 0; i < all.length; i += PARALLEL) results.push(...(await Promise.all(all.slice(i, i + PARALLEL).map(run))));

  const right = results.filter((r) => !r.problems.length).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  // Every text is listed: whether it reads well is for a reader.
  const report = [
    `## Sentences for short recordings: ${right} of ${results.length} right`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times.at(-1)} ms. Cost $${usd.toFixed(4)}, $${(usd / results.length).toFixed(5)} each.`,
    '',
    '| Recording | Problems | Words changed | Text |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.case.name} | ${r.problems.join(' · ') || 'ok'} | ${r.changed.join('; ')} | ${r.text.replace(/\n\n/g, '<br>')} |`),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/sentences.md', report);
  writeFileSync('evals/out/sentences.json', JSON.stringify(results, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(right / results.length, 'right').toBeGreaterThanOrEqual(RIGHT_NEEDED);
});

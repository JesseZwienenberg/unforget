// Runs the "Later…" eval set against the real Anthropic API and reports misses.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval later" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/src/settings';
import { fromWallTime, localClock, localDate } from '../shared/src/time';
import { createLaterReader, parseLaterOutput } from '../worker/src/later/read';
import { LATER_CASES, type LaterCase } from './later';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;
const S = DEFAULT_SETTINGS;

/** "2026-12-18 15:10" in Amsterdam → the moment. */
function local(text: string): Date {
  const [date = '', clock = ''] = text.split(' ');
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return fromWallTime({ year, month, day, hour, minute }, S.timeZone);
}
const show = (at: Date | null) => (at ? `${localDate(at, S.timeZone)} ${localClock(at, S.timeZone)}` : null);

interface Result {
  case: LaterCase;
  got: string | null;
  ok: boolean;
  error?: string;
  ms: number;
}

async function run(c: LaterCase, reader: ReturnType<typeof createLaterReader>): Promise<Result> {
  const started = Date.now();
  const now = local(c.now);
  try {
    const { output } = await reader({ text: c.text, now, remindAt: local(c.set).toISOString(), settings: S }, 30_000);
    const got = show(parseLaterOutput(output, now, S.timeZone));
    const wanted: (string | null)[] = c.expect === null ? [null] : Array.isArray(c.expect) ? c.expect : [c.expect];
    return { case: c, got, ok: wanted.includes(got), ms: Date.now() - started };
  } catch (err) {
    return { case: c, got: null, ok: false, error: err instanceof Error ? err.message : String(err), ms: Date.now() - started };
  }
}

it('Later… eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const reader = createLaterReader({ ANTHROPIC_API_KEY: key } as never);

  const results: Result[] = [];
  for (let i = 0; i < LATER_CASES.length; i += PARALLEL) {
    results.push(...(await Promise.all(LATER_CASES.slice(i, i + PARALLEL).map((c) => run(c, reader)))));
  }

  const passed = results.filter((r) => r.ok).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const wanted = (c: LaterCase) => (c.expect === null ? 'not understood' : Array.isArray(c.expect) ? c.expect.join(' or ') : c.expect);
  const report = [
    `## Later… eval: ${passed} of ${results.length} correct`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms.`,
    '',
    '| Typed | Typed at | Expected | Got |',
    '| --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.ok ? '' : '❌ '}${r.case.text} | ${r.case.now} | ${wanted(r.case)} | ${r.error ? `error: ${r.error.slice(0, 80)}` : (r.got ?? 'not understood')} |`),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/later.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

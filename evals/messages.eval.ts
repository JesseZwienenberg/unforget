// Runs the WhatsApp message eval set against the real Anthropic API and reports misses.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval messages" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createMessenger } from '../worker/src/message/apply';
import { parseMessageOutput } from '../worker/src/message/output';
import { MESSAGE_CASES, type MessageCase } from './messages';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;

interface Result {
  case: MessageCase;
  message: string | null;
  problems: string[];
  ms: number;
}

async function run(c: MessageCase, messenger: ReturnType<typeof createMessenger>): Promise<Result> {
  const started = Date.now();
  try {
    const { output } = await messenger({ text: c.text }, 30_000);
    const message = parseMessageOutput(output, c.text);
    const problems: string[] = [];
    if (c.empty) {
      if (message !== null) problems.push('expected no message');
      return { case: c, message, problems, ms: Date.now() - started };
    }
    if (message === null) return { case: c, message, problems: ['no message'], ms: Date.now() - started };
    const lower = ` ${message.toLowerCase()} `;
    const missing = (c.all ?? []).filter((piece) => !lower.includes(piece));
    if (missing.length) problems.push(`misses: ${missing.join(', ')}`);
    if (c.anyOf && !c.anyOf.some((piece) => lower.includes(piece))) problems.push(`expected one of ${c.anyOf.join(', ')}`);
    const unwanted = (c.mustNot ?? []).filter((piece) => lower.includes(piece));
    if (unwanted.length) problems.push(`should not say: ${unwanted.join(', ').trim()}`);
    if (c.question && !message.includes('?')) problems.push('not a question');
    if (message.length > 160) problems.push(`${message.length} characters`);
    return { case: c, message, problems, ms: Date.now() - started };
  } catch (err) {
    return { case: c, message: null, problems: [`error: ${err instanceof Error ? err.message : String(err)}`], ms: Date.now() - started };
  }
}

it('message eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const messenger = createMessenger({ ANTHROPIC_API_KEY: key } as never);

  const results: Result[] = [];
  for (let i = 0; i < MESSAGE_CASES.length; i += PARALLEL) {
    results.push(...(await Promise.all(MESSAGE_CASES.slice(i, i + PARALLEL).map((c) => run(c, messenger)))));
  }

  const passed = results.filter((r) => r.problems.length === 0).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  // Every message is listed, not only the misses: whether it sounds like Jesse is a matter of taste.
  const report = [
    `## Message eval: ${passed} of ${results.length} correct`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms.`,
    '',
    '| To-do | Message | Problems |',
    '| --- | --- | --- |',
    ...results.map((r) => `| ${r.case.text.slice(0, 70).replace(/\|/g, '/')} | ${r.message ?? '(none)'} | ${r.problems.join('; ') || 'ok'} |`),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/messages.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

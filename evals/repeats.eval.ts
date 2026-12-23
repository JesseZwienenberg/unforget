// Runs the repeats set against the real Anthropic API, through the app's own code, and reports misses.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval repeats" on a pull request).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseCapture } from '../shared/src/parse';
import { DEFAULT_SETTINGS } from '../shared/src/settings';
import { toInputValue } from '../shared/src/time';
import { saidIn, settleSaid } from '../worker/src/sort/apply';
import { createSorter } from '../worker/src/sort/llm';
import { parseSortOutput } from '../worker/src/sort/output';
import { CAPTURED_AT, KNOWN_INFO_GROUPS, KNOWN_TOPICS } from './cases';
import { REPEAT_CASES, type RepeatCase } from './repeats';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;
const S = DEFAULT_SETTINGS;

async function run(c: RepeatCase, sorter: ReturnType<typeof createSorter>): Promise<{ c: RepeatCase; ok: boolean; got: string }> {
  const capturedAt = new Date(CAPTURED_AT);
  try {
    const said = saidIn(c.text, null);
    const deviceRemindAt = parseCapture(c.text, capturedAt, S.prefixes).remindAt;
    const { output } = await sorter({ text: said.text, capturedAt, settings: S, fixedList: null, deviceRemindAt, topics: KNOWN_TOPICS, infoTopics: KNOWN_INFO_GROUPS, fixes: [], spoken: Boolean(c.spoken) }, 30_000);
    const items = settleSaid(parseSortOutput(output, S, said.text), said, null, deviceRemindAt, S, { text: c.text, topics: KNOWN_TOPICS, infoTopics: KNOWN_INFO_GROUPS, capturedAt });
    const [i] = items;
    const at = i?.remindAt ? toInputValue(i.remindAt, S.timeZone).replace('T', ' ') : null;
    const titleFits = Boolean(i?.title.toLowerCase().includes(c.title)) && (!said.standIn || !i!.title.toLowerCase().includes(said.standIn));
    const ok = items.length === 1 && i!.list === c.list && titleFits && at === c.remindAt && i!.repeat === c.repeat && Boolean(i!.nag) === Boolean(c.nag);
    return { c, ok, got: items.map((x) => `${x.list} · ${x.title} · ${at} · ${x.repeat ?? 'once'}${x.nag ? ' · nag' : ''}`).join(' / ') };
  } catch (err) {
    return { c, ok: false, got: `error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

it('repeats eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const sorter = createSorter({ ANTHROPIC_API_KEY: key } as never);
  const results: Awaited<ReturnType<typeof run>>[] = [];
  for (let i = 0; i < REPEAT_CASES.length; i += PARALLEL) results.push(...(await Promise.all(REPEAT_CASES.slice(i, i + PARALLEL).map((c) => run(c, sorter)))));

  const passed = results.filter((r) => r.ok).length;
  const report = [`## Repeats eval: ${passed} of ${results.length} correct`, '', '| Typed | Got |', '| --- | --- |', ...results.map((r) => `| ${r.ok ? '' : '❌ '}${r.c.text} | ${r.got} |`), ''].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/repeats.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

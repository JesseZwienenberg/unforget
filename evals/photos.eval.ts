// Runs the "Photo to items" eval set against the real Anthropic API and reports misses.
// Started by hand, and it costs money: see .github/workflows/eval.yml (the label "eval photos" on a pull request).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/src/settings';
import { createPhotoReader, parsePhotoOutput } from '../worker/src/photo/read';
import { PHOTO_CASES, PHOTO_NOW, type PhotoCase } from './photos';

const PASS_RATE_NEEDED = 0.85;
const PARALLEL = 4;

interface Result {
  case: PhotoCase;
  notes: string[];
  ok: boolean;
  error?: string;
  ms: number;
}

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, '');

function judge(c: PhotoCase, notes: string[]): boolean {
  if (notes.length < c.entries[0] || notes.length > c.entries[1]) return false;
  const text = plain(notes.join(' '));
  return (c.has ?? []).every((w) => text.includes(plain(w))) && !(c.lacks ?? []).some((w) => text.includes(plain(w)));
}

async function run(c: PhotoCase, reader: ReturnType<typeof createPhotoReader>): Promise<Result> {
  const started = Date.now();
  try {
    const image = readFileSync(join(import.meta.dirname, 'photos', c.file)).toString('base64');
    const { output } = await reader({ image, mediaType: 'image/jpeg', caption: c.caption ?? null, now: new Date(PHOTO_NOW), settings: DEFAULT_SETTINGS }, 60_000);
    const notes = parsePhotoOutput(output);
    return { case: c, notes, ok: judge(c, notes), ms: Date.now() - started };
  } catch (err) {
    return { case: c, notes: [], ok: false, error: err instanceof Error ? err.message : String(err), ms: Date.now() - started };
  }
}

it('Photo to items eval set against the real model', { timeout: 300_000 }, async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const reader = createPhotoReader({ ANTHROPIC_API_KEY: key } as never);

  const results: Result[] = [];
  for (let i = 0; i < PHOTO_CASES.length; i += PARALLEL) {
    results.push(...(await Promise.all(PHOTO_CASES.slice(i, i + PARALLEL).map((c) => run(c, reader)))));
  }

  const passed = results.filter((r) => r.ok).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' / ');
  const got = (r: Result) => (r.error ? `error: ${r.error.slice(0, 80)}` : r.notes.length ? r.notes.map(cell).join(' ⏐ ') : '(nothing)');
  const report = [
    `## Photo to items eval: ${passed} of ${results.length} correct`,
    '',
    `Response time: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms.`,
    '',
    '| Photo | Notes | Must have | Got | Note |',
    '| --- | --- | --- | --- | --- |',
    ...results.map(
      (r) =>
        `| ${r.ok ? '' : '❌ '}${r.case.file}${r.case.caption ? ` + "${cell(r.case.caption)}"` : ''} | ${r.case.entries.join('–')} | ${cell((r.case.has ?? []).join(', '))} | ${got(r)} | ${r.case.note ?? ''} |`,
    ),
    '',
  ].join('\n');
  console.log(report);
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/photos.md', report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');

  expect(passed / results.length, 'pass rate').toBeGreaterThanOrEqual(PASS_RATE_NEEDED);
});

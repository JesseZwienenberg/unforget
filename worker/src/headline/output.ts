// Validates the title the model wrote. Anything off fails the attempt; small
// slips (quotes, a full stop, a lowercase start) are tidied instead.
import { capitalizeFirst } from '../../../shared/src/text';
import { MAX_HEADLINE_LENGTH, MAX_HEADLINE_WORDS, wordCount } from '../../../shared/src/headline';
import { InvalidOutput } from '../sort/output';

export function parseHeadlineOutput(input: unknown): string {
  const raw = input && typeof input === 'object' ? (input as { title?: unknown }).title : undefined;
  if (typeof raw !== 'string') throw new InvalidOutput('title');
  const title = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '')
    .replace(/[.。]+$/, '')
    .trim();
  if (!title || title.length > MAX_HEADLINE_LENGTH || wordCount(title) > MAX_HEADLINE_WORDS) throw new InvalidOutput(`title "${raw.slice(0, 80)}"`);
  return capitalizeFirst(title);
}

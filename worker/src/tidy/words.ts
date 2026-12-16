// What the app knows about the words Jesse uses, so a long recording comes out with his names in
// it: the topics of his thoughts, the names in what he typed himself, and the words he put right by
// hand in something he had spoken. Worked out again for each recording, so deleting an item is all
// it takes to forget what it taught.
import type { Settings } from '../../../shared/src/settings';
import { splitPrefix } from '../../../shared/src/parse';
import { splitPrivate } from '../../../shared/src/private';
import { differences, isFixed, isLittle, lettersOf, sameName, soundsLike, type Known } from './check';

const MAX_NAMES = 60;
const MAX_CORRECTED = 25;

/** Words with a capital that are no names. */
const NO_NAME = new Set(
  'ik i im ill ive ok oke monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december'.split(' '),
);

/** The names in a text: words with a capital that do not start a sentence. Links and codes never count. */
export function namesIn(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split('\n')) {
    let starts = true; // a first word has a capital anyway
    for (const token of line.split(/\s+/).filter(Boolean)) {
      const word = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/['’]s$/, '');
      const opens = starts || /^["“„(]/.test(token);
      if (!opens && /^\p{Lu}[\p{L}'’-]+$/u.test(word) && !NO_NAME.has(lettersOf(word))) names.push(word);
      starts = /[.!?:;"”)–—-]$/.test(token);
    }
  }
  return names;
}

/** What Dutch and English put behind a word to make another form of it. */
const ENDINGS = new Set(['', ...'e en n t te ten d de den s es je jes tje tjes er ers st ste ed ing ly'.split(' ')]);

/**
 * Whether a word Jesse changed by hand was misheard, and not simply another choice: the two sound
 * alike. Days, numbers and "niet" are never learned, nor one little word for another, nor another
 * form of the same word ("gaat" and "gaan" say something about that one sentence).
 */
function misheard([heard, meant]: readonly [string, string]): boolean {
  const [was, now] = [lettersOf(heard), lettersOf(meant)];
  const [from, to] = [heard.split(' '), meant.split(' ')];
  if (was === now || was.length < 3 || now.length < 3 || from.length > 3 || to.length > 3) return false;
  if ([...from, ...to].some(isFixed) || [...from, ...to].every(isLittle)) return false;
  let same = 0;
  while (same < was.length && was[same] === now[same]) same++;
  const form = same >= 3 && ENDINGS.has(was.slice(same)) && ENDINGS.has(now.slice(same));
  const name = /^\P{L}*\p{Lu}/u.test(meant);
  return (name || !form) && soundsLike(heard, meant);
}

const bare = (words: string) => words.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** The words that were put right between what the app had written and what he made of it. */
export const corrections = (before: string, after: string): [string, string][] =>
  differences(before, after)
    .filter(misheard)
    .map(([heard, meant]) => [bare(heard), bare(meant)]);

/** `captureId`: the recording this is for. Its own topic may have been made from a misheard name, so it does not count. */
export async function knownWords(db: D1Database, settings: Settings, captureId: string): Promise<Known> {
  // In one batch: a request may ask the database 50 things, and a batch counts as one (see index.ts).
  const answers = await db.batch([
    // SQLite returns the other columns of the row that holds MAX(): the latest spelling of a topic.
    db
      .prepare(
        `SELECT topic, MAX(updated_at) AS used FROM items
         WHERE list = 'thoughts' AND topic IS NOT NULL AND deleted_at IS NULL AND (capture_id IS NULL OR capture_id != ?1)
         GROUP BY lower(topic) ORDER BY used DESC LIMIT 30`,
      )
      .bind(captureId),
    // What he typed is spelled right. Not Info: its codes never leave the server. Latest first by
    // `rev`, which has an index: by time, every recording would read the whole table.
    db.prepare(
      `SELECT c.text FROM captures AS c
       WHERE c.source = 'typed' AND c.spoken = 0 AND c.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM items AS i WHERE i.capture_id = c.id AND i.list = 'info')
       ORDER BY c.rev DESC LIMIT 300`,
    ),
    // "Learn from my fixes" in Settings: off means nothing is learned from what he changes.
    ...(settings.llm.learnFromFixes
      ? [
          db.prepare(
            `SELECT i.edited_from AS before, i.title AS after FROM items AS i JOIN captures AS c ON c.id = i.capture_id
             WHERE i.edited_from IS NOT NULL AND i.deleted_at IS NULL AND i.list != 'info' AND c.spoken = 1
             ORDER BY i.updated_at DESC LIMIT 50`,
          ),
        ]
      : []),
  ]);
  const [topics, typed, edits = []] = answers.map((a) => a.results) as unknown as [{ topic: string }[], { text: string }[], { before: string; after: string }[]?];

  const corrected = new Map<string, [string, string]>();
  for (const { before, after } of edits) {
    for (const pair of corrections(before, after)) {
      const key = lettersOf(pair[0]);
      if (!corrected.has(key)) corrected.set(key, pair); // the newest wins
    }
  }
  const pairs = [...corrected.values()].slice(0, MAX_CORRECTED);

  const counts = new Map<string, number>();
  for (const { text } of typed) {
    const { prefixes, privatePrefix } = settings;
    for (const name of namesIn(splitPrefix(splitPrivate(text, privatePrefix, prefixes).text, prefixes).rest)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names: string[] = [];
  const add = (name: string) => {
    // One spelling per name: the first one wins, and what he chose himself comes first.
    if (names.length < MAX_NAMES && !names.some((n) => sameName(n, name))) names.push(name);
  };
  pairs.map(([, meant]) => meant).filter((m) => /^\p{Lu}/u.test(m)).forEach(add);
  topics.forEach((t) => add(t.topic));
  [...counts].sort((a, b) => b[1] - a[1]).forEach(([name]) => add(name));
  return { names, corrected: pairs };
}

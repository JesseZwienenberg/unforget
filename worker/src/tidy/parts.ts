// Tidies a whole message. Most fit in one call. A very long one goes in parts, one after the
// other: without full stops in what was heard nobody knows where a sentence ends, so a part is
// cut anywhere, its last sentence is thrown away, and the next part starts with that sentence.
import { InvalidOutput } from '../sort/output';
import { checked, NOTHING_KNOWN, spokenWords, type Checked, type Known } from './check';
import type { TidyInput } from './prompt';

/** A message of at most this many words (about 5 minutes of talking) goes in one call. */
export const ONE_CALL_WORDS = 750;
/** A longer one goes in parts of this many words. */
const PART_WORDS = 600;
/** How much of the part before goes along, so the model can follow the story. */
const BEFORE_CHARS = 400;

export interface Tidied {
  /** The whole message, or null when the model's version could not be used anywhere. */
  text: string | null;
  fixed: Checked['fixed'];
  refused: Checked['refused'];
  calls: number;
  /** Parts that stay as they were heard, because the model's version strayed too far. */
  asHeard: number;
}

/** How many calls a message takes, about. */
export const partsOf = (text: string): number => {
  const n = spokenWords(text).length;
  return n <= ONE_CALL_WORDS ? 1 : Math.ceil(n / PART_WORDS);
};

/**
 * `ask` sends one part to the model and returns its paragraphs. An answer it can't read
 * (InvalidOutput) or one that strays too far gets one more try; any other error ends it all.
 */
export async function tidyText(heard: string, ask: (input: TidyInput) => Promise<string[]>, known: Known = NOTHING_KNOWN): Promise<Tidied> {
  const all = spokenWords(heard);
  const done: Tidied = { text: null, fixed: [], refused: [], calls: 0, asHeard: 0 };
  let text = '';
  let glue = '';
  let used = 0;
  for (let from = 0; from < all.length; ) {
    const more = all.length - from > ONE_CALL_WORDS;
    const to = more ? from + PART_WORDS : all.length;
    const part = all.slice(from, to).join(' ');
    const input: TidyInput = { ...known, text: part, ...(text ? { before: text.slice(-BEFORE_CHARS).replace(/^\S*\s/, '') } : {}), ...(more ? { more } : {}) };
    let result: Checked | null = null;
    for (let attempt = 0; attempt < 2 && !result?.text; attempt++) {
      done.calls++;
      try {
        result = checked(part, await ask(input), known);
      } catch (err) {
        if (!(err instanceof InvalidOutput)) throw err;
      }
    }
    done.refused.push(...(result?.refused ?? []));
    if (!result?.text) {
      done.asHeard++;
      text += glue + part;
      glue = ' ';
      from = to;
      continue;
    }
    used++;
    done.fixed.push(...result.fixed);
    // The last sentence may have been cut off: it goes along with the next part. Not when it is
    // most of this part, or it would take forever.
    const last = result.starts[result.starts.length - 1]!;
    const cut = more && last.word > PART_WORDS / 2;
    text += glue + (cut ? result.text.slice(0, last.at).trimEnd() : result.text);
    glue = cut && last.paragraph ? '\n\n' : ' ';
    from = cut ? from + last.word : to;
  }
  return { ...done, text: used ? text : null };
}

// Reads the model's answer: the paragraphs of the message, written out. Whether they still say
// what Jesse said is for check.ts; this only makes sure there is a text.
import { InvalidOutput } from '../sort/output';

export function parseTidyOutput(input: unknown): string[] {
  const raw = input && typeof input === 'object' ? (input as { paragraphs?: unknown }).paragraphs : undefined;
  const list = typeof raw === 'string' ? [raw] : raw;
  if (!Array.isArray(list) || !list.every((p): p is string => typeof p === 'string')) throw new InvalidOutput('paragraphs');
  const paragraphs = list
    .flatMap((p) => p.split(/\n\s*\n/))
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!paragraphs.length) throw new InvalidOutput('no text');
  return paragraphs;
}

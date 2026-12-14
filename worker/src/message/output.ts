// Validates the WhatsApp message the model wrote. Small slips (quotes around it, extra
// spaces) are tidied; anything else fails the attempt. An empty message is a valid answer:
// the to-do does not say what to write.
import { MAX_MESSAGE_LENGTH } from '../../../shared/src/message';
import { inventedTimeWords } from '../cover/output';
import { InvalidOutput } from '../sort/output';

/** The message, or null when the model (rightly) wrote none. Throws InvalidOutput on a bad answer. */
export function parseMessageOutput(input: unknown, todo: string): string | null {
  const raw = input && typeof input === 'object' ? (input as { message?: unknown }).message : undefined;
  if (typeof raw !== 'string') throw new InvalidOutput('message is not text');
  const message = raw
    .trim()
    .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  if (!message) return null;
  if (message.length > MAX_MESSAGE_LENGTH || message.split('\n').length > 3) throw new InvalidOutput(`message too long: "${message.slice(0, 80)}"`);
  // A made-up day or time in a message is worse than no message: Jesse might send it.
  const invented = inventedTimeWords(message, todo);
  if (invented.length) throw new InvalidOutput(`message adds a time that is not in the to-do: "${message.slice(0, 80)}"`);
  return message;
}

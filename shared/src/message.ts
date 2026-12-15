// A to-do that says to send someone a WhatsApp message ("Sanne appen of ze mee wil rijden").
// With the words in quotation marks they are the message; without, the server writes a short
// message from what the to-do asks, and the app's WhatsApp button uses that.
import { isLong } from './long';
import { quotedPassages } from './text';
import type { Item } from './types';

/** "appen", "app", "appje", "whatsapp(en)" as a whole word. */
export const APP_VERB = /(?<![\p{L}\p{N}])(app|appen|appje|whatsapp|whatsappen)(?![\p{L}\p{N}])/iu;

/** Longest message the model may write: it is one or two short sentences. */
export const MAX_MESSAGE_LENGTH = 280;

/**
 * Whether the server should write a message for this item: an open, non-private Personal or
 * Work to-do that says "appen" and has no message in quotation marks of its own. A long
 * message only mentions the word somewhere.
 */
export function wantsMessage(item: Pick<Item, 'list' | 'title' | 'private'>): boolean {
  if (item.private || (item.list !== 'personal' && item.list !== 'work') || isLong(item.title)) return false;
  return APP_VERB.test(item.title) && quotedPassages(item.title).length === 0;
}

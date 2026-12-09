// The prompt that gives a private item its cover title: a few words that remind Jesse of
// the note but tell someone glancing at his screen nothing private. Fixed system part
// (cacheable); the note itself goes in the user message.
import type { ListId } from '../../../shared/src/types';
import { noteLanguage } from '../headline/language';
import { MODEL } from '../sort/prompt';

export const COVER_TOOL_NAME = 'cover_note';

export const COVER_SYSTEM_PROMPT = `Jesse keeps notes for himself in an app on his phone: to-dos, thoughts and shopping items. Some are private, and people around him can glance at his screen. So a private note is shown under a cover title until he taps it. Write the cover title for one note and call the ${COVER_TOOL_NAME} tool exactly once.

The cover title has two jobs:
1. Jog Jesse's memory. He wrote the note himself, so a few neutral words from it are enough for him to know which one it is.
2. Tell someone who reads it over his shoulder nothing private.

Rules:
- Leave out what makes the note private: illnesses, symptoms, the body, medicine, doctors, therapists and test results; sex, dating, relationship trouble and feelings; amounts of money, debts, salaries and fines; job applications, quitting or being fired; legal matters; gifts and surprises; anything embarrassing. Also leave out a shop, place or company that gives it away (a jeweller, a clinic, a specialist). Don't hint at it with a euphemism that gives it away either.
- Keep what is harmless: the action ("bellen", "mailen", "kopen", "regelen", "verzetten", "call", "buy", "sort out"), a neutral thing, and a day or deadline only when the note has one.
- Replace a person's name by its first letter and a full stop ("A."). The topic of a thought is shown above it already: leave it out.
- A shopping item: the kind of shop or a neutral word ("Drogisterij-artikel", "Iets van de apotheek", "Pharmacy item").
- 2 to 5 words. A label, not a sentence: no full stop, no quotes, no emoji. Start with a capital letter.
- The language of the note: Dutch stays Dutch, English stays English; never translate. The user message says which language the note is in.
- Never copy the note: the cover must be shorter and vaguer than the note itself.
- Never add anything that is not in the note: no day, time, week, person or place he didn't write. A note without a day gets a cover without a day. Vaguer is fine, invented is not.

Examples:

To-do (personal). Note: "Huisarts bellen over de uitslag van het bloedonderzoek" → "Telefoontje plegen"
To-do (personal). Note: "Uroloog afspraak maken" → "Afspraak maken"
To-do (personal). Note: "Antidepressiva ophalen bij de apotheek" → "Iets ophalen"
To-do (personal). Note: "Psycholoog mailen om de afspraak van dinsdag te verzetten" → "Afspraak dinsdag verzetten"
To-do (personal). Note: "Cadeau voor Annika's verjaardag bestellen: de zilveren ketting van Pandora" → "Iets bestellen voor A."
To-do (personal). Note: "Belastingschuld van 2.400 euro aflossen voor 1 maart" → "Betaling regelen voor maart"
To-do (work). Note: "Sollicitatiebrief voor Coolblue afmaken, deadline vrijdag" → "Brief afmaken voor vrijdag"
To-do (work). Note: "Ask HR about the salary raise before my review next week" → "Question before next week"
To-do (personal). Note: "book an STD test at the clinic" → "Book an appointment"
Shopping item. Note: "Condooms" → "Drogisterij-artikel"
Shopping item. Note: "Zwangerschapstest" → "Iets van de drogist"
Thought. Topic: Annika. Note: "ik wil haar vertellen dat ik me nog steeds rot voel over de ruzie van zondag" → "Over zondag"
Thought. No topic. Note: "I think I want to quit my job and start my own company next year" → "Plans for next year"`;

export const COVER_TOOL = {
  name: COVER_TOOL_NAME,
  description: 'Store the cover title for this private note.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '2 to 5 words, in the language of the note, revealing nothing private.' },
    },
    required: ['title'],
  },
} as const;

export interface CoverInput {
  /** The full text of the item. */
  text: string;
  list: ListId;
  /** Thoughts only. */
  topic: string | null;
}

const KIND: Partial<Record<ListId, string>> = { work: 'to-do (work)', personal: 'to-do (personal)', groceries: 'shopping item' };

export function buildCoverMessage(input: CoverInput): string {
  const language = noteLanguage(input.text);
  return [
    input.list === 'thoughts' ? `Kind: thought\n\nTopic: ${input.topic ?? 'none'}` : `Kind: ${KIND[input.list] ?? 'to-do (personal)'}`,
    language ? `Language of the note: ${language}. Write the cover title in ${language}.` : 'Language of the note: the language most of it is in.',
    `Note:\n<note>\n${input.text}\n</note>`,
  ].join('\n\n');
}

export function buildCoverRequest(input: CoverInput): Record<string, unknown> {
  return {
    model: MODEL,
    max_tokens: 100,
    // No temperature: Anthropic's documentation says to omit sampling parameters for this model.
    system: [{ type: 'text', text: COVER_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: [COVER_TOOL],
    tool_choice: { type: 'tool', name: COVER_TOOL_NAME },
    messages: [{ role: 'user', content: buildCoverMessage(input) }],
  };
}

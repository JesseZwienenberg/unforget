// The prompt that gives a long thought or a long to-do a short title. Fixed system part
// (cacheable); the text itself goes in the user message.
import type { ListId } from '../../../shared/src/types';
import { MODEL } from '../sort/prompt';
import { noteLanguage } from './language';

export const HEADLINE_TOOL_NAME = 'title_note';

export const HEADLINE_SYSTEM_PROMPT = `Jesse keeps notes for himself: thoughts he wants to bring up with someone or keep in mind for a while, and to-dos. Some are long. Give one note a short title so he recognises it in a list, and call the ${HEADLINE_TOOL_NAME} tool exactly once.

Rules:
- 2 to 6 words. A label, not a sentence: no full stop, no quotes, no emoji.
- The language of the note: Dutch stays Dutch, English stays English; never translate. The user message says which language the note is in; write the title in exactly that language, even though most of the examples are Dutch.
- Say what the note is about, specific enough to tell it apart from other notes about the same person or subject: "Presentatie bij de klant", not "Vraag aan Annika".
- A thought: the topic (the person or subject) is already shown next to the title, so leave it out unless the title makes no sense without it.
- A to-do: say what to do, starting with the action, and keep the person or thing it is for ("Message Annika about the weekend", "Excel-export Jansen uitzoeken"). A message he wants to send is summarised by what it is about, never quoted.
- Use his own words where you can. Never add facts that are not in the note.
- Start with a capital letter.

Examples:

Thought. Topic: Annika. Note: "vragen hoe de presentatie bij de klant is gegaan, ze was er vorige week heel zenuwachtig voor" → "Presentatie bij de klant"
Thought. Topic: Padel. Note: "bij de bandeja de bal meer zijwaarts raken en niet zo hard, dan heb ik meer controle zei Mark" → "Bandeja zijwaarts raken"
Thought. Topic: Annika. Note: "tell her about the idea to go to Lisbon in spring, maybe for her birthday weekend if she can get time off" → "Lisbon in spring"
Thought. No topic. Note: "idee voor een app die bijhoudt hoeveel water de planten krijgen en een melding geeft als het te droog wordt" → "App voor planten water geven"
Thought. No topic. Note: "should look into getting a standing desk, my back really hurts after the long days at the office" → "Getting a standing desk"
To-do. Note: "Annika appen: “Hoi! Zin om zaterdag samen te koken? Ik neem de wijn mee, jij het toetje?”" → "Annika appen over zaterdag koken"
To-do. Note: "uitzoeken waarom de export naar Excel bij klant Jansen steeds vastloopt bij meer dan 10.000 regels" → "Excel-export Jansen uitzoeken"
To-do. Note: "email Sarah: “Could you send me the signed contract before Friday? Legal needs it for the audit next week.”" → "Email Sarah about the contract"`;

export const HEADLINE_TOOL = {
  name: HEADLINE_TOOL_NAME,
  description: 'Store the short title for this note.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '2 to 6 words, in the language of the note.' },
    },
    required: ['title'],
  },
} as const;

export interface HeadlineInput {
  /** The full text of the item. */
  text: string;
  /** Thoughts only. */
  topic: string | null;
  /** Thoughts when left out. */
  list?: ListId;
}

export function buildHeadlineMessage(input: HeadlineInput): string {
  const language = noteLanguage(input.text);
  const todo = input.list !== undefined && input.list !== 'thoughts';
  return [
    todo ? `Kind: to-do (${input.list === 'work' ? 'work' : 'personal'})` : `Kind: thought\n\nTopic: ${input.topic ?? 'none'}`,
    language ? `Language of the note: ${language}. Write the title in ${language}.` : 'Language of the note: the language most of it is in.',
    `Note:\n<note>\n${input.text}\n</note>`,
  ].join('\n\n');
}

export function buildHeadlineRequest(input: HeadlineInput): Record<string, unknown> {
  return {
    model: MODEL,
    max_tokens: 100,
    // No temperature: Anthropic's documentation says to omit sampling parameters for this model.
    system: [{ type: 'text', text: HEADLINE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: [HEADLINE_TOOL],
    tool_choice: { type: 'tool', name: HEADLINE_TOOL_NAME },
    messages: [{ role: 'user', content: buildHeadlineMessage(input) }],
  };
}

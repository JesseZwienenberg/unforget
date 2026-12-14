// The prompt that turns a to-do like "Sanne appen of ze samen naar Hyrox wil rijden" into the
// WhatsApp message itself ("Wil je samen naar Hyrox rijden?"). Fixed system part (cacheable);
// the to-do goes in the user message.
import { noteLanguage } from '../headline/language';
import { MODEL } from '../sort/prompt';

export const MESSAGE_TOOL_NAME = 'write_message';

export const MESSAGE_SYSTEM_PROMPT = `Jesse keeps to-dos for himself in an app on his phone. Some say that he wants to send someone a WhatsApp message, and what about. Write that message for one to-do, so he only has to pick the chat and press send. Call the ${MESSAGE_TOOL_NAME} tool exactly once.

Rules:
- Write what Jesse would type to that person: speak to them directly ("je", "jij", "you"), never about them. "Sanne appen of ze mee wil" becomes "Wil je mee?".
- Informal and short, the way friends text: one sentence, two at most. No greeting, no name at the start, no sign-off, no emoji.
- Only what the to-do says. Never add a time, day, place, reason or detail he did not write. Keep names of things and places as he wrote them (capitalise a proper name).
- A question in the to-do ("vragen of", "of ze", "hoe het gaat met", "ask if") becomes a question. Something to tell ("zeggen dat", "laten weten dat", "tell her that") becomes a statement from Jesse ("ik").
- The language of the to-do: Dutch stays Dutch, English stays English; never translate. The user message says which language it is in.
- A message to a group ("groepsapp", "de groep") speaks to everyone ("jullie", "wie").
- When the to-do does not say what the message is about ("Sanne appen", "Tom terugappen"), there is nothing to write: give an empty message.
- When the to-do is not about sending someone a message at all ("nieuwe app installeren", "de app van de bank updaten"), give an empty message too.

Examples:

"Sanne appen of ze samen naar Hyrox wil rijden" → "Wil je samen naar Hyrox rijden?"
"Mark appen dat ik 10 minuten later ben" → "Ik ben 10 minuten later!"
"Pa appen hoe het met zijn knie gaat" → "Hoe gaat het met je knie?"
"Lisa een appje sturen om te bedanken voor het etentje" → "Dankjewel voor het etentje!"
"Tom appen of hij zaterdag de boormachine mee kan nemen" → "Kun je zaterdag de boormachine meenemen?"
"In de groepsapp vragen wie er zaterdag kan helpen verhuizen" → "Wie kan er zaterdag helpen verhuizen?"
"De buurvrouw appen dat haar pakketje bij ons ligt" → "Je pakketje ligt bij ons!"
"Whatsapp Tom to ask if he can bring the drill on Saturday" → "Can you bring the drill on Saturday?"
"App Lisa that dinner is at our place" → "Dinner is at our place!"
"Sanne appen" → ""
"Mark terugappen" → ""
"Nieuwe app installeren op de laptop" → ""`;

export const MESSAGE_TOOL = {
  name: MESSAGE_TOOL_NAME,
  description: 'Store the WhatsApp message for this to-do.',
  input_schema: {
    type: 'object',
    properties: {
      message: { type: 'string', description: 'The message Jesse would send, in the language of the to-do. Empty when the to-do does not say what it is about.' },
    },
    required: ['message'],
  },
} as const;

export interface MessageInput {
  /** The full text of the to-do. */
  text: string;
}

export function buildMessageMessage(input: MessageInput): string {
  const language = noteLanguage(input.text);
  return [
    language ? `Language of the to-do: ${language}. Write the message in ${language}.` : 'Language of the to-do: the language most of it is in.',
    `To-do:\n<todo>\n${input.text}\n</todo>`,
  ].join('\n\n');
}

export function buildMessageRequest(input: MessageInput): Record<string, unknown> {
  return {
    model: MODEL,
    max_tokens: 200,
    // No temperature: Anthropic's documentation says to omit sampling parameters for this model.
    system: [{ type: 'text', text: MESSAGE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: [MESSAGE_TOOL],
    tool_choice: { type: 'tool', name: MESSAGE_TOOL_NAME },
    messages: [{ role: 'user', content: buildMessageMessage(input) }],
  };
}

// EXPERIMENT (not to be merged): what does a long recording need to be split when it is a list?
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { isLong } from '../shared/src/long';
import { DEFAULT_SETTINGS } from '../shared/src/settings';
import { costUsd } from '../shared/src/cost';
import { callModel } from '../worker/src/sort/llm';
import { asMeant, createListener } from '../worker/src/sort/misheard';
import { buildRequest, TOOL_NAME } from '../worker/src/sort/prompt';
import { CAPTURED_AT, CASES, KNOWN_INFO_GROUPS, KNOWN_TOPICS } from './cases';
import { HEARD_KNOWN } from './heard';
import { MISHEARD_FIELD, SPOKEN_NOTE } from './old-misheard';

type Request = { messages: { content: string }[]; tools: { input_schema: { properties: object; required: string[] } }[] };
const typed = (text: string) => buildRequest({ text, capturedAt: new Date(CAPTURED_AT), settings: DEFAULT_SETTINGS, fixedList: null, deviceRemindAt: null, topics: KNOWN_TOPICS, infoTopics: KNOWN_INFO_GROUPS, fixes: [] }) as unknown as Request;
const withNote = (text: string, note: string) => {
  const r = JSON.parse(JSON.stringify(typed(text))) as Request;
  r.messages[0]!.content = r.messages[0]!.content.replace('Device reminder:', () => `${note}\n\nDevice reminder:`);
  return r;
};
const old = (text: string) => {
  const r = withNote(text, SPOKEN_NOTE);
  const schema = r.tools[0]!.input_schema;
  schema.properties = { misheard: MISHEARD_FIELD, ...schema.properties };
  schema.required = ['misheard', ...schema.required];
  return r;
};
const SHORT_NOTE = 'Spoken: Jesse said this capture out loud, and speech recognition wrote it down without full stops or commas. Work out yourself where one sentence or task ends and the next begins.';
const VARIANTS: [string, (text: string) => Request][] = [
  ['typed', typed],
  ['short note', (text) => withNote(text, SHORT_NOTE)],
  ['as it was', old],
];

it('tries', { timeout: 600_000 }, async () => {
  const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } as never;
  let usd = 0;
  const long = CASES.filter((c) => c.spoken && !isLong(c.text) && (c.expect.length > 1 || c.text.startsWith('de schuur opruimen')) && !c.text.startsWith('oké'));
  const short: typeof CASES = [];
  const jobs: (() => Promise<void>)[] = [];
  for (let run = 0; run < 6; run++) {
    for (const [name, request] of VARIANTS) {
      for (const c of long) {
        jobs.push(async () => {
          const { output, tokens } = await callModel(env, request(c.text) as never, TOOL_NAME, 40_000);
          usd += costUsd(tokens);
          console.log(`TRY ${JSON.stringify({ kind: 'long', v: name, run, text: c.text.slice(0, 40), want: c.expect.length, list: c.expect[0]!.list, remindAt: c.expect[0]!.remindAt ?? null, items: (output as { items: unknown[] }).items })}`);
        });
      }
    }
    for (const c of short) {
      jobs.push(async () => {
        const text = await asMeant(c.text, async (input) => { const a = await createListener(env)(input, 40_000); usd += costUsd(a.tokens); return a.output; }, HEARD_KNOWN);
        console.log(`TRY ${JSON.stringify({ kind: 'short', run, text: c.text, said: text })}`);
      });
    }
  }
  for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map((job) => job().catch((err) => console.log(`TRYFAILED ${String(err).slice(0, 200)}`))));
  mkdirSync('evals/out', { recursive: true });
  writeFileSync('evals/out/report.md', `Experiment: $${usd.toFixed(3)}`);
});

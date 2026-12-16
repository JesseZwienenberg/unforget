// The lock on tests with the real AI (evals/budget.ts): nothing is asked once the limit would be passed.
import { describe, expect, it } from 'vitest';
import { limitCents, metered, type Spent } from '../../evals/budget';
import { createSorter } from '../src/sort/llm';
import { MODEL } from '../src/sort/prompt';
import { TIDY_MODEL } from '../src/tidy/prompt';
import { DEFAULT_SETTINGS } from '../../shared/src/settings';

const ledger = (): Spent & { all: number[] } => {
  const all: number[] = [];
  return { all, usd: () => all.reduce((a, b) => a + b, 0), add: (usd) => void all.push(usd) };
};
const ask = (model: string, text = 'melk', system = '') => ({ method: 'POST', body: JSON.stringify({ model, system, messages: [{ role: 'user', content: text }] }) });
/** An API that answers with these token counts, and counts how often it is asked. */
function api(usage: object | null, status = 200) {
  const state = { asked: 0, send: (async () => { state.asked++; return new Response(JSON.stringify(usage ? { usage } : { error: 'overloaded' }), { status }); }) as unknown as typeof fetch };
  return state;
}

describe('the lock on tests with the real AI', () => {
  it('counts what each answer cost, at the price of its model', async () => {
    const spent = ledger();
    const { send } = api({ input_tokens: 10_000, output_tokens: 1000, cache_read_input_tokens: 0 });
    const guarded = metered(send, 1, spent);
    await guarded('u', ask(MODEL));
    await guarded('u', ask(TIDY_MODEL));
    expect(spent.all[0]).toBeCloseTo(0.0015);
    expect(spent.all[1]).toBeCloseTo(0.03);
  });

  it('asks nothing more once the limit would be passed', async () => {
    const spent = ledger();
    const real = api({ input_tokens: 3000, output_tokens: 600 }); // $0.012 each
    const guarded = metered(real.send, 0.05, spent);
    let refused = 0;
    for (let i = 0; i < 50; i++) await guarded('u', ask(TIDY_MODEL)).catch((err: Error) => (refused++, expect(err.message).toMatch(/at most 5 cents/)));
    expect(spent.usd()).toBeLessThanOrEqual(0.05);
    expect(real.asked).toBe(4);
    expect(refused).toBe(46);
  });

  it('counts the ones underway too: many at once do not slip past it', async () => {
    const spent = ledger();
    const real = api({ input_tokens: 2000, output_tokens: 500 }); // as for a long recording of 150 words
    const guarded = metered(real.send, 0.05, spent);
    await Promise.allSettled(Array.from({ length: 50 }, () => guarded('u', ask(TIDY_MODEL, 'woord '.repeat(150), 'x'.repeat(8000)))));
    expect(spent.usd()).toBeLessThanOrEqual(0.05);
    expect(real.asked).toBeGreaterThan(2);
  });

  it('learns when answers cost more than expected', async () => {
    const spent = ledger();
    const real = api({ input_tokens: 2000, output_tokens: 4000 }); // $0.044: it thought for long
    const guarded = metered(real.send, 0.2, spent);
    for (let i = 0; i < 40; i += 4) await Promise.allSettled(Array.from({ length: 4 }, () => guarded('u', ask(TIDY_MODEL, 'woord '.repeat(150), 'x'.repeat(8000)))));
    expect(real.asked).toBe(4); // the first four at once, and then it knows better
    expect(spent.usd()).toBeLessThanOrEqual(0.2);
  });

  it('counts a request without an answer as if it cost something, and a refused one as nothing', async () => {
    const spent = ledger();
    await expect(metered((async () => Promise.reject(new Error('timeout'))) as typeof fetch, 1, spent)('u', ask(MODEL))).rejects.toThrow('timeout');
    expect(spent.all[0]).toBeGreaterThan(0);
    const response = await metered(api(null, 529).send, 1, spent)('u', ask(MODEL));
    expect(response.status).toBe(529);
    expect(spent.all[1]).toBe(0);
  });

  it('refuses a model it has no price for', async () => {
    const real = api({ input_tokens: 1, output_tokens: 1 });
    await expect(metered(real.send, 1, ledger())('u', ask('claude-opus-5-5'))).rejects.toThrow(/no price known/);
    expect(real.asked).toBe(0);
  });

  it('leaves the answer readable for the sorter', async () => {
    const answer = { content: [{ type: 'tool_use', name: 'file_items', input: { items: [] } }], usage: { input_tokens: 5, output_tokens: 5 } };
    const sorter = createSorter({ ANTHROPIC_API_KEY: 'x' } as never, metered((async () => new Response(JSON.stringify(answer))) as unknown as typeof fetch, 1, ledger()));
    expect((await sorter({ text: 'melk', capturedAt: new Date(), settings: DEFAULT_SETTINGS, fixedList: null, deviceRemindAt: null }, 1000)).output).toEqual({ items: [] });
  });

  it('is 5 cents unless the workflow says otherwise', () => {
    expect(limitCents()).toBe(5);
  });
});

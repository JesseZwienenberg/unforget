// What a run with the real AI may cost. Every request of an eval goes through `metered`, also of a
// quick experiment in this folder (setup.ts puts it there): it adds up what the answers cost and
// sends nothing more once the limit would be passed. Jesse, 16 Dec: tests may not cost more than a
// few cents.
import { costUsd, PRICES_USD_PER_MTOK, SONNET_USD_PER_MTOK } from '../shared/src/cost';

/** A model that is not in here is not asked: nobody would know what it costs. */
const PRICES: Record<string, Record<keyof typeof PRICES_USD_PER_MTOK, number> | undefined> = {
  'claude-haiku-5-5': PRICES_USD_PER_MTOK,
  'claude-sonnet-5-5': SONNET_USD_PER_MTOK,
};

/** What this run may cost, in dollar cents. Set by the workflow (scripts/eval-limit.mjs). */
export const limitCents = (): number => Number(process.env.EVAL_LIMIT_CENTS ?? 5);

/** What was spent so far in this run, in dollars. */
export interface Spent {
  usd: () => number;
  add: (usd: number) => void;
}

interface Body {
  model: string;
  messages: { content: string }[];
}

/** Rather too much than too little: about 4 characters a token in, and room for an answer as long as the text, with some thinking. */
function expected(body: string, price: Record<keyof typeof PRICES_USD_PER_MTOK, number>): number {
  const message = (JSON.parse(body) as Body).messages.map((m) => String(m.content)).join('');
  return costUsd({ inputTokens: body.length / 4, outputTokens: 300 + message.length / 3, cacheWriteTokens: 0, cacheReadTokens: 0 }, price);
}

/** `send`, but it refuses a request that could take the run over `limitUsd`. */
export function metered(send: typeof fetch, limitUsd: number, spent: Spent): typeof fetch {
  let underway = 0;
  let dearer = 1; // how much more than expected an answer has cost so far, at worst
  return async (url, init) => {
    const body = String(init?.body);
    const { model } = JSON.parse(body) as Body;
    const price = PRICES[model];
    if (!price) throw new Error(`no price known for ${model}: add it to evals/budget.ts`);
    const about = expected(body, price) * dearer;
    if (spent.usd() + underway + about > limitUsd) throw new Error(`not asked: this run may cost at most ${+(limitUsd * 100).toFixed(2)} cents`);
    underway += about;
    let cost = about; // an answer that never came may still have cost something
    try {
      const response = await send(url, init);
      const usage = ((await response.clone().json().catch(() => null)) as { usage?: Record<string, number> } | null)?.usage;
      cost = usage
        ? costUsd({ inputTokens: usage.input_tokens ?? 0, outputTokens: usage.output_tokens ?? 0, cacheWriteTokens: usage.cache_creation_input_tokens ?? 0, cacheReadTokens: usage.cache_read_input_tokens ?? 0 }, price)
        : 0;
      if (cost > about) dearer *= cost / about;
      return response;
    } finally {
      underway -= about;
      spent.add(cost);
    }
  };
}

import { addUsage, costUsd, NO_USAGE, SONNET_USD_PER_MTOK, type TokenUsage, type UsagePeriod, type UsageReport } from '../../shared/src/cost';
import type { Settings } from '../../shared/src/settings';
import { localDate } from '../../shared/src/time';
import { worksAgain } from './sort/down';

interface Row {
  day: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  tidy_usd: number;
}

/**
 * Adds the tokens of one model call to today's row (the call itself was counted when it was
 * reserved). Tokens mean the model answered, so a warning that sorting is down ends here too.
 */
export async function recordTokens(db: D1Database, settings: Settings, now: Date, used: Omit<TokenUsage, 'calls'>): Promise<void> {
  const add = db
    .prepare(
      `UPDATE llm_usage SET input_tokens = input_tokens + ?2, output_tokens = output_tokens + ?3,
         cache_write_tokens = cache_write_tokens + ?4, cache_read_tokens = cache_read_tokens + ?5
       WHERE day = ?1`,
    )
    .bind(localDate(now, settings.timeZone), used.inputTokens, used.outputTokens, used.cacheWriteTokens, used.cacheReadTokens);
  await db.batch(used.inputTokens > 0 ? [add, ...worksAgain(db)] : [add]);
}

/**
 * At most this many calls a day go to the bigger model that tidies up long recordings: over
 * three hours of talking. Each costs up to three dollar cents, so a leaked token can't run up a bill.
 */
export const TIDY_DAILY_CALLS = 40;

/** Counts one call to that model against today's caps (its own, and the one for all calls). False when one is reached. */
export async function reserveTidyCall(db: D1Database, settings: Settings, now: Date): Promise<boolean> {
  const cap = settings.llm.dailyCap;
  if (cap <= 0) return false;
  const row = await db
    .prepare(
      `INSERT INTO llm_usage (day, calls, tidy_calls) VALUES (?1, 1, 1)
       ON CONFLICT (day) DO UPDATE SET calls = calls + 1, tidy_calls = tidy_calls + 1 WHERE calls < ?2 AND tidy_calls < ?3
       RETURNING calls`,
    )
    .bind(localDate(now, settings.timeZone), cap, TIDY_DAILY_CALLS)
    .first();
  return row !== null;
}

/** Adds what one call to that model cost to today's row. */
export async function recordTidyCost(db: D1Database, settings: Settings, now: Date, used: Omit<TokenUsage, 'calls'>): Promise<void> {
  await db
    .prepare('UPDATE llm_usage SET tidy_usd = tidy_usd + ?2 WHERE day = ?1')
    .bind(localDate(now, settings.timeZone), costUsd(used, SONNET_USD_PER_MTOK))
    .run();
}

const fromRow = (r: Row): TokenUsage => ({
  calls: r.calls,
  inputTokens: r.input_tokens,
  outputTokens: r.output_tokens,
  cacheWriteTokens: r.cache_write_tokens,
  cacheReadTokens: r.cache_read_tokens,
});
const period = (rows: Row[]): UsagePeriod => {
  const used = rows.map(fromRow).reduce(addUsage, NO_USAGE);
  return { ...used, costUsd: costUsd(used) + rows.reduce((sum, r) => sum + r.tidy_usd, 0) };
};

export async function usageReport(db: D1Database, settings: Settings, now: Date): Promise<UsageReport> {
  const { results } = await db.prepare('SELECT * FROM llm_usage ORDER BY day DESC').all<Row>();
  const today = localDate(now, settings.timeZone);
  const month = today.slice(0, 7);
  return {
    today: period(results.filter((r) => r.day === today)),
    month: period(results.filter((r) => r.day.startsWith(month))),
    allTime: period(results),
    days: results.slice(0, 31).map((r) => ({ day: r.day, ...period([r]) })),
    dailyCap: settings.llm.dailyCap,
    since: results.length ? results[results.length - 1]!.day : null,
  };
}

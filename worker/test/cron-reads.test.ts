// What the every-minute job reads. D1's free plan allows 5 million rows a day and refuses every
// query after that until midnight UTC: no reminders, no sync. The cron runs 1,440 times a day, so
// one search in it that reads the whole items table spends that on a few thousand items (three of
// them did, at about 1,150). This runs the real job on the real schema and asks SQLite how it
// looks up every single query.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import { runCron } from '../src/index';
import { createTestD1, type TestD1 } from './d1';

let t: TestD1;
let asked: { sql: string; params: unknown[] }[];

/** The test database, noting every query that is run on it. */
function listening(d1: D1Database): D1Database {
  const note = (statement: D1PreparedStatement, sql: string, params: unknown[]): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, key) {
        if (key === 'bind') return (...values: unknown[]) => note(target.bind(...values), sql, values);
        const own = Reflect.get(target, key) as unknown;
        if (typeof own !== 'function') return own;
        return (...args: unknown[]) => {
          asked.push({ sql, params });
          return (own as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  return { prepare: (sql: string) => note(d1.prepare(sql), sql, []), batch: (list: D1PreparedStatement[]) => d1.batch(list) } as unknown as D1Database;
}

/**
 * The steps of a query that read a whole table: a scan, unless it is of an index that only holds
 * what the query looks for. The table of devices is fine: it has a row or two and does not grow.
 */
function wholeTable({ sql, params }: { sql: string; params: unknown[] }): string[] {
  const partial = (t.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND sql LIKE '% WHERE %'").all() as { name: string }[]).map((i) => i.name);
  const plan = t.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(params as string[])) as { detail: string }[];
  return plan.map((step) => step.detail).filter((detail) => /^SCAN (?!push_subscriptions\b)/.test(detail) && !partial.some((name) => detail.endsWith(`INDEX ${name}`)));
}

const env = (): Env => ({ DB: listening(t.d1), APP_TOKEN: 'secret-token', ANTHROPIC_API_KEY: 'x', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x' }) as unknown as Env;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 16, 12, minute));

const add = (id: string, list: string, title: string, rest: Record<string, string | number | null> = {}) => {
  const row = { id, list, title, status: 'open', touched_at: at(0).toISOString(), created_at: at(0).toISOString(), updated_at: at(0).toISOString(), rev: 1, ...rest };
  const names = Object.keys(row);
  t.raw.prepare(`INSERT INTO items (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(row));
};
const LONG = 'vragen hoe de presentatie bij de klant is gegaan, ze was er vorige week heel zenuwachtig voor';

beforeEach(() => {
  t = createTestD1();
  asked = [];
});

describe('the every-minute job', () => {
  it('never reads a whole table', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await runCron(env(), at(0)); // the first run does the once-a-day jobs, which may
    asked = [];
    await runCron(env(), at(1));

    expect(asked.length).toBeGreaterThan(8);
    for (const table of ['headline', 'cover', 'message']) expect(asked.some(({ sql }) => sql.includes(`${table}_next_at IS NULL`)), table).toBe(true);
    expect(asked.flatMap((query) => wholeTable(query).map((step) => `${step}: ${query.sql.replace(/\s+/g, ' ').trim()}`))).toEqual([]);
  });

  it('the indexes hold only the items that still wait', () => {
    const inIndex = (name: string) => (t.raw.prepare(`SELECT id FROM items INDEXED BY ${name} WHERE ${where(name)} ORDER BY id`).all() as { id: string }[]).map((r) => r.id);
    const where = (name: string) => /\sWHERE\s([\s\S]+)$/.exec((t.raw.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name) as { sql: string }).sql)![1]!;

    add('short', 'personal', 'Huisarts bellen');
    add('long', 'thoughts', LONG);
    add('long-titled', 'thoughts', LONG, { headline: 'Presentatie bij de klant' });
    add('long-own-title', 'work', LONG, { short_title: 'Presentatie' });
    add('long-given-up', 'work', LONG, { headline_tries: 5 });
    add('long-info', 'info', LONG);
    add('long-deleted', 'thoughts', LONG, { deleted_at: at(0).toISOString() });
    add('private', 'personal', 'Huisarts bellen', { private: 1 });
    add('private-covered', 'personal', 'Huisarts bellen', { private: 1, cover: 'Telefoontje plegen' });
    add('private-own-cover', 'groceries', 'Drop', { private: 1, own_cover: 'Iets' });
    add('private-info', 'info', 'Fietsslot 4821', { private: 1 });
    add('app', 'personal', 'Sanne appen of ze mee wil');
    add('app-written', 'personal', 'Sanne appen of ze mee wil', { message: 'Wil je mee?' });
    add('app-done', 'personal', 'Sanne appen of ze mee wil', { status: 'done' });
    add('app-none', 'work', 'Mark appen', { message_tries: 5 });

    expect(inIndex('items_to_title')).toEqual(['long']);
    expect(inIndex('items_to_cover')).toEqual(['private']);
    expect(inIndex('items_to_message')).toEqual(['app']);
  });
});

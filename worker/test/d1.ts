// A D1 stand-in for tests, backed by Node's built-in SQLite, so the real SQL
// (upserts, json_each, partial indexes) runs for real. Applies the real migrations.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');

class Statement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly count: () => void,
    private readonly params: SQLInputValue[] = [],
  ) {}

  bind(...params: SQLInputValue[]): Statement {
    return new Statement(this.db, this.sql, this.count, params);
  }

  allSync(): { results: unknown[]; success: true; meta: object } {
    return { results: this.db.prepare(this.sql).all(...this.params), success: true, meta: {} };
  }

  async all(): Promise<{ results: unknown[]; success: true; meta: object }> {
    this.count();
    return this.allSync();
  }

  async run(): Promise<{ results: unknown[]; success: true; meta: object }> {
    return this.all();
  }

  async first<T>(): Promise<T | null> {
    return ((await this.all()).results[0] as T | undefined) ?? null;
  }
}

export interface TestD1 {
  d1: D1Database;
  raw: DatabaseSync;
  /** How often the database was asked something since the last look, counted as Cloudflare does: a batch is once. */
  asked: () => number;
}

/** The schema label the newest migration sets, as /health reports it. */
export function latestSchema(): string {
  const labels = readdirSync(MIGRATIONS)
    .sort()
    .map((file) => /UPDATE meta SET value = '([^']+)' WHERE key = 'schema'/.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))?.[1])
    .filter((label): label is string => Boolean(label));
  return labels[labels.length - 1]!;
}

export function createTestD1(): TestD1 {
  const raw = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).sort()) {
    raw.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  let asked = 0;
  const count = () => void asked++;
  const d1 = {
    prepare: (sql: string) => new Statement(raw, sql, count),
    async batch(statements: Statement[]) {
      count();
      raw.exec('BEGIN');
      try {
        const out = statements.map((s) => s.allSync());
        raw.exec('COMMIT');
        return out;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
  const look = () => {
    const n = asked;
    asked = 0;
    return n;
  };
  return { d1: d1 as unknown as D1Database, raw, asked: look };
}

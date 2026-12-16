// Loaded before every eval file (vitest.eval.config.ts): from here on each request is counted, and
// refused when the run would cost too much. The files run one after the other and share one count.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { limitCents, metered } from './budget';

const FILE = 'evals/out/cost.json';

const read = (): { usd: number; calls: number } => {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as { usd: number; calls: number };
  } catch {
    return { usd: 0, calls: 0 }; // the first file of this run
  }
};

globalThis.fetch = metered(globalThis.fetch, limitCents() / 100, {
  usd: () => read().usd,
  add: (usd) => {
    const { usd: before, calls } = read();
    mkdirSync('evals/out', { recursive: true });
    writeFileSync(FILE, JSON.stringify({ usd: before + usd, calls: calls + 1 }));
  },
});

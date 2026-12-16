import { rmSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// What an earlier run on this computer left behind, above all what it cost.
rmSync(new URL('./evals/out', import.meta.url), { recursive: true, force: true });

// Separate from the normal tests on purpose: this calls the real model and costs (a little) money.
export default defineConfig({
  test: {
    include: ['evals/**/*.eval.ts'],
    environment: 'node',
    // Counts what every request costs and stops at the limit. One file at a time: they share the count.
    setupFiles: ['evals/setup.ts'],
    fileParallelism: false,
  },
});

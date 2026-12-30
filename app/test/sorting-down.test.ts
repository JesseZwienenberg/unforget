import { describe, expect, it } from 'vitest';
import { downNotice } from '../src/lib/sorting-down';

const since = '2026-12-30T00:00:00.000Z';
describe('the warning that sorting is down', () => {
  it('says why, what it means and how many items wait', () => {
    const { cause, effect, fix } = downNotice({ why: 'key', since }, 3);
    expect(cause).toContain('API key');
    expect(effect).toContain('no reminder');
    expect(effect).toContain('3 items');
    expect(fix).toMatch(/SETUP\.md#replacing-the-anthropic-api-key$/);
    expect(downNotice({ why: 'key', since }, 1).effect).toContain('1 item.');
    expect(downNotice({ why: 'key', since }, 0).effect).not.toContain('Not sorted yet');
  });
  it('offers a fix only when there is something to do', () => {
    expect(downNotice({ why: 'credit', since }, 0).fix).toContain('billing');
    expect(downNotice({ why: 'limit', since }, 0).fix).toBeNull();
    expect(downNotice({ why: 'error', since }, 0).fix).toBeNull();
  });
});

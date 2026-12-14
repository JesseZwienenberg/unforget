import { describe, expect, it } from 'vitest';
import { TEXT_TEST_ACTION, TEXT_TEST_KIND, TEXT_TEST_TAG, textTestNotification } from '../src/lib/texttest';
import * as sw from '../src/lib/texttest-result';

const { textTestResult } = sw;

describe('the test for typing into a notification', () => {
  it('uses the same names on the page and in the service worker', () => {
    expect([sw.TEXT_TEST_KIND, sw.TEXT_TEST_TAG, sw.TEXT_TEST_ACTION]).toEqual([TEXT_TEST_KIND, TEXT_TEST_TAG, TEXT_TEST_ACTION]);
    expect(textTestNotification().options.tag).toBe(TEXT_TEST_TAG);
  });

  it('asks for a text field on its one action', () => {
    const { options } = textTestNotification();
    const actions = options.actions as { action: string; type: string }[];
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ action: TEXT_TEST_ACTION, type: 'text' });
    expect((options.data as { kind: string }).kind).toBe(TEXT_TEST_KIND);
  });

  it('reports the typed words when they arrive', () => {
    expect(textTestResult(TEXT_TEST_ACTION, '  na het eten ', true)).toEqual({ title: 'It works ✓', body: 'Unforget received: “na het eten”' });
  });

  it('says so when the button was tapped but no words came', () => {
    expect(textTestResult(TEXT_TEST_ACTION, null, false).body).toMatch(/plain button/);
    expect(textTestResult(TEXT_TEST_ACTION, undefined, true).title).toBe('No text arrived');
    expect(textTestResult(TEXT_TEST_ACTION, '   ', true).title).toBe('No text arrived');
  });

  it('points at the button after a tap on the notification itself', () => {
    expect(textTestResult('', null, true).title).toMatch(/Type here/);
  });
});

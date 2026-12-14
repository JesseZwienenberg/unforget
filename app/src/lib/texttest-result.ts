// The service worker's half of the test for typing into a notification (see texttest.ts).
// Imported only by the service worker, so it is built into sw.js and not into a shared chunk.

export const TEXT_TEST_KIND = 'text-test';
export const TEXT_TEST_TAG = 'unforget-text-test';
export const TEXT_TEST_ACTION = 'text-test';

/**
 * What to say after a tap on the test notification.
 * reply: the typed words; null or undefined when Chrome gave none.
 * supported: whether this Chrome knows about typed replies at all.
 */
export function textTestResult(action: string, reply: string | null | undefined, supported: boolean): { title: string; body: string } {
  const words = (reply ?? '').trim();
  if (action === TEXT_TEST_ACTION && words) return { title: 'It works ✓', body: `Unforget received: “${words}”` };
  if (action === TEXT_TEST_ACTION)
    return {
      title: 'No text arrived',
      body: supported
        ? 'The button was tapped, but no words came with it. Did a text field open?'
        : 'This Chrome shows a plain button, not a text field.',
    };
  return { title: 'Tap "Type here"', body: 'The test is the button under the notification, not the notification itself.' };
}

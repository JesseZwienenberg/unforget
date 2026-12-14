// The test for "type into the notification" (idea 7, step 1): does Chrome on this phone show a
// text field in a web notification, and do the typed words reach the service worker?

// The same three values are in texttest-result.ts (a test checks they agree). They are written
// out twice on purpose: a shared file would become a chunk the service worker has to import,
// and the service worker stays one self-contained file.
export const TEXT_TEST_KIND = 'text-test';
export const TEXT_TEST_TAG = 'unforget-text-test';
export const TEXT_TEST_ACTION = 'text-test';

/** The notification the More sheet shows. `type: 'text'` asks for a text field instead of a plain button. */
export function textTestNotification(): { title: string; options: Record<string, unknown> } {
  const actions = [{ action: TEXT_TEST_ACTION, type: 'text', title: 'Type here', placeholder: 'A few words…' }];
  return {
    title: 'Test: type into this notification',
    options: {
      body: 'Open the notification, tap "Type here", write a few words and send.',
      tag: TEXT_TEST_TAG,
      renotify: true,
      data: { kind: TEXT_TEST_KIND, itemId: null, actions },
      actions,
    },
  };
}

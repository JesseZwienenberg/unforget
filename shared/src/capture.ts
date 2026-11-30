import { parseCapture } from './parse';
import { capitalizeFirst } from './text';
import type { Settings } from './settings';
import { deviceThought } from './topics';
import type { Capture, CaptureSource, Item } from './types';

/**
 * Turns typed text into a capture plus one provisional item, entirely on the
 * device. `now` is the moment of typing; relative times count from it.
 *
 * A thought the device can file by itself (the Thoughts prefix, or a topic already
 * in `topics`) is final at once: not provisional, so the server never sends it to
 * the sorter. Its words are kept as typed; no time is read from them.
 */
export function createCapture(
  text: string,
  source: CaptureSource,
  now: Date,
  settings: Settings,
  newId: () => string,
  topics: readonly string[] = [],
): { capture: Capture; item: Item } {
  const stamp = now.toISOString();
  const thought = deviceThought(text, settings.prefixes, topics);
  const parsed = thought ? { list: 'thoughts' as const, title: thought.text, remindAt: null } : parseCapture(text, now, settings.prefixes);
  const capture: Capture = {
    id: newId(),
    text,
    capturedAt: stamp,
    source,
    sortStatus: 'pending',
    updatedAt: stamp,
    deletedAt: null,
  };
  const item: Item = {
    id: newId(),
    captureId: capture.id,
    list: parsed.list ?? 'personal',
    title: capitalizeFirst(parsed.title),
    remindAt: parsed.remindAt,
    dueAt: null,
    notifiedAt: null,
    status: 'open',
    touchedAt: stamp,
    grocery: null,
    unsorted: false,
    ...(thought ? { topic: thought.topic } : {}),
    provisional: !thought,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  };
  return { capture, item };
}

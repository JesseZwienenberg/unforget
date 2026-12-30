// What the app says while sorting itself does not work, for any capture.
import type { SortingDown } from '$shared/types';

const CAUSE: Record<SortingDown['why'], string> = {
  key: 'Sorting is down: Anthropic refuses the API key.',
  credit: 'Sorting is down: there is no Anthropic credit left.',
  limit: "Sorting has stopped until tomorrow: today's limit is reached.",
  error: 'Sorting is down: Anthropic does not answer. It is tried again by itself.',
};
/** Only for what Jesse has to put right himself. */
const FIX: Partial<Record<SortingDown['why'], string>> = {
  key: 'https://github.com/JesseZwienenberg/unforget/blob/main/docs/SETUP.md#replacing-the-anthropic-api-key',
  credit: 'https://console.anthropic.com/settings/billing',
};

/** `unsorted`: how many open items still wait for their list and time. */
export function downNotice(down: SortingDown, unsorted: number): { cause: string; effect: string; fix: string | null } {
  const waiting = unsorted ? ` Not sorted yet: ${unsorted} ${unsorted === 1 ? 'item' : 'items'}.` : '';
  return { cause: CAUSE[down.why], effect: `New items may get no reminder. Set the time yourself.${waiting}`, fix: FIX[down.why] ?? null };
}

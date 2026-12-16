<script lang="ts">
  import type { Item } from '$shared/types';
  import { messageToCopy } from '../lib/views';

  let { item }: { item: Item } = $props();

  // The message itself, to paste into WhatsApp, a mail or anything else.
  const message = $derived(messageToCopy(item));
  let result = $state<'idle' | 'copied' | 'failed'>('idle');
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    if (!message) return;
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(message);
      result = 'copied';
    } catch {
      result = 'failed';
    }
    timer = setTimeout(() => (result = 'idle'), 2500);
  }
</script>

{#if message}
  <button type="button" class="copy" class:copied={result === 'copied'} aria-live="polite" onclick={copy}>
    {result === 'copied' ? 'Copied ✓' : result === 'failed' ? 'Could not copy' : 'Copy message'}
  </button>
{/if}

<style>
  .copy {
    width: 100%;
    min-height: 3.25rem;
    padding: 0 1rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--accent);
    background: none;
    color: var(--accent);
    font: inherit;
    font-weight: 600;
  }
  .copy.copied {
    background: var(--accent);
    color: var(--on-accent);
  }
</style>

<script lang="ts">
  // The ways to put a reminder off: in the sheet its notification opens, and in an item's popup.
  import { snoozeOptions } from '$shared/snooze';
  import { formatWhen, fromInputValue, toInputValue } from '$shared/time';
  import type { Item } from '$shared/types';
  import { app } from '../lib/app.svelte';

  /** compact: two side by side, for under an item's text. */
  let { item, compact = false }: { item: Item; compact?: boolean } = $props();

  const options = $derived(snoozeOptions(item, app.now, app.settings));

  let picking = $state(false);
  let custom = $state('');

  /** Starts at the reminder's own time while that is still ahead, otherwise in two hours. */
  function pick() {
    const at = item.remindAt && Date.parse(item.remindAt) > app.now.getTime() ? item.remindAt : new Date(app.now.getTime() + 2 * 3_600_000).toISOString();
    custom = toInputValue(at, app.timeZone);
    picking = true;
  }

  function setCustom(event: SubmitEvent) {
    event.preventDefault();
    const iso = fromInputValue(custom, app.timeZone);
    if (iso) void app.snooze(item.id, new Date(iso));
  }
</script>

<div class="options" class:compact>
  {#each options as option (option.id)}
    <button type="button" onclick={() => app.snooze(item.id, option.at)}>
      <span>{option.label}</span>
      <small>{formatWhen(option.at.toISOString(), app.timeZone, app.now)}</small>
    </button>
  {/each}
  {#if !picking}
    <button type="button" onclick={pick}><span>Pick a time</span></button>
  {/if}
</div>

{#if picking}
  <form onsubmit={setCustom}>
    <input type="datetime-local" bind:value={custom} aria-label="Remind me at" required />
    <button type="submit" class="primary">Set</button>
  </form>
{/if}

<style>
  .options {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  button {
    min-height: 3.25rem;
    padding: 0 1rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
    background: none;
    color: inherit;
    font: inherit;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  small {
    color: var(--muted);
    font-size: 0.9rem;
  }
  .compact {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .compact button {
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0;
    padding: 0.2rem 0.8rem;
    font-size: 0.95rem;
    line-height: 1.3;
    text-align: left;
  }
  .compact small {
    font-size: 0.82rem;
  }
  /* one left over fills its row */
  .compact button:last-child:nth-child(odd) {
    grid-column: span 2;
    align-items: center;
  }
  form {
    display: flex;
    gap: 0.5rem;
  }
  input {
    flex: 1;
    min-width: 0;
    height: 3.25rem;
    padding: 0 0.8rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
    background: var(--bg);
    color: inherit;
    font: inherit;
    box-sizing: border-box;
  }
  .primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    justify-content: center;
  }
</style>

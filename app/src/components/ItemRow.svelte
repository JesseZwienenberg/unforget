<script lang="ts">
  import { dueDate, formatDay, formatWhen, localDate } from '$shared/time';
  import { LIST_NAMES, type Item } from '$shared/types';
  import { app } from '../lib/app.svelte';
  import { itemLabel } from '../lib/views';

  let { item, showList = false }: { item: Item; showList?: boolean } = $props();

  const today = $derived(localDate(app.now, app.timeZone));
  const remindLate = $derived(Boolean(item.remindAt && item.remindAt < app.now.toISOString()));
  const due = $derived(item.dueAt ? dueDate(item.dueAt, app.timeZone) : null);
  const dueLate = $derived(Boolean(due && due < today));
  const warning = $derived(app.notScheduled(item));
  const label = $derived(itemLabel(item));
</script>

<li class:starred={item.starred}>
  <button type="button" class="check" aria-label="Mark done: {label}" onclick={() => app.setDone(item.id, true)}>
    <span aria-hidden="true"></span>
  </button>
  <button type="button" class="body" onclick={() => app.open(item)}>
    <span class="title">{label}</span>
    {#if warning}<span class="warning">⚠ {warning}</span>{/if}
    {#if item.remindAt || due || showList || item.unsorted}
      <span class="meta">
        {#if item.remindAt}<span class:late={remindLate}>⏰ {formatWhen(item.remindAt, app.timeZone, app.now)}</span>{/if}
        {#if due}<span class:late={dueLate}>due {formatDay(due, today)}</span>{/if}
        {#if showList}<span>{app.sorting.has(item.id) ? 'sorting…' : item.list === 'thoughts' && item.topic ? `${LIST_NAMES.thoughts} › ${item.topic}` : LIST_NAMES[item.list]}</span>{/if}
        {#if item.unsorted}<span>unsorted</span>{/if}
      </span>
    {/if}
  </button>
  <button type="button" class="star" aria-label="Star: {label}" aria-pressed={Boolean(item.starred)} onclick={() => app.setStarred(item.id, !item.starred)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.1 6.4 20l1.1-6.2L2.9 9.4l6.3-.9z" /></svg>
  </button>
</li>

<style>
  li {
    display: flex;
    align-items: stretch;
    border-bottom: 1px solid var(--line);
  }
  li.starred {
    background: var(--star-bg);
  }
  .star {
    flex: none;
    width: 3rem;
    min-height: 3.25rem;
    border: 0;
    background: none;
    color: var(--muted);
    display: grid;
    place-items: center;
  }
  .star svg {
    width: 1.35rem;
    height: 1.35rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linejoin: round;
  }
  .starred .star {
    color: var(--star);
  }
  .starred .star svg {
    fill: currentColor;
  }
  .check {
    flex: none;
    width: 3.25rem;
    min-height: 3.25rem;
    border: 0;
    background: none;
    display: grid;
    place-items: center;
  }
  .check span {
    width: 1.45rem;
    height: 1.45rem;
    border-radius: 50%;
    border: 2px solid var(--muted);
  }
  .check:active span {
    background: var(--accent);
    border-color: var(--accent);
  }
  .body {
    flex: 1;
    min-width: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    padding: 0.7rem 0 0.7rem 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.15rem;
  }
  .title {
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.75rem;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .warning {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--warn);
  }
  .late {
    color: var(--bad);
    font-weight: 600;
  }
</style>

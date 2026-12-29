<script lang="ts">
  // "Snooze all" on Home: one choice puts everything in red off (snoozeAll in shared/snooze.ts).
  import { keepsReminding } from '$shared/nag';
  import { snoozeAll, snoozeAllWhen, snoozeLabel } from '$shared/snooze';
  import { dueDate, fromInputValue, localDate, toInputValue } from '$shared/time';
  import { lateItems, todayView } from '$shared/today';
  import { app } from '../lib/app.svelte';
  import { itemLabel } from '../lib/views';

  const late = $derived(lateItems(todayView(app.items, app.now, app.timeZone), app.now));
  // What keeps reminding goes on until it is ticked off or snoozed by itself. The sheet says so.
  const staying = $derived(late.filter(keepsReminding));
  const overdue = $derived(late.filter((i) => !keepsReminding(i)));
  // Each option with where it puts them. One that moves nothing (they are all later already) is left out.
  const options = $derived(
    app.settings.snoozePresets.flatMap((id) => {
      const moved = snoozeAll(overdue, id, app.now, app.settings);
      return moved.length ? [{ id, label: snoozeLabel(id), when: snoozeAllWhen(moved, app.now, app.timeZone) }] : [];
    }),
  );
  const today = $derived(localDate(app.now, app.timeZone));
  const deadlines = $derived(overdue.some((i) => i.dueAt && dueDate(i.dueAt, app.timeZone) < today));

  let picking = $state(false);
  let custom = $state('');
  let earliest = $state('');

  /** Works out each item's new time at the tap, so the toast says what really happened. */
  function go(choice: string | Date) {
    const now = new Date();
    const items = lateItems(todayView(app.items, now, app.timeZone), now);
    const moved = snoozeAll(items, choice, now, app.settings);
    void app.snoozeOverdue(moved, snoozeAllWhen(moved, now, app.timeZone));
  }

  /** Starts in two hours; a moment that has passed can't be picked. */
  function pick() {
    custom = toInputValue(new Date(app.now.getTime() + 2 * 3_600_000).toISOString(), app.timeZone);
    earliest = toInputValue(new Date().toISOString(), app.timeZone);
    picking = true;
  }

  function setCustom(event: SubmitEvent) {
    event.preventDefault();
    const iso = fromInputValue(custom, app.timeZone);
    if (iso) go(new Date(iso));
  }
</script>

<div class="all">
  {#if overdue.length}
    <p class="title">{overdue.length} overdue {overdue.length === 1 ? 'item' : 'items'}</p>
    {#if deadlines}<p class="muted">Deadlines that have passed move to the day they come back.</p>{/if}
    {#if staying.length}
      <p class="muted">
        {staying.length === 1 ? `“${itemLabel(staying[0]!, app.showPrivate)}” stays: it keeps reminding you until it is done.` : `${staying.length} items stay: they keep reminding you until they are done.`}
      </p>
    {/if}
    <div class="options">
      {#each options as option (option.id)}
        <button type="button" onclick={() => go(option.id)}>
          <span>{option.label}</span>
          <small>{option.when}</small>
        </button>
      {/each}
      {#if !picking}
        <button type="button" onclick={pick}><span>Pick a time</span></button>
      {/if}
    </div>
    {#if picking}
      <form onsubmit={setCustom}>
        <input type="datetime-local" bind:value={custom} min={earliest} aria-label="Snooze all until" required />
        <button type="submit" class="primary">Set</button>
      </form>
    {/if}
  {:else}
    <p class="muted">Nothing is overdue any more.</p>
  {/if}
</div>

<style>
  .all {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  p {
    margin: 0;
  }
  .title {
    font-size: 1.15rem;
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
    font-size: 0.9rem;
  }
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
    text-align: left;
  }
  small {
    color: var(--muted);
    font-size: 0.9rem;
    text-align: right;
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

<script lang="ts">
  import { ink } from '$shared/fading';
  import { dueDate, formatDay, formatWhen, localDate } from '$shared/time';
  import { LIST_NAMES, type Item } from '$shared/types';
  import { app } from '../lib/app.svelte';
  import { DONE, feel, stillMotion } from '../lib/feel';
  import { itemLabel } from '../lib/views';

  let { item, showList = false }: { item: Item; showList?: boolean } = $props();

  const today = $derived(localDate(app.now, app.timeZone));
  const remindLate = $derived(Boolean(item.remindAt && item.remindAt < app.now.toISOString()));
  const due = $derived(item.dueAt ? dueDate(item.dueAt, app.timeZone) : null);
  const dueLate = $derived(Boolean(due && due < today));
  const warning = $derived(app.notScheduled(item));
  const label = $derived(itemLabel(item, app.showPrivate));
  // Private: a small lock, also while "show all" shows its text, so you see what is private.
  const covered = $derived(Boolean(item.private));
  // Ink that fades: an untouched, undated row is drawn paler the closer it is to fading.
  const strength = $derived(ink(item, app.now, app.settings));

  // One tap opens the row, two quick taps star it (or take the star off). The first tap waits
  // a moment to see whether a second one follows.
  const DOUBLE_TAP_MS = 250;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  function tap() {
    if (waiting) {
      clearTimeout(waiting);
      waiting = undefined;
      feel(DONE);
      void app.setStarred(item.id, !item.starred);
      return;
    }
    waiting = setTimeout(() => {
      waiting = undefined;
      app.open(item);
    }, DOUBLE_TAP_MS);
  }

  // Ticking off: a tick in the hand, the circle fills in the list's colour and a stroke runs
  // through the words; then the row leaves as before.
  const STROKE_MS = 320;
  let ticking = $state(false);
  function tickOff() {
    if (ticking) return;
    feel(DONE);
    if (stillMotion()) return void app.setDone(item.id, true);
    ticking = true;
    setTimeout(() => void app.setDone(item.id, true), STROKE_MS);
  }
</script>

<li class:starred={item.starred} class:late={remindLate || dueLate} class:ticking data-of={item.list}>
  {#if item.list === 'info'}
    <!-- Info is kept to be looked up, not ticked off: a mark instead of the circle. -->
    <span class="keep" aria-hidden="true"></span>
  {:else}
    <button type="button" class="check" aria-label="Mark done: {label}" onclick={tickOff}>
      <span aria-hidden="true"></span>
    </button>
  {/if}
  <button type="button" class="body" onclick={tap}>
    <span class="title" style:opacity={strength < 1 ? strength.toFixed(2) : undefined}>{#if covered}<span class="lock" role="img" aria-label="Private"></span>{/if}<span class="words">{label}</span></span>
    {#if warning}<span class="warning">⚠ {warning}</span>{/if}
    {#if item.remindAt || due || showList || item.unsorted}
      <span class="meta">
        {#if item.remindAt}<span class="pill when" class:late={remindLate}>{formatWhen(item.remindAt, app.timeZone, app.now)}</span>{/if}
        {#if due}<span class="pill" class:late={dueLate}>due {formatDay(due, today)}</span>{/if}
        {#if showList}{@const sorting = app.sorting.has(item.id)}<span class="list" data-list={sorting ? undefined : item.list}>{sorting ? 'sorting…' : (item.list === 'thoughts' || item.list === 'info') && item.topic ? `${LIST_NAMES[item.list]} › ${item.topic}` : LIST_NAMES[item.list]}</span>{/if}
        {#if item.unsorted}<span>unsorted</span>{/if}
      </span>
    {/if}
  </button>
</li>

<style>
  li {
    display: flex;
    align-items: stretch;
    position: relative;
  }
  /* a thin line between rows, starting under the text */
  li + li::before {
    content: '';
    position: absolute;
    top: 0;
    left: 3.1rem;
    right: 0.9rem;
    height: 1px;
    background: var(--panel-line);
  }
  li.starred {
    background: var(--star-bg);
  }
  .check {
    flex: none;
    width: 3.1rem;
    min-height: 3.25rem;
    border: 0;
    background: none;
    display: grid;
    place-items: center;
  }
  .keep {
    flex: none;
    width: 3.1rem;
    display: grid;
    place-items: center;
  }
  .keep::before {
    content: '';
    width: 1.05rem;
    height: 1.15rem;
    background: var(--ring);
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linejoin='round'%3E%3Cpath d='M6.5 3.5h11v17L12 16.5l-5.5 4z'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }
  .check span {
    width: 1.3rem;
    height: 1.3rem;
    border-radius: 50%;
    border: 1.6px solid var(--ring);
  }
  li.late .check span {
    border-color: var(--bad);
  }
  .check:active span {
    background: linear-gradient(135deg, var(--g1), var(--g2));
    border-color: transparent;
  }
  /* ticking off: the circle fills in the list's colour, a stroke runs through the words */
  li[data-of='work'] {
    --own: var(--c-work);
  }
  li[data-of='personal'] {
    --own: var(--c-personal);
  }
  li[data-of='groceries'] {
    --own: var(--c-groceries);
  }
  li[data-of='thoughts'] {
    --own: var(--c-thoughts);
  }
  .check span {
    transition:
      background 0.18s ease,
      border-color 0.18s ease,
      box-shadow 0.18s ease;
  }
  li.ticking .check span {
    background: var(--own, var(--accent));
    border-color: transparent;
    box-shadow: 0 0 0.7rem color-mix(in srgb, var(--own, var(--accent)) 70%, transparent);
  }
  .words {
    background: linear-gradient(currentColor, currentColor) no-repeat 0 56% / 0% 1.5px;
    transition: background-size 0.3s ease-out;
  }
  li.ticking .words {
    background-size: 100% 1.5px;
  }
  li.ticking .body {
    opacity: 0.6;
    transition: opacity 0.3s ease;
  }
  .body {
    /* no double-tap zoom: two taps star the row */
    touch-action: manipulation;
    padding-right: 0.9rem;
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
    gap: 0.3rem;
  }
  .lock {
    display: inline-block;
    width: 0.85em;
    height: 0.85em;
    margin-right: 0.35em;
    vertical-align: -0.06em;
    background: currentColor;
    opacity: 0.55;
    mask: var(--lock) center / contain no-repeat;
  }
  .title {
    overflow-wrap: anywhere;
    /* full ink comes back smoothly when a paled row is touched */
    transition: opacity 0.4s ease;
  }
  @media (prefers-reduced-motion: reduce) {
    .title {
      transition: none;
    }
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.6rem;
    font-size: 0.78rem;
    color: var(--muted);
  }
  /* On Home each row says its list with a small dot in that list's colour. */
  .list[data-list] {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .list[data-list]::before {
    content: '';
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: 0 0 0.45rem var(--dot);
  }
  .list[data-list='work'] {
    --dot: var(--c-work);
  }
  .list[data-list='personal'] {
    --dot: var(--c-personal);
  }
  .list[data-list='groceries'] {
    --dot: var(--c-groceries);
  }
  .list[data-list='thoughts'] {
    --dot: var(--c-thoughts);
  }
  .list[data-list='info'] {
    --dot: var(--c-info);
  }
  /* times and deadlines are small glowing pills */
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 1.35rem;
    padding: 0 0.5rem;
    border-radius: 0.7rem;
    background: var(--chip);
    color: var(--chip-ink);
    font-weight: 600;
    font-size: 0.74rem;
  }
  .pill.late {
    background: var(--late-chip);
  }
  /* clock icon drawn in CSS, so it costs no JavaScript */
  .when::before {
    content: '';
    width: 0.78rem;
    height: 0.78rem;
    background: currentColor;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round'%3E%3Ccircle cx='12' cy='12' r='8.5'/%3E%3Cpath d='M12 7.5V12l3 2'/%3E%3C/svg%3E") center / contain no-repeat;
  }
  .warning {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--warn);
  }
  .meta .late {
    color: var(--bad);
    font-weight: 600;
  }
</style>

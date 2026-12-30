<script lang="ts">
  import { CODES, isCodes } from '$shared/codes';
  import { hasShortTitles, MAX_HEADLINE_LENGTH, needsHeadline } from '$shared/headline';
  import { NAG_EVERY_MIN } from '$shared/nag';
  import { MAX_COVER_LENGTH } from '$shared/private';
  import { DAY_NAMES, formatRepeat, parseRepeat, timeFrom, weekdayOf, type Every } from '$shared/repeat';
  import { sectionFor } from '$shared/settings';
  import { textOf } from '$shared/text';
  import { dueDate, fromInputValue, toInputValue } from '$shared/time';
  import { cleanTopic, knownTopics } from '$shared/topics';
  import { LIST_NAMES, LISTS, MAX_TEXT_LENGTH, type Item } from '$shared/types';
  import { untrack } from 'svelte';
  import { app } from '../lib/app.svelte';

  let { item }: { item: Item } = $props();

  /** What the fields show for an item that nobody touched here. */
  function fieldsOf(of: Item) {
    const rule = parseRepeat(of.repeat);
    return {
      title: textOf(of),
      list: of.list,
      remind: of.remindAt ? toInputValue(of.remindAt, app.timeZone) : '',
      due: of.dueAt ? dueDate(of.dueAt, app.timeZone) : '',
      topic: of.topic ?? '',
      // The title the row shows now: your own, or the one Unforget made.
      shortTitle: of.shortTitle ?? of.headline ?? '',
      nag: Boolean(of.nag),
      // How it repeats. The rule keeps its own clock time: a snoozed reminder still comes at 08:00 tomorrow.
      rule,
      every: (rule?.every ?? 'never') as Every | 'never',
      days: rule?.every === 'week' ? rule.days : [],
      isPrivate: Boolean(of.private),
      // The cover the row shows now: your own, or the one Unforget made.
      cover: of.ownCover ?? of.cover ?? '',
      // Grocery sections: the one the row shows under now is picked (Other for an item without one).
      section: sectionFor(of.grocery?.section, app.settings.grocerySections),
    };
  }
  // svelte-ignore state_referenced_locally
  let original = $state.raw(fieldsOf(item));
  // svelte-ignore state_referenced_locally
  let { title, list, remind, due, topic, shortTitle, nag, every, days, isPrivate, cover, section } = $state(fieldsOf(item));
  const rule = $derived(original.rule);

  // Opened before the sorter had answered ("Tap to fix"): its answer fills in every field that
  // was left alone. Without this the sheet went on showing no reminder, and Save took it away.
  // svelte-ignore state_referenced_locally
  let waiting = $state(item.provisional);
  $effect(() => {
    if (!waiting || item.provisional) return;
    untrack(() => {
      const next = fieldsOf(item);
      if (title === original.title) title = next.title;
      if (list === original.list) list = next.list;
      if (remind === original.remind) remind = next.remind;
      if (due === original.due) due = next.due;
      if (topic === original.topic) topic = next.topic;
      if (shortTitle === original.shortTitle) shortTitle = next.shortTitle;
      if (nag === original.nag) nag = next.nag;
      if (every === original.every) [every, days] = [next.every, next.days];
      if (isPrivate === original.isPrivate) isPrivate = next.isPrivate;
      if (cover === original.cover) cover = next.cover;
      if (section === original.section) section = next.section;
      original = next;
      waiting = false;
    });
  });
  /** Nothing was changed here. */
  const untouched = () =>
    title === original.title && list === original.list && remind === original.remind && due === original.due && topic === original.topic &&
    shortTitle === original.shortTitle && nag === original.nag && every === original.every && isPrivate === original.isPrivate &&
    cover === original.cover && section === original.section;

  const EVERY = { never: 'Never', day: 'Every day', week: 'Every week', month: 'Every month' } as const;
  const canRepeat = $derived(Boolean(remind) && list !== 'groceries' && list !== 'info');
  // Until a day is picked it is the weekday of the reminder.
  const weekdays = $derived(days.length ? days : remind ? [weekdayOf(remind.slice(0, 10))] : []);
  function pickDay(day: number) {
    days = weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day];
  }

  /** The reminder's time and rule to store. */
  function timing(): { remindAt: string | null; repeat: string | null } {
    const untouched = remind === original.remind;
    const remindAt = untouched ? item.remindAt : remind ? fromInputValue(remind, app.timeZone) : null;
    if (!remindAt || !canRepeat || every === 'never') return { remindAt, repeat: null };
    const sameDay = remind.slice(0, 10) === original.remind.slice(0, 10);
    const next = {
      every,
      days: every === 'week' ? weekdays : every === 'month' ? [sameDay && rule?.every === 'month' ? rule.days[0]! : Number(remind.slice(8, 10))] : [],
      clock: untouched && rule ? rule.clock : remind.slice(11, 16),
    };
    const repeat = formatRepeat(next);
    if (untouched && repeat === item.repeat) return { remindAt, repeat };
    // "Every Tuesday" set on a Wednesday starts next Tuesday, and a time typed for this morning starts tomorrow.
    const now = new Date();
    const from = !untouched && new Date(remindAt) < now ? now : new Date(remindAt);
    return { remindAt: timeFrom(next, from, app.timeZone).toISOString(), repeat };
  }

  const sections = $derived(app.settings.grocerySections);
  // Thoughts and Info each have their own topics. Info always has Codes.
  const topics = $derived(list === 'info' ? [CODES, ...knownTopics(app.items, 'info').filter((t) => !isCodes(t))] : knownTopics(app.items));
  const withTopic = $derived(list === 'thoughts' || list === 'info');
  // A long text gets a multi-line box, like a thought. Decided once, so the box does not
  // change shape while you type.
  // svelte-ignore state_referenced_locally
  const long = needsHeadline(item.title);
  const multiline = $derived(list === 'thoughts' || (long && list !== 'groceries'));
  // Every thought, Personal and Work item can have a short title. A long text gets one
  // from Unforget; a short one only when typed here.
  const withShortTitle = $derived(hasShortTitles(list));
  const titlePlaceholder = $derived(needsHeadline(title) ? 'A few words; empty = Unforget makes one' : 'Optional: a few words to show instead');

  /**
   * A title typed here is yours and is never replaced. Leaving Unforget's own title as
   * it was keeps it Unforget's (it is remade when the text changes); emptying the field
   * hands it back to Unforget.
   */
  function ownTitle(): string | null {
    const typed = shortTitle.replace(/\s+/g, ' ').trim().slice(0, MAX_HEADLINE_LENGTH).trim();
    if (!typed) return null;
    return !item.shortTitle && typed === item.headline ? null : typed;
  }

  /** The same for the cover title of a private item: typed here it is yours, emptied it is Unforget's. */
  function ownCover(): string | null {
    const typed = cover.replace(/\s+/g, ' ').trim().slice(0, MAX_COVER_LENGTH).trim();
    if (!typed) return null;
    return !item.ownCover && typed === item.cover ? null : typed;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    // Not sorted yet and nothing changed: only closing. Saved as a fix by hand, the sorter would
    // leave it alone, and its reminder would never come.
    if (item.provisional && untouched()) {
      app.editingId = null;
      return;
    }
    void app.saveEdit(item.id, {
      title: title.trim() || textOf(item),
      list,
      // Untouched fields keep their exact stored value.
      ...timing(),
      dueAt: due === original.due ? item.dueAt : due || null,
      // Only the topic of a thought or Info item and a short title shown here are edited; anything else keeps what it had.
      ...(withTopic ? { topic: list === 'info' && isCodes(topic) ? CODES : cleanTopic(topic) } : {}),
      ...(withShortTitle ? { shortTitle: ownTitle() } : {}),
      // Only a section picked here is stored; one left as shown keeps the stored name.
      ...(list === 'groceries' && section !== original.section ? { section } : {}),
      // It belongs to the reminder: without one there is nothing to repeat.
      nag: nag && Boolean(remind),
      private: isPrivate,
      // Info never gets one from Unforget (it shows its label and dots), but one typed here is kept.
      ownCover: isPrivate ? ownCover() : (item.ownCover ?? null),
    });
  }
</script>

<!-- Save is in the sheet's header (form="edit-form"), so it is in reach with the keyboard up.
     It is also the form's default button, so the keyboard's Done key in a one-line field saves. -->
<form id="edit-form" onsubmit={save}>
  {#if waiting && app.settings.llm.enabled}
    <p class="waiting">{#if app.sortingDown}Sorting is down now: set the time and the list yourself.{:else}Not sorted yet. The time and the list fill in here by themselves. If you save a change now, they won't.{/if}</p>
  {/if}
  <label class="field">
    <span>{list === 'thoughts' ? 'Thought' : 'Title'}</span>
    {#if multiline}
      <textarea bind:value={title} rows="4" maxlength={MAX_TEXT_LENGTH}></textarea>
    {:else}
      <input type="text" bind:value={title} autocomplete="off" enterkeyhint="done" />
    {/if}
  </label>

  <fieldset>
    <legend>List</legend>
    <div class="lists">
      {#each LISTS as id (id)}
        <label class:on={list === id}>
          <input type="radio" name="list" value={id} bind:group={list} />
          {LIST_NAMES[id]}
        </label>
      {/each}
    </div>
  </fieldset>

  {#if list === 'groceries'}
    <fieldset>
      <legend>Section</legend>
      <div class="lists">
        {#each sections as name (name)}
          <label class:on={section === name}>
            <input type="radio" name="section" value={name} bind:group={section} />
            {name}
          </label>
        {/each}
      </div>
    </fieldset>
  {/if}

  {#if withShortTitle}
    <label class="field">
      <span>Short title</span>
      <input type="text" bind:value={shortTitle} maxlength={MAX_HEADLINE_LENGTH} placeholder={titlePlaceholder} autocomplete="off" enterkeyhint="done" />
    </label>
  {/if}

  <label class="toggle">
    <input type="checkbox" bind:checked={isPrivate} />
    <span>Private <small>shows a cover title until you tap it</small></span>
  </label>

  {#if isPrivate}
    <label class="field">
      <span>Cover title</span>
      <input
        type="text"
        bind:value={cover}
        maxlength={MAX_COVER_LENGTH}
        placeholder={list === 'info' ? 'Empty = its label and dots' : 'A few words; empty = Unforget makes one'}
        autocomplete="off"
        enterkeyhint="done"
      />
    </label>
  {/if}

  {#if withTopic}
    <label class="field">
      <span>Topic</span>
      <input type="text" bind:value={topic} list="edit-topics" placeholder={list === 'info' ? 'Codes, Office, Car, …' : 'Sam, Padel, …'} autocomplete="off" enterkeyhint="done" />
      <datalist id="edit-topics">
        {#each topics as t (t)}<option value={t}></option>{/each}
      </datalist>
    </label>
  {/if}

  <div class="field">
    <label for="edit-remind">Remind me at</label>
    <div class="with-clear">
      <input id="edit-remind" type="datetime-local" bind:value={remind} />
      {#if remind}<button type="button" class="clear" onclick={() => (remind = '')}>Clear</button>{/if}
    </div>
  </div>

  {#if remind}
    <label class="toggle">
      <input type="checkbox" bind:checked={nag} />
      <span>Keep reminding <small>every {NAG_EVERY_MIN} minutes until it is done, not at night</small></span>
    </label>
  {/if}

  {#if canRepeat}
    <fieldset>
      <legend>Repeat</legend>
      <div class="lists">
        {#each Object.entries(EVERY) as [id, name] (id)}
          <label class:on={every === id}>
            <input type="radio" name="every" value={id} bind:group={every} />
            {name}
          </label>
        {/each}
      </div>
      {#if every === 'week'}
        <div class="days">
          {#each DAY_NAMES as name, k (name)}
            <button type="button" class:on={weekdays.includes(k + 1)} aria-pressed={weekdays.includes(k + 1)} onclick={() => pickDay(k + 1)}>{name}</button>
          {/each}
        </div>
      {/if}
    </fieldset>
  {/if}

  <div class="field">
    <label for="edit-due">Deadline</label>
    <div class="with-clear">
      <input id="edit-due" type="date" bind:value={due} />
      {#if due}<button type="button" class="clear" onclick={() => (due = '')}>Clear</button>{/if}
    </div>
  </div>

  <div class="actions">
    <button type="button" class="danger" onclick={() => app.remove(item.id)}>Delete</button>
  </div>
</form>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding-top: 0.25rem;
  }
  .waiting {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.4;
    color: var(--muted);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .field > span,
  .field > label,
  legend {
    font-size: 0.82rem;
    color: var(--muted);
    padding: 0;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
  }
  input[type='text'],
  input[type='datetime-local'],
  input[type='date'],
  textarea {
    height: 3rem;
    padding: 0 0.8rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
    background: var(--bg);
    color: inherit;
    font: inherit;
    min-width: 0;
    box-sizing: border-box;
  }
  textarea {
    /* as tall as its text, up to half the screen: a word in a long message is easy to find */
    field-sizing: content;
    height: auto;
    min-height: 7rem;
    max-height: 50dvh;
    padding: 0.6rem 0.8rem;
    line-height: 1.45;
    resize: vertical;
  }
  .with-clear {
    display: flex;
    gap: 0.5rem;
  }
  .with-clear input {
    flex: 1;
  }
  .lists {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.5rem;
    margin-top: 0.3rem;
  }
  .lists label {
    height: 3rem;
    display: grid;
    place-items: center;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
  }
  .lists label.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }
  .lists input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .lists label:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  button {
    height: 3rem;
    padding: 0 1.2rem;
    border-radius: 0.7rem;
    border: 1.5px solid var(--line);
    background: none;
    color: inherit;
    font: inherit;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 0.35rem;
    margin-top: 0.5rem;
  }
  .days button {
    padding: 0;
    font-size: 0.88rem;
  }
  .days button.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 3rem;
  }
  .toggle input {
    width: 1.4rem;
    height: 1.4rem;
    accent-color: var(--accent);
  }
  .toggle small {
    display: block;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .actions {
    display: flex;
    margin-top: 0.25rem;
  }
  .danger {
    color: var(--bad);
  }
</style>

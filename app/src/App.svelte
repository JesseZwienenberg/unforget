<script lang="ts">
  import { CODES, isCodes, splitCode } from '$shared/codes';
  import { keepsReminding } from '$shared/nag';
  import { capitalizeFirst } from '$shared/text';
  import { formatDay, formatWhen, localDate } from '$shared/time';
  import { lateItems } from '$shared/today';
  import { LIST_NAMES, LISTS, type Item } from '$shared/types';
  import CaptureBar from './components/CaptureBar.svelte';
  import CodeTile from './components/CodeTile.svelte';
  import ItemRow from './components/ItemRow.svelte';
  import Sheet from './components/Sheet.svelte';
  import { tick, untrack } from 'svelte';
  import { app, TAB_ORDER, type Tab } from './lib/app.svelte';
  import { closestMatches, isQuestion } from './lib/ask';
  import { searchView } from './lib/search';
  import { downNotice } from './lib/sorting-down';
  import { addSample, dragAxis, dragOffset, neighbour, settleMs, settleStep, speed, type Sample } from './lib/swipe';
  import { codesView, dayLine, groceryLabel, groceryView, homeView, infoView, itemLabel, listItems, nextUp, shownText, thoughtsView, untilText } from './lib/views';

  // A failure to start is shown as a banner (see storageError); nothing more to do here.
  app.start().catch(() => undefined);


  // Captures still being sorted stay out of the list tabs, so nothing jumps between lists.
  // Home shows them at once (marked "sorting…"): what you just typed is visible straight away.
  const settled = $derived(app.sorting.size ? app.items.filter((i) => !app.sorting.has(i.id)) : app.items);
  const home = $derived(homeView(app.items, app.now, app.timeZone));
  const todayCount = $derived(home.overdue.length + home.today.length);
  // A reminder under Due today that has gone off is red like Overdue, so "Snooze all" shows there too.
  // Not for what keeps reminding: Snooze all leaves that alone, so with nothing else in red there is no button.
  const canSnoozeAll = $derived(lateItems(home, app.now).some((i) => !keepsReminding(i)));
  const todayDate = $derived(localDate(app.now, app.timeZone));
  // Next up: the first reminder still to come today, big, with the day in one line above it.
  const next = $derived(nextUp(app.items, app.now, app.timeZone));
  const nextTime = $derived(next?.remindAt ? formatWhen(next.remindAt, app.timeZone, app.now) : null);
  const dateLine = $derived(new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: app.timeZone }).format(app.now));
  const groceries = $derived(groceryView(settled, app.settings));
  const found = $derived(app.searching ? searchView(app.query, app.items, app.searchArchive) : null);
  // No item has every word (a question never does): the ones that come closest instead.
  const closest = $derived(found && app.query && !found.open.length && !found.closed.length ? closestMatches(app.query, app.items, app.searchArchive) : []);
  // "Ask Unforget": the answer to the question in the box, with the items as they are now.
  const answered = $derived(app.shownAnswer);
  const sources = $derived(answered?.state === 'answered' ? answered.items.map((i) => app.items.find((now) => now.id === i.id) ?? i).filter((i) => i.deletedAt === null) : []);

  const place = (tab: Tab) => TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(app.tab);

  // Sideways swipe between tabs, Home first. Normally only the open tab is drawn. While a swipe
  // runs (and settles), its neighbours are drawn beside it, so the next tab slides into view
  // under the finger.
  let sides = $state<Tab[] | null>(null);
  const panels = $derived(sides?.includes(app.tab) ? sides : [app.tab]);
  let pager = $state<HTMLDivElement>();
  let drag: { id: number; x: number; y: number; axis: 'x' | 'y' | null; offset: number; width: number; samples: Sample[] } | null = null;
  let settling: (() => void) | null = null;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The list scrolls up and down by itself (`touch-action: pan-y`); a sideways drag is ours.
  // When the browser takes a gesture for scrolling it sends pointercancel.
  function pointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' || !event.isPrimary || drag || app.searching || !pager) return;
    settling?.(); // a quick second swipe: finish the first one's last few pixels at once
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: null, offset: 0, width: pager.clientWidth, samples: [] };
  }

  function pointerMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id || !pager) return;
    let dx = event.clientX - drag.x;
    if (!drag.axis) {
      drag.axis = dragAxis(dx, event.clientY - drag.y);
      if (drag.axis === 'y') return void (drag = null);
      if (!drag.axis) return;
      // Picked up as a swipe: start from here, so the page doesn't jump by the slop.
      drag.x = event.clientX;
      dx = 0;
      app.slide = 0;
      const i = TAB_ORDER.indexOf(app.tab);
      sides = TAB_ORDER.slice(Math.max(0, i - 1), i + 2);
      pager.style.willChange = 'transform';
    }
    const i = TAB_ORDER.indexOf(app.tab);
    drag.offset = dragOffset(dx, i > 0, i < TAB_ORDER.length - 1, drag.width);
    addSample(drag.samples, event.timeStamp, event.clientX);
    pager.style.transform = `translateX(${drag.offset}px)`;
  }

  function pointerUp(event: PointerEvent, cancelled = false) {
    if (!drag || event.pointerId !== drag.id) return;
    const { axis, offset, width, samples } = drag;
    drag = null;
    if (axis !== 'x') return;
    addSample(samples, event.timeStamp, event.clientX);
    const step = cancelled ? 0 : settleStep(offset, speed(samples, event.timeStamp), width);
    void settle(neighbour(TAB_ORDER, app.tab, step), offset, width);
  }

  /** Lets the page glide from `offset` to the `target` tab, then draws only that tab again. */
  async function settle(target: Tab, offset: number, width: number) {
    const el = pager;
    if (!el) return;
    let from = offset;
    if (target !== app.tab) {
      // Switch now, inside the finger's own event (so the back gesture's history entry counts):
      // the title, glow and tabs follow at once, and the page keeps its place on screen and
      // glides the rest of the way. The tab beyond the target is not needed.
      from += place(target) * width;
      sides = [app.tab, target];
      app.showTab(target);
      app.slide = 0; // the page glides in by itself: no slide-in on top of that
      await tick();
    }
    // transitionend bubbles up from the rows too; only the page's own one counts.
    const ended = (event: TransitionEvent) => event.target === el && done();
    const done = () => {
      if (settling !== done) return;
      settling = null;
      el.removeEventListener('transitionend', ended);
      el.style.transition = el.style.transform = el.style.willChange = '';
      sides = null;
    };
    settling = done;
    const ms = still() ? 0 : settleMs(from);
    el.style.transition = 'none';
    el.style.transform = `translateX(${from}px)`;
    if (!ms || !from) return done();
    void el.offsetWidth; // start the transition from `from`
    el.style.transition = `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
    el.style.transform = 'translateX(0px)';
    el.addEventListener('transitionend', ended);
    setTimeout(done, ms + 100);
  }

  // A tab opened another way during a swipe (a tap, the house, the back gesture) ends the swipe.
  $effect(() => {
    if (sides && !sides.includes(app.tab)) untrack(stopSwipe);
  });
  function stopSwipe() {
    drag = null;
    if (settling) return settling();
    if (pager) pager.style.transform = pager.style.willChange = '';
    sides = null;
  }

  // A tap on empty space opens the keyboard: Android will not open it by itself on a cold start.
  function focusOnEmptyTap(event: MouseEvent) {
    if (!(event.target as Element).closest('button, input, a, label, li')) app.focusBox();
  }

  // The name of the list above what is open in full. A code says Codes, a thought is a Thought.
  const viewTitle = $derived.by(() => {
    const item = app.viewing;
    if (!item || item.list === 'thoughts') return 'Thought';
    return item.list === 'info' && isCodes(item.topic) && splitCode(item.title) ? CODES : LIST_NAMES[item.list];
  });

  // Short status next to the title. Says nothing when all is well.
  const status = $derived.by(() => {
    const waiting = app.waiting > 0 ? ` · ${app.waiting} waiting` : '';
    switch (app.syncState) {
      case 'unconfigured':
        return { tone: 'warn', text: 'Not connected' };
      case 'unauthorized':
        return { tone: 'bad', text: 'Reconnect needed' };
      case 'offline':
        return { tone: 'warn', text: `Offline${waiting}` };
      case 'error':
        return { tone: 'bad', text: `Sync problem${waiting}` };
      default:
        return { tone: app.updateReady ? 'warn' : 'ok', text: app.updateReady ? 'Update ready' : '' };
    }
  });

  // A long-press on the house switches "show all" (private items show their text) on or off.
  // Android fires contextmenu on a long-press; that counts too, and it never opens a menu.
  const LONG_PRESS_MS = 500;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let pressFired = false;
  function housePressStart(event: PointerEvent) {
    event.preventDefault(); // keeps the keyboard as it is, like the tabs
    pressFired = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(houseLongPress, LONG_PRESS_MS);
  }
  function housePressEnd() {
    clearTimeout(pressTimer);
  }
  function houseLongPress() {
    clearTimeout(pressTimer);
    if (pressFired) return;
    pressFired = true;
    app.toggleShowPrivate();
    navigator.vibrate?.(15);
  }
  function houseClick() {
    if (pressFired) {
      pressFired = false; // the long-press was this tap: it does not also go Home
      return;
    }
    app.showTab('home');
  }
</script>

<!-- A search result: an open item as its row, a ticked-off or faded one with Restore. -->
{#snippet closedRow(item: Item)}
  <li class="closed">
    <span>
      {item.list === 'groceries' ? groceryLabel(item, app.showPrivate) : shownText(item, app.showPrivate)}
      <small>{item.list === 'thoughts' && item.topic ? `${LIST_NAMES.thoughts} › ${item.topic}` : LIST_NAMES[item.list]} · {item.status === 'done' ? 'done' : 'faded'} {formatWhen(item.updatedAt, app.timeZone, app.now)}</small>
    </span>
    <button type="button" aria-label="Restore: {shownText(item, app.showPrivate)}" onclick={() => app.restore(item)}>Restore</button>
  </li>
{/snippet}
{#snippet hit(item: Item)}
  {#if item.status === 'open'}<ItemRow {item} showList />{:else}{@render closedRow(item)}{/if}
{/snippet}

{#snippet page(tab: Tab)}
  {#if !app.ready}
    <!-- local data loads in a few milliseconds; show nothing rather than flash -->
  {:else if tab === 'home'}
    <p class="dayline">{dateLine} · <span>{dayLine(todayCount, nextTime)}</span></p>
    {#if next?.remindAt}
      <button type="button" class="nextup" data-of={next.list} onclick={() => app.open(next)}>
        <span class="top"><span class="label">Next up</span><span class="of">{LIST_NAMES[next.list]}</span></span>
        <span class="what">{itemLabel(next, app.showPrivate)}</span>
        <span class="when"><span class="time">{nextTime}</span><span class="until">{untilText(new Date(next.remindAt), app.now)}</span></span>
      </button>
    {/if}
    {#if home.overdue.length}
      <div class="topic">
        <h2 class="late">Overdue</h2>
        {#if canSnoozeAll}<button type="button" aria-label="Snooze all overdue" onclick={() => (app.snoozeAllOpen = true)}>Snooze all</button>{/if}
      </div>
      <ul>
        {#each home.overdue as item (item.id)}<ItemRow {item} showList />{/each}
      </ul>
    {/if}
    {#if home.today.length}
      {#if !home.overdue.length && canSnoozeAll}
        <div class="topic">
          <h2>Due today</h2>
          <button type="button" aria-label="Snooze all overdue" onclick={() => (app.snoozeAllOpen = true)}>Snooze all</button>
        </div>
      {:else}
        <h2>Due today</h2>
      {/if}
      <ul>
        {#each home.today as item (item.id)}<ItemRow {item} showList />{/each}
      </ul>
    {/if}
    {#if home.starred.length}
      <h2>Starred</h2>
      <ul>
        {#each home.starred as item (item.id)}<ItemRow {item} showList />{/each}
      </ul>
    {/if}
    {#if home.upcoming.length}
      <h2>Coming up</h2>
      <ul>
        {#each home.upcoming as item (item.id)}<ItemRow {item} showList />{/each}
      </ul>
    {/if}
    {#each home.days as day (day.day)}
      <h2>{capitalizeFirst(formatDay(day.day, todayDate))}</h2>
      <ul>
        {#each day.items as item (item.id)}<ItemRow {item} showList />{/each}
      </ul>
    {/each}
    {#if !todayCount && !home.starred.length && !home.upcoming.length && !home.days.length}<p class="empty">Nothing new this week. Whatever you type below shows up here.</p>{/if}
  {:else if tab === 'groceries'}
    {#if groceries.starred.length}
      <h2>Starred</h2>
      <ul>
        {#each groceries.starred as item (item.id)}<ItemRow {item} />{/each}
      </ul>
    {/if}
    {#each groceries.sections as section (section.name)}
      <h2>{section.name}</h2>
      <ul>
        {#each section.items as item (item.id)}<ItemRow {item} />{/each}
      </ul>
    {/each}
    {#if !groceries.sections.length && !groceries.starred.length}<p class="empty">Nothing to buy. Start a line with “g ” to add something.</p>{/if}
    {#if groceries.recent.length}
      <h2>Recent</h2>
      <div class="recent">
        {#each groceries.recent as item (item.id)}
          <button type="button" onclick={() => app.readd(item.id)}><span aria-hidden="true">+</span> {groceryLabel(item, app.showPrivate)}</button>
        {/each}
      </div>
    {/if}
  {:else if tab === 'thoughts'}
    {@const thoughts = thoughtsView(settled)}
    {#each thoughts as group (group.topic?.toLowerCase() ?? '')}
      <div class="topic">
        <h2>{group.topic ?? 'No topic'}</h2>
        <button type="button" aria-label="Talked about {group.topic ?? 'thoughts without a topic'}" onclick={() => app.talkedAbout(group.topic)}>Talked about</button>
      </div>
      <ul>
        {#each group.items as item (item.id)}<ItemRow {item} />{/each}
      </ul>
    {/each}
    {#if !thoughts.length}
      <p class="empty">
        No thoughts yet. Start a line with “{app.settings.prefixes.thoughts} Sam: ” to keep a thought about Sam for later. After that, “Sam: ” is enough.
      </p>
    {/if}
  {:else if tab === 'info'}
    {@const codes = codesView(settled, app.showPrivate)}
    {@const info = infoView(settled)}
    <h2>{CODES}</h2>
    <ul class="codes">
      {#each codes.tiles as tile (tile.item.id)}<CodeTile {tile} />{/each}
    </ul>
    <!-- What has no clear name and code (two codes in one item, a note) is a normal row. -->
    <ul>
      {#each codes.rows as item (item.id)}<ItemRow {item} />{/each}
    </ul>
    {#if !codes.tiles.length && !codes.rows.length}
      <p class="empty hint">
        No codes yet. Type “{app.settings.prefixes.info} bike lock 4821” and it shows up here.
        {#if !info.length}Anything else to look up later: “{app.settings.prefixes.info} Office: printer is on floor 2” keeps it under Office. Info never fades.{/if}
      </p>
    {/if}
    {#each info as group (group.topic?.toLowerCase() ?? '')}
      <h2>{group.topic ?? 'No topic'}</h2>
      <ul>
        {#each group.items as item (item.id)}<ItemRow {item} />{/each}
      </ul>
    {/each}
  {:else}
    {@const list = listItems(settled, tab)}
    <ul>
      {#each list as item (item.id)}<ItemRow {item} />{/each}
    </ul>
    {#if !list.length}
      <p class="empty">Nothing here. Start a line with “{app.settings.prefixes[tab]} ” to file it under {LIST_NAMES[tab]}.</p>
    {/if}
  {/if}
{/snippet}

<div class="shell" data-tab={app.tab}>
  {#if app.cleared}<div class="cleared" data-of={app.cleared} aria-hidden="true"></div>{/if}
  <header>
    <!-- Home is the house at the top left; its badge counts what is overdue or due today. -->
    <!-- Its long-press shows private items; the house is tinted while it does. -->
    <button
      type="button"
      class="home"
      class:reveal={app.showPrivate}
      aria-label={`${todayCount ? `Home, ${todayCount} overdue or due today` : 'Home'}${app.showPrivate ? ', showing private items' : ''}`}
      aria-current={app.tab === 'home' && !app.searching ? 'page' : undefined}
      onpointerdown={housePressStart}
      onpointerup={housePressEnd}
      onpointercancel={housePressEnd}
      onpointerleave={housePressEnd}
      oncontextmenu={(e) => {
        e.preventDefault();
        houseLongPress();
      }}
      onclick={houseClick}
    >
      {#if todayCount}<b aria-hidden="true">{todayCount}</b>{/if}
    </button>
    <h1>{app.searching ? 'Search' : app.tab === 'home' ? 'Home' : LIST_NAMES[app.tab]}</h1>
    <div class="tools">
      <button type="button" class="find" aria-label="Search" aria-pressed={app.searching} onclick={() => (app.searching ? app.focusBox() : app.openSearch())}></button>
      <button type="button" class="status {status.tone}" class:busy={app.syncState === 'syncing'} data-sync={app.syncState} data-waiting={app.waiting} aria-label="Sync status and more" onclick={() => (app.moreOpen = true)}>
        {#if status.text}<span>{status.text}</span>{/if}
        <i aria-hidden="true"></i>
      </button>
    </div>
  </header>

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <main
    onclick={focusOnEmptyTap}
    onpointerdown={pointerDown}
    onpointermove={pointerMove}
    onpointerup={(e) => pointerUp(e)}
    onpointercancel={(e) => pointerUp(e, true)}
  >
    {#if app.ready && app.syncState !== 'unconfigured' && app.pushState === 'off'}
      <div class="banner">
        <span>Reminders can't reach you yet.</span>
        <button type="button" onclick={() => app.enableNotifications()} disabled={app.pushBusy}>Turn on notifications</button>
      </div>
    {/if}
    {#if app.storageError}
      <div class="banner bad" role="alert"><span>{app.storageError}</span></div>
    {/if}
    {#if app.sortingDown && app.settings.llm.enabled}
      {@const notice = downNotice(app.sortingDown, app.items.filter((i) => i.provisional && i.status === 'open').length)}
      <div class="banner" role="alert">
        <span><strong>⚠ {notice.cause}</strong> {notice.effect}</span>
        {#if notice.fix}<a href={notice.fix} target="_blank" rel="noopener">Fix</a>{/if}
      </div>
    {/if}
    <div class="pager" bind:this={pager}>
      {#if found}
        <div class="view">
          {#if !app.query}
            <p class="empty">Type a word to find anything you saved: every list, ticked-off items and the archive.</p>
          {:else}
            {#if answered}
              <section class="answer" aria-label="Answer" aria-live="polite">
                {#if answered.state === 'asking'}
                  <p class="asking">Asking…</p>
                {:else if answered.state === 'none'}
                  <p>Nothing about that in Unforget.</p>
                {:else if answered.state === 'failed'}
                  <p>{answered.why}</p>
                {:else}
                  <p class:say={answered.answer} class:long={(answered.answer?.length ?? 0) > 24}>{answered.answer ?? 'Have a look at:'}</p>
                  <ul>
                    {#each sources as item (item.id)}{@render hit(item)}{/each}
                  </ul>
                {/if}
              </section>
            {:else if isQuestion(app.query)}
              <button type="button" class="ask" onclick={() => void app.ask()}>Ask Unforget <small>or press Enter</small></button>
            {/if}
            <ul>
              {#each found.open as item (item.id)}<ItemRow {item} showList />{/each}
            </ul>
            {#if found.closed.length}
              <h2>Ticked off and archived</h2>
              <ul>
                {#each found.closed as item (item.id)}{@render closedRow(item)}{/each}
              </ul>
            {/if}
            {#if closest.length}
              <h2>Closest matches</h2>
              <ul>
                {#each closest as item (item.id)}{@render hit(item)}{/each}
              </ul>
            {:else if !found.open.length && !found.closed.length && !answered}
              <p class="empty">Nothing found for “{app.query}”.</p>
            {/if}
          {/if}
        </div>
      {:else}
        <!-- Each tab is its own scrolling page; a swipe draws its neighbours beside it. -->
        {#each panels as tab (tab)}
          <div class="view" class:enter={tab === app.tab && app.slide} data-panel={tab} style:--at={place(tab)} style:--from={app.slide} inert={tab !== app.tab}>
            {@render page(tab)}
          </div>
        {/each}
      {/if}
    </div>
  </main>

  <div class="dock">
    {#if app.toast}
      {#key app.toast.key}
        <div class="toast" role="status">
          {#if app.toast.itemId}
            <button type="button" class="toast-text" onclick={() => app.toast?.itemId && app.edit(app.toast.itemId)}>
              {app.toast.text}
              {#if app.toast.warning}<strong>⚠ {app.toast.warning}</strong>{/if}
              <small>{app.toast.hint ?? 'Tap to fix'}</small>
            </button>
          {:else}
            <span class="toast-text">
              {app.toast.text}
              {#if app.toast.warning}<strong>⚠ {app.toast.warning}</strong>{/if}
            </span>
          {/if}
          {#if app.toast.captureId && app.toast.undo}
            {@const captureId = app.toast.captureId}
            {@const locked = app.capturePrivate(captureId)}
            <!-- The lock: make what was just saved private (or public again) in one tap. -->
            <button
              type="button"
              class="lock"
              class:on={locked}
              aria-label="Private"
              aria-pressed={locked}
              onpointerdown={(e) => e.preventDefault()}
              onclick={() => app.setCapturePrivate(captureId, !locked)}><span aria-hidden="true"></span></button
            >
          {/if}
          {#if app.toast.undo}
            <button type="button" class="undo" onpointerdown={(e) => e.preventDefault()} onclick={() => app.toast?.undo?.()}>Undo</button>
          {/if}
        </div>
      {/key}
    {/if}

    <nav aria-label="Lists">
      {#each LISTS as list (list)}
        <button type="button" aria-current={app.tab === list && !app.searching ? 'page' : undefined} onpointerdown={(e) => e.preventDefault()} onclick={() => app.showTab(list)}>
          {LIST_NAMES[list]}
        </button>
      {/each}
    </nav>

    <CaptureBar />
  </div>
</div>

<!-- The sheets' contents are loaded when first opened, so they don't slow down the start.
     They are precached by the service worker, so this works offline too. -->
<Sheet open={app.editing !== null} title="Fix item" onclose={() => (app.editingId = null)} submit={{ form: 'edit-form', label: 'Save' }}>
  {#if app.editing}
    {@const item = app.editing}
    {#await import('./components/EditForm.svelte') then { default: EditForm }}
      {#key item.id}<EditForm {item} />{/key}
    {/await}
  {/if}
</Sheet>

<Sheet open={app.viewing !== null} title={viewTitle} onclose={() => (app.viewingId = null)}>
  {#if app.viewing}
    {@const item = app.viewing}
    {#await import('./components/ItemView.svelte') then { default: ItemView }}
      {#key item.id}<ItemView {item} />{/key}
    {/await}
  {/if}
</Sheet>

<Sheet open={app.snoozing !== null} title="Snooze" onclose={() => (app.snoozingId = null)}>
  {#if app.snoozing}
    {@const item = app.snoozing}
    {#await import('./components/SnoozeForm.svelte') then { default: SnoozeForm }}
      {#key item.id}<SnoozeForm {item} />{/key}
    {/await}
  {/if}
</Sheet>

<Sheet open={app.snoozeAllOpen} title="Snooze all" onclose={() => (app.snoozeAllOpen = false)}>
  {#if app.snoozeAllOpen}
    {#await import('./components/SnoozeAll.svelte') then { default: SnoozeAll }}<SnoozeAll />{/await}
  {/if}
</Sheet>

<Sheet open={app.moreOpen} title="Unforget" onclose={() => (app.moreOpen = false)}>
  {#await import('./components/More.svelte') then { default: More }}<More />{/await}
</Sheet>

<Sheet open={app.settingsOpen} title="Settings" onclose={() => (app.settingsOpen = false)}>
  {#await import('./components/SettingsForm.svelte') then { default: SettingsForm }}<SettingsForm />{/await}
</Sheet>

<Sheet open={app.archiveOpen} title="Archive" onclose={() => (app.archiveOpen = false)}>
  {#await import('./components/Archive.svelte') then { default: Archive }}<Archive />{/await}
</Sheet>

<style>
  /* "Glow": quiet glass panels, and the box is the one thing that glows. */
  :global(:root) {
    color-scheme: light dark;
    --bg: #edf0f7;
    --surface: #ffffff;
    --fg: #0a1124;
    --muted: #56607a;
    --line: #d9deea;
    --accent: #3d55e6;
    --on-accent: #ffffff;
    --ok: #10a36f;
    --warn: #a15c00;
    --bad: #c81e42;
    --star: #b87400;
    --star-bg: rgb(255 190 60 / 0.16);
    /* glass, glow and pills */
    --panel: rgb(255 255 255 / 0.78);
    --panel-line: rgb(20 30 60 / 0.07);
    --ring: #9aa3b8;
    --g1: #4e7bff;
    --g2: #9a5cff;
    --g3: #12c2b0;
    --glow: rgb(110 100 255 / 0.22);
    --pool: rgb(120 110 255 / 0.16);
    --field: #ffffff;
    --chip: rgb(78 123 255 / 0.12);
    --chip-ink: #2f4fcf;
    --late-chip: rgb(200 30 66 / 0.1);
    --seg: rgb(255 255 255 / 0.7);
    --seg-on: #ffffff;
    /* one colour per list, for the dots on Home */
    --c-work: #06b6d4;
    --c-personal: #a35cff;
    --c-groceries: #10b981;
    --c-thoughts: #f59e0b;
    --c-info: #f43f5e;
    /* the magnifier, drawn in CSS (as a mask), in the header and in the box while searching */
    --magnifier: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.3' stroke-linecap='round'%3E%3Ccircle cx='10.5' cy='10.5' r='6.5'/%3E%3Cpath d='m15.5 15.5 5 5'/%3E%3C/svg%3E");
    /* the lock of a private item: on its row, and in the toast to make a capture private */
    --lock: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='10.5' width='14' height='10' rx='2.2'/%3E%3Cpath d='M8.2 10.5V7.6a3.8 3.8 0 0 1 7.6 0v2.9'/%3E%3C/svg%3E");
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 17px;
    line-height: 1.4;
    -webkit-text-size-adjust: 100%;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --bg: #060914;
      --surface: #0f1426;
      --fg: #eaf0ff;
      --muted: #8e9ab8;
      --line: #1e2538;
      --accent: #8c9bff;
      --on-accent: #060914;
      --ok: #34e3a0;
      --warn: #f0b354;
      --bad: #ff7088;
      --star: #ffc65c;
      --star-bg: rgb(255 198 92 / 0.08);
      --panel: rgb(255 255 255 / 0.045);
      --panel-line: rgb(255 255 255 / 0.07);
      --ring: #56617d;
      --glow: rgb(110 120 255 / 0.45);
      --pool: rgb(100 90 255 / 0.2);
      --field: #0b1022;
      --chip: rgb(91 140 255 / 0.16);
      --chip-ink: #a9c0ff;
      --late-chip: rgb(255 92 120 / 0.14);
      --seg: rgb(255 255 255 / 0.06);
      --seg-on: rgb(255 255 255 / 0.13);
    }
  }
  :global(html),
  :global(body) {
    height: 100%;
    margin: 0;
    background: var(--bg);
    color: var(--fg);
    overscroll-behavior: none;
  }
  :global(button) {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }
  :global(button:focus-visible),
  :global(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .shell {
    height: 100dvh;
    max-width: 40rem;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    position: relative;
    isolation: isolate;
    /* the glow below is wider than the screen; never let it make the page scroll sideways */
    overflow: clip;
  }
  /* The glow takes the colour of the open tab. Home keeps the blue/purple from :root;
     Work is cyan so it can't be mistaken for Home. */
  .shell[data-tab='work'] {
    --g1: #0891b2;
    --g2: #06b6d4;
    --g3: #2dd4bf;
    --glow: rgb(6 182 212 / 0.24);
    --pool: rgb(6 182 212 / 0.15);
    --chip: rgb(6 182 212 / 0.13);
    --chip-ink: #0b6b80;
  }
  .shell[data-tab='personal'] {
    --g1: #9a5cff;
    --g2: #e05cf0;
    --g3: #ff7ab0;
    --glow: rgb(170 90 255 / 0.22);
    --pool: rgb(170 90 255 / 0.15);
    --chip: rgb(154 92 255 / 0.12);
    --chip-ink: #7428d0;
  }
  .shell[data-tab='groceries'] {
    --g1: #10b981;
    --g2: #06b6d4;
    --g3: #a3e635;
    --glow: rgb(16 185 129 / 0.24);
    --pool: rgb(16 185 129 / 0.15);
    --chip: rgb(16 185 129 / 0.13);
    --chip-ink: #047857;
  }
  .shell[data-tab='thoughts'] {
    --g1: #f59e0b;
    --g2: #f97316;
    --g3: #facc15;
    --glow: rgb(245 140 11 / 0.24);
    --pool: rgb(245 150 11 / 0.15);
    --chip: rgb(245 158 11 / 0.14);
    --chip-ink: #a05a00;
  }
  .shell[data-tab='info'] {
    --g1: #f43f5e;
    --g2: #fb7185;
    --g3: #f59e0b;
    --glow: rgb(244 63 94 / 0.22);
    --pool: rgb(244 63 94 / 0.14);
    --chip: rgb(244 63 94 / 0.12);
    --chip-ink: #be123c;
  }
  @media (prefers-color-scheme: dark) {
    .shell[data-tab='info'] {
      --glow: rgb(244 63 94 / 0.42);
      --pool: rgb(244 63 94 / 0.18);
      --chip: rgb(244 63 94 / 0.16);
      --chip-ink: #fda4af;
    }
    .shell[data-tab='work'] {
      --glow: rgb(6 182 212 / 0.42);
      --pool: rgb(6 182 212 / 0.18);
      --chip: rgb(6 182 212 / 0.16);
      --chip-ink: #67e8f9;
    }
    .shell[data-tab='personal'] {
      --glow: rgb(170 90 255 / 0.45);
      --pool: rgb(170 90 255 / 0.2);
      --chip: rgb(170 90 255 / 0.17);
      --chip-ink: #d6b3ff;
    }
    .shell[data-tab='groceries'] {
      --glow: rgb(16 200 140 / 0.45);
      --pool: rgb(16 185 129 / 0.2);
      --chip: rgb(16 185 129 / 0.16);
      --chip-ink: #6ee7b7;
    }
    .shell[data-tab='thoughts'] {
      --glow: rgb(245 150 11 / 0.42);
      --pool: rgb(245 150 11 / 0.18);
      --chip: rgb(245 158 11 / 0.16);
      --chip-ink: #ffc56b;
    }
  }
  /* Light from the box pools up behind the bottom of the screen. */
  .shell::after {
    content: '';
    position: absolute;
    z-index: -1;
    left: -20%;
    right: -20%;
    bottom: -7rem;
    height: 27rem;
    background: radial-gradient(closest-side, var(--pool), transparent);
    pointer-events: none;
  }
  header {
    flex: none;
    display: flex;
    align-items: center;
    padding: max(0.6rem, env(safe-area-inset-top)) 0.25rem 0 0.45rem;
  }
  h1 {
    flex: 1;
    min-width: 0;
    font-size: 1.65rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 0 0.45rem;
  }
  /* The house: Home. It glows in the tab colour while Home is open. */
  .home {
    position: relative;
    flex: none;
    width: 3rem;
    height: 3rem;
    border: 0;
    background: none;
    color: var(--muted);
    display: grid;
    place-items: center;
  }
  .home::before {
    content: '';
    width: 1.5rem;
    height: 1.5rem;
    background: currentColor;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 11.2 12 4l8.5 7.2'/%3E%3Cpath d='M6 9.6V20h4.4v-5.6h3.2V20H18V9.6'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }
  .home[aria-current] {
    color: var(--chip-ink);
  }
  .home {
    -webkit-touch-callout: none;
    user-select: none;
  }
  /* "Show all" is on: the house takes Info's rose, so it is easy to notice and switch off. */
  .home.reveal {
    color: var(--c-info);
  }
  .home.reveal::before {
    filter: drop-shadow(0 0 0.45rem var(--c-info));
  }
  .home[aria-current]::before {
    filter: drop-shadow(0 0 0.4rem var(--glow));
  }
  .home b {
    position: absolute;
    top: 0.15rem;
    right: -0.15rem;
    box-sizing: border-box;
    box-shadow: 0 0 0 2px var(--bg);
    display: grid;
    place-items: center;
    min-width: 1.1rem;
    height: 1.1rem;
    padding: 0 0.28rem;
    font-size: 0.66rem;
    border-radius: 0.55rem;
    background: linear-gradient(135deg, var(--g1), var(--g2));
    color: #fff;
  }
  .tools {
    display: flex;
    align-items: center;
  }
  .find {
    width: 3rem;
    height: 3rem;
    border: 0;
    background: none;
    color: var(--muted);
    display: grid;
    place-items: center;
  }
  .find::before {
    content: '';
    width: 1.3rem;
    height: 1.3rem;
    background: currentColor;
    mask: var(--magnifier) center / contain no-repeat;
  }
  .find[aria-pressed='true'] {
    color: var(--chip-ink);
  }
  .status {
    height: 3rem;
    min-width: 3rem;
    padding: 0 0.85rem;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: 0.85rem;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .status i {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    color: var(--ok);
    background: currentColor;
    box-shadow: 0 0 0.6rem currentColor;
  }
  .status.warn i {
    color: var(--warn);
  }
  .status.bad i {
    color: var(--bad);
  }
  .status.busy i {
    animation: pulse 1s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.3;
    }
  }
  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    /* clip, not hidden: the neighbouring tabs beside the page must never be scrolled into view */
    overflow: clip;
    /* Up/down scrolls; sideways is ours (swipe between tabs). */
    touch-action: pan-y;
    /* the list fades out just above the tabs */
    mask-image: linear-gradient(to bottom, #000 calc(100% - 1.5rem), transparent);
  }
  /* The tabs lie side by side; a swipe moves this whole strip with the finger. */
  .pager {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  /* One tab: it scrolls up and down by itself, and sits `--at` screens to the side. */
  .view {
    position: absolute;
    inset: 0 calc(var(--at, 0) * -100%) 0 calc(var(--at, 0) * 100%);
    overflow-x: hidden;
    overflow-y: auto;
    touch-action: pan-y;
    padding: 0 0.85rem 1.75rem;
  }
  /* Each section is one glass panel. No blur: nothing scrolls behind it, so it would cost
     scrolling speed for nothing. */
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    background: var(--panel);
    border: 1px solid var(--panel-line);
    border-radius: 1.3rem;
    overflow: hidden;
  }
  ul:not(:has(li)) {
    display: none;
  }
  .view > ul:first-child {
    margin-top: 0.75rem;
  }
  /* Codes: two tiles next to each other, all as tall as the tallest; a long one takes a whole row. */
  .codes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: 1fr;
    grid-auto-flow: row dense;
    gap: 0.55rem;
    border: 0;
    border-radius: 0;
    background: none;
    overflow: visible; /* room for the focus ring around a tile */
  }
  .codes:has(:global(li)) + ul {
    margin-top: 0.55rem;
  }
  h2 {
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--muted);
    margin: 1rem 0.5rem 0.45rem;
  }
  h2.late {
    color: var(--bad);
  }
  .empty {
    color: var(--muted);
    padding: 1.5rem 0.5rem;
    margin: 0;
  }
  /* right under its heading */
  .hint {
    padding-top: 0.15rem;
  }
  .topic {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .topic h2 {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .topic button {
    flex: none;
    min-height: 2.75rem;
    margin-top: 0.5rem;
    padding: 0 0.9rem;
    border-radius: 1.4rem;
    border: 1px solid var(--panel-line);
    background: var(--panel);
    color: var(--muted);
    font: inherit;
    font-size: 0.85rem;
  }
  /* Ticked-off and faded search results: the full text, and a button to put it back. */
  /* "Ask Unforget": the answer above the results, and the button that asks. */
  .answer {
    margin: 0 0 0.9rem;
    padding: 0.75rem 0.25rem 0.25rem;
    border-radius: 1.1rem;
    border: 1px solid var(--g2);
    background: var(--panel);
    box-shadow: 0 0 1.2rem -0.5rem var(--glow);
  }
  .view > .answer:first-child,
  .view > .ask:first-child {
    margin-top: 0.75rem;
  }
  .answer p {
    margin: 0 0.75rem 0.5rem;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .answer p.say {
    color: var(--fg);
    font-size: 1.35rem;
    font-weight: 650;
    line-height: 1.25;
    user-select: text;
  }
  /* a sentence, not a code */
  .answer p.say.long {
    font-size: 1.05rem;
    font-weight: 600;
  }
  .answer ul {
    margin: 0 0.5rem 0 0;
    border: 0;
    background: none;
    box-shadow: none;
  }
  .asking {
    animation: asking 1.1s ease-in-out infinite alternate;
  }
  @keyframes asking {
    to {
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .asking {
      animation: none;
    }
  }
  .ask {
    display: block;
    width: 100%;
    min-height: 2.75rem;
    margin: 0 0 0.9rem;
    padding: 0.6rem 1rem;
    border-radius: 1.1rem;
    border: 1px solid var(--g2);
    background: var(--panel);
    color: var(--fg);
    font: inherit;
    font-weight: 600;
    text-align: left;
  }
  .ask small {
    color: var(--muted);
    font-weight: 400;
    margin-left: 0.4rem;
  }
  .closed {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.4rem 0.55rem 1rem;
  }
  .closed + .closed {
    border-top: 1px solid var(--panel-line);
  }
  .closed span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--muted);
  }
  .closed small {
    display: block;
    font-size: 0.78rem;
  }
  .closed button {
    flex: none;
    min-height: 2.75rem;
    padding: 0 0.9rem;
    border-radius: 1.4rem;
    border: 1px solid var(--panel-line);
    background: none;
    color: var(--fg);
    font: inherit;
    font-size: 0.85rem;
  }
  .recent {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0 0.1rem;
  }
  .recent button {
    min-height: 2.6rem;
    padding: 0 0.9rem 0 0.75rem;
    border-radius: 1.3rem;
    border: 1px solid var(--panel-line);
    background: var(--panel);
    color: var(--fg);
    font: inherit;
    font-size: 0.9rem;
  }
  .recent span {
    color: var(--g1);
    font-weight: 700;
  }
  .dock {
    flex: none;
    position: relative;
    padding: 0.35rem 0.75rem calc(0.5rem + env(safe-area-inset-bottom));
  }
  /* Tabs: a glass pill, the open tab a lighter segment. */
  nav {
    display: flex;
    padding: 0.25rem;
    margin-bottom: 0.6rem;
    border-radius: 1.6rem;
    background: var(--seg);
    border: 1px solid var(--panel-line);
  }
  nav button {
    flex: 1 1 auto;
    min-width: 0;
    height: 2.6rem;
    padding: 0 0.3rem;
    border: 0;
    border-radius: 1.3rem;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: 0.83rem;
    white-space: nowrap;
  }
  nav button[aria-current] {
    background: var(--seg-on);
    color: var(--chip-ink);
    font-weight: 600;
    box-shadow:
      0 0 0.9rem -0.25rem var(--glow),
      inset 0 0 0 1px color-mix(in srgb, var(--g1) 45%, transparent);
  }
  .toast {
    position: absolute;
    left: 0.75rem;
    right: 0.75rem;
    bottom: calc(100% + 0.4rem);
    display: flex;
    align-items: stretch;
    background: color-mix(in srgb, var(--fg) 94%, transparent);
    color: var(--bg);
    border-radius: 1.2rem;
    box-shadow: 0 14px 40px rgb(0 0 0 / 0.3);
    overflow: hidden;
    animation: rise 0.16s ease-out;
  }
  @keyframes rise {
    from {
      transform: translateY(0.5rem);
      opacity: 0;
    }
  }
  .toast-text {
    flex: 1;
    min-width: 0;
    padding: 0.7rem 0.9rem;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .toast-text strong {
    display: block;
    font-size: 0.85rem;
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex: none;
    margin: 0.5rem 0.85rem 0;
    padding: 0.6rem 0.6rem 0.6rem 0.9rem;
    border-radius: 1.1rem;
    border: 1.5px solid var(--warn);
    background: var(--panel);
    font-size: 0.92rem;
  }
  .banner.bad {
    border-color: var(--bad);
    color: var(--bad);
    font-weight: 600;
  }
  /* After a tab tap (not a swipe) the new tab slides in a little from its side. */
  .view.enter {
    animation: slide 0.16s ease-out;
  }
  @keyframes slide {
    from {
      transform: translateX(calc(var(--from) * 1.5rem));
      opacity: 0.4;
    }
  }
  .banner a {
    display: grid;
    place-items: center;
    text-decoration: none;
  }
  .banner a,
  .banner button {
    flex: none;
    min-height: 2.75rem;
    padding: 0 0.9rem;
    border-radius: 1.4rem;
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
    font: inherit;
    font-weight: 600;
  }
  .toast-text small {
    display: block;
    opacity: 0.65;
    font-size: 0.78rem;
  }
  .lock {
    flex: none;
    width: 3.2rem;
    border: 0;
    border-left: 1px solid color-mix(in srgb, var(--bg) 25%, transparent);
    background: none;
    color: inherit;
    display: grid;
    place-items: center;
  }
  .lock span {
    width: 1.15rem;
    height: 1.15rem;
    background: currentColor;
    opacity: 0.6;
    mask: var(--lock) center / contain no-repeat;
  }
  .lock.on {
    background: color-mix(in srgb, var(--bg) 14%, transparent);
  }
  .lock.on span {
    opacity: 1;
  }
  .undo {
    flex: none;
    min-width: 4.5rem;
    border: 0;
    border-left: 1px solid color-mix(in srgb, var(--bg) 25%, transparent);
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 650;
  }
  /* Home: the day in one line, and the next timed thing as a large card */
  .dayline {
    margin: 0.1rem 0.5rem 0.8rem;
    color: var(--muted);
    font-size: 0.95rem;
  }
  .dayline span {
    color: var(--fg);
  }
  .nextup {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    width: 100%;
    margin: 0 0 0.4rem;
    padding: 1.05rem 1.2rem 1.15rem;
    text-align: left;
    font: inherit;
    color: var(--fg);
    border: 1.5px solid transparent;
    border-radius: 1.6rem;
    background:
      linear-gradient(var(--field), var(--field)) padding-box,
      linear-gradient(120deg, var(--g1), var(--g2), var(--g3)) border-box;
    box-shadow: 0 0 2rem var(--glow);
  }
  .nextup .top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .nextup .label {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--chip-ink);
  }
  .nextup .of {
    font-size: 0.85rem;
    color: var(--muted);
  }
  .nextup .of::before {
    content: '';
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    margin-right: 0.4rem;
    border-radius: 50%;
    background: var(--own, var(--accent));
  }
  .nextup[data-of='work'] {
    --own: var(--c-work);
  }
  .nextup[data-of='personal'] {
    --own: var(--c-personal);
  }
  .nextup[data-of='groceries'] {
    --own: var(--c-groceries);
  }
  .nextup[data-of='thoughts'] {
    --own: var(--c-thoughts);
  }
  .nextup .what {
    font-size: 1.6rem;
    line-height: 1.2;
    font-weight: 650;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .nextup .when {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
  }
  .nextup .time {
    font-size: 2.4rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }
  .nextup .until {
    font-size: 1.1rem;
    color: var(--chip-ink);
  }
  /* one slow glow in the list's colour when its last row is ticked off */
  .cleared {
    position: fixed;
    inset: 0;
    z-index: 5;
    pointer-events: none;
    background: radial-gradient(120% 70% at 50% 100%, color-mix(in srgb, var(--own, var(--accent)) 55%, transparent), transparent 70%);
    opacity: 0;
    animation: cleared 1.7s ease-in-out;
  }
  .cleared[data-of='work'] {
    --own: var(--c-work);
  }
  .cleared[data-of='personal'] {
    --own: var(--c-personal);
  }
  .cleared[data-of='groceries'] {
    --own: var(--c-groceries);
  }
  .cleared[data-of='thoughts'] {
    --own: var(--c-thoughts);
  }
  @keyframes cleared {
    35% {
      opacity: 0.8;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .cleared {
      display: none;
    }
    .view.enter,
    .toast,
    .status.busy i {
      animation: none;
    }
  }
</style>

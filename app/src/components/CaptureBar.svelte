<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { KeyboardWatch } from '../lib/keyboard';
  import { HOLD_MS, canListen, listen, type Outcome, type SpeechLang } from '../lib/speech';

  let input: HTMLInputElement;
  const speech = canListen();
  /** The language being listened to, or null when not listening. */
  let listening = $state<SpeechLang | null>(null);
  let stopListening: (() => void) | null = null;
  /** The mic has been held long enough for English. */
  let held = $state(false);
  let pressedAt: number | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;

  // The app opens on Home without the keyboard: you read first, and tap the box to type.
  onMount(() => {
    app.focusBox = () => input.focus();
    app.restoreText = (value) => {
      if (!app.boxText) app.boxText = value;
    };
    app.bootMs = Math.round(performance.now());
    // Leaving the app with an empty box lets go of it, so coming back does not bring the
    // keyboard up by itself. Half-typed text keeps the box, to carry on where you were.
    const leave = () => {
      if (document.visibilityState !== 'hidden') return;
      stopListening?.(); // leaving while speaking saves what was heard
      if (!app.boxText.trim()) input.blur();
    };
    document.addEventListener('visibilitychange', leave);

    // Closing the keyboard with the back gesture leaves the box focused, and Android then
    // brings the keyboard back on the next tap (a tab, the title, anything). So a touch
    // outside the box lets go of it while the keyboard is closed. While the keyboard is up,
    // tabs and the send button keep the box (their pointerdown is cancelled), as before.
    const keyboard = new KeyboardWatch();
    const measure = () => {
      const { width, height } = viewSize();
      keyboard.see(width, height);
    };
    const touch = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || document.activeElement !== input || event.target === input) return;
      const { width, height } = viewSize();
      if (!keyboard.open(width, height)) input.blur();
    };
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    document.addEventListener('pointerdown', touch, true);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      document.removeEventListener('pointerdown', touch, true);
      stopListening?.();
    };
  });

  /** The visible size in page pixels, ignoring pinch zoom. */
  function viewSize() {
    const v = window.visualViewport;
    return { width: document.documentElement.clientWidth, height: v ? v.height * v.scale : window.innerHeight };
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (listening) return;
    // In search, Enter only closes the keyboard, so the results can be read.
    if (app.searching) return input.blur();
    const value = app.boxText;
    if (!value.trim()) return;
    app.boxText = '';
    // On a touch screen the keyboard closes after a capture, so the toast and the list are in
    // view (Jesse, 14 Dec). With a real keyboard the box keeps focus for the next one.
    if (navigator.maxTouchPoints > 0) input.blur();
    else input.focus();
    void app.capture(value, 'typed');
  }

  // "?" at the start turns the box into search; the rest of the text is the query.
  function typed(event: Event) {
    const value = (event.currentTarget as HTMLInputElement).value;
    if (!app.searching && value.startsWith('?')) app.openSearch(value.slice(1).trimStart());
  }

  function key(event: KeyboardEvent) {
    if (event.key === 'Escape' && app.searching) {
      event.preventDefault();
      app.closeSearch();
    }
  }

  // The mic: a tap listens in Dutch, a long-press in English. Listening starts when the finger
  // lifts (a long touch on Android never becomes a click). Tapping it while listening stops
  // and saves what was heard; so do a few seconds of silence. The box keeps or leaves focus
  // as it was.
  function press(event: PointerEvent) {
    event.preventDefault(); // keeps the keyboard as it is
    pressedAt = performance.now();
    clearTimeout(holdTimer);
    if (!listening)
      holdTimer = setTimeout(() => {
        held = true;
        navigator.vibrate?.(15);
      }, HOLD_MS);
  }

  function letGo() {
    clearTimeout(holdTimer);
    held = false;
    pressedAt = null;
  }

  function release() {
    if (pressedAt === null) return;
    const long = performance.now() - pressedAt >= HOLD_MS;
    letGo();
    toggle(long ? 'en-US' : 'nl-NL');
  }

  function toggle(lang: SpeechLang) {
    if (listening) {
      stopListening?.();
      return;
    }
    listening = lang;
    app.boxText = '';
    const stop = listen(
      lang,
      (heard) => {
        app.boxText = heard;
        requestAnimationFrame(() => (input.scrollLeft = input.scrollWidth)); // the newest words in view
      },
      finish,
    );
    if (listening) stopListening = stop;
  }

  function finish(result: Outcome) {
    listening = null;
    stopListening = null;
    app.boxText = result.keep ?? '';
    if (result.say) app.say(result.say, result.warning);
    if (result.save) void app.capture(result.save, 'typed', { spoken: true });
  }
</script>

<form onsubmit={submit} class:searching={app.searching} role={app.searching ? 'search' : undefined}>
  <input
    bind:this={input}
    bind:value={app.boxText}
    oninput={typed}
    onkeydown={key}
    type="text"
    enterkeyhint={app.searching ? 'search' : 'send'}
    autocomplete="off"
    autocapitalize={app.searching ? 'off' : 'sentences'}
    placeholder={listening ? `Listening (${listening === 'en-US' ? 'English' : 'Dutch'})…` : app.searching ? 'Search everything' : 'Type anything, press enter'}
    readonly={!!listening}
    aria-label={app.searching ? 'Search' : 'Capture'}
  />
  {#if app.searching}
    <!-- pointerdown is cancelled so closing search leaves the keyboard as it is -->
    <button type="button" class="close" aria-label="Close search" onpointerdown={(e) => e.preventDefault()} onclick={() => app.closeSearch()}></button>
  {:else if speech && (listening || !app.boxText.trim())}
    <!-- one element for mic and stop, so the tap that starts listening can't also stop it -->
    <button
      type="button"
      class="mic"
      class:listening
      class:held
      aria-label={listening ? 'Stop listening' : 'Speak (hold for English)'}
      onpointerdown={press}
      onpointerup={release}
      onpointercancel={letGo}
      onpointerleave={letGo}
      onclick={(e) => e.detail === 0 && toggle('nl-NL')}
      oncontextmenu={(e) => e.preventDefault()}
    >
      <!-- the mic and stop icons are drawn in CSS, which the JavaScript budget does not count -->
      {#if held}<span aria-hidden="true">EN</span>{/if}
    </button>
  {:else}
    <!-- pointerdown is cancelled so tapping the button never closes the keyboard -->
    <button type="submit" aria-label="Save" disabled={!app.boxText.trim()} onpointerdown={(e) => e.preventDefault()}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 19V6m0 0-6 6m6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </button>
  {/if}
</form>

<style>
  /* The signature of the design: the box has a gradient edge and a soft glow, which gets
     brighter while you type (that is also its focus indicator). */
  form {
    display: flex;
    align-items: center;
    height: 3.45rem;
    padding: 0 0.3rem 0 0;
    border-radius: 1.75rem;
    border: 1.5px solid transparent;
    background:
      linear-gradient(var(--field), var(--field)) padding-box,
      linear-gradient(100deg, var(--g1), var(--g2) 55%, var(--g3)) border-box;
    box-shadow:
      0 0 1.6rem var(--glow),
      0 0.7rem 2.4rem -0.6rem var(--glow);
    transition: box-shadow 0.2s;
  }
  form:focus-within {
    box-shadow:
      0 0 2.2rem var(--glow),
      0 0 0.9rem var(--glow),
      0 0.7rem 2.4rem -0.6rem var(--glow);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 0.5rem 0 1.15rem;
    border: 0;
    border-radius: 1.75rem;
    background: none;
    color: inherit;
    font: inherit;
  }
  input:focus {
    outline: none;
  }
  input::placeholder {
    color: var(--muted);
  }
  button {
    flex: none;
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 50%;
    border: 0;
    background: linear-gradient(135deg, var(--g1), var(--g2));
    color: #fff;
    box-shadow: 0 0.25rem 1rem var(--glow);
    display: grid;
    place-items: center;
  }
  button:disabled {
    opacity: 0.4;
    box-shadow: none;
  }
  /* In search the box shows a magnifier on the left and a ✕ on the right, both drawn in CSS. */
  .searching::before {
    content: '';
    flex: none;
    width: 1.15rem;
    height: 1.15rem;
    margin-left: 1.05rem;
    background: var(--muted);
    mask: var(--magnifier) center / contain no-repeat;
  }
  .searching input {
    padding-left: 0.6rem;
  }
  .close {
    background: none;
    color: var(--muted);
    box-shadow: none;
  }
  .close::before {
    content: '';
    width: 18px;
    height: 18px;
    background: currentColor;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.4' stroke-linecap='round'%3E%3Cpath d='M6 6l12 12M18 6 6 18'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }
  .mic {
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    font-size: 0.85rem;
    font-weight: 700;
  }
  .mic::before {
    content: '';
    width: 22px;
    height: 22px;
    background: currentColor;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round'%3E%3Crect x='9' y='3' width='6' height='11' rx='3'/%3E%3Cpath d='M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }
  .held::before {
    content: none;
  }
  .listening::before {
    width: 14px;
    height: 14px;
    border-radius: 3px;
    mask: none;
  }
  .listening {
    animation: speaking 1.2s ease-in-out infinite alternate;
  }
  @keyframes speaking {
    to {
      box-shadow:
        0 0 0 0.45rem var(--glow),
        0 0 1.6rem var(--glow);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    form {
      transition: none;
    }
    .listening {
      animation: none;
      box-shadow: 0 0 0 0.3rem var(--glow);
    }
  }
</style>

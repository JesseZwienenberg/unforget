<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { KeyboardWatch } from '../lib/keyboard';

  let text = $state('');
  let input: HTMLInputElement;

  // The app opens on Home without the keyboard: you read first, and tap the box to type.
  onMount(() => {
    app.focusBox = () => input.focus();
    app.restoreText = (value) => {
      if (!text) text = value;
    };
    app.bootMs = Math.round(performance.now());
    // Leaving the app with an empty box lets go of it, so coming back does not bring the
    // keyboard up by itself. Half-typed text keeps the box, to carry on where you were.
    const leave = () => {
      if (document.visibilityState === 'hidden' && !text.trim()) input.blur();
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
    };
  });

  /** The visible size in page pixels, ignoring pinch zoom. */
  function viewSize() {
    const v = window.visualViewport;
    return { width: document.documentElement.clientWidth, height: v ? v.height * v.scale : window.innerHeight };
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const value = text;
    if (!value.trim()) return;
    text = '';
    input.focus();
    void app.capture(value, 'typed');
  }
</script>

<form onsubmit={submit}>
  <input
    bind:this={input}
    bind:value={text}
    type="text"
    enterkeyhint="send"
    autocomplete="off"
    autocapitalize="sentences"
    placeholder="Type anything, press enter"
    aria-label="Capture"
  />
  <!-- pointerdown is cancelled so tapping the button never closes the keyboard -->
  <button type="submit" aria-label="Save" disabled={!text.trim()} onpointerdown={(e) => e.preventDefault()}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 19V6m0 0-6 6m6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
</form>

<style>
  form {
    display: flex;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem calc(0.6rem + env(safe-area-inset-bottom));
  }
  input {
    flex: 1;
    min-width: 0;
    height: 3rem;
    padding: 0 1.1rem;
    border-radius: 1.5rem;
    border: 1.5px solid var(--line);
    background: var(--surface);
    color: inherit;
    font: inherit;
  }
  input:focus {
    outline: none;
    border-color: var(--accent);
  }
  input::placeholder {
    color: var(--muted);
  }
  button {
    flex: none;
    width: 3rem;
    height: 3rem;
    border-radius: 50%;
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
    display: grid;
    place-items: center;
  }
  button:disabled {
    opacity: 0.35;
  }
</style>

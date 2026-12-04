// End-to-end check of speaking a capture, in real Chrome on the production build, with a
// stand-in for Chrome's speech recogniser that the test drives: a tap listens in Dutch, a
// long-press in English, the words show in the box, listening carries on when Chrome ends a
// session by itself and stops after a silence, the words are saved, and problems are
// explained. `npm run e2e -w app`.
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: 'silent' });
const url = 'http://localhost:4173/unforget/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
let failed = false;

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
  await context.addInitScript(() => {
    window.__made = [];
    // Chrome's own recogniser can't be replaced by plain assignment.
    const Fake = class {
      constructor() {
        window.__made.push(this);
      }
      start() {
        this.started = true;
      }
      stop() {
        this.stopped = true;
        setTimeout(() => this.onend?.(), 20);
      }
      abort() {
        this.onend?.();
      }
    };
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: Fake, configurable: true, writable: true });
    Object.defineProperty(window, 'SpeechRecognition', { value: Fake, configurable: true, writable: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);

  const box = page.getByLabel('Capture', { exact: true });
  const mic = page.getByRole('button', { name: 'Speak (hold for English)' });
  const stop = page.getByRole('button', { name: 'Stop listening' });
  const toast = page.getByRole('status');
  const focused = () => box.evaluate((el) => el === document.activeElement);
  /** Drives the recogniser Chrome would be running now. */
  const recogniser = (fn, arg) => page.evaluate(([body, a]) => new Function('r', 'a', body)(window.__made.at(-1), a), [fn, arg]);
  const hear = (words) => recogniser('r.onresult({ results: a.map((t) => [{ transcript: t }]) })', words);
  const end = () => recogniser('r.onend()');

  // A tap listens in Dutch; the words show in the box.
  await mic.tap();
  await stop.waitFor();
  if ((await box.getAttribute('placeholder')) !== 'Listening (Dutch)…') throw new Error('no Dutch listening hint');
  if ((await recogniser('return [r.lang, r.started, r.continuous]')).join() !== 'nl-NL,true,true') throw new Error('did not start Dutch, continuous listening');
  if (await focused()) throw new Error('the mic took the box: the keyboard would open');
  await hear(['bel de']);
  if ((await box.inputValue()) !== 'bel de') throw new Error('the words so far are not in the box');
  await hear(['bel de tandarts']);
  // Chrome ends the session after a pause (Android does): listening carries on in a new one.
  const sessions = await page.evaluate(() => window.__made.length);
  await end();
  await page.waitForFunction((n) => window.__made.length === n + 1 && window.__made.at(-1).started, sessions);
  if ((await stop.count()) !== 1) throw new Error('a pause ended listening');
  const second = 'en daarna wil ik Annika vragen hoe haar presentatie op het werk ging';
  await hear([second]);
  if ((await box.inputValue()) !== `bel de tandarts ${second}`) throw new Error('the second session was not added to the first');
  await page.waitForFunction(() => document.querySelector('input[aria-label="Capture"]').scrollLeft > 0);
  // Four seconds without new words: listening stops and the words are saved.
  await page.getByLabel(/^Mark done: bel de tandarts en daarna/i).waitFor({ timeout: 8000 });
  if (!(await recogniser('return r.stopped'))) throw new Error('the silence did not stop the recogniser');
  await toast.getByRole('button', { name: 'Undo' }).waitFor();
  if ((await box.inputValue()) !== '') throw new Error('the box was not emptied after saving');
  await mic.waitFor();

  // Saved as spoken, so the sorter also puts right misheard words; a typed capture is not.
  await box.fill('p getypt');
  await box.press('Enter');
  await page.getByLabel(/^Mark done: getypt/i).waitFor();
  const flags = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('unforget');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('captures').objectStore('captures').getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            open.result.close();
            resolve(Object.fromEntries(all.result.map((c) => [c.text.split(' ')[0], c.spoken ?? 'absent'])));
          };
        };
      }),
  );
  if (flags.bel !== true || flags.p !== 'absent') throw new Error(`spoken flags wrong: ${JSON.stringify(flags)}`);

  // A long-press listens in English; "EN" shows once it has been held long enough. A real
  // touch, so Chrome's long-press gesture (which never ends in a click) is part of the test.
  const cdp = await context.newCDPSession(page);
  const spot = await mic.boundingBox();
  const finger = [{ x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger });
  await mic.getByText('EN').waitFor({ timeout: 2000 });
  await page.waitForTimeout(600); // past Chrome's long-press, which opens the context menu
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await stop.waitFor();
  if ((await box.getAttribute('placeholder')) !== 'Listening (English)…') throw new Error('no English listening hint');
  if ((await recogniser('return r.lang')) !== 'en-US') throw new Error('a long-press did not listen in English');
  // Tapping stop with nothing heard saves nothing and says so.
  await stop.tap();
  await toast.getByText("Didn't catch that").waitFor({ timeout: 5000 });
  if (!(await recogniser('return r.stopped'))) throw new Error('stop did not stop the recogniser');

  // A blocked microphone is explained.
  await mic.tap();
  await recogniser("r.onerror({ error: 'not-allowed' })");
  await end();
  await toast.getByText('Microphone blocked').waitFor({ timeout: 5000 });
  await mic.waitFor();

  // Typing turns the mic into the send button.
  await box.fill('x');
  await page.getByRole('button', { name: 'Save' }).waitFor();
  if (await mic.count()) throw new Error('the mic stayed while typing');
  await box.fill('');
  await mic.waitFor();

  // With the keyboard up, the mic keeps the box, so the keyboard stays up.
  await box.tap();
  await page.setViewportSize({ width: 412, height: 520 });
  await page.waitForFunction(() => window.innerHeight === 520);
  await mic.tap();
  await stop.waitFor();
  if (!(await focused())) throw new Error('with the keyboard up, the mic let go of the box');
  await stop.tap();
  await mic.waitFor();

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  console.log('e2e voice: ok');
} catch (err) {
  failed = true;
  console.error('e2e voice: FAILED\n', err);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
process.exit(failed ? 1 : 0);

// End-to-end check of speaking a capture, in real Chrome on the production build, with a
// stand-in for Chrome's speech recogniser that the test drives: a tap listens in Dutch, a
// long-press in English, the words show in the box, listening carries on when Chrome ends a
// session by itself and stops after a silence, the words are saved, and problems are
// explained. A long message (the Long button) goes on through minutes of silence, keeps the
// screen on, shows its text, and survives leaving the app and a reload. `npm run e2e -w app`.
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: 'silent' });
const url = 'http://localhost:4173/unforget/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
let failed = false;

try {
  const standIns = () => {
    window.__made = [];
    // The screen lock and the vibration, so the test can see them.
    window.__awake = 0;
    window.__buzz = [];
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => (window.__awake++, { release: async () => void window.__awake-- }) }, configurable: true });
    navigator.vibrate = (pattern) => (window.__buzz.push(pattern), true);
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
  };
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
  await context.addInitScript(standIns);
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
  const second = 'en daarna wil ik Anouk vragen hoe haar presentatie op het werk ging';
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

  // ---- a long message, in a page whose clock the test turns, so minutes pass at once ----
  const talk = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
  await talk.addInitScript(standIns);
  const p2 = await talk.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.clock.install();
  await p2.goto(url);
  const long = p2.getByRole('button', { name: /^Long message/ });
  const mic2 = p2.getByRole('button', { name: 'Speak (hold for English)' });
  const stop2 = p2.getByRole('button', { name: 'Stop listening' });
  const toast2 = p2.getByRole('status');
  const spoken = p2.locator('.said');
  /** What Chrome 157 and later sends: finished sentences, then the words that may still change. */
  const say = (finished, unfinished) =>
    p2.evaluate(
      ([done, open]) =>
        window.__made.at(-1).onresult({
          results: [...done.map((t) => Object.assign([{ transcript: t }], { isFinal: true })), ...(open ? [Object.assign([{ transcript: open }], { isFinal: false })] : [])],
        }),
      [finished, unfinished],
    );
  const chrome = (fn) => p2.evaluate((body) => new Function('r', body)(window.__made.at(-1)), fn);
  const kept = () => p2.evaluate(() => localStorage.getItem('unforget-spoken'));
  const awake = (n) => p2.waitForFunction((want) => window.__awake === want, n);

  // The button is only there while listening. One tap, and the box opens up.
  if (await long.count()) throw new Error('the Long button shows while not listening');
  await mic2.tap();
  await awake(1);
  await chrome('r.onaudiostart()');
  await long.tap();
  await spoken.getByText('Listening (Dutch)…').waitFor();
  if (await long.count()) throw new Error('the Long button stayed');
  // Three minutes of thinking: Chrome ends its session now and then, and is started again.
  const story = Array.from({ length: 40 }, (_, i) => `Dit is zin ${i + 1} van een lang verhaal over de app.`);
  await say(story.slice(0, 1));
  for (let minute = 0; minute < 3; minute++) {
    await p2.clock.runFor(55_000);
    await chrome("r.onerror({ error: 'no-speech' }); r.onend()");
    await p2.clock.runFor(5_000);
  }
  if ((await stop2.count()) !== 1 || (await toast2.count())) throw new Error('a long silence ended the long message');
  await p2.getByRole('timer').getByText('3:00').waitFor();
  // The text grows up to its limit and then scrolls, with the newest words in view.
  await say(story.slice(1), 'en dit zijn de laatste woorden');
  const whole = `${story.join(' ')} en dit zijn de laatste woorden`;
  if ((await spoken.textContent()) !== whole) throw new Error(`not everything that was said is shown: ${(await spoken.textContent()).slice(0, 200)}`);
  const view = await spoken.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lastLine = [...range.getClientRects()].at(-1).bottom;
    const box = el.getBoundingClientRect();
    return { scrolls: el.scrollHeight > el.clientHeight, atEnd: lastLine > box.top && lastLine <= box.bottom, height: el.clientHeight, screen: innerHeight };
  });
  if (!view.scrolls || !view.atEnd || view.height > view.screen / 2) throw new Error(`the text box is off: ${JSON.stringify(view)}`);
  if ((await kept()) !== whole) throw new Error('the words are not kept on the device while speaking');
  // Stop: one item with everything, the screen may sleep again, and the box is back to normal.
  await stop2.tap();
  await p2.clock.runFor(1000);
  await toast2.getByRole('button', { name: 'Undo' }).waitFor();
  if (await toast2.getByText('⚠').count()) throw new Error('a warning after a normal stop');
  await awake(0);
  await p2.getByLabel(/^Mark done: Dit is zin 1/).waitFor();
  if (await spoken.count()) throw new Error('the open box stayed after stopping');
  await p2.waitForFunction(() => localStorage.getItem('unforget-spoken') === null);
  const texts = () =>
    p2.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('unforget');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const all = open.result.transaction('captures').objectStore('captures').getAll();
            all.onsuccess = () => (open.result.close(), resolve(all.result.map((c) => [c.text, c.spoken])));
          };
        }),
    );
  if (JSON.stringify(await texts()) !== JSON.stringify([[whole, true]])) throw new Error('the long message was not saved as it was said');

  // What was literally heard: not offered while the text still says that, one tap away once it
  // was changed, and then brought into view although it opens below a text longer than the screen.
  const openStory = async () => {
    await p2.getByRole('button', { name: /^Dit is zin 1/ }).tap();
    await p2.clock.runFor(400); // past the wait for a second tap
    await popup.getByText('Tap to edit').waitFor();
  };
  const popup = p2.getByRole('dialog', { name: 'Personal' });
  const literally = popup.getByRole('button', { name: 'Show what was heard' });
  await openStory();
  await p2.waitForTimeout(200); // the words are read from the database
  if (await literally.count()) throw new Error('offers what was heard while the text is still exactly that');
  await popup.getByText('Tap to edit').tap();
  const fix = p2.getByRole('dialog', { name: 'Fix item' });
  const fixed = whole.replace('zin 2 ', 'zin twee ');
  await fix.getByLabel('Title', { exact: true }).fill(fixed);
  await fix.getByRole('button', { name: 'Save' }).tap();
  await fix.waitFor({ state: 'hidden' });
  await openStory();
  if (await popup.getByText(whole, { exact: true }).count()) throw new Error('shows what was heard without being asked');
  await literally.tap();
  const heardWords = popup.getByText(whole, { exact: true });
  await heardWords.waitFor();
  const top = (await heardWords.boundingBox()).y;
  if (top < 100 || top > 600) throw new Error(`what was heard opened out of view: ${top}`);
  await popup.getByText(fixed, { exact: true }).waitFor(); // the text itself stays
  await popup.getByRole('button', { name: 'Hide what was heard' }).tap();
  await heardWords.waitFor({ state: 'hidden' });
  await popup.getByRole('button', { name: 'Close' }).tap();
  await popup.waitFor({ state: 'hidden' });

  // A normal recording still ends after four seconds of silence.
  await mic2.tap();
  await say(['Melk halen.']);
  await p2.clock.runFor(3900);
  if (await chrome('return r.stopped')) throw new Error('stopped too soon');
  await p2.clock.runFor(200);
  await p2.getByLabel('Mark done: Melk halen.').waitFor();

  // The screen goes off or another app opens: Chrome breaks off by itself, the words are saved.
  for (const words of ['Halverwege ging de telefoon.', 'En daarna nog een keer.']) {
    await mic2.tap();
    if (words.startsWith('Halverwege')) await long.tap();
    await say([words]);
    await p2.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const r = window.__made.at(-1);
      r.onerror({ error: 'aborted' });
      r.onend();
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await p2.getByLabel(`Mark done: ${words}`).waitFor();
    if ((await p2.getByLabel('Capture', { exact: true }).inputValue()) !== '') throw new Error('the words went back into the box instead of being saved');
  }

  // Opening search saves what was said, and the box is for searching right away.
  await mic2.tap();
  await long.tap();
  await say(['Even iets']);
  // The last words come in just after the tap on the magnifier.
  await p2.getByRole('button', { name: 'Search', exact: true }).evaluate((button) => {
    button.click();
    window.__made.at(-1).onresult({ results: [Object.assign([{ transcript: 'Even iets opzoeken.' }], { isFinal: true })] });
  });
  const query = p2.getByLabel('Search', { exact: true }).and(p2.locator('input'));
  await query.waitFor();
  if (!(await query.evaluate((el) => el === document.activeElement))) throw new Error('search did not get the box');
  await p2.clock.runFor(1000);
  if ((await query.inputValue()) !== '') throw new Error('the spoken words ended up in search');
  await query.fill('opzoeken');
  await p2.getByLabel('Mark done: Even iets opzoeken.').waitFor();
  await p2.getByRole('button', { name: 'Close search' }).tap();
  if ((await p2.getByLabel('Capture', { exact: true }).inputValue()) !== '') throw new Error('the spoken words came back to the box after searching');

  // The same when listening goes wrong at that very moment: search has the box, so the words are saved.
  await mic2.tap();
  await say(['Bijna kwijt.']);
  await p2.getByRole('button', { name: 'Search', exact: true }).evaluate((button) => {
    button.click();
    window.__made.at(-1).onerror({ error: 'network' });
  });
  await p2.clock.runFor(1000);
  await query.fill('kwijt');
  await p2.getByLabel('Mark done: Bijna kwijt.').waitFor();
  await p2.getByRole('button', { name: 'Close search' }).tap();

  // Cut off without any warning (a crash, a reload): saved at the next start, and it says so.
  await mic2.tap();
  await long.tap();
  await say(['Dit stond nergens anders.']);
  await p2.reload();
  await p2.getByLabel('Mark done: Dit stond nergens anders.').waitFor();
  await toast2.getByText('Listening was cut off. This is what was heard.').waitFor();
  if (JSON.stringify(await p2.evaluate(() => window.__buzz.at(-1))) !== '[250,120,250,120,250]') throw new Error('no buzz after a recording that was cut off');
  await p2.waitForFunction(() => localStorage.getItem('unforget-spoken') === null);
  await p2.reload();
  await p2.getByLabel('Mark done: Dit stond nergens anders.').waitFor();
  if ((await texts()).filter(([text]) => text === 'Dit stond nergens anders.').length !== 1) throw new Error('the recovered words were saved twice');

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

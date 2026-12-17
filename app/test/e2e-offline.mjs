// End-to-end check that after one visit the app opens, and captures, with no network. Runs the production build in real Chrome. `npm run e2e -w app`.
import { chromium } from 'playwright-core';
import { preview } from 'vite';

/* global NotificationEvent */
const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: 'silent' });
const url = 'http://localhost:4173/unforget/';
// Chrome as it is on a phone. Given to the browser as a whole: the service worker doesn't see the name of a context.
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox', `--user-agent=${PHONE}`] });
let failed = false;

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, permissions: ['notifications'], hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(url);
  // Wait until the service worker has cached the shell and controls the page.
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => Boolean(navigator.serviceWorker.controller)), null, { timeout: 15000 });

  const cacheNames = await page.evaluate(() => caches.keys());
  if (!cacheNames.every((n) => n.startsWith('unforget-'))) throw new Error(`unexpected cache names: ${cacheNames}`);

  // A push message becomes a notification with the two action buttons.
  const cdp = await context.newCDPSession(page);
  const registrationId = await new Promise((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations[0] && resolve(e.registrations[0].registrationId));
    void cdp.send('ServiceWorker.enable');
  });
  const push = {
    kind: 'reminder',
    title: 'oven uit',
    body: '⏰ 14:13 · Personal',
    tag: 'item-1',
    itemId: '1',
    actions: [
      { action: 'done', title: 'Done' },
      { action: 'snooze:1h', title: 'Snooze 1h' },
    ],
  };
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:4173', registrationId, data: JSON.stringify(push) });
  let shown = null;
  for (let i = 0; i < 50 && !shown; i++) {
    shown = await page.evaluate(async () => {
      const [n] = await (await navigator.serviceWorker.ready).getNotifications();
      return n ? { title: n.title, body: n.body, tag: n.tag, itemId: n.data.itemId, actions: n.actions.map((a) => a.action) } : null;
    });
    if (!shown) await page.waitForTimeout(100);
  }
  const expected = { title: 'oven uit', body: '⏰ 14:13 · Personal', tag: 'item-1', itemId: '1', actions: ['done', 'snooze:1h'] };
  if (JSON.stringify(shown) !== JSON.stringify(expected)) throw new Error(`notification was ${JSON.stringify(shown)}`);

  // "Snooze…" asks how long. Its choices take the place of the two buttons in the same notification,
  // which on a phone stays as it was otherwise: never closed, the same time, and no second buzz.
  const choices = [
    { action: 'snooze:1h', title: '1 hour' },
    { action: 'snooze:1d', title: '1 day' },
  ];
  const asks = { ...push, actions: [push.actions[0], { action: 'snooze:ask', title: 'Snooze…', choices }] };
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:4173', registrationId, data: JSON.stringify(asks) });
  /** The notifications that show, once there is one with these buttons. */
  const withButtons = async (buttons) => {
    let all = [];
    for (let i = 0; i < 50 && all[0]?.buttons !== buttons; i++) {
      if (i) await page.waitForTimeout(100);
      all = await page.evaluate(async () => {
        const notes = await (await navigator.serviceWorker.ready).getNotifications();
        return notes.map((n) => ({ title: n.title, body: n.body, tag: n.tag, at: n.timestamp, buzz: n.renotify, buttons: n.actions.map((a) => a.title).join('/') }));
      });
    }
    if (all.length !== 1 || all[0].buttons !== buttons) throw new Error(`expected one notification with ${buttons}, got ${JSON.stringify(all)}`);
    return all[0];
  };
  const before = await withButtons('Done/Snooze…');
  const closed = await context.serviceWorkers()[0].evaluate(async () => {
    const [notification] = await self.registration.getNotifications();
    let closed = false;
    notification.close = () => (closed = true);
    self.dispatchEvent(new NotificationEvent('notificationclick', { notification, action: 'snooze:ask' }));
    return closed;
  });
  if (closed) throw new Error('"Snooze…" closed the notification before asking');
  const after = await withButtons('1 hour/1 day');
  const same = { ...before, buttons: '1 hour/1 day', buzz: false };
  if (!before.buzz || JSON.stringify(after) !== JSON.stringify(same)) throw new Error(`"Snooze…" made ${JSON.stringify(after)} of ${JSON.stringify(before)}`);

  // The text-field test (idea 7, step 1): a tap on its action shows a second notification with
  // the outcome. Whether this Chrome passes typed words on depends on its version and flags, so
  // both outcomes are accepted, as long as the answer matches what the service worker got.
  // The made-up tap is tried up to three times: now and then Chrome drops the first one.
  let outcome = null;
  let wanted = '';
  for (let attempt = 1; attempt <= 3 && !outcome; attempt++) {
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      for (const n of await reg.getNotifications()) n.close();
      const actions = [{ action: 'text-test', type: 'text', title: 'Type here' }];
      await reg.showNotification('Test', { tag: 'unforget-text-test', data: { kind: 'text-test', itemId: null, actions }, actions });
    });
    const passesWords = await context.serviceWorkers()[0].evaluate(async () => {
      const notification = (await self.registration.getNotifications()).find((n) => n.data.kind === 'text-test');
      self.dispatchEvent(new NotificationEvent('notificationclick', { notification, action: 'text-test', reply: 'na het eten' }));
      return 'reply' in NotificationEvent.prototype;
    });
    wanted = passesWords ? 'Unforget received: “na het eten”' : 'This Chrome shows a plain button, not a text field.';
    for (let i = 0; i < 50 && !outcome; i++) {
      outcome = await page.evaluate(async () => {
        const n = (await (await navigator.serviceWorker.ready).getNotifications()).find((x) => x.data.kind === 'test-result');
        return n ? { title: n.title, body: n.body } : null;
      });
      if (!outcome) await page.waitForTimeout(100);
    }
    if (!outcome) console.log(`text-field test: no answer on attempt ${attempt}`);
  }
  if (outcome?.body !== wanted) throw new Error(`text-field test said ${JSON.stringify(outcome)}, expected "${wanted}"`);

  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Capture', { exact: true }).waitFor({ timeout: 15000 });
  await page.getByLabel('Capture', { exact: true }).fill('p offline note');
  await page.getByLabel('Capture', { exact: true }).press('Enter');
  await page.getByText('Saved → Personal · Offline note').waitFor({ timeout: 5000 });

  // The setup link and share target add a fragment or query; the shell must still load.
  await page.goto(`${url}?source=share#other`);
  await page.getByLabel('Capture', { exact: true }).waitFor({ timeout: 15000 });

  // Swiping sideways moves between tabs, with the page following the finger; scrolling up
  // and down does not. Real touches through Chrome's own input path (touch-action included).
  // Each touch carries its own timestamp (Chrome passes it on as event.timeStamp), so the
  // finger's speed is exact however slow the test machine is.
  let clock = 0;
  const touchAt = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, timestamp: clock / 1000, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  /** Puts a finger down and moves it `dx`, `dy` in `steps` moves 16 ms apart; returns the release. */
  const drag = async (dx, dy, steps = 8) => {
    const [x, y] = [dx < 0 ? 330 : 80, 420];
    clock = Date.now();
    await touchAt('touchStart', x, y);
    for (let i = 1; i <= steps; i++) {
      clock += 16;
      await page.waitForTimeout(16);
      await touchAt('touchMove', x + (dx * i) / steps, y + (dy * i) / steps);
    }
    return async (hold = 0) => {
      clock += hold + 1; // `hold`: the finger stands still before letting go, so it is no flick
      await page.waitForTimeout(hold);
      await touchAt('touchEnd');
    };
  };
  const swipe = async (dx, dy, { steps = 8, hold = 0 } = {}) => {
    const release = await drag(dx, dy, steps);
    await release(hold);
    await page.waitForTimeout(450); // the page settles
  };
  const title = () => page.locator('header h1').innerText();
  const expectTab = async (name, after) => {
    if ((await title()) !== name) throw new Error(`after ${after}: expected tab ${name}, got ${await title()}`);
    const panels = await page.locator('main .view').evaluateAll((els) => els.map((el) => [el.dataset.panel, Math.round(el.getBoundingClientRect().left)]));
    const left = await page.locator('main').evaluate((el) => Math.round(el.getBoundingClientRect().left));
    if (panels.length !== 1 || panels[0][1] !== left) throw new Error(`after ${after}: the page did not settle (${JSON.stringify(panels)})`);
  };
  await expectTab('Home', 'opening');

  // Halfway through a swipe the next tab is already in view beside the current one.
  const release = await drag(-140, 6, 10);
  await page.waitForTimeout(50);
  const midway = await page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('main .view')].map((el) => [el.dataset.panel, Math.round(el.getBoundingClientRect().left)])),
  );
  if (!(midway.home < -100 && midway.personal > 200 && midway.personal < 330)) throw new Error(`mid-swipe the tabs were at ${JSON.stringify(midway)}`);
  if ((await title()) !== 'Home') throw new Error('the tab changed before the finger was lifted');
  // Let go a third of the way, after stopping: back to Home.
  await release(150);
  await page.waitForTimeout(450);
  await expectTab('Home', 'letting go a third of the way');

  // The order after Home: Personal, Work, Groceries, Thoughts, Info.
  await swipe(-230, 8, { steps: 30, hold: 200 });
  await expectTab('Personal', 'a slow drag past 40%');
  await swipe(-90, -6, { steps: 4 });
  await expectTab('Work', 'a short flick left');
  await swipe(-30, 220);
  await expectTab('Work', 'scrolling down');
  // A swipe keeps history like a tab tap: one entry for all list tabs, so back goes Home.
  if ((await page.evaluate(() => history.state?.unforgetDepth)) !== 1) throw new Error('swiping to a list tab did not add one history entry');
  await page.evaluate(() => history.back());
  await page.waitForTimeout(250);
  await expectTab('Home', 'the back gesture after swiping');
  await swipe(-90, 0, { steps: 4 });
  await expectTab('Personal', 'a flick from Home');
  await swipe(150, 0);
  await expectTab('Home', 'a flick right');
  if (await page.evaluate(() => history.state?.unforgetDepth)) throw new Error('swiping back to Home left a history entry');
  // Slow pulls past both ends (no flick right before a tap: Chrome drops a tap that comes within
  // about a second of a flick, also on a bare page).
  await swipe(200, 0, { steps: 12, hold: 200 });
  await expectTab('Home', 'pulling right past the first tab');
  // A tab tap still slides straight to the tab.
  await page.getByRole('navigation').getByRole('button', { name: 'Info' }).tap();
  await page.waitForTimeout(250);
  await expectTab('Info', 'a tab tap');
  await swipe(-200, 0, { steps: 12, hold: 200 });
  await expectTab('Info', 'pulling left past the last tab');
  await page.getByRole('button', { name: /^Home/ }).tap(); // the house at the top left
  await page.waitForTimeout(250);
  await expectTab('Home', 'the house');

  // Every button and field has a name a screen reader can say, on the main screen and in each sheet.
  const unnamed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('button, input, select, textarea, a[href]')]
        .filter((el) => el.offsetParent !== null)
        .filter((el) => !(el.getAttribute('aria-label') || el.labels?.length || el.innerText?.trim() || el.getAttribute('title')))
        .map((el) => el.outerHTML.slice(0, 120)),
    );
  const checkNames = async (where) => {
    const missing = await unnamed();
    if (missing.length) throw new Error(`controls without a name in ${where}: ${missing.join(' | ')}`);
  };
  await checkNames('the main screen');
  await page.getByLabel('Sync status and more').click();
  await page.getByRole('button', { name: 'Open settings' }).waitFor();
  await checkNames('the More sheet');
  const ready = await page.getByText(/Ready to type in \d+ ms/).innerText();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('button', { name: 'Save settings' }).waitFor();
  await checkNames('the settings screen');
  await page.keyboard.press('Escape');
  await page.getByLabel('Sync status and more').click();
  await page.getByRole('button', { name: 'Open archive' }).click();
  await page.getByRole('button', { name: 'Clean up now' }).waitFor();
  await checkNames('the archive');
  await page.keyboard.press('Escape');
  await page.getByRole('navigation').getByRole('button', { name: 'Personal' }).click();
  await page.locator('li button.body').first().click();
  await page.getByRole('dialog', { name: 'Fix item' }).getByRole('button', { name: 'Save' }).waitFor();
  await checkNames('the edit sheet');
  await page.keyboard.press('Escape');

  // Start-up speed with everything cached, on a CPU slowed 4x to stand in for a phone.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const times = [];
  for (let i = 0; i < 5; i++) {
    await page.reload();
    await page.getByLabel('Capture', { exact: true }).waitFor();
    times.push(await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(Math.round(performance.now()))))));
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  times.sort((a, b) => a - b);
  console.log(`start-up (offline, cached, CPU 4x slower): box on screen after ${times[2]} ms median (${times.join(', ')}); the app itself reported "${ready}" unthrottled`);
  if (times[2] > 2500) throw new Error(`start-up too slow: ${times[2]} ms`);

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);

  // A browser that refuses to store data: say so, and never pretend a capture was saved.
  const locked = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const lockedPage = await locked.newPage();
  await locked.setOffline(false);
  await lockedPage.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('storage is disabled', 'SecurityError');
    };
  });
  await context.setOffline(false);
  await lockedPage.goto(url);
  await lockedPage.getByRole('alert').getByText(/will not let Unforget store data/).waitFor({ timeout: 10000 });
  const lockedBox = lockedPage.getByLabel('Capture', { exact: true });
  await lockedBox.fill('mag niet verdwijnen');
  await lockedBox.press('Enter');
  await lockedPage.waitForFunction(() => document.querySelector('form input')?.value === 'mag niet verdwijnen', null, { timeout: 5000 });
  await locked.close();
  console.log('e2e offline: ok');
} catch (err) {
  failed = true;
  console.error('e2e offline: FAILED\n', err);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
process.exit(failed ? 1 : 0);

// End-to-end check of search and the back gesture, in real Chrome on the production build,
// offline-style (no server): the magnifier and "?" open search, it finds open, ticked-off and
// archived items (accents ignored), Enter never saves a capture, Restore works, and ✕, Escape,
// a tab and the back gesture close it. Back on a list tab goes Home; the house goes Home too.
// `npm run e2e -w app`.
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: 'silent' });
const url = 'http://localhost:4173/unforget/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
let failed = false;

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);

  const box = page.locator('form input');
  const heading = (text) => page.locator('header h1', { hasText: new RegExp(`^${text}$`) }).waitFor();
  const results = page.locator('main');
  const itemCount = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('unforget');
          open.onsuccess = () => {
            const r = open.result.transaction('items').objectStore('items').count();
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
          };
          open.onerror = () => reject(open.error);
        }),
    );

  // Some things to find.
  for (const text of ['p Parkeercode kantoor 4821#', 'w Wifi kantoor: Gast-2026', 'p Café De Hoek proberen', 'p fiets maken']) {
    await box.fill(text);
    await box.press('Enter');
  }
  await page.locator('main li', { hasText: 'Fiets maken' }).waitFor();
  await page.getByRole('button', { name: 'Mark done: Fiets maken' }).tap();
  // A faded item, as the nightly clean-up leaves it: written straight into the database.
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('unforget');
        open.onsuccess = () => {
          const store = open.result.transaction('items', 'readwrite').objectStore('items');
          const all = store.getAll();
          all.onsuccess = () => {
            const model = all.result[0];
            const put = store.put({ ...model, id: '00000000-0000-4000-8000-00000000a7c1', captureId: null, title: 'Oude alarmcode 1234', status: 'archived', dirty: 0 });
            put.onsuccess = () => resolve(undefined);
            put.onerror = () => reject(put.error);
          };
        };
        open.onerror = () => reject(open.error);
      }),
  );
  const saved = await itemCount();

  // Half-typed text, then the magnifier: the box empties for the search and the text comes back after.
  await box.tap();
  await box.fill('half getypt');
  await page.getByRole('button', { name: 'Search', exact: true }).tap();
  await heading('Search');
  if ((await box.inputValue()) !== '') throw new Error('the magnifier did not empty the box for the search');
  if ((await box.getAttribute('aria-label')) !== 'Search') throw new Error('the box is not labelled as search');
  if (!(await box.evaluate((el) => el === document.activeElement))) throw new Error('the magnifier did not put the cursor in the box');
  if (await page.getByRole('button', { name: /^Speak/ }).count()) throw new Error('the mic shows while searching');
  await results.getByText('Type a word to find anything').waitFor();

  await box.pressSequentially('kantoor');
  await results.locator('li', { hasText: 'Parkeercode kantoor 4821#' }).waitFor();
  await results.locator('li', { hasText: 'Wifi kantoor: Gast-2026' }).waitFor();
  if (await results.locator('li', { hasText: 'Café' }).count()) throw new Error('search showed an item without the word');
  await box.press('Enter');
  if ((await itemCount()) !== saved) throw new Error('Enter in search saved a capture');
  if (await box.evaluate((el) => el === document.activeElement)) throw new Error('Enter in search did not close the keyboard');

  await box.fill('cafe');
  await results.locator('li', { hasText: 'Café De Hoek proberen' }).waitFor();

  // Ticked off and faded items, with Restore.
  await box.fill('fiets');
  await results.getByRole('heading', { name: 'Ticked off and archived' }).waitFor();
  await results.getByRole('button', { name: 'Restore: Fiets maken' }).tap();
  await results.getByRole('button', { name: 'Mark done: Fiets maken' }).waitFor();
  await box.fill('alarmcode');
  await results.locator('li', { hasText: 'Oude alarmcode 1234' }).getByText(/faded/).waitFor();
  await box.fill('zebra');
  await results.getByText('Nothing found for “zebra”.').waitFor();

  // A question: no item has all its words, so the closest ones show. Asking needs a connected
  // device; here it says so, and nothing is saved.
  await box.fill('wat was de parkeercode van kantoor');
  await results.getByRole('heading', { name: 'Closest matches' }).waitFor();
  if (!(await results.locator('li').first().innerText()).includes('Parkeercode kantoor 4821#')) throw new Error('the best match for a question is not on top');
  await results.getByRole('button', { name: /^Ask Unforget/ }).waitFor();
  await box.press('Enter');
  await results.getByRole('region', { name: 'Answer' }).getByText(/not connected/).waitFor();
  if ((await itemCount()) !== saved) throw new Error('a question was saved as a capture');
  await box.fill('kantoor?');
  await results.locator('li', { hasText: 'Wifi kantoor: Gast-2026' }).waitFor(); // the question mark is not searched for

  // ✕ closes search and gives the half-typed text back.
  await page.getByRole('button', { name: 'Close search' }).tap();
  await heading('Home');
  if ((await box.inputValue()) !== 'half getypt') throw new Error(`closing search did not give the half-typed text back: "${await box.inputValue()}"`);
  await page.waitForFunction(() => !history.state?.unforgetDepth);

  // "?" at the start of the box searches; the back gesture closes it.
  await box.fill('');
  await box.pressSequentially('?park');
  await heading('Search');
  if ((await box.inputValue()) !== 'park') throw new Error(`"?park" did not become the query "park": "${await box.inputValue()}"`);
  await results.locator('li', { hasText: 'Parkeercode kantoor 4821#' }).waitFor();
  await page.waitForFunction(() => history.state?.unforgetDepth === 1);
  await page.evaluate(() => history.back()); // the Android back gesture
  await heading('Home');
  if ((await box.inputValue()) !== '') throw new Error('after the back gesture the query stayed in the box');
  if ((await itemCount()) !== saved) throw new Error('a search was saved as a capture');

  // A tab closes search and opens that tab: one history entry is left, the one for the list tab.
  await page.getByRole('button', { name: 'Search', exact: true }).tap();
  await heading('Search');
  await page.getByRole('navigation').getByRole('button', { name: 'Work' }).tap();
  await heading('Work');
  await page.waitForTimeout(100);
  await page.waitForFunction(() => history.state?.unforgetDepth === 1);

  // Escape closes it too (the laptop).
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await heading('Search');
  await box.press('Escape');
  await heading('Work');

  // The back gesture goes to Home from any list tab; on Home it would leave the app.
  // All list tabs share one history entry, so moving between them never makes back longer.
  const depth = () => page.evaluate(() => history.state?.unforgetDepth ?? 0);
  const back = () => page.evaluate(() => history.back());
  const house = page.getByRole('button', { name: /^Home/ });
  if (await page.getByRole('navigation').getByRole('button', { name: /^Home/ }).count()) throw new Error('Home is still a tab above the box');
  await page.waitForFunction(() => history.state?.unforgetDepth === 1); // on Work
  await page.getByRole('navigation').getByRole('button', { name: 'Personal' }).tap();
  await page.getByRole('navigation').getByRole('button', { name: 'Groceries' }).tap();
  await heading('Groceries');
  if ((await depth()) !== 1) throw new Error(`three list tabs made ${await depth()} history entries instead of 1`);
  await back();
  await heading('Home');
  if ((await house.getAttribute('aria-current')) !== 'page') throw new Error('the house does not show that Home is open');

  // On a list tab with search open: back closes search first, then goes Home.
  await page.getByRole('navigation').getByRole('button', { name: 'Thoughts' }).tap();
  await page.getByRole('button', { name: 'Search', exact: true }).tap();
  await heading('Search');
  await page.waitForFunction(() => history.state?.unforgetDepth === 2);
  await back();
  await heading('Thoughts');
  await back();
  await heading('Home');

  // The house goes Home and takes back what history held for the list tab.
  await page.getByRole('navigation').getByRole('button', { name: 'Work' }).tap();
  await heading('Work');
  await house.tap();
  await heading('Home');
  await page.waitForFunction(() => !history.state?.unforgetDepth);

  // The badge moved to the house: a reminder an hour ago is overdue.
  await box.fill('p vergeten te bellen');
  await box.press('Enter');
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('unforget');
        open.onsuccess = () => {
          const store = open.result.transaction('items', 'readwrite').objectStore('items');
          const all = store.getAll();
          all.onsuccess = () => {
            const it = all.result.find((i) => i.title === 'Vergeten te bellen');
            const put = store.put({ ...it, remindAt: new Date(Date.now() - 3600_000).toISOString() });
            put.onsuccess = () => resolve(undefined);
            put.onerror = () => reject(put.error);
          };
        };
        open.onerror = () => reject(open.error);
      }),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Home, 1 overdue or due today' }).waitFor();

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  console.log('e2e search: ok');
} catch (err) {
  failed = true;
  console.error('e2e search: FAILED\n', err);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
process.exit(failed ? 1 : 0);

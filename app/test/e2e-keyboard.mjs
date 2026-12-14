// End-to-end check of the keyboard on a touch screen, in real Chrome on the production build:
// while the keyboard is up, tapping a tab keeps the box (and so the keyboard); once the
// keyboard is closed with the back gesture, tapping a tab lets go of the box, because Android
// brings the keyboard back on any tap while the box is focused. `npm run e2e -w app`.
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

  const box = page.getByLabel('Capture', { exact: true });
  const tapTab = (name) => page.getByRole('navigation').getByRole('button', { name }).tap();
  const focused = () => box.evaluate((el) => el === document.activeElement);
  // The keyboard makes the page shorter (interactive-widget=resizes-content).
  const keyboard = async (up) => {
    const height = up ? 520 : 915;
    await page.setViewportSize({ width: 412, height });
    await page.waitForFunction((h) => window.innerHeight === h, height);
  };

  await box.tap();
  await keyboard(true);
  await tapTab('Work');
  await page.locator('header h1', { hasText: 'Work' }).waitFor();
  if (!(await focused())) throw new Error('with the keyboard up, tapping a tab let go of the box: the keyboard would close');

  await keyboard(false); // the back gesture hides the keyboard; the box stays focused
  if (!(await focused())) throw new Error('test setup: the box should still be focused');
  await tapTab('Personal');
  await page.locator('header h1', { hasText: 'Personal' }).waitFor();
  if (await focused()) throw new Error('after closing the keyboard, tapping a tab kept the box: Android would bring the keyboard back');

  await box.tap();
  if (!(await focused())) throw new Error('tapping the box did not take focus');

  // The edit sheet: Save is in its header, in reach with the keyboard up, also after scrolling.
  await box.fill('p fiets maken');
  await box.press('Enter');
  // On a touch screen a capture lets go of the box, so the keyboard closes.
  if (await focused()) throw new Error('after a capture the box kept focus: the keyboard would stay up');
  if ((await box.inputValue()) !== '') throw new Error('the box was not cleared after a capture');
  await keyboard(false);
  await tapTab('Personal');
  await page.locator('main li', { hasText: 'Fiets maken' }).getByRole('button', { name: /^Fiets maken/ }).tap();
  const sheet = page.getByRole('dialog', { name: 'Fix item' });
  const title = sheet.getByLabel('Title', { exact: true });
  const save = sheet.getByRole('button', { name: 'Save' });
  await title.tap();
  await keyboard(true);
  const inView = async () => {
    const b = await save.boundingBox();
    const height = await page.evaluate(() => window.innerHeight);
    return b !== null && b.y >= 0 && b.y + b.height <= height && (await save.isVisible());
  };
  if (!(await inView())) throw new Error('with the keyboard up, Save was out of view while editing the title');
  await sheet.locator('.sheet').evaluate((el) => el.scrollTo(0, el.scrollHeight)); // scrolled down to Delete
  if (!(await inView())) throw new Error('with the keyboard up and the sheet scrolled down, Save was out of view');
  await title.fill('fiets maken');
  await title.pressSequentially(' en banden oppompen'); // real key presses, like the phone's keyboard
  await save.tap();
  await sheet.waitFor({ state: 'hidden' });
  await page.locator('main li', { hasText: 'Fiets maken en banden oppompen' }).waitFor();
  // Closing the sheet puts focus back on the row; after typing, Chrome would draw its focus
  // ring there (two purple lines beside the text, Jesse's report of 5 Dec).
  const ring = () => page.evaluate(() => document.querySelector(':focus-visible')?.closest('main, nav, header')?.tagName ?? null);
  await page.waitForTimeout(100); // the dialog's close event
  if (await ring()) throw new Error(`after saving, a focus ring stayed on the page (${await ring()})`);

  // The keyboard's Done key (Enter) in a one-line field still saves.
  await page.locator('main li', { hasText: 'Fiets maken en banden oppompen' }).getByRole('button', { name: /^Fiets maken/ }).tap();
  await title.fill('fiets maken');
  await title.press('Enter');
  await sheet.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => [...document.querySelectorAll('main li')].some((li) => /Fiets maken(?! en)/.test(li.textContent ?? '')));

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  console.log('e2e keyboard: ok');
} catch (err) {
  failed = true;
  console.error('e2e keyboard: FAILED\n', err);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
process.exit(failed ? 1 : 0);

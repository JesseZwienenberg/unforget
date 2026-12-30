// End-to-end check of M1 in real Chrome against a real local Worker (wrangler dev
// with a local D1): capture offline on a "phone", come back online, see it on a
// "laptop". Also: toast fix and undo, share target, export. `npm run e2e -w app`.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

/* global NotificationEvent */
const APP = 'http://localhost:4173/unforget/';
const API = 'http://localhost:8787';
const TOKEN = 'e2e-token';
const SETUP = `${APP}#setup=${TOKEN}&api=${API}`;
const workerDir = join(import.meta.dirname, '..', '..', 'worker');
const state = mkdtempSync(join(tmpdir(), 'unforget-e2e-'));
const quiet = { cwd: workerDir, env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } };

function step(name) {
  console.log(`  · ${name}`);
}

async function waitForWorker() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`${API}/health`);
      if (res.ok && (await res.json()).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('local Worker did not start');
}

const migrate = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'unforget', '--local', '--persist-to', state], { ...quiet, encoding: 'utf8' });
if (migrate.status !== 0) {
  console.error(migrate.stdout, migrate.stderr);
  process.exit(1);
}
// A stand-in for the Anthropic API. It sorts only captures that start with "sorteer",
// so the rest of this test keeps exercising the provisional (model unavailable) path,
// and it gives every long thought the same short title.
const SHORT_TITLE = 'Weekend in Lissabon';
// The message it writes for a to-do that says "appen".
const APP_TODO = 'Sanne appen of ze zaterdag mee wil';
const APP_MESSAGE = 'Hoi! Heb je zin om zaterdag mee te gaan?';
// And every private item the same cover title.
const COVER = 'Even bijpraten';
// A short recording with a misheard word in it, and what was said.
const NOTE_HEARD = 'sorteer briefje ophangen zoetegene die belt het weet';
const NOTE_SAID = NOTE_HEARD.replace('zoetegene', 'zodat degene');
// A long recording: what speech recognition wrote down, and how the model writes it out. The
// test decides when that answer comes.
const HEARD =
  'sorteer opname ik wil van de zolder een werk kamer maken want beneden is het altijd te druk en ik vindt het ook fijn om de deur dicht te kunnen doen we moeten dan wel eerst al die dozen weg halen en misschien moet er ook een raam bij want het is daar best donker ik vraag Bram wel of hij weet wat dat kost en anders zoek ik het zelf uit';
const WRITTEN = [
  'Sorteer opname, ik wil van de zolder een werkkamer maken, want beneden is het altijd te druk. En ik vind het ook fijn om de deur dicht te kunnen doen.',
  'We moeten dan wel eerst al die dozen weghalen, en misschien moet er ook een raam bij, want het is daar best donker. Ik vraag Bram wel of hij weet wat dat kost, en anders zoek ik het zelf uit.',
];
let writeOut;
const released = new Promise((resolve) => (writeOut = resolve));
// The same for a capture that repeats: the test opens its edit sheet before the sorter answers.
const daily11 = { answer: null };
// Set while the stand-in refuses the API key.
let refuseKey = false;
const modelCalls = [];
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const request = JSON.parse(body);
    const capture = /<capture>\n([\s\S]*)\n<\/capture>/.exec(request.messages[0].content)?.[1] ?? '';
    const topics = /^Known topics: (.*)$/m.exec(request.messages[0].content)?.[1];
    const tool = request.tool_choice?.name ?? request.tools?.[0]?.name;
    modelCalls.push({ capture, topics, tool, key: req.headers['x-api-key'], model: request.model });
    const usage = { input_tokens: 2000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    if (refuseKey) {
      res.writeHead(401).end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
      return;
    }
    if (tool === 'title_note' || tool === 'cover_note') {
      const title = tool === 'title_note' ? SHORT_TITLE : COVER;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't2', name: tool, input: { title } }], usage }));
      return;
    }
    if (tool === 'write_note') {
      const note = /<note>\n([\s\S]*)\n<\/note>/.exec(request.messages[0].content)[1];
      const input = { misheard: [{ heard: 'zoetegene', meant: 'zodat degene' }], text: note === NOTE_HEARD ? NOTE_SAID : note };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't5', name: tool, input }], usage }));
      return;
    }
    if (tool === 'set_moment') {
      // "Later…" typed into a reminder: "morgen" is tomorrow at the reminder's own time; anything else is no moment.
      const content = request.messages[0].content;
      const typed = /<typed>([\s\S]*)<\/typed>/.exec(content)[1];
      const clock = /^The reminder was set for: \S+ \S+ (\d{2}:\d{2})\./m.exec(content)[1];
      const tomorrow = /^Coming days: \S+ (\d{4}-\d{2}-\d{2})/m.exec(content)[1];
      modelCalls[modelCalls.length - 1].capture = typed;
      const input = typed === 'morgen' ? { understood: true, date: tomorrow, time: clock } : { understood: false };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't6', name: tool, input }], usage }));
      return;
    }
    if (tool === 'answer_question') {
      // "Ask Unforget": knows the bike lock's code when that item was sent along, and nothing else.
      const content = request.messages[0].content;
      modelCalls[modelCalls.length - 1].capture = content;
      const n = /\[(\d+)\][^\n]*\n[^\n]*Fietsslot 4821/.exec(content)?.[1];
      const input = n ? { found: true, answer: '4821', sources: [Number(n)] } : { found: false, sources: [] };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't7', name: tool, input }], usage }));
      return;
    }
    if (tool === 'write_down') {
      // A shared photo: one note, whatever it shows. The note then goes to the sorter like typed words.
      const image = request.messages[0].content.find((c) => c.type === 'image');
      modelCalls[modelCalls.length - 1].capture = `photo ${image?.source?.media_type} ${image?.source?.data?.length ?? 0}`;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't8', name: tool, input: { entries: ['sorteer briefje tandarts 10:30'] } }], usage }));
      return;
    }
    if (tool === 'write_message') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't4', name: tool, input: { message: APP_MESSAGE } }], usage }));
      return;
    }
    if (tool === 'write_out') {
      const input = { misheard: [], paragraphs: WRITTEN };
      void released.then(() => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't3', name: tool, input }], usage })));
      return;
    }
    if (!capture.startsWith('sorteer')) {
      res.writeHead(529).end('overloaded');
      return;
    }
    if (/^sorteer (?:morgenavond|elke avond) 11 uur/.test(capture)) {
      const evening = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
      const input = { items: [{ title: 'Sorteer lenzen uitdoen', list: 'personal', remindAt: `${evening}T23:00:00+01:00`, dueAt: null, grocery: null, confidence: 0.95 }] };
      daily11.answer = () => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't9', name: 'file_items', input }], usage }));
      return;
    }
    const item = (title, extra) => ({ title, list: 'personal', remindAt: null, dueAt: null, grocery: null, confidence: 0.95, ...extra });
    const grocery = (name, canonicalName, section) => item(name, { list: 'groceries', grocery: { canonicalName, displayName: name, quantity: null, section } });
    const items = capture.startsWith('sorteer en vraag')
      ? [item('vraag naar weekend', { list: 'thoughts', topic: 'ANOUK' })]
      : capture.startsWith('sorteer verhaal') || capture.startsWith('sorteer opname')
        ? [item('een label van het model')] // a long message: the app keeps the words itself
        : capture.startsWith('sorteer appje')
          ? [item(APP_TODO)]
          : capture.startsWith('sorteer briefje')
            ? [item(capture)]
            : // Melk with a section from before 9 Dec: it must still land in Food.
              [grocery('melk', 'milk', 'Dairy & eggs'), grocery('brood', 'bread', 'Food'), item('tandarts bellen', { remindAt: '2030-01-07T07:45:00+01:00' })];
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ content: [{ type: 'tool_use', id: 't1', name: 'file_items', input: { items } }], usage }));
  });
}).listen(8788);

const wrangler = spawn(
  'npx',
  ['wrangler', 'dev', '--port', '8787', '--persist-to', state, '--var', `APP_TOKEN:${TOKEN}`, '--var', 'ALLOWED_ORIGINS:http://localhost:4173', '--var', 'VERSION:e2e', '--var', 'ANTHROPIC_API_KEY:e2e-key', '--var', 'ANTHROPIC_BASE_URL:http://localhost:8788'],
  { ...quiet, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
);
let workerLog = '';
wrangler.stdout.on('data', (d) => (workerLog += d));
wrangler.stderr.on('data', (d) => (workerLog += d));

const server = await preview({ preview: { port: 4173, strictPort: true }, logLevel: 'silent' });
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
let failed = false;

async function device(name) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true });
  // A stand-in for Chrome's speech recogniser, which the test drives.
  await context.addInitScript(() => {
    window.__made = [];
    const Fake = class {
      constructor() {
        window.__made.push(this);
      }
      start() {}
      stop() {
        setTimeout(() => this.onend?.(), 20);
      }
      abort() {
        this.onend?.();
      }
    };
    for (const name of ['webkitSpeechRecognition', 'SpeechRecognition']) Object.defineProperty(window, name, { value: Fake, configurable: true, writable: true });
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(APP).origin });
  const page = await context.newPage();
  page.on('pageerror', (e) => {
    failed = true;
    console.error(`[${name}] page error:`, e.message);
  });
  const box = page.getByLabel('Capture', { exact: true });
  // Home is the house at the top left; the lists are the tabs above the box.
  const tab = (t) => (t === 'Home' ? page.getByRole('button', { name: /^Home/ }) : page.getByRole('navigation').getByRole('button', { name: t })).click();
  const capture = async (text) => {
    await box.fill(text);
    await box.press('Enter');
  };
  const status = page.getByLabel('Sync status and more');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const openSettings = async () => {
    await status.click();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await settings.getByRole('button', { name: 'Save settings' }).waitFor();
  };
  const saveSettings = async () => {
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await settings.waitFor({ state: 'hidden' });
  };
  const archive = page.getByRole('dialog', { name: 'Archive' });
  const openArchive = async () => {
    await status.click();
    await page.getByRole('button', { name: 'Open archive' }).click();
    await archive.getByRole('button', { name: 'Clean up now' }).waitFor();
  };
  const synced = () => page.waitForSelector('button.status[data-sync="idle"][data-waiting="0"]', { timeout: 15000 });
  return { context, page, box, tab, capture, status, synced, settings, openSettings, saveSettings, archive, openArchive };
}

const see = (page, text) => page.getByText(text, { exact: true }).first().waitFor({ timeout: 10000 });
const gone = (page, text) => page.getByText(text, { exact: true }).first().waitFor({ state: 'detached', timeout: 10000 });

try {
  await waitForWorker();

  step('phone: setup link connects and the token leaves the address bar');
  const phone = await device('phone');
  await phone.page.goto(SETUP);
  await phone.synced();
  if (phone.page.url() !== APP) throw new Error(`setup fragment still in URL: ${phone.page.url()}`);
  if (await phone.box.evaluate((el) => el === document.activeElement)) throw new Error('the box took focus on open: the keyboard would come up by itself');

  step('phone: capture offline, with a prefix and a relative time');
  await phone.page.evaluate(async () => void (await navigator.serviceWorker.ready)); // stored, so it can open again offline
  await phone.context.setOffline(true);
  await phone.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await phone.capture('over 10 minuten oven uit');
  await phone.page.getByText(/^Saved → Personal · ⏰ (tomorrow )?\d\d:\d\d · Oven uit/).waitFor({ timeout: 5000 });
  await phone.page.locator('.toast').getByText('not scheduled yet: offline').waitFor({ timeout: 5000 });
  if ((await phone.box.inputValue()) !== '') throw new Error('box was not cleared');
  if (!(await phone.box.evaluate((el) => el === document.activeElement))) throw new Error('box lost focus after saving');
  // Leaving the app with an empty box lets go of it; half-typed text keeps it.
  const leaveAndReturn = () =>
    phone.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  await leaveAndReturn();
  if (await phone.box.evaluate((el) => el === document.activeElement)) throw new Error('an empty box kept focus after leaving the app');
  await phone.box.fill('half getypt');
  await leaveAndReturn();
  if (!(await phone.box.evaluate((el) => el === document.activeElement))) throw new Error('half-typed text lost the box after leaving the app');
  await phone.box.fill('');
  await phone.capture('G Ketchup');
  await phone.page.getByText('Saved → Shopping · Ketchup').waitFor({ timeout: 5000 });
  await phone.capture('w kwartaalcijfers nakijken');
  await phone.status.getByText('Offline · 6 waiting').waitFor({ timeout: 5000 });
  await see(phone.page, 'Oven uit'); // has a reminder today, so it is pinned on Home
  await phone.page.locator('li').getByText('not scheduled yet: offline').waitFor({ timeout: 5000 });

  step('phone: still there after closing and reopening offline');
  await phone.page.reload();
  await see(phone.page, 'Oven uit');
  await phone.tab('Shopping');
  await see(phone.page, 'Ketchup');
  await phone.tab('Work');
  await see(phone.page, 'Kwartaalcijfers nakijken');

  step('phone: back online, everything syncs');
  await phone.context.setOffline(false);
  await phone.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await phone.synced();
  if (await phone.page.getByText('not scheduled yet').count()) throw new Error('"not scheduled" warning stayed after syncing');

  step('home: this week\'s captures from every list except groceries, with their list');
  await phone.tab('Home');
  await phone.page.locator('main li', { hasText: 'Kwartaalcijfers nakijken' }).getByText('Work', { exact: true }).waitFor({ timeout: 5000 });
  await phone.page.locator('main li', { hasText: 'Oven uit' }).getByText('Personal', { exact: true }).waitFor({ timeout: 5000 });
  await phone.page.getByRole('heading', { name: 'Today', exact: true }).waitFor({ timeout: 5000 });
  if (await phone.page.locator('main li', { hasText: 'Ketchup' }).count()) throw new Error('a grocery is listed on Home');

  step('laptop: sees what the phone captured');
  const laptop = await device('laptop');
  await laptop.page.goto(SETUP);
  await laptop.synced();
  await see(laptop.page, 'Oven uit');
  await laptop.tab('Shopping');
  await see(laptop.page, 'Ketchup');

  step('laptop: ticks the grocery; phone shows it under Recent after syncing');
  await laptop.page.getByLabel('Mark done: Ketchup').click();
  await laptop.page.getByText('Done · Ketchup').waitFor({ timeout: 5000 });
  await laptop.synced();
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Shopping');
  await phone.page.locator('.recent button', { hasText: 'Ketchup' }).waitFor({ timeout: 10000 });

  step('phone: re-add from Recent');
  await phone.page.locator('.recent button', { hasText: 'Ketchup' }).click();
  await phone.page.getByLabel('Mark done: Ketchup').waitFor({ timeout: 5000 });

  step('phone: undo removes a capture');
  await phone.capture('p vergissing');
  await phone.page.getByRole('button', { name: 'Undo' }).click();
  await phone.tab('Personal');
  await gone(phone.page, 'Vergissing');

  step('phone: tap the toast to fix the list and the title');
  await phone.capture('w taart bestellen');
  await phone.page.getByText('Tap to fix').click();
  const dialog = phone.page.getByRole('dialog', { name: 'Fix item' });
  await dialog.getByLabel('Title', { exact: true }).fill('taart bestellen voor zaterdag');
  await dialog.getByText('Personal', { exact: true }).click();
  // A deadline a month ahead, whenever this test runs.
  await dialog.getByLabel('Deadline').fill(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  await dialog.getByRole('button', { name: 'Save' }).click();
  await phone.tab('Personal');
  await see(phone.page, 'Taart bestellen voor zaterdag');
  await phone.page.getByText(/^due /).first().waitFor({ timeout: 5000 });
  await phone.synced();

  step('laptop: gets the fix, not the undone capture');
  await laptop.page.reload();
  await laptop.synced();
  await laptop.tab('Personal');
  await see(laptop.page, 'Taart bestellen voor zaterdag');
  if (await laptop.page.getByText('vergissing').count()) throw new Error('undone capture reached the laptop');

  step('notification tap: opens the snooze sheet for that item');
  const server = (body) =>
    fetch(`${API}/v1/sync`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }).then((r) => r.json());
  const oven = (await server({ since: 0 })).items.find((i) => i.title === 'Oven uit');
  await phone.page.goto(`${APP}?item=${oven.id}`);
  const sheet = phone.page.getByRole('dialog', { name: 'Snooze' });
  await sheet.getByText('Oven uit').waitFor({ timeout: 10000 });
  if (phone.page.url() !== APP) throw new Error(`item parameter still in URL: ${phone.page.url()}`);

  await sheet.getByRole('button', { name: 'Close' }).click();

  step('snooze sheet: "+1 day" is the same time a day later');
  /** Puts an item straight on the server, as another device would. */
  const put = async (item) => {
    const stamp = new Date().toISOString();
    const row = { ...item, createdAt: item.createdAt ?? stamp, touchedAt: stamp, updatedAt: stamp };
    await server({ since: 0, items: [row] });
    return row;
  };
  /** A reminder of five minutes ago. */
  const goneOff = (title) =>
    put({ ...oven, id: crypto.randomUUID(), title, remindAt: new Date(Math.floor(Date.now() / 60_000) * 60_000 - 300_000).toISOString(), notifiedAt: null, createdAt: undefined });
  const laundry = await goneOff('Was ophangen');
  await phone.page.goto(`${APP}?item=${laundry.id}`); // it comes in with the first sync; then the sheet opens
  await sheet.getByRole('button', { name: /^\+1 day/ }).click();
  await phone.page.getByText(/^Snoozed → ⏰ .+ · Was ophangen/).waitFor({ timeout: 5000 });
  await phone.synced();
  const dayLater = (await server({ since: 0 })).items.find((i) => i.id === laundry.id);
  const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/Amsterdam' });
  const hours = (Date.parse(dayLater.remindAt) - Date.parse(laundry.remindAt)) / 3_600_000; // 23 or 25 when the clocks change
  if (clock(dayLater.remindAt) !== clock(laundry.remindAt) || hours < 23 || hours > 25) throw new Error(`"+1 day" moved ${laundry.remindAt} to ${dayLater.remindAt}`);
  await put({ ...dayLater, deletedAt: new Date().toISOString() });

  step('snooze sheet: "Tomorrow morning" is the morning time from the settings');
  await phone.page.goto(`${APP}?item=${oven.id}`);
  await sheet.getByRole('button', { name: /Tomorrow morning/ }).click();
  await phone.page.getByText(/^Snoozed → ⏰ tomorrow 07:45 · Oven uit/).waitFor({ timeout: 5000 });
  await phone.synced();
  const snoozed = (await server({ since: 0 })).items.find((i) => i.id === oven.id);
  if (!/T0[56]:45:00\.000Z$/.test(snoozed.remindAt)) throw new Error(`snooze did not reach the server: ${snoozed.remindAt}`);

  step('a reminder in the app: a tap shows the snooze options, and they only move it later');
  await phone.tab('Personal');
  const ovenRow = phone.page.locator('main li', { hasText: 'Oven uit' }).locator('button.body');
  const reminder = phone.page.getByRole('dialog', { name: 'Personal' });
  /** The reminder's time on the server, once it is no longer `before`. */
  const movedFrom = async (before) => {
    for (let i = 0; i < 50; i++) {
      const { remindAt } = (await server({ since: 0 })).items.find((x) => x.id === oven.id);
      if (remindAt !== before) return remindAt;
      await phone.page.waitForTimeout(200);
    }
    throw new Error(`the reminder is still set for ${before} on the server`);
  };
  // It is set for tomorrow morning now: the options count from there, and "Tomorrow morning" itself is not one.
  await ovenRow.click();
  await reminder.getByRole('button', { name: /^\+1 hour tomorrow 08:45/ }).waitFor({ timeout: 5000 });
  if (await reminder.getByRole('button', { name: /Tomorrow morning/ }).count()) throw new Error('an option that does not move the reminder later is offered as a snooze');
  await reminder.getByRole('button', { name: /^\+1 day/ }).click();
  await phone.page.getByText(/^Snoozed → ⏰ .+ 07:45 · Oven uit/).waitFor({ timeout: 5000 });
  await reminder.waitFor({ state: 'hidden' });
  const dayOn = await movedFrom(snoozed.remindAt);
  const later = (Date.parse(dayOn) - Date.parse(snoozed.remindAt)) / 3_600_000;
  if (later < 23 || later > 25) throw new Error(`"+1 day" in the app moved it by ${later} hours`);

  step('a reminder in the app: one whose time has passed is put off from now, and a tap on its text still edits it');
  const noonYesterday = `${new Date(Date.now() - 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })}T12:00`;
  await ovenRow.click();
  await reminder.getByRole('button', { name: 'Pick a time' }).click();
  if (!(await reminder.getByLabel('Remind me at').inputValue()).endsWith('T07:45')) throw new Error("Pick a time does not start at the reminder's own time");
  await reminder.getByLabel('Remind me at').fill(noonYesterday);
  await reminder.getByRole('button', { name: 'Set', exact: true }).click();
  await reminder.waitFor({ state: 'hidden' });
  const passed = await movedFrom(dayOn);
  await ovenRow.click();
  await reminder.getByRole('button', { name: /^Tonight/ }).waitFor({ timeout: 5000 });
  await reminder.getByRole('button', { name: /^\+1 day/ }).click();
  await reminder.waitFor({ state: 'hidden' });
  const late = await movedFrom(passed);
  const wait = (Date.parse(late) - Date.now()) / 3_600_000;
  if (!clock(late).startsWith('12:00') || wait < 3 || wait > 45) throw new Error(`"+1 day" moved a reminder of ${noonYesterday} to ${late}`);
  await ovenRow.click();
  await reminder.getByText('Oven uit', { exact: true }).click();
  await phone.page.getByRole('dialog', { name: 'Fix item' }).getByRole('button', { name: 'Close' }).click();

  step('Home: "Snooze all" shows under Due today too, once a reminder there has gone off');
  const wentOff = await goneOff('Net afgegaan'); // five minutes ago: under Due today (just after midnight: Overdue)
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Home');
  await phone.page.getByRole('button', { name: 'Snooze all overdue' }).waitFor({ timeout: 5000 });

  step('Home: "Snooze all" puts everything in red off at once, a passed deadline too');
  const amsterdamDay = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
  const minuteAgo = (hours) => new Date(Math.floor((Date.now() - hours * 3_600_000) / 60_000) * 60_000).toISOString();
  const overdue = [
    await put({ ...oven, id: crypto.randomUUID(), title: 'Achterstallig een', remindAt: minuteAgo(30), dueAt: null, status: 'open', notifiedAt: null, createdAt: undefined }),
    await put({ ...oven, id: crypto.randomUUID(), title: 'Achterstallig twee', remindAt: minuteAgo(50), dueAt: null, status: 'open', notifiedAt: null, createdAt: undefined }),
    await put({ ...oven, id: crypto.randomUUID(), title: 'Achterstallige deadline', remindAt: null, dueAt: amsterdamDay(Date.now() - 2 * 86_400_000), status: 'open', notifiedAt: null, createdAt: undefined }),
  ];
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Home');
  await phone.page.getByRole('heading', { name: 'Overdue' }).waitFor({ timeout: 5000 });
  await phone.page.getByRole('button', { name: 'Snooze all overdue' }).click();
  const snoozeAll = phone.page.getByRole('dialog', { name: 'Snooze all' });
  await snoozeAll.getByText(/^\d+ overdue items$/).waitFor({ timeout: 5000 });
  await snoozeAll.getByText('Deadlines that have passed move to the day they come back.').waitFor({ timeout: 5000 });
  await snoozeAll.getByRole('button', { name: /^\+1 day/ }).click();
  await phone.page.getByText(/^Snoozed \d+ → ⏰ /).waitFor({ timeout: 5000 });
  await snoozeAll.waitFor({ state: 'hidden' });
  if (await phone.page.getByRole('heading', { name: 'Overdue' }).count()) throw new Error('something is still overdue after Snooze all');
  if (await phone.page.locator('main li.late').count()) throw new Error('something is still red on Home after Snooze all');
  await phone.synced();
  const afterAll = (await server({ since: 0 })).items;
  for (const before of [wentOff, ...overdue.slice(0, 2)]) {
    const now = afterAll.find((i) => i.id === before.id);
    if (clock(now.remindAt) !== clock(before.remindAt) || Date.parse(now.remindAt) <= Date.now() || now.notifiedAt) {
      throw new Error(`"Snooze all" moved ${before.title} from ${before.remindAt} to ${now.remindAt} (notified ${now.notifiedAt})`);
    }
  }
  const deadline = afterAll.find((i) => i.id === overdue[2].id);
  const tomorrowDay = new Date(Date.parse(`${amsterdamDay(Date.now())}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  if (deadline.remindAt || deadline.dueAt !== tomorrowDay) throw new Error(`"Snooze all" made the deadline ${deadline.dueAt}, reminder ${deadline.remindAt}`);
  for (const item of afterAll.filter((i) => [wentOff, ...overdue].some((o) => o.id === i.id))) await put({ ...item, deletedAt: new Date().toISOString() });

  step('Home: "Snooze all" leaves alone what keeps reminding, and says so');
  const other = await goneOff('Kan wel later');
  const nagging = await put({ ...other, id: crypto.randomUUID(), title: 'Pillen innemen', nag: true, createdAt: undefined });
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Home');
  await phone.page.getByRole('button', { name: 'Snooze all overdue' }).click();
  await snoozeAll.getByText('1 overdue item', { exact: true }).waitFor({ timeout: 5000 });
  await snoozeAll.getByText('“Pillen innemen” stays: it keeps reminding you until it is done.').waitFor({ timeout: 5000 });
  await snoozeAll.getByRole('button', { name: /^\+1 day/ }).click();
  await phone.page.getByText(/^Snoozed 1 → ⏰ /).waitFor({ timeout: 5000 });
  await snoozeAll.waitFor({ state: 'hidden' });
  await phone.synced();
  const afterPills = (await server({ since: 0 })).items;
  const stayed = afterPills.find((i) => i.id === nagging.id);
  if (stayed.remindAt !== nagging.remindAt || !stayed.nag) throw new Error(`"Snooze all" moved what keeps reminding from ${nagging.remindAt} to ${stayed.remindAt}`);
  if (Date.parse(afterPills.find((i) => i.id === other.id).remindAt) <= Date.now()) throw new Error('"Snooze all" left the ordinary reminder where it was');
  await phone.page.locator('main li.late', { hasText: 'Pillen innemen' }).waitFor({ timeout: 5000 });
  if (await phone.page.getByRole('button', { name: 'Snooze all overdue' }).count()) throw new Error('"Snooze all" is offered with only something that keeps reminding in red');
  for (const item of afterPills.filter((i) => i.id === nagging.id || i.id === other.id)) await put({ ...item, deletedAt: new Date().toISOString() });

  step('notification button: Done on the server shows up in the app');
  const acted = await fetch(`${API}/v1/items/${oven.id}/action`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ action: 'done' }) });
  if (acted.status !== 200) throw new Error(`action endpoint said ${acted.status}`);
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Personal');
  await gone(phone.page, 'Oven uit');

  step('notifications: a reminder that is dealt with in the app takes its notification along');
  // Four reminders of five minutes ago, and their notifications as the service worker shows them.
  const reminders = [];
  for (const title of ['Melding een', 'Melding twee', 'Melding drie', 'Melding vier']) reminders.push(await goneOff(title));
  const origin = new URL(APP).origin;
  await phone.context.grantPermissions(['clipboard-read', 'clipboard-write', 'notifications'], { origin });
  await phone.page.reload();
  await phone.synced();
  await phone.page.evaluate(async (items) => {
    const registration = await navigator.serviceWorker.ready;
    for (const { id, title } of items) await registration.showNotification(title, { tag: `item-${id}`, data: { kind: 'reminder', itemId: id, actions: [] } });
    await registration.showNotification('Today: 4 reminders', { tag: 'digest', data: { kind: 'digest', itemId: null, actions: [] } });
  }, reminders);
  const showing = () =>
    phone.page.evaluate(async () => {
      const all = await (await navigator.serviceWorker.ready).getNotifications();
      return all.map((n) => n.title.replace('Melding ', '').replace(/^Today.*/, 'digest')).sort().join();
    });
  /** The notifications that are left, within a few seconds. */
  const left = async (wanted, after) => {
    let now = '';
    for (let i = 0; i < 50 && now !== wanted; i++) {
      if (i) await phone.page.waitForTimeout(100);
      now = await showing();
    }
    if (now !== wanted) throw new Error(`notifications left after ${after}: ${now || 'none'}, expected ${wanted}`);
  };
  await left('digest,drie,een,twee,vier', 'showing them');
  await phone.tab('Home');
  await phone.page.getByRole('button', { name: 'Mark done: Melding een' }).click();
  await left('digest,drie,twee,vier', 'ticking one off');
  await phone.page.locator('main li', { hasText: 'Melding twee' }).locator('button.body').click();
  await reminder.getByRole('button', { name: /^\+1 day/ }).click();
  await left('digest,drie,vier', 'snoozing one');

  step('notifications: without a connection it stays until the server knows');
  await phone.context.setOffline(true);
  await phone.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await phone.page.locator('main li', { hasText: 'Melding drie' }).locator('button.body').click();
  await reminder.getByRole('button', { name: /^\+1 hour/ }).click();
  await phone.page.locator('.toast').getByText('not scheduled yet: offline').waitFor({ timeout: 5000 });
  await phone.page.waitForTimeout(500);
  await left('digest,drie,vier', 'snoozing one offline');
  await phone.context.setOffline(false);
  await phone.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await left('digest,vier', 'coming back online');

  step('notifications: ticked off on the laptop, gone from the phone once the app is open there');
  await laptop.page.reload();
  await laptop.synced();
  await laptop.tab('Home');
  await laptop.page.getByRole('button', { name: 'Mark done: Melding vier' }).click();
  for (let i = 0; i < 50 && (await server({ since: 0 })).items.find((x) => x.title === 'Melding vier').status !== 'done'; i++) await laptop.page.waitForTimeout(100);
  await left('digest,vier', 'ticking one off on the laptop');
  await phone.page.reload();
  await left('digest', 'opening the app on the phone');
  await phone.page.evaluate(async () => {
    for (const n of await (await navigator.serviceWorker.ready).getNotifications()) n.close();
  });
  await phone.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  for (const item of reminders) await put({ ...item, deletedAt: new Date().toISOString() });
  await phone.page.reload();
  await phone.synced();

  step('smart sorting: one capture becomes three sorted items, and the toast follows');
  await phone.tab('Home');
  await phone.capture('sorteer melk, brood en maandag tandarts bellen');
  // While the model works, the toast names no list and the item is not in any list tab yet.
  await phone.page.getByText('Sorting… · Tap to fix').waitFor({ timeout: 5000 });
  await phone.page.getByText('Saved → 3 items · Melk · Brood · Tandarts bellen').waitFor({ timeout: 10000 });
  await phone.tab('Shopping');
  await phone.page.getByRole('heading', { name: 'Food' }).waitFor({ timeout: 5000 });
  if (await phone.page.getByRole('heading', { name: 'Dairy & eggs' }).count()) throw new Error('an old section is still shown');
  await phone.page.getByLabel('Mark done: Melk').waitFor({ timeout: 5000 });
  await phone.tab('Personal');
  await see(phone.page, 'Tandarts bellen');
  await phone.page.getByText('Mon 7 Jan 2030 07:45', { exact: true }).waitFor({ timeout: 5000 });
  const sortCall = modelCalls.find((c) => c.capture.startsWith('sorteer'));
  if (sortCall?.key !== 'e2e-key' || sortCall?.model !== 'claude-haiku-5-5') throw new Error(`unexpected model call: ${JSON.stringify(sortCall)}`);

  step('smart sorting: the same grocery again raises the quantity instead of adding a line');
  await phone.capture('sorteer melk, brood en maandag tandarts bellen');
  await phone.synced();
  await phone.tab('Shopping');
  await phone.page.getByLabel('Mark done: Melk × 2').waitFor({ timeout: 10000 });
  if ((await phone.page.getByLabel(/^Mark done: Melk/).count()) !== 1) throw new Error('duplicate grocery line');

  step('renaming a sorted grocery changes what the list shows');
  await phone.tab('Shopping');
  await phone.page.locator('li', { hasText: 'Brood' }).locator('button.body').click();
  const rename = phone.page.getByRole('dialog', { name: 'Fix item' });
  await rename.getByLabel('Title', { exact: true }).fill('volkoren brood');
  await rename.getByRole('button', { name: 'Save' }).click();
  await phone.page.getByLabel('Mark done: Volkoren brood × 2').waitFor({ timeout: 5000 });
  // Wait until the rename has really reached the server before reloading.
  for (let i = 0; i < 50 && !(await server({ since: 0 })).items.some((x) => x.title === 'Volkoren brood'); i++) await phone.page.waitForTimeout(200);
  await phone.synced();
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Shopping');
  await phone.page.getByLabel('Mark done: Volkoren brood × 2').waitFor({ timeout: 5000 });

  step('the edit sheet moves a grocery to another section, and it stays there');
  const under = (section) => phone.page.locator(`xpath=//main//h2[normalize-space()="${section}"]/following-sibling::ul[1]`);
  const sectionOnServer = async (title) => (await server({ since: 0 })).items.find((x) => x.title === title && !x.deletedAt)?.grocery?.section;
  await phone.page.locator('li', { hasText: 'Volkoren brood' }).locator('button.body').click();
  const pick = phone.page.getByRole('dialog', { name: 'Fix item' });
  // Shown under Food: that one is picked.
  if (!(await pick.getByRole('radio', { name: 'Food', exact: true }).isChecked())) throw new Error('the edit sheet does not show the grocery\'s section');
  await pick.getByText('Household', { exact: true }).click();
  await pick.getByRole('button', { name: 'Save' }).click();
  await under('Household').getByLabel('Mark done: Volkoren brood × 2').waitFor({ timeout: 5000 });
  if (await under('Food').getByText('Volkoren brood').count()) throw new Error('the grocery is still under Food');
  for (let i = 0; i < 50 && (await sectionOnServer('Volkoren brood')) !== 'Household'; i++) await phone.page.waitForTimeout(200);
  if ((await sectionOnServer('Volkoren brood')) !== 'Household') throw new Error('the section did not reach the server');
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Shopping');
  await under('Household').getByLabel('Mark done: Volkoren brood × 2').waitFor({ timeout: 5000 });
  // And back to Food, so the rest of the test sees the list as before.
  await phone.page.locator('li', { hasText: 'Volkoren brood' }).locator('button.body').click();
  await pick.getByText('Food', { exact: true }).click();
  await pick.getByRole('button', { name: 'Save' }).click();
  await under('Food').getByLabel('Mark done: Volkoren brood × 2').waitFor({ timeout: 5000 });
  await phone.synced();

  step('no jump: when the model does not answer, the item waits a few seconds, then shows under Personal');
  await phone.tab('Personal');
  await phone.capture('fiets naar de maker');
  await phone.page.getByText('Saved · Fiets naar de maker').waitFor({ timeout: 5000 });
  if (await phone.page.locator('li', { hasText: 'Fiets naar de maker' }).count()) throw new Error('item was listed while still being sorted');
  await phone.page.locator('li', { hasText: 'Fiets naar de maker' }).waitFor({ timeout: 10000 });

  step('spending: the app shows what sorting has cost');
  await phone.status.click();
  const spending = phone.page.locator('section', { hasText: 'Spending' });
  await spending.getByRole('row', { name: /All time \$0\.00\d\d \d+ captures/ }).waitFor({ timeout: 10000 });
  await spending.getByRole('row', { name: /Today .* of 300 allowed/ }).waitFor({ timeout: 5000 });
  await phone.page.keyboard.press('Escape');
  await phone.page.getByRole('dialog', { name: 'Unforget' }).waitFor({ state: 'hidden' });

  step('smart sorting: switched off, the model is not called');
  await phone.openSettings();
  await phone.settings.getByLabel('Sort captures automatically').uncheck();
  await phone.saveSettings();
  await phone.synced();
  const before = modelCalls.length;
  await phone.capture('sorteer dit niet');
  await phone.synced();
  await phone.page.waitForTimeout(500);
  if (modelCalls.length !== before) throw new Error('model was called while sorting is off');
  await phone.openSettings();
  await phone.settings.getByLabel('Sort captures automatically').check();
  await phone.saveSettings();
  await phone.synced();

  step('settings: invalid values are explained, not saved');
  await phone.openSettings();
  await phone.settings.getByLabel('Work', { exact: true }).fill('p');
  await phone.settings.getByRole('button', { name: 'Save settings' }).click();
  await phone.settings.getByText('The prefixes must all be different.').waitFor({ timeout: 5000 });

  step('a capture made at the very moment a sync comes in stays on the screen');
  await put({ ...oven, id: crypto.randomUUID(), title: 'Van een ander apparaat', remindAt: null, notifiedAt: null, createdAt: undefined });
  const toasts = await phone.box.evaluate(async (box) => {
    // As soon as the app reads its items again after the sync, the next thing is typed.
    const { getAll } = IDBIndex.prototype;
    IDBIndex.prototype.getAll = function (...args) {
      const request = getAll.apply(this, args);
      if (this.name === 'status' && args[0] === 'open') {
        IDBIndex.prototype.getAll = getAll;
        box.value = 'snel er achteraan';
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.form.requestSubmit();
      }
      return request;
    };
    const seen = [];
    const observer = new MutationObserver(() => {
      const text = document.querySelector('.toast')?.innerText;
      if (text && text !== seen.at(-1)) seen.push(text);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    window.dispatchEvent(new Event('online')); // makes it sync
    await new Promise((resolve) => setTimeout(resolve, 1500));
    observer.disconnect();
    return seen;
  });
  if (!toasts.length || toasts.some((t) => !t.startsWith('Saved · Snel er achteraan\nSorting…'))) throw new Error(`the toast said ${JSON.stringify(toasts)}`);
  await phone.synced();
  for (const item of (await server({ since: 0 })).items.filter((i) => ['Van een ander apparaat', 'Snel er achteraan'].includes(i.title))) await put({ ...item, deletedAt: new Date().toISOString() });

  step('settings: a changed prefix and grocery order work at once and reach the laptop');
  await phone.settings.getByLabel('Work', { exact: true }).fill('j');
  await phone.settings.getByLabel('Shopping sections').fill('Other\nFood');
  await phone.saveSettings();
  await phone.page.getByText('Settings saved').waitFor({ timeout: 5000 });
  await phone.capture('j kantoor bellen');
  await phone.page.getByText('Saved → Work · Kantoor bellen').waitFor({ timeout: 5000 });
  await phone.synced();
  await phone.tab('Shopping');
  const headings = await phone.page.locator('main h2').allInnerTexts();
  if (headings.slice(0, 2).join('|').toLowerCase() !== 'other|food') throw new Error(`grocery sections out of order: ${headings}`);
  await laptop.page.reload();
  await laptop.synced();
  await laptop.capture('j vanaf de laptop');
  await laptop.page.getByText('Saved → Work · Vanaf de laptop').waitFor({ timeout: 5000 });
  await laptop.synced();

  step('settings: "+1 day" can be a notification button, and stays away from the snooze sheet once switched off');
  await phone.openSettings();
  const oneDay = phone.settings.getByRole('checkbox', { name: '+1 day', exact: true });
  if (!(await oneDay.isChecked())) throw new Error('"+1 day" is not on by itself');
  await phone.settings.getByText('+1 day', { exact: true }).click();
  await phone.settings.getByLabel('Second button').selectOption({ label: 'Snooze 1 day' });
  await phone.saveSettings();
  await phone.synced();
  const kept = (await server({ since: 0 })).settings.value;
  if (kept.notificationButtons.join() !== 'done,snooze:1d' || kept.snoozePresets.join() !== '1h,tonight,tomorrow-morning') throw new Error(`the settings on the server: ${JSON.stringify(kept)}`);
  await phone.page.reload();
  await phone.synced();
  await phone.openSettings();
  if (await oneDay.isChecked()) throw new Error('"+1 day" came back after it was switched off');
  await phone.settings.getByText('+1 day', { exact: true }).click();
  await phone.saveSettings();
  await phone.synced();

  step('notifications: "Later…" is a text field; what is typed there moves the reminder, and the notification says where to');
  await phone.openSettings();
  await phone.settings.getByLabel('Second button').selectOption({ label: 'Later… (you type when)' });
  await phone.saveSettings();
  await phone.synced();
  const chosen = (await server({ since: 0 })).settings.value.notificationButtons.join();
  if (chosen !== 'done,snooze:ask') throw new Error(`the buttons on the server: ${chosen}`);
  await phone.context.grantPermissions(['clipboard-read', 'clipboard-write', 'notifications'], { origin });
  const devtools = await phone.context.newCDPSession(phone.page);
  const registrationId = await new Promise((resolve) => {
    devtools.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations[0] && resolve(e.registrations[0].registrationId));
    void devtools.send('ServiceWorker.enable');
  });
  /** A reminder that goes off, with the message the server sends for it (its form is checked in snooze.test.ts). */
  const goesOff = async (title) => {
    const item = await goneOff(title);
    const actions = [
      { action: 'done', title: 'Done' },
      { action: 'snooze:ask', title: 'Later…', type: 'text', placeholder: '2 uur, morgen, na het eten…' },
    ];
    const data = JSON.stringify({ kind: 'reminder', title, body: '⏰ 14:13 · Personal', tag: `item-${item.id}`, itemId: item.id, actions });
    await devtools.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data });
    return item;
  };
  /**
   * Presses a button on its notification, or (with no action) the notification itself, with words
   * typed into it as Chrome on a phone passes them. Waits for the service worker to finish, unless
   * told not to.
   */
  const press = (item, action = '', reply = null, wait = true) =>
    phone.context.serviceWorkers()[0].evaluate(
      async ([tag, action, reply, wait]) => {
        const [notification] = await self.registration.getNotifications({ tag });
        const event = new NotificationEvent('notificationclick', { notification, action });
        if (reply !== null) Object.defineProperty(event, 'reply', { value: reply });
        let work = null;
        event.waitUntil = (promise) => (work = promise); // Chrome refuses the real one on a press it didn't see itself
        self.dispatchEvent(event);
        if (wait) await work;
      },
      [`item-${item.id}`, action, reply, wait],
    );
  /** What the notifications say, with their buttons, within a few seconds. */
  const notes = async (wanted, after) => {
    let now = null;
    const seen = new Set();
    for (let i = 0; i < 60 && (wanted instanceof RegExp ? !wanted.test(now ?? '') : now !== wanted); i++) {
      if (i) await phone.page.waitForTimeout(100);
      now = await phone.page.evaluate(async () => {
        const all = await (await navigator.serviceWorker.ready).getNotifications();
        return all.map((n) => `${n.title} · ${n.body} [${n.actions.map((a) => a.title).join('] [')}]`).join('\n');
      });
      seen.add(now || 'none');
    }
    if (wanted instanceof RegExp ? !wanted.test(now) : now !== wanted)
      throw new Error(`notifications after ${after}:\n${[...seen].join('\n then: ')}\nexpected:\n${wanted || 'none'}`);
  };
  const itemNow = async (item) => (await server({ since: 0 })).items.find((i) => i.id === item.id);
  const minutesAway = async (item) => (Date.parse((await itemNow(item)).remindAt) - Date.now()) / 60_000;

  // An amount is read by code: no model.
  const twoHours = await goesOff('Melding straks');
  await notes('Melding straks · ⏰ 14:13 · Personal [Done] [Later…]', 'a push message');
  const callsBeforeLater = modelCalls.length;
  await press(twoHours, 'snooze:ask', '2 uur', false);
  await notes(/^Melding straks · Snoozed to (?:tomorrow )?\d{2}:\d{2} ✓ \[\]$/, 'typing "2 uur"');
  await notes('', 'a few seconds later'); // the notification goes by itself
  const away = await minutesAway(twoHours);
  if (away < 118 || away > 121) throw new Error(`"2 uur" is ${away} minutes away`);
  if (modelCalls.length !== callsBeforeLater) throw new Error('"2 uur" was sent to the model');

  // Words go to the model; words that are no moment leave the reminder as it was, and the field stays.
  const tomorrow = await goesOff('Melding morgen');
  await notes('Melding morgen · ⏰ 14:13 · Personal [Done] [Later…]', 'a second push message');
  const beforeOk = (await itemNow(tomorrow)).remindAt;
  await press(tomorrow, 'snooze:ask', 'ok');
  await notes("Melding morgen · Didn't get “ok”. Try “2 uur”, “morgen” or “14:30”.\n⏰ 14:13 · Personal [Done] [Later…]", 'typing "ok"');
  if ((await itemNow(tomorrow)).remindAt !== beforeOk) throw new Error('"ok" moved the reminder');
  await press(tomorrow, 'snooze:ask', 'morgen');
  await notes('', 'typing "morgen"');
  const nextDay = await itemNow(tomorrow);
  const gap = (Date.parse(nextDay.remindAt) - Date.parse(tomorrow.remindAt)) / 3_600_000; // 23 or 25 when the clocks change
  if (clock(nextDay.remindAt) !== clock(tomorrow.remindAt) || gap < 23 || gap > 25) throw new Error(`"morgen" moved ${tomorrow.remindAt} to ${nextDay.remindAt}`);
  if (!modelCalls.slice(callsBeforeLater).some((c) => c.tool === 'set_moment' && c.capture === 'morgen')) throw new Error('"morgen" did not go to the model');

  // Without a connection nothing changes, and the notification says so; typing again later works.
  const offline = await goesOff('Melding offline');
  await notes('Melding offline · ⏰ 14:13 · Personal [Done] [Later…]', 'a third push message');
  await phone.context.setOffline(true);
  await press(offline, 'snooze:ask', '1 uur');
  await notes('Melding offline · Not snoozed: No connection.\n⏰ 14:13 · Personal [Done] [Later…]', 'typing offline');
  await phone.context.setOffline(false);
  await press(offline, 'snooze:ask', '1 uur');
  await notes('', 'typing back online');
  const hour = await minutesAway(offline);
  if (hour < 58 || hour > 61) throw new Error(`"1 uur" is ${hour} minutes away`);

  // A Chrome that shows a plain button sends no words: the app opens with the snooze sheet.
  const plain = await goesOff('Melding toch klaar');
  await notes('Melding toch klaar · ⏰ 14:13 · Personal [Done] [Later…]', 'a fourth push message');
  await press(plain, 'snooze:ask');
  await sheet.getByText('Melding toch klaar').waitFor({ timeout: 10000 });
  await notes('', 'pressing Later… without words');
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  for (let i = 0; i < 50 && (await itemNow(plain)).status !== 'done'; i++) await phone.page.waitForTimeout(100);
  if ((await itemNow(plain)).status !== 'done') throw new Error('Done on the sheet did not reach the server');
  for (const item of [twoHours, tomorrow, offline, plain]) await put({ ...item, deletedAt: new Date().toISOString() });

  step('notifications: "Add" on the digest saves what is typed there; without a connection the app opens and saves it');
  const digest = JSON.stringify({
    kind: 'digest',
    title: 'Today: 1 reminder',
    body: '⏰ 09:00 Garage bellen',
    tag: 'digest',
    itemId: null,
    actions: [{ action: 'add', title: 'Add', type: 'text', placeholder: 'Type anything…' }],
  });
  const pressDigest = (reply, wait = true) =>
    phone.context.serviceWorkers()[0].evaluate(
      async ([reply, wait]) => {
        const [notification] = await self.registration.getNotifications({ tag: 'digest' });
        const event = new NotificationEvent('notificationclick', { notification, action: 'add' });
        Object.defineProperty(event, 'reply', { value: reply });
        let work = null;
        event.waitUntil = (promise) => (work = promise);
        self.dispatchEvent(event);
        if (wait) await work;
      },
      [reply, wait],
    );
  await devtools.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: digest });
  await notes('Today: 1 reminder · ⏰ 09:00 Garage bellen [Add]', 'the digest');
  await pressDigest('fietsband plakken', false);
  await notes(/^Today: 1 reminder · Saved .*Fietsband plakken ✓ \[\]$/, 'typing into the digest');
  await notes('', 'a few seconds later');
  await phone.synced();
  const added = (await server({ since: 0 })).items.find((i) => i.title === 'Fietsband plakken');
  if (!added) throw new Error('what was typed into the digest is not on the server');
  await phone.page.locator('li', { hasText: 'Fietsband plakken' }).first().waitFor({ timeout: 10000 });

  await devtools.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: digest });
  await notes('Today: 1 reminder · ⏰ 09:00 Garage bellen [Add]', 'the digest again');
  await phone.context.setOffline(true);
  await pressDigest('boek terugbrengen');
  await phone.page.getByText(/Saved.* · Boek terugbrengen/).waitFor({ timeout: 10000 });
  await notes('Today: 1 reminder · ⏰ 09:00 Garage bellen [Add]', 'typing into the digest offline');
  await phone.context.setOffline(false);
  await phone.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await phone.synced();
  const offlineAdded = (await server({ since: 0 })).items.find((i) => i.title === 'Boek terugbrengen');
  if (!offlineAdded) throw new Error('what was typed offline did not reach the server');
  await phone.page.evaluate(async () => {
    for (const n of await (await navigator.serviceWorker.ready).getNotifications()) n.close();
  });
  for (const item of [added, offlineAdded]) await put({ ...item, deletedAt: new Date().toISOString() });
  await phone.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await phone.page.reload();
  await phone.synced();

  step('thoughts: "t Anouk: …" starts a topic, "Anouk: …" then files straight into it, without the sorter');
  const callsBefore = modelCalls.length;
  await phone.capture('t Anouk: vragen hoe haar presentatie ging');
  await phone.page.getByText('Saved → Thoughts › Anouk · Vragen hoe haar presentatie ging').waitFor({ timeout: 5000 });
  await phone.capture('anouk: samen naar de film?');
  await phone.page.getByText('Saved → Thoughts › Anouk · Samen naar de film?').waitFor({ timeout: 5000 });
  await phone.capture('Tandarts: bel morgen'); // a new name before a colon is left to the sorter
  await phone.page.getByText('Sorting… · Tap to fix').waitFor({ timeout: 5000 });
  await phone.synced();
  await phone.tab('Thoughts');
  await phone.page.getByRole('heading', { name: 'Anouk', exact: true }).waitFor({ timeout: 5000 });
  const thoughtRows = await phone.page.locator('main li .title').allInnerTexts();
  if (thoughtRows.join('|') !== 'Vragen hoe haar presentatie ging|Samen naar de film?') throw new Error(`thoughts tab shows: ${thoughtRows}`);
  if (modelCalls.slice(callsBefore).some((c) => /presentatie|film/.test(c.capture))) throw new Error('a thought was sent to the sorter');

  step('thoughts: the laptop sees the topic; "Talked about" ticks the topic off, Undo brings it back');
  await laptop.page.reload();
  await laptop.synced();
  await laptop.tab('Thoughts');
  await laptop.page.getByRole('heading', { name: 'Anouk', exact: true }).waitFor({ timeout: 5000 });
  await phone.page.getByRole('button', { name: 'Talked about Anouk' }).click();
  await phone.page.getByText('Talked about Anouk · 2 thoughts').waitFor({ timeout: 5000 });
  await phone.page.getByRole('heading', { name: 'Anouk', exact: true }).waitFor({ state: 'detached', timeout: 5000 });
  await phone.page.getByRole('button', { name: 'Undo' }).click();
  await phone.page.getByRole('heading', { name: 'Anouk', exact: true }).waitFor({ timeout: 5000 });
  await phone.synced();

  step('thoughts: the sorter files a thought under the known topic, in its spelling and word for word');
  await phone.capture('sorteer en vraag Anouk naar haar weekend');
  await phone.page.getByText('Saved → Thoughts › Anouk · Sorteer en vraag Anouk naar haar weekend').waitFor({ timeout: 10000 });
  await phone.page.locator('main li .title', { hasText: 'Sorteer en vraag Anouk naar haar weekend' }).waitFor({ timeout: 5000 });
  if ((await phone.page.getByRole('heading', { name: /anouk/i }).count()) !== 1) throw new Error('the sorted thought started a second Anouk topic');
  const thoughtCall = modelCalls.find((c) => c.capture.startsWith('sorteer en vraag'));
  if (!thoughtCall?.topics?.split(' | ').includes('Anouk')) throw new Error(`the sorter was not told the known topics: ${thoughtCall?.topics}`);

  step('thoughts: a long thought shows a short title; a tap opens it in full, a second tap opens the edit sheet');
  const longText = 'Vragen of ze zin heeft om in het voorjaar een weekend naar Lissabon te gaan, misschien rond haar verjaardag';
  await phone.capture(`t Anouk: ${longText}`);
  const titledRow = phone.page.locator('main li', { hasText: SHORT_TITLE });
  await titledRow.waitFor({ timeout: 10000 });
  if (await phone.page.locator('main li .title', { hasText: 'voorjaar' }).count()) throw new Error('the row shows the full text of a long thought');
  if (!modelCalls.some((c) => c.tool === 'title_note')) throw new Error('no title was asked for');
  await titledRow.locator('button.body').click();
  const popup = phone.page.getByRole('dialog', { name: 'Thought' });
  await popup.getByText(longText, { exact: true }).waitFor({ timeout: 5000 });
  await popup.getByText(SHORT_TITLE, { exact: true }).waitFor({ timeout: 5000 });
  await popup.getByText(longText, { exact: true }).click();
  await popup.waitFor({ state: 'hidden' });
  const fixThought = phone.page.getByRole('dialog', { name: 'Fix item' });
  if ((await fixThought.getByLabel('Thought', { exact: true }).inputValue()) !== longText) throw new Error('the edit sheet does not hold the full text');

  step('thoughts: a short title typed in the edit sheet replaces the one Unforget made, and reaches the server');
  const ownTitle = fixThought.getByLabel('Short title', { exact: true });
  if ((await ownTitle.inputValue()) !== SHORT_TITLE) throw new Error('the short title field does not show the current title');
  await ownTitle.fill('Lissabon-plan');
  await fixThought.getByRole('button', { name: 'Save' }).click();
  await fixThought.waitFor({ state: 'hidden' });
  await phone.page.locator('main li .title', { hasText: 'Lissabon-plan' }).waitFor({ timeout: 5000 });
  await phone.synced();
  const stored = (await server({ since: 0 })).items.find((i) => i.title === longText);
  if (stored?.shortTitle !== 'Lissabon-plan') throw new Error(`the server did not keep the typed title: ${JSON.stringify(stored?.shortTitle)}`);

  step('to-dos: a long Personal item shows a short title; the popup shows it in full and copies the quoted message');
  const message = 'Hoi! Zin om zaterdag te gaan hardlopen en daarna uit eten?';
  const todoText = `Anouk appen: "${message}"`;
  await phone.tab('Personal');
  await phone.capture(`p ${todoText}`);
  const todoRow = phone.page.locator('main li', { hasText: SHORT_TITLE });
  await todoRow.waitFor({ timeout: 10000 });
  if (await phone.page.locator('main li .title', { hasText: 'hardlopen' }).count()) throw new Error('the row shows the full text of a long to-do');
  await todoRow.locator('button.body').click();
  const todoPopup = phone.page.getByRole('dialog', { name: 'Personal' });
  await todoPopup.getByText(todoText, { exact: true }).waitFor({ timeout: 5000 });
  await todoPopup.getByRole('button', { name: 'Copy message' }).click();
  await todoPopup.getByRole('button', { name: 'Copied ✓' }).waitFor({ timeout: 5000 });
  const copied = await phone.page.evaluate(() => navigator.clipboard.readText());
  if (copied !== message) throw new Error(`Copy message copied: ${JSON.stringify(copied)}`);
  await todoPopup.getByText(todoText, { exact: true }).click();
  const fixTodo = phone.page.getByRole('dialog', { name: 'Fix item' });
  if ((await fixTodo.getByLabel('Title', { exact: true }).inputValue()) !== todoText) throw new Error('the edit sheet does not hold the full text');
  if ((await fixTodo.getByLabel('Short title', { exact: true }).inputValue()) !== SHORT_TITLE) throw new Error('the edit sheet does not show the short title');
  await fixTodo.getByRole('button', { name: 'Delete' }).click();
  await fixTodo.waitFor({ state: 'hidden' });

  step('to-dos: the message written for "appen" opens WhatsApp, and one tap copies it');
  await phone.capture('sorteer appje');
  const appRow = phone.page.locator('main li', { hasText: APP_TODO });
  await appRow.waitFor({ timeout: 10000 });
  await appRow.locator('button.body').click();
  await todoPopup.getByText(`“${APP_MESSAGE}”`, { exact: true }).waitFor({ timeout: 15000 });
  const openLink = await todoPopup.getByRole('link', { name: 'Open WhatsApp with this message' }).getAttribute('href');
  if (openLink !== `whatsapp://send?text=${encodeURIComponent(APP_MESSAGE)}`) throw new Error(`the WhatsApp link is ${openLink}`);
  await todoPopup.getByRole('button', { name: 'Copy message' }).click();
  await todoPopup.getByRole('button', { name: 'Copied ✓' }).waitFor({ timeout: 5000 });
  const copiedApp = await phone.page.evaluate(() => navigator.clipboard.readText());
  if (copiedApp !== APP_MESSAGE) throw new Error(`Copy message copied: ${JSON.stringify(copiedApp)}`);
  await todoPopup.getByText(APP_TODO, { exact: true }).click();
  const fixApp = phone.page.getByRole('dialog', { name: 'Fix item' });
  await fixApp.getByRole('button', { name: 'Delete' }).click();
  await fixApp.waitFor({ state: 'hidden' });

  step('to-dos: a long thought moved to Work keeps its short title');
  const moveText = 'Bespreken dat de releases elke keer te laat zijn omdat de review veel te lang duurt';
  await phone.tab('Thoughts');
  await phone.capture(`t ${moveText}`);
  const movingRow = phone.page.locator('main li', { hasText: SHORT_TITLE });
  await movingRow.waitFor({ timeout: 10000 });
  await movingRow.locator('button.body').click();
  await phone.page.getByRole('dialog', { name: 'Thought' }).getByText(moveText, { exact: true }).click();
  const fixMove = phone.page.getByRole('dialog', { name: 'Fix item' });
  await fixMove.getByText('Work', { exact: true }).click();
  if ((await fixMove.getByLabel('Short title', { exact: true }).inputValue()) !== SHORT_TITLE) throw new Error('the short title field lost the title when switching to Work');
  await fixMove.getByRole('button', { name: 'Save' }).click();
  await fixMove.waitFor({ state: 'hidden' });
  await phone.tab('Work');
  const movedRow = phone.page.locator('main li', { hasText: SHORT_TITLE });
  await movedRow.waitFor({ timeout: 5000 });
  await phone.synced();
  const moved = (await server({ since: 0 })).items.find((i) => i.title === moveText);
  if (moved?.list !== 'work' || moved.headline !== SHORT_TITLE) throw new Error(`the moved thought on the server: ${JSON.stringify(moved)}`);
  if ((await movedRow.count()) !== 1) throw new Error('the short title is gone after syncing');
  await movedRow.locator('button.body').click();
  await phone.page.getByRole('dialog', { name: 'Work' }).getByText(moveText, { exact: true }).click();
  await fixMove.getByRole('button', { name: 'Delete' }).click();
  await fixMove.waitFor({ state: 'hidden' });

  step('to-dos: a short Work item can get a short title typed by hand');
  await phone.capture('j Mark bellen over de offerte'); // the Work prefix is "j" since the settings step
  await phone.page.getByText('Saved → Work · Mark bellen over de offerte').waitFor({ timeout: 5000 });
  await phone.page.locator('main li', { hasText: 'Mark bellen over de offerte' }).locator('button.body').click();
  const fixShort = phone.page.getByRole('dialog', { name: 'Fix item' });
  await fixShort.getByLabel('Short title', { exact: true }).fill('Offerte Mark');
  await fixShort.getByRole('button', { name: 'Save' }).click();
  await fixShort.waitFor({ state: 'hidden' });
  const shortRow = phone.page.locator('main li', { hasText: 'Offerte Mark' });
  await shortRow.waitFor({ timeout: 5000 });
  await shortRow.locator('button.body').click();
  await phone.page.getByRole('dialog', { name: 'Work' }).getByText('Mark bellen over de offerte', { exact: true }).click();
  await phone.synced();
  const short = (await server({ since: 0 })).items.find((i) => i.title === 'Mark bellen over de offerte');
  if (short?.shortTitle !== 'Offerte Mark') throw new Error(`the server did not keep the typed title: ${JSON.stringify(short?.shortTitle)}`);
  await fixShort.getByRole('button', { name: 'Delete' }).click();
  await fixShort.waitFor({ state: 'hidden' });

  step('long message: filed as one item with every word, a short title on its row, and a toast that leaves the screen free');
  const story = `sorteer verhaal over de app ${'en toen zei ze dat ze over een half uur zou bellen maar dat werd later '.repeat(12)}dus dat was het`;
  const whole = `S${story.slice(1)}`;
  await phone.tab('Personal');
  await phone.capture(story);
  // Looked at and measured in one go: the toast is replaced as soon as the sorter answers, and
  // then shows the short title instead of the first words.
  const toast = await phone.page.waitForFunction(
    (title) => {
      const el = document.querySelector('.toast');
      const text = el?.innerText.trim() ?? '';
      const named = ['Sorteer verhaal over de app en toen zei…', title].some((name) => text.startsWith(`Saved · ${name}`) || text.startsWith(`Saved → Personal · ${name}`));
      return named ? el.getBoundingClientRect().height : 0;
    },
    SHORT_TITLE,
    { timeout: 5000 },
  );
  const toastHeight = await toast.jsonValue();
  if (toastHeight > 120) throw new Error(`the toast of a long message is ${toastHeight}px high`);
  const storyRow = phone.page.locator('main li', { hasText: SHORT_TITLE });
  await storyRow.waitFor({ timeout: 10000 });
  await phone.synced();
  const filed = (await server({ since: 0 })).items.filter((i) => i.title === whole);
  if (filed.length !== 1 || filed[0].list !== 'personal' || filed[0].remindAt !== null || filed[0].provisional) throw new Error(`the long message on the server: ${JSON.stringify(filed).slice(0, 300)}`);
  await storyRow.locator('button.body').click();
  const storyPopup = phone.page.getByRole('dialog', { name: 'Personal' });
  await storyPopup.getByText(whole, { exact: true }).waitFor({ timeout: 5000 });
  await storyPopup.getByRole('button', { name: 'Close' }).click();
  // In the snooze sheet the text gives way: every option and Done are in view without scrolling,
  // at about the height the app has on the phone (the screen less Android's own bars).
  await phone.page.setViewportSize({ width: 412, height: 820 });
  await phone.page.goto(`${APP}?item=${filed[0].id}`);
  await sheet.getByText(whole, { exact: true }).waitFor({ timeout: 10000 });
  for (const name of [/^\+1 hour/, /^\+1 day/, 'Pick a time', 'Done']) {
    const { y, height } = await sheet.getByRole('button', { name }).boundingBox();
    if (y + height > 820) throw new Error(`${name} is out of view in the snooze sheet of a long message: ${y} to ${y + height}`);
  }
  // With a reminder on it, the same goes for the popup in the app.
  await sheet.getByRole('button', { name: /^\+1 day/ }).click();
  await sheet.waitFor({ state: 'hidden' });
  await phone.tab('Personal');
  await storyRow.locator('button.body').click();
  await storyPopup.getByText(whole, { exact: true }).waitFor({ timeout: 5000 });
  for (const name of [/^\+1 day/, 'Pick a time']) {
    const { y, height } = await storyPopup.getByRole('button', { name }).boundingBox();
    if (y + height > 820) throw new Error(`${name} is out of view in the popup of a long message: ${y} to ${y + height}`);
  }
  await storyPopup.getByRole('button', { name: 'Close' }).click();
  await phone.page.setViewportSize({ width: 412, height: 915 });
  await phone.tab('Personal');
  await storyRow.getByLabel(`Mark done: ${SHORT_TITLE}`).click();
  await phone.page.getByText(`Done · ${SHORT_TITLE}`).waitFor({ timeout: 5000 });
  await phone.synced();

  step('short recording: it is filed with the misheard word put right; the words as heard stay with it');
  const say = async (text) => {
    await phone.page.getByRole('button', { name: 'Speak (hold for English)' }).click();
    await phone.page.evaluate((t) => window.__made.at(-1).onresult({ results: [Object.assign([{ transcript: t }], { isFinal: true })] }), text);
    await phone.page.getByRole('button', { name: 'Stop listening' }).click();
  };
  await say(NOTE_HEARD);
  const saidTitle = `S${NOTE_SAID.slice(1)}`;
  await phone.page.getByText(`Saved → Personal · ${saidTitle}`).waitFor({ timeout: 10000 });
  await phone.page.locator('main li .title', { hasText: saidTitle }).waitFor({ timeout: 5000 });
  await phone.synced();
  const noted = await server({ since: 0 });
  const note = noted.items.find((i) => i.title === saidTitle);
  if (!note || noted.captures.find((c) => c.id === note.captureId)?.text !== NOTE_HEARD) throw new Error(`the short recording on the server: ${JSON.stringify(note)}`);
  if (modelCalls.filter((c) => c.tool === 'write_note').length !== 1) throw new Error('the words were not checked exactly once');
  await phone.page.locator('main li', { hasText: saidTitle }).getByLabel(/^Mark done/).click();
  await phone.synced();

  step('long recording: the item is there right away; the tidied text appears by itself, with the words as heard one tap away');
  const heard = `S${HEARD.slice(1)}`;
  const tidied = WRITTEN.join('\n\n');
  await say(HEARD);
  const toldRow = phone.page.locator('main li', { hasText: SHORT_TITLE });
  await toldRow.waitFor({ timeout: 10000 });
  await toldRow.locator('button.body').click();
  const told = phone.page.getByRole('dialog', { name: 'Personal' });
  await told.getByText(heard, { exact: true }).waitFor({ timeout: 5000 });
  await told.getByText('Tidying up the text…').waitFor({ timeout: 5000 });
  if (await told.getByRole('button', { name: 'Show what was heard' }).count()) throw new Error('offers what was heard while that is the text');
  writeOut();
  const shown = told.locator('.text');
  await phone.page.waitForFunction((text) => document.querySelector('dialog[open] .text')?.textContent === text, tidied, { timeout: 20000 });
  if (await told.getByText('Tidying up the text…').count()) throw new Error('still says it is tidying up');
  if ((await shown.evaluate((el) => getComputedStyle(el).whiteSpace)) !== 'pre-wrap') throw new Error('the paragraphs run into each other');
  await told.getByRole('button', { name: 'Show what was heard' }).click();
  await told.getByText(HEARD, { exact: true }).waitFor({ timeout: 5000 });

  step('long recording: moving it keeps the tidied text; the server and the laptop have both texts');
  await shown.click();
  const fixTold = phone.page.getByRole('dialog', { name: 'Fix item' });
  if ((await fixTold.getByLabel('Title', { exact: true }).inputValue()) !== tidied) throw new Error('the edit sheet does not hold the tidied text');
  await fixTold.getByText('Work', { exact: true }).click();
  await fixTold.getByRole('button', { name: 'Save' }).click();
  await fixTold.waitFor({ state: 'hidden' });
  await phone.synced();
  const toldItem = (await server({ since: 0 })).items.find((i) => i.title === heard);
  if (toldItem?.list !== 'work' || toldItem.tidied !== tidied) throw new Error(`the long recording on the server: ${JSON.stringify(toldItem)?.slice(0, 300)}`);
  await laptop.page.reload();
  await laptop.synced();
  await laptop.page.getByRole('button', { name: 'Search', exact: true }).click();
  await laptop.page.getByLabel('Search', { exact: true }).and(laptop.page.locator('input')).fill('werkkamer');
  await laptop.page.locator('main li', { hasText: SHORT_TITLE }).locator('button.body').click();
  await laptop.page.waitForFunction((text) => document.querySelector('dialog[open] .text')?.textContent === text, tidied, { timeout: 10000 });

  step('long recording: a word changed by hand is kept, and the tidied text does not come back');
  await phone.tab('Work');
  await toldRow.locator('button.body').click();
  await phone.page.getByRole('dialog', { name: 'Work' }).locator('.text').click();
  await fixTold.getByLabel('Title', { exact: true }).fill(tidied.replace('Bram', 'Sanne'));
  await fixTold.getByRole('button', { name: 'Save' }).click();
  await fixTold.waitFor({ state: 'hidden' });
  await phone.synced();
  const changed = (await server({ since: 0 })).items.find((i) => i.id === toldItem.id);
  if (changed.title !== tidied.replace('Bram', 'Sanne') || changed.tidied) throw new Error(`the changed text on the server: ${JSON.stringify(changed).slice(0, 300)}`);
  await toldRow.getByLabel(/^Mark done/).click();
  await phone.synced();
  if (modelCalls.filter((c) => c.tool === 'write_out').length !== 1) throw new Error('the recording was not tidied up exactly once');

  step('stars: a starred item goes to the top of its tab and onto Home, and reaches the server and the laptop');
  await phone.tab('Personal');
  await phone.capture('p paspoort verlengen');
  await phone.page.getByText('Saved → Personal · Paspoort verlengen').waitFor({ timeout: 5000 });
  // No star button on the row: two quick taps on the row star it.
  if (await phone.page.getByRole('button', { name: /^Star: / }).count()) throw new Error('rows still have a star button');
  const starRow = phone.page.locator('main li', { hasText: 'Paspoort verlengen' });
  if (await phone.page.locator('main li.starred', { hasText: 'Paspoort verlengen' }).count()) throw new Error('a new item is starred');
  if ((await phone.page.locator('main li .title').first().textContent()) === 'Paspoort verlengen') throw new Error('test needs other items above it first');
  await starRow.locator('.body').dblclick();
  await phone.page.locator('main li.starred', { hasText: 'Paspoort verlengen' }).waitFor({ timeout: 5000 });
  await phone.page.waitForTimeout(400);
  if (await phone.page.getByRole('dialog').count()) throw new Error('a double tap opened the item');
  // Two more taps take the star off, two more put it back.
  await starRow.locator('.body').dblclick();
  await phone.page.locator('main li.starred', { hasText: 'Paspoort verlengen' }).waitFor({ state: 'detached', timeout: 5000 });
  await starRow.locator('.body').dblclick();
  await phone.page.locator('main li.starred', { hasText: 'Paspoort verlengen' }).waitFor({ timeout: 5000 });
  // Waits: when a sync ends in the same instant as the tap, the list flickers for a moment (PROGRESS.md, known issues).
  await phone.page.locator('main li .title').first().filter({ hasText: 'Paspoort verlengen' }).waitFor({ timeout: 5000 });
  await phone.tab('Home');
  await phone.page.getByRole('heading', { name: 'Starred', exact: true }).waitFor({ timeout: 5000 });
  if ((await phone.page.locator('main li', { hasText: 'Paspoort verlengen' }).count()) !== 1) throw new Error('a starred item is not listed exactly once on Home');
  await phone.synced();
  if ((await server({ since: 0 })).items.find((i) => i.title === 'Paspoort verlengen')?.starred !== true) throw new Error('the server did not keep the star');
  await laptop.page.reload();
  await laptop.synced();
  await laptop.tab('Personal');
  await laptop.page.locator('main li.starred', { hasText: 'Paspoort verlengen' }).waitFor({ timeout: 5000 });

  step('Keep reminding: a switch under the reminder in the edit sheet; the server knows, and it goes along with the reminder');
  const nagSheet = phone.page.getByRole('dialog', { name: 'Fix item' });
  const keepOn = nagSheet.getByRole('checkbox', { name: /^Keep reminding/ });
  const serverHas = async (title, ok) => {
    for (let i = 0; i < 50; i++) {
      const found = (await server({ since: 0 })).items.find((x) => x.title === title && !x.deletedAt);
      if (found && ok(found)) return found;
      await phone.page.waitForTimeout(200);
    }
    throw new Error(`the server never had "${title}" as expected`);
  };
  await phone.tab('Personal');
  await phone.capture('p pillen innemen');
  const pills = phone.page.locator('main li', { hasText: 'Pillen innemen' });
  await pills.locator('.body').click();
  if (await keepOn.count()) throw new Error('Keep reminding is offered without a reminder');
  const inAWeek = `${new Date(Date.now() + 7 * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })}T08:00`;
  await nagSheet.getByLabel('Remind me at').fill(inAWeek);
  await keepOn.check();
  if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/edit.png` });
  await nagSheet.getByRole('button', { name: 'Save' }).click();
  await pills.locator('.when.nag').waitFor({ timeout: 5000 });
  await serverHas('Pillen innemen', (i) => i.nag === true && i.remindAt);
  await phone.page.waitForTimeout(400);
  if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/row.png` });
  await pills.locator('.body').click();
  await phone.page.getByRole('dialog', { name: 'Personal' }).getByText('keeps reminding').click();
  if (!(await keepOn.isChecked())) throw new Error('the edit sheet forgot the switch');
  await nagSheet.getByRole('button', { name: 'Clear' }).first().click();
  await nagSheet.getByRole('button', { name: 'Save' }).click();
  await serverHas('Pillen innemen', (i) => !i.nag && !i.remindAt);

  step('Repeat: every day; ticked off it stays, with tomorrow as its time and when it was done; Undo; every week starts on the picked day');
  const comingNoon = `${new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })}T12:00`;
  await pills.locator('.body').click();
  if (await nagSheet.getByRole('radio', { name: 'Every day' }).count()) throw new Error('Repeat is offered without a reminder');
  await nagSheet.getByLabel('Remind me at').fill(comingNoon);
  await nagSheet.getByRole('radio', { name: 'Every day' }).check({ force: true });
  await nagSheet.getByRole('button', { name: 'Save' }).click();
  const daily = await serverHas('Pillen innemen', (i) => i.repeat === 'daily@12:00');
  // As if it went off yesterday: then a tick takes it to the first noon from now.
  const passedNoon = new Date(Date.parse(daily.remindAt) - 2 * 86_400_000).toISOString();
  const stampNow = new Date(Date.now() + 1000).toISOString();
  await server({ since: 0, items: [{ ...daily, remindAt: passedNoon, updatedAt: stampNow, touchedAt: stampNow }] });
  await phone.page.waitForTimeout(1200);
  await phone.page.reload();
  await phone.synced();
  await phone.tab('Personal');
  await pills.locator('.when.late').waitFor({ timeout: 5000 });
  await pills.getByRole('button', { name: /^Mark done/ }).click();
  await phone.page.getByText(/^Done · next .*12:00 · Pillen innemen/).waitFor({ timeout: 5000 });
  await pills.getByText(/^✓ done \d\d:\d\d$/).waitFor({ timeout: 5000 });
  await phone.page.waitForTimeout(500);
  if (await phone.page.locator('main li.ticking').count()) throw new Error('a repeating item stays struck through');
  if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/repeat-row.png` });
  const ticked = await serverHas('Pillen innemen', (i) => i.lastDoneAt);
  if (ticked.status !== 'open' || Date.parse(ticked.remindAt) <= Date.now() || Date.parse(ticked.remindAt) - Date.now() > 86_400_000) throw new Error(`ticked off, it went to ${ticked.remindAt} (${ticked.status})`);
  await phone.page.getByRole('button', { name: 'Undo' }).click();
  await serverHas('Pillen innemen', (i) => i.remindAt === passedNoon && !i.lastDoneAt);
  await pills.getByRole('button', { name: /^Mark done/ }).click();
  await serverHas('Pillen innemen', (i) => i.lastDoneAt);
  await pills.locator('.body').click();
  const pillsPopup = phone.page.getByRole('dialog', { name: 'Personal' });
  await pillsPopup.getByText(/^last done today \d\d:\d\d$/).waitFor({ timeout: 5000 });
  if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/repeat-popup.png` });
  await pillsPopup.getByText('every day', { exact: true }).click();
  await nagSheet.getByRole('radio', { name: 'Every week' }).check({ force: true });
  const onDays = nagSheet.locator('.days button.on');
  if ((await onDays.count()) !== 1) throw new Error('every week does not start with the day of the reminder');
  await nagSheet.locator('.days button:not(.on)').first().click();
  await onDays.first().click(); // the other day only
  if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/repeat-edit.png`, fullPage: true });
  await nagSheet.getByRole('button', { name: 'Save' }).click();
  const weekly = await serverHas('Pillen innemen', (i) => /^weekly:\d@12:00$/.test(i.repeat));
  if ((new Date(weekly.remindAt).getUTCDay() || 7) !== Number(weekly.repeat[7])) throw new Error(`${weekly.repeat} starts at ${weekly.remindAt}`);
  // Off again: then a tick is just done.
  await pills.locator('.body').click();
  await pillsPopup.getByText(/^every \w{3}$/).click();
  await nagSheet.getByRole('radio', { name: 'Never' }).check({ force: true });
  await nagSheet.getByRole('button', { name: 'Clear' }).first().click();
  await nagSheet.getByRole('button', { name: 'Save' }).click();
  await serverHas('Pillen innemen', (i) => !i.repeat && !i.remindAt);

  step('the edit sheet opened before the sorter answered: the reminder fills in, what was typed stays, and Save keeps both; an unchanged Save leaves it to the sorter');
  for (const [typed, saveFirst] of [['sorteer elke avond 11 uur lenzen uitdoen', false], ['sorteer elke avond 11 uur lenzen uitdoen nu', true]]) {
    daily11.answer = null;
    await phone.capture(typed);
    await phone.page.getByText('Sorting… · Tap to fix').click();
    await nagSheet.getByText(/^Not sorted yet/).waitFor({ timeout: 5000 });
    if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/edit-waiting.png` });
    if (await nagSheet.getByLabel('Remind me at').inputValue()) throw new Error('a reminder before the sorter answered');
    for (let i = 0; i < 50 && !daily11.answer; i++) await phone.page.waitForTimeout(50);
    if (saveFirst) {
      await nagSheet.getByRole('button', { name: 'Save' }).click();
      await nagSheet.waitFor({ state: 'hidden' });
      daily11.answer();
    } else {
      await nagSheet.getByLabel('Short title', { exact: true }).fill('Lenzen');
      daily11.answer();
      await nagSheet.getByRole('radio', { name: 'Every day' }).waitFor({ timeout: 10000 });
      if (!(await nagSheet.getByRole('radio', { name: 'Every day' }).isChecked())) throw new Error('the open sheet does not show that it repeats');
      if (!/T23:00$/.test(await nagSheet.getByLabel('Remind me at').inputValue())) throw new Error('the open sheet does not show the reminder');
      if ((await nagSheet.getByLabel('Title', { exact: true }).inputValue()) !== 'Sorteer lenzen uitdoen') throw new Error('the open sheet does not show the sorted title');
      if ((await nagSheet.getByLabel('Short title', { exact: true }).inputValue()) !== 'Lenzen') throw new Error('the short title typed meanwhile is gone');
      if (await nagSheet.getByText(/^Not sorted yet/).count()) throw new Error('the sheet still says it is not sorted');
      if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/edit-sorted.png` });
      await nagSheet.getByRole('button', { name: 'Save' }).click();
      await nagSheet.waitFor({ state: 'hidden' });
    }
    const kept = await serverHas('Sorteer lenzen uitdoen', (i) => i.repeat === 'daily@23:00' && i.remindAt && (saveFirst || i.shortTitle === 'Lenzen'));
    const gone = new Date(Date.now() + 1000).toISOString();
    await server({ since: 0, items: [{ ...kept, deletedAt: gone, updatedAt: gone }] });
    await phone.page.waitForTimeout(1200);
    await phone.page.reload();
    await phone.synced();
  }

  step('sorting is down: a warning on every tab as soon as something is typed; it goes when sorting works again');
  const downBanner = phone.page.getByRole('alert').filter({ hasText: 'Anthropic refuses the API key' });
  if (await downBanner.count()) throw new Error('a warning while sorting works');
  refuseKey = true;
  await phone.capture('sorteer briefje sleutel vernieuwen');
  await downBanner.waitFor({ timeout: 10000 });
  await phone.page.getByText('Not sorted, no reminder set').waitFor({ timeout: 5000 });
  if (process.env.SHOTS) await phone.page.screenshot({ path: `${process.env.SHOTS}/down.png` });
  if (!/replacing-the-anthropic-api-key$/.test(await downBanner.getByRole('link', { name: 'Fix' }).getAttribute('href'))) throw new Error('the warning does not lead to the steps');
  for (const tab of ['Work', 'Personal']) {
    await phone.tab(tab);
    if (!(await downBanner.isVisible())) throw new Error(`no warning on ${tab}`);
  }
  await phone.page.reload();
  await downBanner.waitFor({ timeout: 10000 });
  refuseKey = false;
  await phone.capture('sorteer briefje sleutel is nieuw');
  await downBanner.waitFor({ state: 'hidden', timeout: 10000 });

  step('private: "xt Anouk: …" shows a cover title with a lock; a tap shows the text');
  // Ten words or fewer, so it gets no short title and the row shows exactly this when revealed.
  const privateText = 'Ik voel me nog rot over zondag';
  await phone.tab('Thoughts');
  await phone.capture(`xt Anouk: ${privateText}`);
  const privateRow = phone.page.locator('main li', { hasText: COVER });
  await privateRow.waitFor({ timeout: 10000 });
  if ((await privateRow.getByRole('img', { name: 'Private' }).count()) !== 1) throw new Error('a private row has no lock');
  if (await phone.page.locator('main li .title', { hasText: 'zondag' }).count()) throw new Error('the row shows the text of a private item');
  if (!modelCalls.some((c) => c.tool === 'cover_note')) throw new Error('no cover title was asked for');
  await privateRow.locator('button.body').click();
  const privatePopup = phone.page.getByRole('dialog', { name: 'Thought' });
  await privatePopup.getByText(privateText, { exact: true }).waitFor({ timeout: 5000 });
  await phone.page.keyboard.press('Escape');
  await privatePopup.waitFor({ state: 'hidden' });
  await phone.synced();
  const privateStored = (await server({ since: 0 })).items.find((i) => i.title === privateText);
  if (!privateStored?.private || privateStored.cover !== COVER || privateStored.topic !== 'Anouk') throw new Error(`the private thought on the server: ${JSON.stringify(privateStored)}`);

  step('private: the lock in the toast hides what was just saved; the edit sheet makes it public again');
  await phone.tab('Personal');
  await phone.capture('p tandarts bellen over de kroon');
  await phone.page.getByText('Saved → Personal · Tandarts bellen over de kroon').waitFor({ timeout: 5000 });
  const toastLock = phone.page.locator('.toast').getByRole('button', { name: 'Private', exact: true });
  if ((await toastLock.getAttribute('aria-pressed')) !== 'false') throw new Error('the lock in the toast starts closed');
  await toastLock.click();
  await phone.page.getByText('Saved → Personal · Private').waitFor({ timeout: 5000 });
  if ((await toastLock.getAttribute('aria-pressed')) !== 'true') throw new Error('the lock in the toast does not say it is on');
  if (await phone.page.locator('main li .title', { hasText: 'kroon' }).count()) throw new Error('the row still shows the text after the lock');
  await phone.synced();
  if ((await server({ since: 0 })).items.find((i) => i.title === 'Tandarts bellen over de kroon')?.private !== true) throw new Error('the server did not get the lock');
  // The model does not sort this one (see the stand-in above), so it has no cover yet: "Private".
  const lockedRow = phone.page.locator('main li', { has: phone.page.locator('.title', { hasText: /^Private$/ }) });
  if ((await lockedRow.count()) !== 1) throw new Error(`expected one row showing "Private": ${JSON.stringify(await phone.page.locator('main li .title').allTextContents())}`);
  await lockedRow.locator('button.body').click();
  const lockedPopup = phone.page.getByRole('dialog', { name: 'Personal' });
  await lockedPopup.getByText('Tandarts bellen over de kroon', { exact: true }).click();
  const fixPrivate = phone.page.getByRole('dialog', { name: 'Fix item' });
  const privateBox = fixPrivate.getByRole('checkbox', { name: /Private/ });
  if (!(await privateBox.isChecked())) throw new Error('the edit sheet does not show it is private');
  await privateBox.uncheck();
  await fixPrivate.getByRole('button', { name: 'Save' }).click();
  await fixPrivate.waitFor({ state: 'hidden' });
  await phone.page.locator('main li .title', { hasText: 'Tandarts bellen over de kroon' }).waitFor({ timeout: 5000 });
  await phone.synced();
  if ((await server({ since: 0 })).items.find((i) => i.title === 'Tandarts bellen over de kroon')?.private) throw new Error('the server still has it private');

  step('private: a long-press on the house shows private items; going to the background hides them again');
  await phone.tab('Thoughts');
  await phone.page.locator('main li', { hasText: COVER }).waitFor({ timeout: 5000 });
  const longPressHouse = async () => {
    const box = await phone.page.getByRole('button', { name: /^Home/ }).boundingBox();
    await phone.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await phone.page.mouse.down();
    await phone.page.waitForTimeout(800);
    await phone.page.mouse.up();
  };
  await longPressHouse();
  await phone.page.locator('main li .title', { hasText: privateText }).waitFor({ timeout: 5000 });
  if ((await phone.page.locator('main li', { hasText: privateText }).getByRole('img', { name: 'Private' }).count()) !== 1) throw new Error('a revealed private row lost its lock');
  if ((await phone.page.locator('header h1').textContent()) !== 'Thoughts') throw new Error('the long-press also went Home');
  await phone.page.getByRole('button', { name: /showing private items/ }).waitFor({ timeout: 5000 });
  // The app goes to the background (minimised, screen locked) and comes back.
  const background = (state) =>
    phone.page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await background('hidden');
  await background('visible');
  await phone.page.locator('main li', { hasText: COVER }).waitFor({ timeout: 5000 });
  if (await phone.page.locator('main li .title', { hasText: 'zondag' }).count()) throw new Error('private items still shown after the app was in the background');
  // On again, then a fresh start: hidden.
  await longPressHouse();
  await phone.page.locator('main li .title', { hasText: privateText }).waitFor({ timeout: 5000 });
  await phone.page.reload();
  await phone.tab('Thoughts');
  await phone.page.locator('main li', { hasText: COVER }).waitFor({ timeout: 5000 });
  if (await phone.page.locator('main li .title', { hasText: 'zondag' }).count()) throw new Error('private items shown after a fresh start');
  // A normal tap on the house still goes Home.
  await phone.tab('Home');
  await phone.page.locator('header h1', { hasText: 'Home' }).waitFor({ timeout: 5000 });

  step('self-cleaning: with fading at 0 days, clean-up archives undated Personal items; restore brings one back');
  await phone.openSettings();
  await phone.settings.getByLabel('Personal, no date').fill('0');
  await phone.saveSettings();
  await phone.synced();
  await phone.openArchive();
  await phone.archive.getByRole('button', { name: 'Clean up now' }).click();
  await phone.archive.getByText(/^Archived \d+ items?\.$/).waitFor({ timeout: 15000 });
  await phone.archive.locator('.archive button', { hasText: 'Fiets naar de maker' }).getByText(/^Personal · faded /).waitFor({ timeout: 5000 });
  if (await phone.archive.locator('.archive').getByText('Kantoor bellen').count()) throw new Error('a Work item was archived by the Personal rule');
  if (await phone.archive.locator('.archive').getByText('Paspoort verlengen').count()) throw new Error('a starred item faded');
  await phone.archive.locator('.archive button', { hasText: 'Fiets naar de maker' }).click();
  await phone.page.getByText('Restored → Personal · Fiets naar de maker').waitFor({ timeout: 5000 });

  step('archive: ticked-off items are listed too (groceries not), and one tap reopens them');
  await phone.archive.locator('.archive button', { hasText: 'Oven uit' }).getByText(/^Personal · done /).waitFor({ timeout: 5000 });
  if (await phone.archive.locator('.archive').getByText('Ketchup').count()) throw new Error('a ticked grocery is in the archive');
  await phone.archive.locator('.archive button', { hasText: 'Oven uit' }).click();
  await phone.page.getByText('Restored → Personal · Oven uit').waitFor({ timeout: 5000 });
  await gone(phone.archive, 'Oven uit');
  await phone.page.keyboard.press('Escape');
  await phone.archive.waitFor({ state: 'hidden' });
  await phone.openSettings();
  await phone.settings.getByLabel('Personal, no date').fill('14');
  await phone.saveSettings();
  await phone.synced();
  await phone.tab('Personal');
  await phone.page.locator('li', { hasText: 'Fiets naar de maker' }).waitFor({ timeout: 5000 });
  await phone.page.locator('main li', { hasText: 'Oven uit' }).waitFor({ timeout: 5000 });
  await phone.page.locator('main li', { hasText: 'Taart bestellen voor zaterdag' }).waitFor({ timeout: 5000 }); // has a deadline ahead: never fades early
  await phone.tab('Shopping');
  await phone.page.getByLabel(/^Mark done: Melk/).waitFor({ timeout: 5000 }); // groceries never fade

  step('share target: shared text is saved as a capture');
  await phone.page.goto(`${APP}?share_title=Recept&share_text=${encodeURIComponent('Recept https://example.com/pasta')}`);
  await phone.page.getByText('Saved → Personal · Recept https://example.com/pasta').waitFor({ timeout: 12000 });
  if (phone.page.url() !== APP) throw new Error(`share parameters still in URL: ${phone.page.url()}`);
  await phone.page.reload();
  await phone.tab('Personal');
  if ((await phone.page.getByText('Recept https://example.com/pasta', { exact: true }).count()) !== 1) throw new Error('reload repeated the shared capture');

  step('export: downloads everything, including raw text of the undone capture');
  await phone.openSettings();
  const [download] = await Promise.all([phone.page.waitForEvent('download'), phone.page.getByRole('button', { name: 'Export everything (JSON)' }).click()]);
  const data = JSON.parse(readFileSync(await download.path(), 'utf8'));
  if (data.captures.length !== 35) throw new Error(`export has ${data.captures.length} captures`);
  if (!data.captures.some((c) => c.text === 'p vergissing' && c.deletedAt)) throw new Error('export lost the undone capture');
  if (!data.captures.some((c) => c.text === 'G Ketchup')) throw new Error('raw capture text was changed');

  step('share target: a shared photo is read, saved and taken back with Undo');
  // Android posts a share as a form to /unforget/share; the service worker keeps the photo and opens the app.
  await phone.page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1200;
    const context = canvas.getContext('2d');
    context.fillStyle = '#c33';
    context.fillRect(0, 0, 2400, 1200);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg'));
    const form = Object.assign(document.createElement('form'), { method: 'POST', action: '/unforget/share', enctype: 'multipart/form-data' });
    const file = Object.assign(document.createElement('input'), { type: 'file', name: 'share_image' });
    const files = new DataTransfer();
    files.items.add(new File([blob], 'IMG_2041.jpg', { type: 'image/jpeg' }));
    file.files = files.files;
    const caption = Object.assign(document.createElement('input'), { name: 'share_text', value: 'kijk' });
    form.append(file, caption);
    document.body.append(form);
    form.submit();
  });
  await phone.page.getByText('Saved → Personal · Sorteer briefje tandarts 10:30').waitFor({ timeout: 15000 });
  if (phone.page.url() !== APP) throw new Error(`the photo's id is still in the URL: ${phone.page.url()}`);
  const read = modelCalls.find((c) => c.tool === 'write_down');
  if (!read || !/^photo image\/jpeg \d+$/.test(read.capture)) throw new Error(`the photo did not reach the model: ${JSON.stringify(read)}`);
  const photosLeft = await phone.page.evaluate(async () => (await (await caches.open('unforget-shared-photos')).keys()).length);
  if (photosLeft !== 0) throw new Error('the photo stayed on the phone after it was read');
  await phone.tab('Personal');
  const photoRow = phone.page.locator('main li', { hasText: 'Sorteer briefje tandarts 10:30' });
  await photoRow.waitFor({ timeout: 5000 });
  await phone.page.getByRole('button', { name: 'Undo' }).click();
  await photoRow.waitFor({ state: 'detached', timeout: 5000 });
  await phone.openSettings(); // the opening of the app closed it; the next steps expect it open, as the export left it

  step('server: rejects a wrong token, and the app says so');
  const stranger = await device('stranger');
  await stranger.page.goto(`${APP}#setup=wrong&api=${API}`);
  await stranger.status.getByText('Reconnect needed').waitFor({ timeout: 10000 });

  step('info: "c Kantoor: …" files under Info on the phone, never reaches the sorter, syncs with its group, is copied and put aside, never ticked off');
  const infoCalls = modelCalls.length;
  await phone.settings.getByRole('button', { name: 'Close' }).click(); // still open from the export step
  await phone.settings.waitFor({ state: 'hidden' });
  await phone.capture('c Kantoor: wifi: Gast-2026');
  await phone.page.getByText('Saved → Info › Kantoor · Wifi: Gast-2026').waitFor({ timeout: 5000 });
  await phone.synced();
  await phone.tab('Info');
  await phone.page.getByRole('heading', { name: 'Kantoor', exact: true }).waitFor({ timeout: 5000 });
  const infoRow = phone.page.locator('main li', { hasText: 'Wifi: Gast-2026' });
  if (await infoRow.getByRole('button', { name: /^Mark done/ }).count()) throw new Error('an Info row has a circle to tick it off');
  await infoRow.locator('button.body').click();
  const infoView = phone.page.getByRole('dialog', { name: 'Info' });
  await infoView.getByRole('button', { name: 'Copy “Gast-2026”' }).click();
  await infoView.getByRole('button', { name: 'Copied ✓' }).waitFor({ timeout: 5000 });
  const clip = await phone.page.evaluate(() => navigator.clipboard.readText());
  if (clip !== 'Gast-2026') throw new Error(`Copy put "${clip}" on the clipboard`);
  const onServer = (await server({ since: 0 })).items.find((i) => i.title === 'Wifi: Gast-2026');
  if (onServer?.list !== 'info' || onServer.topic !== 'Kantoor') throw new Error(`the Info item on the server: ${JSON.stringify(onServer)}`);
  await laptop.page.reload();
  await laptop.synced();
  await laptop.tab('Info');
  await laptop.page.locator('main li', { hasText: 'Wifi: Gast-2026' }).waitFor({ timeout: 5000 });
  await infoView.getByRole('button', { name: 'Not needed anymore' }).click();
  await phone.page.getByText('Done · Wifi: Gast-2026').waitFor({ timeout: 5000 });
  await infoRow.waitFor({ state: 'detached', timeout: 5000 });
  await phone.page.getByRole('button', { name: 'Undo' }).click();
  await infoRow.waitFor({ timeout: 5000 });
  await phone.synced();
  await new Promise((r) => setTimeout(r, 1500)); // time for any background sorting to have happened
  if (modelCalls.slice(infoCalls).some((c) => /Gast-2026/.test(c.capture ?? ''))) throw new Error('an Info capture was sent to the model');

  step('codes: "c fietsslot 4821" becomes a tile with the name and the code apart; a tap shows it large, Copy takes only the code');
  const codeCalls = modelCalls.length;
  const tile = (name) => phone.page.locator('.codes li', { hasText: name });
  await phone.capture('c fietsslot 4821');
  await phone.page.getByText('Saved → Info › Codes · Fietsslot 4821').waitFor({ timeout: 5000 });
  await phone.capture('c 314 kluisje');
  await phone.page.getByText('Saved → Info › Codes · 314 kluisje').waitFor({ timeout: 5000 });
  await phone.capture('c wifi oma: lente#2024');
  await phone.page.getByText('Saved → Info › Codes · Wifi oma: lente#2024').waitFor({ timeout: 5000 });
  await phone.synced();
  const firstGroup = await phone.page.locator('main h2').first().innerText();
  if (firstGroup !== 'Codes') throw new Error(`the first group on Info is ${firstGroup}, not Codes`);
  if ((await tile('Fietsslot').locator('.code').innerText()) !== '4821') throw new Error('the code is not apart from its name');
  const small = await tile('Fietsslot').boundingBox();
  const beside = await tile('Kluisje').boundingBox();
  const wide = await tile('Wifi oma').boundingBox();
  if (beside.y !== small.y || beside.width !== small.width) throw new Error(`two codes are not next to each other: ${JSON.stringify({ small, beside })}`);
  if (!(wide.width > small.width * 1.9) || Math.abs(wide.height - small.height) > 1) throw new Error(`tiles: ${JSON.stringify({ small, wide })}`);
  await tile('Fietsslot').getByRole('button').click();
  const codeView = phone.page.getByRole('dialog', { name: 'Codes' });
  await codeView.getByRole('button', { name: 'Copy 4821' }).click();
  await codeView.getByRole('button', { name: 'Copied ✓' }).waitFor({ timeout: 5000 });
  const codeClip = await phone.page.evaluate(() => navigator.clipboard.readText());
  if (codeClip !== '4821') throw new Error(`Copy put "${codeClip}" on the clipboard`);
  await codeView.getByRole('button', { name: 'Close' }).click();
  // The text itself is stored as typed, and a code keeps its small letter.
  const codesOnServer = (await server({ since: 0 })).items.filter((i) => i.topic === 'Codes').map((i) => i.title).sort();
  if (JSON.stringify(codesOnServer) !== JSON.stringify(['314 kluisje', 'Fietsslot 4821', 'Wifi oma: lente#2024'])) throw new Error(`Codes on the server: ${JSON.stringify(codesOnServer)}`);
  // Two quick taps star a tile, like a row.
  await tile('Wifi oma').getByRole('button').dblclick();
  await phone.page.locator('.codes li.starred', { hasText: 'Wifi oma' }).waitFor({ timeout: 5000 });
  if (await phone.page.getByRole('dialog').count()) throw new Error('a double tap opened the code');

  step('codes: an Info item that was already there becomes a tile once its topic is Codes; a private one shows dots');
  await infoRow.locator('button.body').click();
  await infoView.locator('button.card').click();
  const codeEdit = phone.page.getByRole('dialog', { name: 'Fix item' });
  await codeEdit.getByLabel('Topic').waitFor({ timeout: 5000 });
  const suggested = await codeEdit.locator('#edit-topics option').evaluateAll((options) => options.map((o) => o.value));
  if (suggested[0] !== 'Codes') throw new Error(`topics offered for Info: ${suggested}`);
  await codeEdit.getByLabel('Topic').fill('codes');
  await codeEdit.getByRole('checkbox', { name: /Private/ }).check();
  await codeEdit.getByRole('button', { name: 'Save', exact: true }).click();
  await tile('Wifi ••••').waitFor({ timeout: 5000 });
  if (await phone.page.locator('main').getByText('Gast-2026').count()) throw new Error('a private code is readable on its tile');
  await phone.synced();
  await new Promise((r) => setTimeout(r, 1500));
  if (modelCalls.slice(codeCalls).some((c) => /4821|lente#2024|Gast-2026/.test(c.capture ?? ''))) throw new Error('a code was sent to the model');

  step('ask: a question in search is answered from the items, and Info only goes along once the switch is on');
  const askBox = phone.page.locator('form input');
  const answerCard = phone.page.getByRole('region', { name: 'Answer' });
  const askCalls = () => modelCalls.filter((c) => c.tool === 'answer_question');
  const QUESTION = 'wat is de code van mijn fietsslot?';
  await phone.page.getByRole('button', { name: 'Search', exact: true }).click();
  await askBox.fill(QUESTION);
  // Nothing has every word of a question: the closest items show instead, the code among them.
  await phone.page.getByRole('heading', { name: 'Closest matches' }).waitFor({ timeout: 5000 });
  await phone.page.locator('main li', { hasText: 'Fietsslot 4821' }).first().waitFor({ timeout: 5000 });
  await phone.page.getByRole('button', { name: /^Ask Unforget/ }).waitFor({ timeout: 5000 });
  await askBox.press('Enter');
  await answerCard.getByText('Nothing about that in Unforget.').waitFor({ timeout: 10000 });
  if (askCalls().some((c) => /4821|lente#2024|Gast-2026/.test(c.capture))) throw new Error('Info was sent with a question while the switch is off');
  const asksBefore = askCalls().length;
  // Typing on takes the answer away: it belonged to the other question.
  await askBox.fill('fietsslot');
  await answerCard.waitFor({ state: 'detached', timeout: 5000 });
  if (await phone.page.getByRole('button', { name: /^Ask Unforget/ }).count()) throw new Error('one word offers to ask');
  await askBox.press('Enter');
  await new Promise((r) => setTimeout(r, 500));
  if (askCalls().length !== asksBefore) throw new Error('a plain search of one word was sent to the model');
  await phone.page.getByRole('button', { name: 'Close search' }).click();

  await phone.openSettings();
  await phone.settings.getByRole('checkbox', { name: 'Answer questions from Info too' }).check();
  await phone.saveSettings();
  await phone.synced();
  await phone.page.getByRole('button', { name: 'Search', exact: true }).click();
  await askBox.fill(QUESTION);
  await phone.page.getByRole('button', { name: /^Ask Unforget/ }).click(); // the button asks too
  await answerCard.getByText('4821', { exact: true }).waitFor({ timeout: 10000 });
  await answerCard.locator('li', { hasText: 'Fietsslot 4821' }).waitFor({ timeout: 5000 });
  const sent = askCalls().at(-1).capture;
  if (!/\[\d+\] Info › Codes · added \d{4}-\d\d-\d\d\nFietsslot 4821/.test(sent)) throw new Error(`the item did not go to the model as expected:\n${sent.slice(0, 600)}`);
  if (/Gast-2026/.test(sent)) throw new Error('a private item was sent with a question');
  if (!sent.includes(`<question>${QUESTION}</question>`)) throw new Error('the question did not reach the model');
  // The server kept nothing of it.
  await phone.page.getByRole('button', { name: 'Close search' }).click();
  await answerCard.waitFor({ state: 'detached', timeout: 5000 });

  if (failed) throw new Error('page errors (see above)');
  console.log('e2e capture: ok');
} catch (err) {
  failed = true;
  console.error('e2e capture: FAILED\n', err);
  console.error('--- worker log ---\n' + workerLog.slice(-3000));
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
  model.close();
  try {
    process.kill(-wrangler.pid, 'SIGTERM');
  } catch {
    // already gone
  }
  rmSync(state, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);

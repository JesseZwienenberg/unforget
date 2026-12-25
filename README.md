# Unforget

A one-box capture app for one person. Type anything, in Dutch or English, press enter, done.
The app splits it into items, files them under Work, Personal or Groceries (or keeps them
as Thoughts, grouped by topic, or as Info to look up later), and turns any time it finds into
a reminder. Nothing needs
organising: items with a time remind you, items without one quietly fade away.

**Status:** v1 feature-complete (M0 to M5 built). See [docs/PROGRESS.md](docs/PROGRESS.md)
for what has been confirmed on the phone.

- App: https://jessezwienenberg.github.io/unforget/
- Full specification: [docs/SPEC.md](docs/SPEC.md)
- Why things are the way they are: [docs/DECISIONS.md](docs/DECISIONS.md)

## Architecture

```
app/      Svelte + Vite single-page app, installed as a PWA from Chrome.
          Static files on GitHub Pages under /unforget/. A service worker
          precaches the whole app, so it opens without any network.
shared/   Code used by both sides: data types, the on-device parser (list
          prefixes and "in 10 min" / "over een kwartier"), time-zone helpers,
          last-write-wins merge, input validation.
worker/   One Cloudflare Worker (TypeScript) with a D1 database, free plan.
          Does only what static hosting cannot: store data, keep secrets,
          run code at a set time.
scripts/  Deploy helpers and the smoke test, run by GitHub Actions.
docs/     Spec, decisions, progress, setup guide.
```

Every push to `main` runs `.github/workflows/deploy.yml`: typecheck, lint, tests, build, an
offline check in real Chrome, then deploy the app to GitHub Pages and the Worker to
Cloudflare (including D1 migrations), then a smoke test against the deployed Worker.
Changes arrive as pull requests: each pull request runs the same checks (without deploying),
and merging it into `main` deploys.

## How data flows

Everything is saved on the device first (IndexedDB, through the small `app/src/lib/storage/idb.ts`), so capture never waits for the
network. Changed rows wait in an outbox and are sent to `POST /v1/sync`, which applies them
(last write wins per row) and returns everything changed since the device's cursor. The
raw text of every capture is kept forever.

## Reminders

A cron runs on the Worker every minute. It claims each due reminder (setting `notifiedAt`,
so nothing is ever sent twice) and sends a Web Push to every subscribed device. The
notification has two buttons, Done and Snooze 1h, which work without opening the app;
tapping the notification opens a snooze sheet: +1 hour, tonight, tomorrow morning, +1 day, or a
time you pick. **+1 day** is the next day at the reminder's own time, however late you press it.
Tapping an item with a reminder in the app shows the same options, under its text. There they also
work before its time has come: +1 hour and +1 day then count from the reminder, and an option that
would not make it later is left out. Either button can be set to another snooze in Settings, such as **Snooze 1 day** or
**Later (picks the moment)**: that one reads "Later · 20:00" and snoozes to the next
good moment from your own times (Personal on a workday: this evening; late at night: tomorrow
morning; Work: this afternoon or the next workday morning, never the weekend). A reminder that reaches the server after its
time is sent at once, marked late. Phone settings that matter: [docs/PHONE.md](docs/PHONE.md).

Another choice in Settings, **Later… (you type when)**, makes that button a text field: type how
long or until when, right in the notification, and send. An amount counts from now ("2 uur",
"30 min"; "1 dag" keeps the reminder's own time), a clock time needs "om" or a colon ("om 4 uur",
"14:30", "kwart over 7"), and code reads those at once. Anything else ("morgen", "na het eten",
"zaterdagavond") goes to Claude Haiku, with your own morning, afternoon and evening times and
without the reminder's text. The notification then says "Snoozed to 19:30 ✓" for a few seconds and
goes. Words that are no moment leave the reminder as it was; the notification says so and keeps the
field. A Chrome that shows a plain button instead (on a computer) opens the snooze sheet. Tapping the
notification itself still opens the sheet with everything on it, Done included.

Dealing with a reminder in the app (ticking it off, snoozing, moving or deleting it) also takes
its notification away, as soon as the change is synced. On another device it goes the next time
the app is open there.

**Keep reminding** (a switch under the reminder in the edit sheet) makes a reminder come back every
10 minutes until you tick it off (`shared/src/nag.ts`). It replaces the notification that is there,
so they never pile up; swiping it away does not stop it. A snooze pauses it until its new time. It
is quiet from 23:00 to 07:00, except that night for a reminder you set at night yourself. The cron
does this next to the first reminders; `notifiedAt` stays the first time, `items.nagged_at` is the
last. Such a reminder shows a bell instead of a clock and never fades.

**Repeat** (below it: every day, every week on the days you pick, every month) keeps one item.
Ticking it off, in the app or with Done on the notification, moves it to its next time and
remembers when: the row says "✓ done 07:52" for the rest of that day, the popup "last done …". Not
ticked off by its next time, it moves there by itself (`worker/src/repeats.ts`, on the cron), so
there are never two. The rule holds its own clock time (`items.repeat`, like `daily@08:00` or
`weekly:2@20:00`; `shared/src/repeat.ts`): a snooze only shifts this one time. Ticking twice never
skips a time. Ticking it off earlier the same day counts for that day. To stop it, set Repeat to
Never, or delete the item.

Both can be typed or spoken: "elke ochtend 8 uur pillen innemen, blijf herinneren", "every Tuesday
20:00 bins out", "elke 1e van de maand huur". Code reads those words (`worker/src/sort/every.ts`),
not the model: the sorter gets the same text for one time ("morgenochtend 8 uur pillen innemen") and
its clock time goes into the rule. The toast says "every day · keeps reminding". Words inside a
question, a thought or quotation marks are left alone, and so is what it can't do: every 2 weeks, two
times a day (make two items), "every first Monday". Such an item does not repeat.

## Sorting

New captures are sorted on the server by Claude Haiku (`claude-haiku-5-5`): filed under Work,
Personal, Groceries, Thoughts or Info, titles cleaned (never translated), times
extracted, groceries given a canonical name, quantity and section. Only groceries are split, one
item per product; everything else in a capture is one item, however many sentences or tasks it
holds, and code makes sure of that (`worker/src/sort/one.ts`). Something with a time, a day or a
deadline is never a grocery: "8:30 folie kopen" is a Personal to-do (`worker/src/sort/timed.ts`),
unless the Groceries prefix is in front. Words written to someone ("Bram
sorry voor gisteren, …") are a thought for that person; with a verb ("Bram vragen …") a to-do. A thought gets a topic,
reusing the topics you already have (they are sent along with the capture), and keeps your
exact words, except the time the sorter turned into its reminder ("Om 5 uur Demi vragen …"
becomes "Demi vragen …" at 17:00; code checks that only time words went). A
phone-computed reminder is not forced onto a thought. A clock time with a part of the day
("vanavond half 12", "tonight at 11") is worked out by code (`worker/src/sort/daypart.ts`): the model
is told what it means, and an answer that says something else is put right. The model must answer
through a forced tool call and its answer is validated before anything is stored. Sorting
happens inside the sync request when it is fast enough (3.5 seconds, for a recording at most 8.5);
otherwise the phone's provisional item stays and the cron retries. A prefix (`w `, `p `, `g `, `t `) always wins, and an
item you fixed by hand is never overwritten.

A long message (more than 50 words: told with the mic, typed or shared) stays whole: one item
with every word, on whatever list the sorter picks, with a short title on its row. Times halfway
the story make no reminder. Only a shopping list is split, up to 60 items; when that would lose
words, the message itself is kept too (`worker/src/sort/whole.ts`). The longest text is 50,000 characters, about an hour of talking.

A message told with the mic is also tidied up, in a call of its own (`worker/src/tidy/`):
misheard words put right from the context ("een soort knop in mijn maag" becomes "knoop"),
sentences and paragraphs made, nothing left out and nothing added. Points counted out loud ("een …
twee …") each get a line of their own, with "1." and "2." in front. A long message goes to Claude
Sonnet, the one thing it does instead of Haiku; one of 11 to 50 words goes to Haiku, starting from
the text it was filed with; one of up to 10 words stays as it is. The item is on the phone at once, with the words as heard; the
tidied text follows some ten seconds later (a minute or more when the message is longer than about
five minutes, which goes in parts). Code compares the two texts word for word
(`worker/src/tidy/check.ts`): a change stays only where the new words sound like what was heard;
"not", numbers, days, names and who it is about never change; anything else goes back to the words
as heard. The tidied text is stored next to them (`items.tidied`; `items.title` still holds what
was heard), so **Show what was heard** always works, and a text you change yourself is yours: it is
not tidied again.

Your names and words go along with each recording (`worker/src/tidy/words.ts`): the topics of
your thoughts, the names in what you typed yourself, and the words you put right by hand in
something you had spoken ("poel rekwest" → "pull request"; the app's own text is kept in
`items.edited_from` when you change it). So a name comes out spelled your way, and the same
mistake is understood the next time. "Tim" never becomes "Tom". Never from Info. The switch "Learn
from my fixes" also turns the learned words off; deleting an item makes the app forget what it taught.

A short recording (up to 50 words) has its misheard words put right before it is filed, also in a
call of its own (`worker/src/sort/misheard.ts`): "zoetegene" becomes "zodat degene", "de vaas
ophangen" becomes "de was ophangen". Claude Haiku does this; it thinks first, which takes a second
or two. Code checks every change as for a long one and takes over only the words, no other wording; the full
stops come after it was filed (above). The sorter is asked at the same time with the words as heard, and once more when
something was put right. If the check fails, the item is filed as it was heard. One or two words are
not checked, and neither is anything typed: only what the app's mic heard (`spoken`).

Learning from your fixes (Settings → Smart sorting → "Learn from my fixes", on by default): the
server keeps what the sorter decided for each item (`items.sorted_list`, `items.sorted_topic`).
When you move an item to another list, or give a thought another topic, that difference is a
fix. Your 30 most recent fixes go along with each new capture as examples
(`worker/src/sort/fixes.ts`), so the same or a similar capture is filed your way. Deleting an
item drops its fix. A move of an item whose list a prefix chose teaches nothing.

A thought, Personal or Work item longer than about one line (more than 10 words) also gets a
short title of a few words from the same model, in its own language; the full text is never
changed. A reminder for such an item shows the short title on top and the full text below it. Titles are
made inside the sync request when there is time, otherwise by the cron, and a new text gets a
new title. Like sorting, this only happens while "Sort captures automatically" is on.

Private items (`items.private`) keep the text off the screen for people who glance at it. The
private prefix (`x`, a setting) makes a capture private: alone (`x …`, the sorter picks the
list) or joined to a list prefix in either order (`xw …`, `wx …`). The server strips it before
the sorter sees the text, and every item of that capture is private. A private item gets a
cover title from the model (`items.cover`, `worker/src/cover/`): a few words that remind you
of the note but leave out what makes it private. A cover you type yourself (`items.own_cover`)
wins and is never replaced. Reminders and the digest show only the cover. Info never goes to
the model: a private Info item shows its label and dots (`Wi-Fi: ••••`), and so does a private
code (`Fietsslot: ••••`). A private grocery is
never merged with another line. Private is about the screen, not secrecy: the text is stored
and sorted like any other.

In the app a private row shows its cover with a small lock; a tap shows the text, a second tap
edits it. The toast after saving has a lock next to Undo to make the capture private in one
tap, and the edit sheet has a Private switch and a Cover title field. Search finds private
items by their real text but shows the cover. A long-press on the house shows every private
item's text (the house turns rose while it does); it switches off by itself when the app goes
to the background, and it is always off when the app starts.

To tune the prompts (`worker/src/sort/prompt.ts`, `worker/src/headline/prompt.ts`,
`worker/src/cover/prompt.ts`, `worker/src/message/prompt.ts`, `worker/src/sort/misheard.ts`,
`worker/src/tidy/prompt.ts`, `worker/src/later/prompt.ts`, `worker/src/ask/prompt.ts`): put a label on the pull request that says which set to run against the
real API, like `eval sorting` or `eval titles covers`. The results land in a comment on it. The sets
are `sorting` (`evals/cases.ts`), `heard`, `titles`, `covers`, `messages`, `tidy`, `later`, `ask`, `photos`, `repeats` and `sentences`.

These are the only tests that use the real AI and cost money: under 5 cents a run. Code holds them to
it (`evals/budget.ts`, `scripts/eval-limit.mjs`): a run started with a label stops at 5 cents, and all
of them together at 10 cents in 24 hours. A bigger one, such as all long recordings (20 cents), can
only be started by hand: Actions → **Eval** → Run workflow, where you fill in what it may cost. All
other tests (`npm run check`, the checks on a pull request, the deploy) use made-up answers.

## Self-cleaning and the morning digest

Nothing lives forever untouched. Every night at 03:00 local time the Worker archives items
whose time is up: undated Personal items after 14 days, undated Work items and thoughts after
30, and overdue items 7 days after their time. Groceries, starred items and
reminders that keep reminding or repeat stay until ticked off, and Info never fades. You can see it coming: an undated Personal, Work or Thoughts
row is drawn paler the longer it goes untouched, down to about half strength on its last day.
Open a paled row and it is back at full strength with a fresh clock. Archived is never
deleted: the archive (tap the dot in the top right → **Open archive**) lists faded and
ticked-off items, and a tap restores one with a fresh clock. Snoozing, editing or re-adding
an item also restarts its clock.

At the digest time (default 08:00) one notification lists today's reminders and deadlines,
overdue items and anything that fades within two days. It is skipped when there is nothing
to say. It has an **Add** field: whatever you type there is saved as a capture, as if typed into
the box (prefixes and all), and sorted at once; the notification says "Saved → Personal · …" for a
few seconds and goes. Without a connection Unforget opens and saves it itself, so nothing typed is lost.

## Setup

One-time, browser only: [docs/SETUP.md](docs/SETUP.md).

Each device is connected once by opening a setup link in Chrome:

```
https://jessezwienenberg.github.io/unforget/#setup=<APP_TOKEN>&api=https://unforget.jessez1997.workers.dev
```

The app stores the token on the device and removes it from the address bar.

## Using it

- Type and press enter. `w `, `p `, `g `, `t ` or `c ` at the start files it under Work, Personal,
  Groceries, Thoughts or Info; without a prefix the sorter decides (Personal if it can't).
- **Info** is for things to look up later: a parking code, a Wi-Fi password, a number plate.
  `c schoenmaat Demi 38` keeps it; `c Kantoor: printer staat op 2` groups it under Kantoor.
  It is filed on the phone (never sent to the sorter), kept word for word and never fades.
  Without the prefix the sorter recognises Info too ("klantnummer Vattenfall 300412778") and keeps
  it character for character, under a group it already knows when one fits.
  Tap one to see it large, with **Copy** (the part after "label: ", or all of it) and **Not
  needed anymore** (to the archive).
- **Codes** is the first group on Info, for what you key in to get in: a bike lock, a gate, a
  Wi-Fi password. `c fietsslot 4821` goes there by itself, and "fietsslot 4821" without the `c` too
  (then it passes the sorter first; with the `c` the AI never sees it). `c Kantoor: pincode printer
  0420` stays under Kantoor, because you named that group. Every code is a tile, two next to each other, with
  its name small and the code large, however you typed it: "fietsslot: 4821" and "4821 fietsslot"
  look the same. Your text itself is never changed (`shared/src/codes.ts` only finds which part is
  the code; what it can't tell, such as two codes in one item, is a normal row below the tiles).
  Tap a tile to see the code very large, with **Copy** for just the code. An Info item you
  already had moves there when you set its **Topic** to Codes.
- Thoughts are things to remember for a while, grouped by topic. `t Anouk: …`
  starts a topic; after that `Anouk: …` is enough, and those never go to the sorter. Without
  that, the sorter recognises a thought too when it is written as one ("ik vraag me af hoe het
  met Anouk gaat") and files it under the right topic. Anything written as a task stays a
  Personal (or Work) to-do: "Anouk bellen", "Anouk vragen hoe haar presentatie ging",
  "Bram vertellen over de baan", a message to send ("morgen 18:00 Anouk appen: "…""), with
  its reminder; a time before or after the question leaves the title. Thoughts are kept
  word for word (only a time that became its reminder is left out), and so is anything in
  quotation marks. **Talked about** ticks off all of a topic's thoughts at once.
- A long thought, Personal or Work item shows a short title. Tap it to read it in full; tap it
  again to edit. Type your own short title there if you like; Unforget then never replaces it.
  A short item can get a short title too, but only one you type in its edit sheet. Moving an
  item between Thoughts, Personal and Work keeps its short title.
- A to-do that says "bellen" (or call) with a phone number gets a **Call** button, in its full
  view and in the sheet a reminder opens. Without a number in the item, the number is taken from
  Info when an Info item shares a name with it ("Tandarts bellen" + "Tandarts: 020 …"). A to-do
  that says "appen" with a message in quotation marks gets **Open WhatsApp with the message**.
  Without quotation marks ("Sanne appen of ze samen naar Hyrox wil rijden") the server writes the
  message for you ("Wil je samen naar Hyrox rijden?", `worker/src/message/`); it is shown above
  the button, and you can still change it in WhatsApp before sending.
- A message in quotation marks ("Anouk appen: "…"") gets a **Copy message** button, in that
  full view and in the sheet a reminder opens, so you can paste it anywhere. So does a message
  the server wrote for you.
- "in 10 min", "over een kwartier", "in an hour", "over 2 uur" set a reminder time at once;
  "morgen om 9", "vanavond", "voor vrijdag" and the like are understood a second later.
- A clock time with a part of the day is exact: "vanavond half 12" is 23:30 tonight,
  "morgenochtend half 7" is 06:30. Without one ("half 12"), it is the next such moment between
  07:00 and 22:59.
- Several things in one line ("melk, brood en bel de tandarts") become separate items.
- Tap the toast to fix the list, time or title; Undo removes the capture.
- Typing a to-do that is already on Personal or Work (same words, no time) does not make a
  second row: the one that is there gets a star and a fresh clock, and the toast says "Already
  there since Monday · starred it". Undo keeps both as separate items.
- Share text or a link from any Android app to Unforget to capture it.
- Share a photo or screenshot to Unforget (an appointment card, a chat, a bill, a shopping list):
  Claude reads it and writes down what you would have typed, one note per appointment or task, and
  each note is filed and gets its reminder like typed words. The toast says what was saved; Undo
  takes all of it back. The photo is made smaller on the phone (1568 px) and goes to Anthropic
  through the server, which keeps only the notes, never the photo. Offline, or past the daily cap,
  it waits on the phone and is read when you open the app again. One photo at a time; a HEIC photo
  can't be opened by Chrome (a screenshot or JPEG works). Needs "Sort captures automatically".
- Or speak it: while the box is empty, tap the mic and talk in Dutch, or hold it until it
  says **EN** and talk in English. The words show in the box; it keeps listening through
  pauses and saves once you have been quiet for 4 seconds (or tap the square), with the
  usual Undo. Chrome sends the audio to Google, so this needs a connection; one language per
  recording.
- A long message: tap the mic, then **Long**. Take all the time you need: pauses don't end it,
  only the square does. The box opens up so you can read back what you said, and the screen
  stays on. Leaving the app saves what you said so far. If it ever stops by itself (no
  connection for half a minute, or five minutes without a word), what you said is saved, the
  toast says why and the phone buzzes three times.
- A long message is tidied up by itself, seconds after it was saved: misheard words are put right
  and it gets sentences and paragraphs. Until then its full view says "Tidying up the text…".
- In a short recording misheard words are put right too, before it lands in its list. Longer than
  about one line, it also gets its sentences a few seconds later.
- Count your points out loud ("een … twee …") and each gets its own line: "1. …", "2. …".
- Still a wrong word in something you said? Tap the text and put it right: the next recording
  knows it.
- Something you said with the mic keeps the words as they were heard: once its text says something
  else (tidied up, or changed by you), **Show what was heard** in its full view shows them.
- Search: tap the magnifier in the top right, or start the box with `?` ("?parkeer"). The box
  becomes the search field and finds open items, ticked-off ones and the archive, by any word
  (capitals and accents don't matter, "park" also finds "Parkeercode"). It runs on the phone,
  also offline. Enter closes the keyboard; nothing is saved. ✕, the back gesture or a tab closes it.
  When no item has every word, the closest matches show instead.
- **Ask Unforget**: type a question in search ("wat was het slotnummer van mijn fiets?") and press
  Enter, or tap **Ask Unforget**. A short answer shows above the results, with the item it came
  from; "Nothing about that in Unforget" when your items don't say it. It asks when the text has
  three words or more, or ends in "?"; a shorter search sends nothing anywhere. The question and
  the 50 items that match it best go to Claude Haiku through the server, which keeps nothing.
  Private items only go along while "show all" is on, and Info (your codes and passwords) only
  after you switch on **Answer questions from Info too** in Settings → Smart sorting. Code checks
  the answer: every number in it must stand in the item shown under it, or only the items show.
  Needs a connection and "Sort captures automatically"; counts toward the daily cap.
- The dot in the top right shows sync status; tap it for Sync now, notifications and Export.
- The keyboard does not open by itself, so you can read Home first: tap the box, or any empty
  space, to type. After a capture the keyboard closes, so you see the toast and your list; tap
  the box for the next one. (On a laptop the box keeps the cursor.)
- Home starts with the day in one line ("Quiet day: 2 things, next at 13:43") and, when a
  reminder is still to come today, a large **Next up** card with its time and how long until
  then. Tap the card to open the item.
- The app opens on **Home**: overdue and due-today items pinned on top, then what
  is starred, then **Coming up** (dated in the next 7 days, soonest first, whenever you added
  it), then everything else you captured in the last 7 days (except groceries), newest first,
  with its list on each row. Something that repeats shows here only on its day; every month
  from 3 days before.
  The house at the top left takes you there from anywhere; its badge counts what is overdue or
  due today.
- Tap the tabs above the box (Personal, Work, Groceries, Thoughts, Info) or swipe sideways to
  move between them; Home comes first when swiping.
- The back gesture closes what is open: a sheet, then search, then a list tab (back to Home).
  On Home it leaves the app.
- Tap a row twice quickly to star it: it gets a soft gold background, moves to the top of
  its tab, shows under **Starred** on Home and never fades, until you tick it off. Two quick
  taps again take the star off. (One tap opens the row, a quarter of a second later.)
- You feel what happened: one soft tick when a capture is saved, two when a time was understood
  (so a reminder is set), a tick when you mark something done. Ticking off strikes the words
  through, and the last row of a list leaves with one slow glow. Android's own vibration and
  "remove animations" settings are followed.
- Tap the circle to mark something done; tap the text to change it. An item with a reminder first
  shows its snooze options: tap one to put it off, or the text to change the item. **Snooze all**
  next to Overdue on Home (or Due today, when only a reminder there has gone off) puts everything
  in red off with one choice (+1 day keeps each reminder's own time; a deadline that has passed
  moves to that day). A grocery's
  edit sheet also has its section (Food, Household, Drugstore, Other). Ticked-off items stay in
  the archive (tap the dot → **Open archive**).

## Rotating the token

Replace the `APP_TOKEN` repository secret in GitHub and re-run the Deploy workflow. Details
at the bottom of [docs/SETUP.md](docs/SETUP.md).

## Changing settings

Tap the dot in the top right → **Open settings**. Everything there (vague times, time zone,
digest time and days, fading periods, notification buttons, snooze options, prefixes,
grocery sections, sorting and its daily limit) is saved on the server and synced to every
device. The one deploy-time setting is the list of allowed browser origins:
`ALLOWED_ORIGINS` in `worker/wrangler.jsonc`.

## Costs

| What                 | Cost                                                        |
| -------------------- | ----------------------------------------------------------- |
| GitHub Pages         | €0                                                          |
| Cloudflare Worker+D1 | €0 (free plan: 100,000 requests and 5 million database rows read a day; the app uses a tiny fraction, and a test keeps the every-minute job from reading whole tables) |
| Claude Haiku         | About $0.0003 per capture, three times that for a recording; capped at 300 calls/day (≈ $0.10). Short titles and cover titles are one more small call each, within the same cap; so is a word typed into "Later…" that code can't read itself, a question asked in search (about $0.0005), and a shared photo (about $0.0003 to read it, then a sorting call per note) |
| Claude Sonnet        | Only for tidying up a long recording: about $0.008 a minute of talking, so ten minutes a week is about $0.35 a month. At most 40 calls a day (≈ $1.30) |
| Speaking a capture   | €0 (Chrome's built-in speech recognition)                   |
| Tests                | €0; only after a change to what the AI is asked a few cents, at most 10 in 24 hours (see Sorting) |

The app shows the running total: tap the dot in the top right → **Spending** (today, this
month, all time). It is calculated from the tokens each capture used, at the prices in
`shared/src/cost.ts`; the Anthropic Console shows the real bill and the remaining credit.

## Performance

Budget: typing within about a second of tapping the icon, and under 80 KB of JavaScript
(gzipped). The app uses about 62 KB: before the box appears it loads about 51 KB; the
database code and the sheets (about 11 KB) load right after. The database code is the app's
own (plain IndexedDB, about 2 KB) rather than a library. CI measures start-up on every push
with the CPU slowed four times: about 220 ms. On the phone, the More sheet shows "Ready to
type in … ms" for the current launch.

## If something is wrong

| What you see | What to do |
| --- | --- |
| "Not connected" | Open your setup link in Chrome on that device. |
| "Reconnect needed" | The token changed. Open a fresh setup link. |
| "Offline · 3 waiting" | Nothing is lost. It syncs when the connection is back. |
| "Sync problem" | Tap the dot: the message under **Sync** says what the server answered. |
| A reminder did not arrive | Tap the dot → **Send a test notification**, then follow [docs/PHONE.md](docs/PHONE.md). |
| An item is under the wrong list | Tap it and fix it; a manual fix is never overwritten. Tell Claude the text so it joins the eval set. |
| An item vanished | It faded or was ticked off. Search for a word of it (the magnifier), or tap the dot → **Open archive**, and restore it. |
| The Deploy run is red | Open it in the Actions tab and give Claude the red line. |
| A new version does not show | Close the app and open it again (twice after a deploy). |
| "Listening was cut off" or "Listening stopped" | What was heard is saved. Tap the mic to go on in a new item. |
| "Microphone blocked" | In Chrome: ⋮ → Settings → Site settings → Microphone → allow jessezwienenberg.github.io. |

Everything you ever typed is in the export: Settings → **Export everything (JSON)**.

## Development

Requires Node 22 and Chrome. `npm ci`, then `npm run check` runs everything CI runs:
typecheck, lint, unit tests, build, and the end-to-end tests in Chrome.

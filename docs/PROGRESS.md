# Progress

## Done

- **M0 – Bootstrap** (accepted 26 Nov 2026).
- **M1 – Capture** (accepted 27 Nov 2026). Finding: no automatic keyboard on a cold start; handled with tap-anywhere-to-type.
- **M3 – LLM sorting** (in use since 27 Nov). Follow-ups done: no list jump while sorting, capitalised titles, spending overview, grocery rename fix. Eval set: 101 of 101 (7 Dec, after "split only when it is really obvious"; median response about 0.9 s).

## Not yet confirmed by a phone test

- **M2 – Reminders**: deployed 27 Nov. Jesse said on 18 Dec that he tested the reminder checks and they work. If he reports a missed reminder, start from More → "Send a test notification" and docs/PHONE.md.
- **M4 – Self-cleaning, digest, settings**: deployed 28 Nov. Jesse asked to continue with M5 without reporting on the M4 phone test; on 18 Dec he said he tested it and it works.

## In progress

**M5 – Polish**: built and deployed; waiting for Jesse's "normal day of use".

What was done for M5:
- Swipe sideways between tabs (Jesse's request).
- Start-up: database code and sheets load after first paint (about 36 KB gzipped before the box appears, 74 KB total); start-up time measured in CI (about 240 ms on a 4x-slowed CPU) and shown in the More sheet on the device.
- Error states: storage-refused banner; a capture that cannot be stored goes back into the box.
- Accessibility pass with a browser test for unnamed controls.
- README completed.

Live addresses:
- App: https://jessezwienenberg.github.io/unforget/
- Worker: https://unforget.jessez1997.workers.dev

## After v1 (Jesse's feedback, 30 Nov)

Changes now ship as pull requests that merge themselves once the checks are green (see the project instructions).

- PR #1: pull requests run the same checks as a push to `main`.
- PR #2: archive sheet. "Open archive" in the More sheet lists faded and ticked-off items (not groceries), with one-tap restore. Waiting for Jesse's phone test.
- PR #3: Home instead of Today (step 1 of the plan below). Waiting for Jesse's phone test.
- PR #4: server groundwork for Thoughts (step 2; nothing visible).
- PR #5: Thoughts tab (step 3). Waiting for Jesse's phone test.
- PR #6: the sorter learns Thoughts (step 4). Eval 51 of 51. Waiting for Jesse's phone test.
- PR #7: the keyboard no longer opens by itself (Jesse's request: Home is worth reading first).
- PR #8: short titles for long thoughts, server part. Title eval 13 of 13.
- PR #9: short titles for long thoughts, app part: titles on the rows, the popup, tap again to edit. Waiting for Jesse's phone test.
- PR #10: a "Short title" field in a thought's edit sheet; a title typed there is never replaced by the AI. Waiting for Jesse's phone test.
- PR #11: stars, step 1: server groundwork (nothing visible).
- PR #12: stars, step 2: the star in the app. Waiting for Jesse's phone test.
- PR #13: a message to send ("Tomorrow 18:00 send Anouk message: "…"") is a Personal to-do with its reminder, not a thought; quoted words are kept exactly. Waiting for Jesse's phone test. Proposed next: short titles for long Personal and Work items.
- Short titles for long to-dos (Jesse said "go" on 1 Dec, and asked for the Copy message button too), two PRs:
  1. **Server** (PR #14): long Personal and Work items get a short title like long thoughts; reminders show the short title on top and the full text below; the digest uses short titles. Title eval 18 of 18.
  2. **App** (done in step 2): rows show the short title; tapping a long item opens the popup with the full text (tap again to edit); the edit sheet gets a multi-line box and the Short title field; a "Copy message" button in the popup and the snooze sheet copies the quoted part of the text. Waiting for Jesse's phone test.
  Left out: short titles in toasts; a Copy button for texts without quotation marks.
- PR #16: after closing the keyboard, switching tabs no longer brings it back (Jesse's report, 1 Dec). While the keyboard is up, tabs keep it up as before. Waiting for Jesse's phone test.
- New look "Glow" (Jesse picked design 2b from screenshots of four designs and four variations on 1 Dec, and said "go"), two PRs:
  1. **The look** (PR #17, live): dark navy and light frost colours, each section a glass panel, tabs in a glass pill, the box with a gradient edge and a glow that brightens while typing, times and deadlines as small pills with a clock icon, a glowing sync dot. Sheets take the new colours but keep their layout. Waiting for Jesse's phone test.
  2. **List colours** (PR #18): the glow takes the colour of the open tab (Home blue/purple, Work blue, Personal purple, Groceries green, Thoughts amber), and rows on Home get a coloured dot for their list. Waiting for Jesse's phone test.
  Left out: new features, icons, a new layout for the sheets, the date line under the title from the mockup.
- PR #19: speaking a capture (Jesse said "go" on 1 Dec and chose "save right away"). A mic in the box while it is empty: tap = Dutch, long-press = English; the words show in the box and are saved when you stop talking or tap stop, with the usual Undo. Uses Chrome's built-in recognition (via Google, needs a connection). Waiting for Jesse's phone test. Left out: Whisper for mixed Dutch/English sentences (plan B), offline speaking, speaking from a notification or widget. The JavaScript budget is now full (79.93 of 80 KB).
- PR #20: speaking no longer stops at the first pause (Jesse's report, 1 Dec: cut off mid-sentence while speaking a thought of 2 or 3 sentences). It keeps listening until 4 seconds of silence or a tap on the square, then saves. Waiting for Jesse's phone test. JavaScript 79.85 of 80 KB.
- PR #21: room in the JavaScript budget (Jesse said "yes" on 2 Dec): Dexie replaced by the app's own plain IndexedDB code, same database, nothing converted. JavaScript 49.82 of 80 KB (was 79.85). Waiting for Jesse's phone test (everything still there after the update).
- PR #22: a single thing ("schroevendraaier") is a Personal to-do instead of Personal marked "unsorted" (Jesse's report and choice, 2 Dec). Supermarket products still go to Groceries; unreadable captures stay unsorted. Eval 60 of 60. Waiting for Jesse's phone test.
- Learning from Jesse's fixes (agreed 2 Dec, with an on/off switch in settings; no "learned" list in the app). PR #23 (step 1): the server keeps what the sorter decided for each item. Step 2: the sorter gets the 30 most recent fixes as examples; switch "Learn from my fixes" in Settings → Smart sorting, on by default. Waiting for Jesse's phone test.
- PR #25: a short title on every Work and Personal item (Jesse's report, 2 Dec: a thought moved to Work lost its short title). The edit sheet now has the Short title field on every thought, Personal and Work item, also short ones; a browser test checks that a long thought moved to Work keeps Unforget's title. Waiting for Jesse's phone test, and for which message it was if it was longer than 10 words (then the cause is still unknown). Answer (2 Dec): the message had 9 words, so it never had one; the topic "Demi" stood above it.
- PR #26: a thought loses the time the sorter turned into its reminder ("Om 5 uur Demi vragen of het allemaal gelukt is" → "Demi vragen of het allemaal gelukt is", reminder 17:00; Jesse's report, 2 Dec). Code checks that only time words were left out. Waiting for Jesse's phone test.
- PR #27: Save at the top of the edit sheet, next to ✕, in reach with the keyboard up (Jesse's request, 3 Dec: he had to scroll down and close the keyboard first). Every sheet's header now stays put while scrolling. Waiting for Jesse's phone test.
- Misheard words in spoken captures put right by the sorter, in the same call (Jesse's idea, 4 Dec). The app marks mic captures as spoken; typed captures are untouched. Waiting for Jesse's phone test.
- No purple lines beside a row after editing it (Jesse's report, 5 Dec): closing a sheet after typing left Chrome's focus ring on the row. Waiting for Jesse's phone test.
- Swiping between tabs follows the finger (Jesse's request, 7 Dec): the next tab slides into view while you drag; let go past 40% or flick and it goes over, otherwise it glides back. Waiting for Jesse's phone test.
- PR #38: a capture is split into several items only when that is really obvious (Jesse's report, 7 Dec: "W koppelmaatjes uitzoeken (Mevrouw Jansen bellen)" became two items). Brackets, a colon or a dash add detail to the same task; steps toward one goal stay one item. Code makes sure what was in brackets stays in the title. A supermarket list, parts for different lists and unrelated tasks still split. Waiting for Jesse's phone test.
- Grocery sections by store (Jesse's request, 9 Dec): Food · Household · Drugstore · Other instead of 12 aisles. Existing groceries move along on screen (Dairy, Snacks and so on show under Food); nothing in the database is rewritten. Waiting for Jesse's phone test.
- Practical messages are to-dos (Jesse's report, 10 Dec: "Anouk zeggen dat ze een stekkerdoos meeneemt" went to Thoughts). Telling someone to bring, fetch or do something, cancelling, being late or a place and time to meet now goes to Personal (or Work); news, feelings and questions stay thoughts. 10 new eval cases. Waiting for Jesse's phone test.
- Asking or telling someone is a to-do (Jesse's report, 11 Dec: "Anouk vragen of haar plantenproject goed gaat morgen 12 uur" went to Thoughts, with the time still in it). Anything written as a task goes to Personal (or Work), questions and news included; Thoughts are what is written as a thought ("ik vraag me af hoe het met Anouk gaat"). A time before or after the question becomes the reminder and leaves the text. Waiting for Jesse's phone test.
- Personal is the first tab, Work the second (Jesse's request, 12 Dec). Swiping (Home · Personal · Work · …), the edit sheet's list choice and the prefix fields in Settings follow the same order. Waiting for Jesse's phone test.

Private items (Jesse said "go" on 9 Dec). Items can be private: the list shows a cover title from Claude until tapped; notifications and the digest show only the cover. Three PRs:
1. **Server** (PR #41, live): `private`, `cover` and `own_cover` per item (D1 columns), synced; the private prefix `x` (alone, or `xw`/`wx` with a list prefix) understood by the sorter; cover titles from Haiku for private items (not Info: label and dots); reminders and digest show the cover; a private grocery is never merged. Cover eval: 18 of 18, no invented days.
2. **App** (PR #42, live): the prefix on the phone, a lock next to Undo in the toast, a Private switch and a cover field in the edit sheet, the cover and a lock on every row (Home, lists, search, archive, toasts, snooze sheet), tap to read the text in the popup; the private prefix in Settings. Also a server fix: a phone's copy from before sorting no longer undoes the sorting. Waiting for Jesse's phone test.
3. **App** (this step): long-press the house to show everything; off again when the app goes to the background and at every start. The house turns rose while it is on. Waiting for Jesse's phone test.
Left out: Claude spotting private items by itself (later), hiding a thought's topic, a fingerprint.

Search and Info (Jesse's idea, 7 Dec: the code for the car park at the new office fitted no list). Jesse chose search plus an Info tab, with Home moving to a house button at the top left so the tab bar keeps five tabs, and the back gesture going to Home. He said "go" on 7 Dec. Five PRs:
1. **Search** (PR #30): a magnifier at the top right, or "?" at the start of the box. The box becomes the search field; results come from every list, ticked-off items and the archive, on the device. Back, ✕, Escape or a tab closes it. Waiting for Jesse's phone test.
2. **Home to the top left** (PR #31): a house button with the count badge at the top left; the tab bar loses Home (Work · Personal · Groceries · Thoughts); swiping still has Home first; the back gesture closes search, then goes from any list tab to Home, then leaves the app. Waiting for Jesse's phone test.
3. **Server groundwork for Info** (PR #32): the Worker accepts the `info` list, with a topic; Info never fades. Nothing visible.
4. **Info tab** (PR #34): the fifth tab, grouped by topic (alphabetical); the prefix is `c ` (not `i `: an English sentence starting with "I" would land in Info), filed on the phone, never sent to Anthropic; `c Office: …` names a group; rows have a bookmark mark instead of a circle; a tap shows it large with Copy (the value after "label: ") and "Not needed anymore" (to the archive, with Undo); topic field in the edit sheet; Info comes first in search. Waiting for Jesse's phone test.
5. **The sorter learns Info** (PR #35): codes, Wi-Fi passwords, number plates, sizes, customer numbers go to Info without the prefix, under a group ("Kantoor"); the text is kept character for character and never gets a reminder (both enforced by code); a number in a to-do ("garage bellen 020 …") stays a to-do. 13 eval cases; sorting eval 93 of 93 in 2 of 2 runs. Waiting for Jesse's phone test.
Left out: a new code replacing the old one automatically; a long-press icon shortcut.

Stars (Jesse said "go" on 30 Nov), two PRs:
1. **Server**: a `starred` flag per item (D1 column), synced; an older app that leaves it out keeps the star; a star set before sorting carries over. Done in PR #11.
2. **App** (done in step 2): a star at the right of every row (tap to star or unstar); starred rows get a soft yellow background; starred items go to the top of Work, Personal and Groceries; on Thoughts a starred thought goes first in its topic and that topic moves to the top; Home gets a "Starred" section below Overdue and Due today (groceries included) until ticked off; starred items never fade; starring or unstarring restarts the fading clock. Left out: a star in the edit sheet, stars in the digest, a custom order within Starred.

Short titles for long thoughts (Jesse said "go" on 30 Nov, and chose that thoughts filed on the device get a title too, so their text goes to Anthropic):
1. **Server**: a thought over 10 words gets a 2–6 word title from Haiku, stored next to the text; cleared and remade when the text changes. Done in PR #8.
2. **App**: rows show the title (or the first words and "…" until it arrives); tapping a thought opens a popup with the title, topic, date and full text; tapping the popup opens the edit sheet. Done in PR #9. Typing a title yourself: added in PR #10.

Jesse said "go" on 30 Nov. The plan, four PRs in this order (all done):
1. **Home instead of Today**: due-today and overdue pinned on top (only when there are any), then open items from the last 7 days, all lists except Groceries, grouped by day, newest first, with the list shown on each row. Tab count badge and digest tap stay (the digest opens Home).
2. **Server groundwork**: the Worker accepts a `thoughts` list and a nullable `topic` per item (new D1 column); an item sent without `topic` by an older app keeps its topic.
3. **Thoughts tab** (fifth tab: Home · Work · Personal · Groceries · Thoughts): thoughts grouped by topic, full text shown (never cut off); prefix `t ` files under Thoughts; "Anouk: …" goes straight to an existing topic without the sorter (a new topic before a colon still goes through the sorter, so "Tandarts: bel morgen" can't silently lose its reminder); topic field in the edit sheet; a "Talked about" button per topic ticks off all its thoughts at once (with Undo); "Fade Thoughts after 30 days" setting.
4. **Sorter learns Thoughts**: recognises thoughts versus to-dos (something to bring up with someone → that person's topic; something to do yourself → Personal), reuses existing topics, keeps the exact words (no splitting, no shortening); eval cases added and the Eval workflow run.

Left out for now: the "seeing Anouk" link (a reminder that mentions a topic also shows "3 thoughts for Anouk"), renaming or merging topics, per-topic fade times, search.

- Something with a time is never a grocery (Jesse's report, 24 Dec: "8:30 folie kopen" landed on the grocery list). It is a Personal to-do with its reminder; by code, the prompt is unchanged. Waiting for Jesse's phone test.

## Ideas Jesse picked (14 Dec 2026)

From a brainstorm of about 100 ideas, 24 were kept and Jesse picked nine. Picked means "I like these", not "go": nothing is built yet. Small ones (S) can be built when he says which; for the bigger ones (M) give the short plan first and wait for his go. The full write-up with mockups (Ink that fades, Next up) is the Claude doc "Unforget: next-level ideas": https://claude.ai/artifact/CH1Ct1EKqvLDL8H83JnrTG

Proposed order (quick and visible first):

1. **Ink that fades** (S, app only). **Done in PR #48 (14 Dec); Jesse tested it: "all is good".** As built: undated Personal, Work and Thoughts rows pale evenly from full ink to 55% over their fading period; opening a row that has visibly paled (below 90%) counts as touching it. Original idea: undated rows get paler as they near their fade date, down to about half strength; a tap that resets the fading clock brings back full ink. Starred, dated, grocery and Info rows never pale.
2. **Feel pack** (S, app only). **Done in PR #49 (14 Dec); tested by Jesse on 18 Dec: works as he wants.** As built: one tick on save, two when a time was understood (the second comes when the sorter finds the time); ticking off gives a tick, fills the circle in the list's colour and strikes the words through, then the row leaves 0.3 s later (0.2 s since PR #75); the last open row of a list gives one slow glow. Original idea: Enter gives one soft vibration, and a second one when a time was understood. Ticking off draws a stroke through the words and fills the circle in the list colour; clearing the last row of a list gives one slow glow. Follows Android's reduce-animations setting.
3. **Next up, big** (S, app only). **Done in PR #50 (14 Dec); tested by Jesse on 18 Dec: works as he wants.** As built: the line shows the date and "Quiet / Steady / Full day: N things, next at 13:43" (N = overdue plus due today; "Nothing due today" otherwise); the card shows the first reminder still to come today, with "in 2 h", and opens the item on a tap. Original idea: Home opens with the day in one line ("Quiet day: 2 things, first at 13:43") and a large card with the next timed thing and "in 2 h". No card on a day with nothing timed.
4. **Typed twice means it matters** (S, app only). **Done in PR #51 (14 Dec); tested by Jesse on 18 Dec: works as he wants.** As built: only a capture without a time, against open Personal and Work to-dos that are not private, same words apart from capitals, accents and punctuation; Undo puts the old one back as it was and saves the new one as a second item. Original idea: A capture that nearly matches an open to-do does not make a second row: the existing one is starred and its clock restarts, and the toast says "Already there since Monday · starred it", with Undo. Matching happens on the phone, without the sorter.
5. **A Later button that picks the moment** (S, server and settings). **Done in PR #52 (14 Dec); tested by Jesse on 18 Dec: works as he wants.** (Settings → Notifications → Second button → "Later (picks the moment)".) As built: Personal on a workday → this evening; late evening → tomorrow morning; weekend → this afternoon, then this evening; Work → this afternoon on a workday, otherwise the next workday morning. The default buttons are unchanged (Done, Snooze 1h). Original idea: The snooze button on a reminder shows the time it will pick, taken from Jesse's morning and evening settings and the hour: "Later · 18:00" for a Personal reminder during a workday, "Later · 07:45" late in the evening. The snooze sheet keeps every other choice.
6. **Buttons that match the verb** (S, app). **Done in PR #53 (14 Dec); tested by Jesse on 18 Dec: works as he wants.** As built: Call needs a calling verb plus a number in the item, or in an Info item that shares a name word with it; WhatsApp needs "appen" plus a message in quotation marks; a to-do with such a button opens in the popup first (tap again to edit). Original idea: In the sheet a reminder opens and in the item popup: "bellen" with a phone number (in the item, or in Info under that name) gets a Call button; "appen" with a quoted message opens WhatsApp with the text ready. No number, no button.
7. **Type into the notification** (M). A text field inside the notification: "Later…" on a reminder takes "na het eten" and snoozes to that time; "Add" on the digest captures without opening the app. Step 1 is a test notification in the More sheet, because it is not confirmed that Chrome on Jesse's phone shows a text field in a web notification (built for Android 7 and up, but possibly behind a flag). Android allows two buttons, so "Later…" would replace "Snooze 1h". If the test fails, drop this and keep idea 5.
8. **Ask Unforget** (M, server and app). A question typed in search gets an answer above the results, from Claude, with the item it came from. The phone sends the question and its 50 best matches; under €0.01 per question, inside the daily cap. Info typed with the `c` prefix has never left the phone, so it stays out unless Jesse switches it on (ask him). Search stays instant and offline.
9. **Photo to items** (M). Sharing a photo or screenshot to Unforget (an appointment card, a plan in WhatsApp) makes items with their times. About €0.005 per photo; the photo goes to Anthropic and is not kept. Needs the share target to accept images, which changes the manifest: ask Jesse before that PR and say that a revert does not undo it on the phone straight away.

Not picked (don't bring up again unless he asks): The list learns my route, Back before the day, One press to the box, Recipe to groceries, Horizon, The usual offered, Echo, A tiny picture per item, Bed mode, The toast keeps the promise, NFC stickers, When it's dry, Scan the empty pack, A link for the other person at home, The next reminder on the lock screen.

- No real names in the app's own texts (Jesse's request, 14 Dec): the empty Thoughts tab and the topic hint say "Sam". PR #54. Jesse's answer (14 Dec): yes, remove it completely. Done: the docs, tests, eval cases and the sorter's, title and cover examples now use the made-up name "Anouk". The name is still in the repo's history (old commits and pull request texts); removing it there means rewriting history, which cannot be undone: ask Jesse first.
- Stars by double tap (Jesse's request, 14 Dec): no star button on rows; two quick taps on a row star or unstar it; one tap opens it after 250 ms. PR #55. Tested by Jesse on 18 Dec: works as he wants.
- A WhatsApp message written from the to-do (Jesse's request, 14 Dec): "Sanne appen of ze samen naar Hyrox wil rijden" gets the message "Wil je samen naar Hyrox rijden?" from Haiku (new nullable D1 columns `message`, `message_tries`, `message_next_at`; server-owned and synced like cover titles); the popup and the reminder sheet show it and "Open WhatsApp with this message" opens WhatsApp with it. Quoted words still win. Message eval set: `evals/messages.ts`. PR #56. Tested by Jesse on 18 Dec: works as he wants.
- The keyboard closes after a capture (Jesse's request, 14 Dec): Enter or the send arrow saves and lets go of the box on the phone; the laptop keeps the cursor. Tested by Jesse on 18 Dec: works as he wants.
- Type into the notification, step 1 (Jesse said "go" for the plan, 14 Dec): More sheet → "Test typing into a notification" shows a notification with a "Type here" field; a second notification says what arrived. Jesse tested it (18 Dec): the text field opens and the words come back. What he does not like: the notification he typed into stays, and only a second notification says what arrived. So in steps 2 and 3 the notification he typed into goes away once the text is sent. Next: step 2 ("Later…" on reminders, a choice for the second button; typed text → snooze time, one Haiku call), then step 3 ("Add" on the digest). If no: remove the test button and drop idea 7.
- Four small sorter fixes from the eval (Jesse agreed, 14 Dec): no clock hint after "look at" ("look at 3 options" got a 15:00 reminder), a grocery quantity of 1 only when the capture says the number ("een zak chips"), "12 uur" without "om" is noon (it became 13:00 after the name change), expense claims (declaraties) are Work. Sorting eval 117 of 117, then 121 of 121 with 4 new cases; cover, message and title evals all correct. PR #60.

- Long messages (Jesse's request, 15 Dec: speaking a long message he may pause for at most 4 seconds, and after a while the recording just stops; he agreed to an extra button that says it will be a long one). Two PRs:
  1. **A long message stays whole** (PR #61, live): a text of more than 50 words keeps every word on every list, gets no reminder from halfway the story, fits in a notification, and may be 50,000 characters long. Long lists (up to 60 groceries) are still split. Waiting for Jesse's phone test.
  2. **The recording** (PR #62): a "Long" button while listening; pauses no longer end it, the screen stays on, it carries on through Chrome's own stops, the box shows the whole text, and the words survive a crash. Also for a normal recording: the screen stays on, leaving the app saves the words (they went back into the box), and no finished sentence is dropped in Chrome 157 and later. Jesse tested it (15 Dec): works "very well, actually perfect"; the text itself needs work, see the next entry.
  Left out, to suggest: a Copy button for the whole text of a long message.

- Tidying up long recordings (Jesse, 15 Dec, after testing: the recording itself is "actually perfect", but words that the context shows to be wrong stay wrong, and there are no sentences). Why: the sorter only proposes loose word swaps, and code accepts at most three, all or nothing, and never a word with a capital; nothing made sentences. He said "go" for this plan on 15 Dec, three PRs:
  1. **What was literally heard** (PR #64, live): a "Show what was heard" button in the popup of a spoken item. Tested by Jesse on 18 Dec: works as he wants.
  2. **The tidy step** (PR #65, live): a separate call after saving writes a long recording out: misheard words put right from the context, sentences and paragraphs, nothing left out; code checks every change. The tidied text shows up some ten seconds after the item. Claude Sonnet (about $0.008 a minute of talking; Haiku missed too much). Tested by Jesse on 18 Dec: works as he wants.
  3. **Names and learned words** (PR #66, live): the step gets the names already in the app (topics, and names in what he typed), and the words he put right by hand in something he had spoken. The text box in the edit sheet grows with a long text. Tested by Jesse on 18 Dec: works as he wants.
  Left out: short recordings and existing items stay as they are. Dropped from the plan: a long message that opens with a time and a name already gets its reminder, and Jesse wants it to stay a thought. Only if this is not enough: recording the sound and having Whisper write it out (changes the architecture: ask first).

- Codes on Info (Jesse, 16 Dec: a topic Codes on the Info tab, all codes shown nice and alike, not private by default). He picked look C, the tiles, from three drawn looks (https://claude.ai/artifact/Hn4geFSvLpnmoNozhPbh6C). Two PRs:
  1. **The app** (PR #68, live): Codes always first on Info, a tile per code with the name small and the code large, very large after a tap, Copy takes only the code, `c fietsslot 4821` goes there by itself. Tested by Jesse on 18 Dec: works as he wants.
  2. **The sorter** (PR #69): codes typed or said without `c` go to Codes too, instead of to a place like Kantoor. Tested by Jesse on 18 Dec: works as he wants.
  Left out: the codes he already had stay where they are until he sets their Topic to Codes; a new code does not replace the old one with the same name (suggest it when he has used Codes for a while).

- The database fix (PR #70; Jesse asked what it was exactly and said "yes" on 16 Dec): the every-minute job read the whole items table three times, which would have used up D1's free day limit at about 1,150 items and stopped sync and reminders. Now it reads 14 rows a minute, with 1,150 items and with 10,000. Server only, nothing to see in the app.

- Copy message for the WhatsApp message Unforget wrote (PR #71; Jesse, 16 Dec: the message "works really well" but could not easily be copied). Tested by Jesse on 18 Dec: works as he wants.

- At most 50 database questions per request (PR #73; found while measuring for the next entry): several captures that arrive at once, after a while offline, no longer go over a limit of Cloudflare's free plan that made the sync fail. Server only, nothing to see in the app.

- Misheard words in short recordings (PR #72; Jesse, 16 Dec: "zoetegene" for "zodat degene"). A separate small check before a recording is filed; finds 53 of 62 spots in the eval, where the sorter found half. Tested by Jesse on 18 Dec: works as he wants. If wrong words come back, the larger model is the next step (27 of 28, about $1.30 a month at ten recordings a day: ask first).

- Tests with the real AI cost at most 5 cents a run and 10 in 24 hours (PR #74; Jesse, 16 Dec: tests may not cost more than a few cents). Offered: a key of its own for these tests with a monthly limit in the Claude Console, as a lock outside our own code.

- A ticked-off row leaves sooner, after 0.2 s instead of 0.3 s (PR #75; Jesse's request, 16 Dec). Tested by Jesse on 18 Dec: short enough. The number is `STROKE_MS` in `ItemRow.svelte`; the two transitions of 0.18 s go along with it.

- "Vanavond half 12" is 23:30 tonight (PR #76; Jesse's report, 16 Dec: it became 11:30 in the morning once, and 20:00 the next day once). Code now works out a clock time with a part of the day and holds the sorter to it. Server only. Sorting eval 154 of 156. Tested by Jesse on 18 Dec: works. "Half 12" without "vanavond", said late in the evening, stays 11:30 the next morning (his answer, 18 Dec).

- Snooze by one day (PR #77; Jesse's request, 16 Dec: he does that often). "+1 day" in the snooze sheet, and "Snooze 1 day" as a choice for the notification buttons; it keeps the reminder's own time. Tested by Jesse on 18 Dec: works as he wants.

- Snoozing from the app itself (PR #78; Jesse said yes on 17 Dec). Tapping an item with a reminder shows the snooze options under its text, also before its time has come; tapping the text edits it. Tested by Jesse on 18 Dec: works as he wants; the extra tap does not bother him.

- A new item could vanish from the screen for a moment when a sync came in right then (PR #79, 17 Dec; found by the browser test). Nothing was lost. Nothing for Jesse to test.

- The app takes a notification away by itself (PR #80; Jesse said yes on 17 Dec): after ticking off, snoozing, moving or deleting a reminder in the app, once that is synced. Tested by Jesse on 18 Dec: works as he wants.

- A Snooze… button on reminders that asks 1 hour or 1 day, in the same notification (PR #81; Jesse asked for a third button on 17 Dec, Chrome allows two). Jesse tested it (18 Dec): not good. The notification panel closes after he taps Snooze…, so he has to pull it down again to pick 1 hour or 1 day; too many steps, he would rather snooze in the app. A web app can't keep the panel open. His answer (18 Dec): his second button becomes "Later…", where he types how long (idea 7, step 2), and Snooze… goes.

- Only groceries are split (PR #82; Jesse's report, 17 Dec: a message for a friend, a time in front and two sentences, became two items; he wants it as one thought, and nothing split except groceries). Everything else in a capture is one item, also several tasks; code makes sure. Words written to someone without "vragen", "zeggen", "appen" and the like are a thought for that person, with the time in front as its reminder. Sorting eval 161 and 159 of 162 (misses unrelated). The model itself still splits most captures of several tasks; code then makes one item with his words as typed, time words included. Jesse (18 Dec): works as far as he knows.

- A grocery's section can be changed (Jesse's report, 18 Dec: no way to put "Schwarzwalder schinken" under Food). The edit sheet of a grocery has a Section choice; an item moved to Groceries by hand can get a section too. Waiting for Jesse's phone test.

- "Later…" on reminders (idea 7, step 2; Jesse picked it as his second button on 18 Dec), two PRs:
  1. **Server** (PR #85): the action endpoint takes the typed words and moves the reminder. Amounts, clock times and clock words are read by code, the rest by Haiku. Later eval: 35 of 36 on the first run; the miss ("tien over half 6") is now read by code.
  2. **App** (PR #86): his second button (stored as `snooze:ask`, which Snooze… was) is now "Later…" with a text field; the notification says "Snoozed to 19:30 ✓" for 4 seconds and goes; words that are no moment leave the reminder as it was and keep the field, with the reason on top; a Chrome without a text field opens the snooze sheet. The Snooze… choices and the typing test in More are gone. Tested by Jesse on 18 Dec: "works perfectly".

- "Add" on the morning digest (idea 7, step 3; Jesse said "continue with the next step" on 18 Dec after testing Later…: "works perfectly"), two PRs:
  1. **Server** (PR #87): `POST /v1/capture` saves words as a capture, made and sorted as in the app, and answers with a line like the toast. Nothing visible yet.
  2. **App** (PR #88): the digest gets an "Add" text field; the notification says "Saved → …" for 4 seconds and goes. Without a connection Unforget opens with the words and saves them itself. Waiting for Jesse's phone test (the next digest, or More → "Send a test notification" does not show it: the digest comes at its time).
  Idea 7 is then done. Next: number 8 (Ask Unforget) and 9 (Photo to items), each with a short plan first.

- Ask Unforget (idea 8; Jesse agreed to the plan and said "build it" on 19 Dec). His choices: Enter asks (a question of 3 or more words, or one that ends in "?"), and Info stays out of answers unless he switches it on in Settings (off by default). Two PRs:
  1. **Server** (PR #89, live): `POST /v1/ask` takes the question and the items the phone picked, asks Haiku once, and code checks the answer (only items that were sent; every number must stand in one of them). Nothing is stored. Eval `ask`: 22 of 22 on the first run (0.4 cents, median 0.9 s). One thing seen: "when is the APK due?" got "14 maart 2027", the month in Dutch for an English question.
  2. **App** (this PR): the phone picks its 50 best matches (looser than search: any order, small words ignored, part of a compound word counts), Enter or the Ask Unforget button asks, the answer shows above the results with its item, "Closest matches" when no item has every word, and the switch "Answer questions from Info too" in Settings → Smart sorting. Private items stay out unless "show all" is on. Waiting for Jesse's phone test.
  Left out: follow-up questions, asking by voice or from a notification, a history of questions. Changed from the plan: the Info switch covers all of Info, not only what was typed with `c` (the phone can't tell which is which); told Jesse.
  Idea 8 is then done. Next: number 9 (Photo to items), with a short plan first; it changes the manifest, so ask before that PR.

- Work is cyan instead of blue (Jesse's report, 19 Dec: Work looked almost the same as Home). The glow, the box's edge, the send button, the time pills and the dots on Home. Waiting for Jesse's phone test.

- Snooze all overdue (PR #92; Jesse's request, 20 Dec): a **Snooze all** button next to Overdue on Home opens his snooze options for everything there at once; "+1 day" keeps each reminder's own time, a deadline that has passed moves to that day, an item with only a deadline gets no reminder. No Undo (as for a single snooze).
- Snooze all also covers reminders under Due today that have gone off (PR #93; Jesse's report, 20 Dec: his red 13:00 items had no button). With nothing under Overdue, the button sits next to Due today. Waiting for Jesse's phone test.

- A clock time that is not the reminder stays in the title (Jesse picked it from the known issues, 20 Dec): "vanavond tegen Demi zeggen dat we om 10 uur bij het station afspreken" keeps "om 10 uur" (reminder this evening). Code puts a dropped clock time back where it stood, for Personal, Work and Thoughts; not for "over 6 uur" or quoted words. Server only. Waiting for Jesse's phone test.

- Undo after a grocery merge lowers the quantity again (Jesse picked it from the known issues, 20 Dec): "melk" while Melk is on the list makes it ×2; Undo in the toast brings it back to no number. Each capture remembers what it added (new nullable D1 column `captures.merged`), and only that is taken off, also when the line grew again later. Server only. Waiting for Jesse's phone test.

- Photo to items (idea 9; Jesse said "go" on 20 Dec, and "ship both" for the manifest change). Two PRs:
  1. **Server** (PR #96): `POST /v1/photo` reads a shared photo into notes (Haiku), and saves and sorts each like typed words. Photo eval: 7 of 7 made-up photos.
  2. **App** (this PR): the share target accepts images (the manifest changes: Chrome on the phone picks it up after a while, and a revert does not undo that straight away); the photo waits on the phone until it is read, the app shrinks it and sends it; the toast says what was saved, Undo takes it all back. Waiting for Jesse's phone test.
  Left out: a camera button in the app, several photos at once, PDFs.

- "High rocks" heard by the mic becomes Hyrox, always (Jesse's request, 23 Dec). App only; items he already had stay as they are. Waiting for Jesse's phone test.

- Keep reminding and Repeat (Jesse's idea, 23 Dec: something that keeps bugging him until he marks his medication as taken, but general; he said "build it"). Every 10 minutes, quiet from 23:00 to 07:00. Three PRs:
  1. **Keep reminding**: a switch under the reminder in the edit sheet; it comes back every 10 minutes until Done, a snooze pauses it. PR #100, live. Waiting for Jesse's phone test.
  2. **Repeat**: every day, on chosen weekdays, every month; one item that moves to its next time at Done, with "Last done". PR #101, live. Waiting for Jesse's phone test.
  3. **The sorter understands both** ("elke ochtend 8 uur medicijnen, blijf herinneren"), read by code, the prompt is unchanged. Repeats eval 18 of 18 (0.9 cents for two runs). PR #102, live. Waiting for Jesse's phone test.
  Left out, under "Later" in DECISIONS.md: a history, "every 3 days", counting stock.

- Snooze all leaves alone what keeps reminding (Jesse's report, 29 Dec: after Snooze all his 10-minute reminder went silent and he almost forgot it). Cause: Snooze all moved it with the rest, and any snooze pauses the repeats until the new time. A snooze on the item itself still pauses it. Waiting for Jesse's phone test.

- The edit sheet opened before the sorter answered (30 Dec, found while looking into his "elke avond 11 uur …" without a reminder; the likely cause of that was a refused API key). The open sheet now fills in when the answer comes, and Save without a change no longer throws the reminder away. Waiting for Jesse's phone test.

- **The Anthropic API key is refused** (seen in the Eval run of 30 Dec: 401 "invalid x-api-key"). Jesse has to make a new one and put it in the GitHub secret `ANTHROPIC_API_KEY`, then run Deploy. After that: run `eval repeats` to check, with "Elke avond 11 uur medicijnen nemen" (daily@23:00) added to the set. From now on captures wait for a working key instead of being given up. Server only.
- A warning on every tab when sorting is down (30 Dec): why, how many items are not sorted, and a Fix link for the key and the credit. Goes by itself. Waiting for Jesse's phone test.

## Exact next step

Jesse tested what was listed for him on 18 Dec and it works as he wants: PRs #49 to #58, #64 to #66, #68 to #80 and #82, the Later button and the M2 and M4 reminder checks. The exception is the Snooze… button (PR #81, above): he wants "Later…" from idea 7 as his second button instead, and Snooze… goes. Still to test: the Section choice for groceries (PR #83). No thin lines between rows: he saw both on 18 Dec and likes it better without. His own example recording is private: make up texts for tests and evals, and never paste it into the repo, a pull request or the Eval workflow (its logs are public).

Not wanted (Jesse, 18 Dec): tidying up the long recordings he already had. They stay as they are.

0. Jesse picked nine ideas on 14 Dec (section above) and said "go" for the proposed order. Live: 1 to 6 (PRs #48 to #53) and all of number 7, typing into a notification: the test (PR #58, removed again in #86), "Later…" on reminders (PRs #85 and #86; Jesse on 18 Dec: "works perfectly") and "Add" on the digest (PRs #87 and #88, waiting for his phone test). A notification he typed into goes away once the text is sent (his wish, 18 Dec). Number 8, Ask Unforget, is live too (PRs #89 and #90, 19 Dec; waiting for his phone test). Number 9 (Photo to items): Jesse said go on 20 Dec; in progress (section above). Answered (18 Dec): the real name may stay in the repo's history, and Bram, Demi, Sanne and Jeroen are made-up names.

1. The Search and Info plan is done (PRs #30, #31, #32, #34, #35, all live on 7 Dec). Jesse tests search, the house and the back gesture, the Info tab (prefix `c `) and Info without the prefix; fix what he reports. Left out of that plan, to suggest later: a new code replacing the old one automatically, a long-press icon shortcut to Info. Jesse also tests Home, the archive, Thoughts, the short titles (thoughts and to-dos), Copy message, stars, the Glow look, speaking a capture and the new database code on his phone. Fix what he reports. Next candidates (2 Dec, Claude's shortlist; ask first): the "seeing Anouk" link (agreed in principle), then recurring reminders (done, 23 Dec). The shortlist also had: Undo after a grocery merge, a new version on the first open, renaming topics, icon shortcuts, screen on while shopping, search, quiet hours for Work, grocery staples, learning from fixes, WhatsApp import, nightly backup.
2. Still open from M5: Jesse's report on a normal day of use (anything slow or awkward, the "Ready to type in … ms" number, and the M2 and M4 phone checks: a reminder with the phone locked, the overnight reminder, the digest, clean-up). Fix what he reports.
3. v1 is then done. The spec's success test: two weeks later Jesse no longer texts himself on WhatsApp. v2 ideas are in SPEC.md section 8; do not start them without him asking.

Keep reminding and Repeat (PRs #100 to #102, 23 Dec) are done; Jesse tests them with his morning medication. Fix what he reports.

Home: "Coming up" (next 7 days, soonest first), and repeating items only on their day, monthly ones from 3 days before (Jesse, 24 Dec). Waiting for his phone test.

New idea, only written down (Jesse, 21 Dec): a Google Calendar link, with standing reminders around events ("5 minutes before padel: start Garmin"). See "Later" in DECISIONS.md; plan first, and only when he asks.

The Groceries list is called Shopping on screen (Jesse, 28 Dec); in the data and code it is still `groceries`. Waiting for his phone test. To suggest, ask first: other things to buy ("schroevendraaier") on Shopping too.

## Useful commands

- Test with the real AI (costs money): put a label on a pull request that says which sets, like `eval sorting` (4 cents; since 17 Dec the 5-cent limit leaves its last case unasked), `eval heard` (3), `eval tidy` (4) or `eval titles covers messages` (1). The report comes back as a comment; remove and add the label to run it again. A run stops at 5 cents and all together at 10 in 24 hours. Need more, for example to compare models? Ask Jesse first, with the amount; he starts it himself (Actions → Eval → Run workflow).
- Read a run: `gh run view <id> -R JesseZwienenberg/unforget --log`

## Known issues

- Items created before 27 Nov keep a lowercase first letter.
- The installed app picks up a new version on the second open after a deploy.
- A change made in the very instant a sync finishes can jump back on the screen for up to 33 ms, then comes right by itself (measured 16 Dec: 8 of 400 taps aimed at a running sync). Nothing is lost. Cause: `sync()` in `app.svelte.ts` reads all items from the database while the tap is still being written. If it ever shows: read again when something was written meanwhile.
- Sorting a capture reads the whole `items` table a few times (topics, recent fixes, groceries). Measured 16 Dec at 1,150 items: 5,600 rows for something typed and 9,200 for a recording; at 10,000 items 45,000 and 68,000. The free day limit is 5 million, so with 10,000 items about 110 typed captures or 70 recordings a day fit. Worth a few indexes before the table gets that big.
- After 20:00 the snooze option "Tonight" means tomorrow evening, as decided for M2, but is still called "Tonight" (with "tomorrow 20:00" next to it). Seen on 17 Dec, left alone; "Tomorrow evening" would be clearer.
- "over een uur of drie" (in about three hours) is read as "over een uur": the phone sets the reminder after one hour. Found on 15 Dec, not fixed.

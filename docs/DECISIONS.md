# Decisions

One line each: the decision, then why. Newest at the bottom of each milestone.

## M0

- Commit with `git push` from Claude's workspace instead of the connector's file API: the session can push directly, which keeps the spec byte-for-byte verbatim, allows binary files (icons) and makes each commit atomic.
- One repo with npm workspaces (`app/`, `worker/`) and a single lockfile: one `npm ci`, one set of lint/test config.
- Hand-written service worker plus a ~60-line precache step (`app/build/precache.ts`) instead of Workbox or vite-plugin-pwa: fewer dependencies, and M2 needs full control of the worker for notification buttons anyway.
- Service worker is built by Vite as a second entry and registered as a module worker: lets it share typed code with the app later (Done/Snooze from a notification). Chrome supports this; a browser that doesn't simply runs the app without offline support.
- New app versions activate immediately (`skipWaiting` + `clients.claim`) and show on the next open: single user, no reason for an "update available" prompt.
- Cache lookups ignore `Vary` and the query string: found in testing that a `Vary: Origin` response made the cached script miss and broke offline start.
- All cache names start with `unforget-`, and the worker only deletes caches with that prefix: the origin is shared with another app.
- Manifest `start_url`/`scope` are the explicit `/unforget/` path and there is no manifest `id` (it defaults to `start_url`): keeps the app's identity distinct from the other app on this origin.
- The D1 database is found or created by the deploy workflow through the Cloudflare API, and its id is written into `wrangler.jsonc` only in the CI checkout: removes a manual dashboard step and keeps the config free of account-specific ids.
- GitHub Actions secrets are the single place secrets are entered; each deploy copies the Worker's secrets with `wrangler secret bulk`, skipping empty ones: one place to paste, and rotating a token is "change the secret, re-run Deploy".
- All generated secrets (app token and VAPID keys) are created in M0 even though VAPID is used from M2: one visit to GitHub settings instead of two.
- `/health` is public and reports only non-secret facts (version, database ok, whether a token is configured); every other path, including unknown ones, returns 401 without the token.
- The token is compared by hashing both sides and XOR-ing: constant-time without relying on a Workers-only API, so the same code runs in tests.
- Plain `fetch` handler, no router library: three endpoints don't need one.
- CORS origins are a comma-separated `ALLOWED_ORIGINS` variable in `wrangler.jsonc`: a native app origin can be added later without code changes.
- Worker tests run in plain Node Vitest with a fake `env` instead of the Workers Vitest pool: fewer moving parts for now. Revisit in M1 when sync logic needs real SQLite behaviour.
- M0 migration creates only a `meta` table: proves migrations run without committing to the real schema before M1 designs it.
- An end-to-end check (`app/test/e2e-offline.mjs`, playwright-core driving the runner's Chrome) runs in CI: "opens offline" is exactly the kind of thing that breaks silently, and it caught a real bug on day one.
- CI fails if frontend JavaScript exceeds 80 KB gzipped: the budget from the spec, enforced from the start rather than measured at the end.
- Deploy is one workflow with independent app and Worker jobs: the app can go live before Cloudflare is set up, and a Worker failure never blocks a frontend fix.
- GitHub Actions pinned to the Node 24 majors (checkout/setup-node v6, pages actions v5): GitHub removed Node 20 from runners in September 2026.
- TypeScript 6.x rather than 7: it is what the lint tooling currently supports.
- D1 location hint `weur` (Western Europe): closest to the only user.

## M1

- Shared code (types, device parser, time helpers, merge, validation) lives in `shared/` and is imported by both the app and the Worker: one definition of the data and one parser, so the two can't drift.
- All timestamps are UTC ISO strings in `toISOString()` format: they sort correctly as text (SQLite and IndexedDB) and are readable in the export.
- Reminder times from the device parser are rounded to the nearest minute: the cron runs once a minute, so the time shown in the toast is the time the reminder actually fires.
- The device parser handles minutes and hours only ("in 10 min", "over een kwartier", "anderhalf uur"); days, weeks, dates and vague times are left to the LLM: those need the vague-time settings, and guessing wrong on the device is worse than waiting a second.
- "in" and "over" are both accepted in either language: Dutch speakers say "in 10 minuten" too.
- Number words need a space before the unit ("een uur"), digits don't ("10m"): avoids false matches such as "in nu".
- Captures without a prefix go to Personal as a provisional item until the LLM (M3) sorts them.
- Sync cursor is a server-side counter (`rev`), not a timestamp: device clocks differ, and a counter raised inside the same transaction as the write can't skip rows when the phone, laptop and cron overlap.
- Every written row gets its own `rev`: makes paging large histories exact (a new device pulls 500 rows per table per request).
- Last-write-wins is decided in SQL (`ON CONFLICT … WHERE excluded.updated_at > …`) in one D1 batch: atomic, and no read-then-write race.
- A device's rows are sent to SQL as one JSON parameter and unpacked with `json_each`: one statement per table whatever the row count, so the free plan's per-request query limit and SQLite's parameter limit never matter.
- `notifiedAt` and a capture's `sortStatus` are server-owned: the server ignores what devices send for them. `notifiedAt` survives edits and is cleared only when `remindAt` changes (a snooze), so an edit can never cause a second notification.
- A capture's text, time and source are never updated after the first write: the raw capture is kept forever, exactly as typed.
- A device timestamp more than 5 minutes in the future is pulled back to server time: one wrong phone clock must not win every later conflict.
- The outbox is a `dirty` flag on each local row (indexed) rather than a separate table: same behaviour, one less thing to keep consistent.
- The app keeps open and done items in memory and reloads them from IndexedDB after a sync that brought changes: a single user's data is small, and it keeps every screen instant.
- Input validation is hand-written (`shared/src/validate.ts`), no schema library: a handful of shapes, and it keeps the Worker and the app bundle small.
- Worker tests run the real SQL on Node's built-in SQLite behind a small D1 stand-in (`worker/test/d1.ts`): real upsert and JSON behaviour without the heavier Workers test pool.
- An end-to-end test (`app/test/e2e-capture.mjs`) runs real Chrome against `wrangler dev` with a local D1: offline capture on one device, sync, a second device sees it; plus toast fix, undo, share target and export.
- Tabs sit directly above the capture box, not at the top: one-handed reach, and the box stays docked on every tab so capture works from anywhere.
- Marking done is a tap on the circle; swipe-to-done is not built: the spec allows either, a tap can't be triggered by accident while scrolling. Revisit in M5 if it feels slow.
- Marking done shows a short "Done · Undo" toast: the circle is a large target, so a mis-tap needs a way back.
- Edit and More are native `<dialog>` sheets: the Android back gesture closes them and focus returns to the capture box.
- Tapping the send button or a tab never takes focus from the box (pointerdown is cancelled): the keyboard stays up between captures.
- A hand-edited item stops being provisional: the LLM (M3) must not overwrite a manual fix.
- The edit sheet also offers a deadline (date) and Delete: needed to "fix" an item, and both already exist in the data model.
- Share target uses GET with parameters `share_title`, `share_text`, `share_url`; the app saves the capture and removes them from the address so a reload never repeats it.
- The setup link is accepted only for an `https` API address (plain `http` only for localhost): a mistyped link must not send the token in the clear.
- A new app version is announced as "Update ready" in the status corner with a Reload button, instead of reloading automatically: a surprise reload would close the keyboard mid-capture.
- Export reads the local database (which holds everything after a sync) and includes done, archived and deleted rows.
- Settings already sync as one last-write-wins document with all defaults from the spec; the screen to edit them comes in M4.
- Frontend is about 62 KB gzipped, most of it Dexie (required by the spec) and Svelte; the 80 KB CI gate stays.

## M2

- Android/Chrome does not open the keyboard on a cold start without a tap (it does when returning to the running app). Closest alternative, agreed with Jesse: a tap anywhere on empty space focuses the box. A truly automatic keyboard needs the native app (v3).
- Web Push library: `@block65/webcrypto-web-push` (WebCrypto only, one small dependency). A test decrypts its output independently (RFC 8291) and verifies the VAPID signature with our key format, since real delivery can't be tested off-device.
- Push is sent with `Urgency: high` and a TTL of 12 hours: wakes the phone at once; if the phone is off, the push service keeps it half a day, after which a reminder is no longer useful as a notification (it shows as overdue in the app).
- A reminder is claimed before it is sent: `notified_at` is set by an UPDATE guarded with "still not notified, same time, still open", then pushed. Overlapping runs (cron plus a sync-triggered send) can't both win the row, so nothing is sent twice.
- If no device accepts the push, the claim is released and the next minute tries again; `notified_at` only stays set after a real delivery to at least one device. A reminder never disappears silently.
- A reminder counts as late when it goes out more than 90 seconds after its time; the notification then reads "Late · was due …".
- Reminders more than 24 hours overdue are not pushed (they are marked handled and show under Overdue): avoids a burst of stale notifications after a long outage or a first-time subscribe.
- With no subscribed device, fresh reminders are left unclaimed and go out, marked late, as soon as a device turns notifications on.
- A sync that brings in an already-due reminder triggers delivery immediately (`waitUntil`) instead of waiting for the next cron minute.
- At most about 40 pushes per cron run: stays within the free plan's limit on outgoing requests; the rest go out the next minute.
- Notification buttons are action ids `done` and `snooze:<preset>`; presets are `<n>m`, `<n>h`, `tonight`, `tomorrow-morning`, resolved by one shared function on both the server (notification button) and the app (snooze sheet).
- "Tonight" after the evening time has passed means tomorrow evening: a snooze must never land in the past.
- A notification button calls `POST /v1/items/:id/action` from the service worker, which reads the token from IndexedDB directly (no Dexie in the worker). If the call fails, the notification is shown again with the reason: it must not vanish on a failed "Done".
- The server applies button actions with its own clock as `updatedAt`; devices pick the change up on their next sync.
- Tapping the notification body opens the app with the snooze sheet (presets, pick a time, Done); the item id travels as `?item=` and is removed from the address.
- The app re-registers its push subscription on every start when permission is already granted, and replaces a subscription made with a different key: the server's copy stays valid without the user doing anything.
- "Send a test notification" in the More sheet reports how many devices accepted it and the push service's error if not: the main tool for diagnosing delivery on a phone.
- "not scheduled yet: offline" is shown in the toast and on the row while an item with a reminder has not been accepted by the server and the app is offline or failing to sync; not during the split second of a normal sync.
- The cron and VAPID subject are in `wrangler.jsonc`; the smoke test now fails if the VAPID secrets are missing on the Worker.
- The service worker's push handler is tested in real Chrome by delivering a push through DevTools; the encrypted hop through Google's push service can only be tested on the phone.

## M3

- No `temperature` is sent, although the spec says temperature 0: Anthropic's documentation for Claude Haiku 5.5 says to omit sampling parameters for this model. Reported to Jesse.
- Forced tool use (`tool_choice` naming the `file_items` tool) without `strict`: the forced call is the long-established path and returns JSON immediately (a forced call also skips the model's thinking, which keeps it fast). Strict mode's supported schema subset could not be verified from the workspace, and the output is validated by our own code anyway.
- The Anthropic API is called with plain `fetch`, no SDK: one request shape, and it keeps the Worker small.
- The model is told to write local wall-clock times; the offset it writes is ignored and the wall clock is interpreted in the user's time zone (an explicit `Z` is taken as UTC): models get daylight-saving offsets wrong but get "09:00 that day" right.
- The user message contains a 15-day calendar with weekday names: the model reads dates off a list instead of calculating them.
- All times are relative to the capture time, not to when sorting runs: a retry hours later gives the same result.
- The phone's relative-time result is passed to the model and then enforced by code: a single item always keeps the device's exact `remindAt`; with several items, the one within 2 minutes of it is snapped to it.
- A prefix (w/p/g) is stripped before the model sees the text, and the list is enforced by code afterwards, for every item of that capture.
- Confidence below 0.6 → Personal, marked unsorted (never when a prefix fixed the list).
- The first sorted item takes over the provisional item's id; further items get ids derived from the capture id and position (SHA-256), and `createdAt` one millisecond apart: retries write the same rows, and items keep their written order on every device.
- A capture whose provisional item was edited, ticked off or deleted by the user is marked sorted without calling the model: a manual fix is never overwritten.
- When the server replaces the provisional item, its `updatedAt` is set later than the device's copy even if the phone's clock runs ahead: otherwise last-write-wins would keep the provisional one.
- Grocery merge: a new grocery whose canonical name matches an open grocery raises that line's quantity (a missing quantity counts as 1) and no new line is created; the provisional item is soft-deleted. Ticked-off groceries are not merged into: buying it again is a new line.
- Sorting is claimed per capture (`sort_status = 'sorting'` with a 2-minute lease) before the model is called: the sync request and the cron can't both sort it, which matters because a grocery merge is not idempotent.
- Inside the sync request, up to 3 new captures are sorted in parallel with a 3.5-second limit; on timeout or error the response carries the provisional items and the cron retries after 1, 2, 5, 15, 60 and 360 minutes, then marks the capture failed (the provisional item simply stays).
- The daily cap counts calls in `llm_usage` per local date with one atomic statement; at the cap, captures wait (without using up an attempt) and are picked up after midnight.
- Unknown grocery sections from the model fall back to "Other" rather than failing the sort.
- The toast updates when the sorted result arrives ("Saved → 3 items · …"); Undo still removes everything the capture produced, except a quantity that was merged into an existing grocery line.
- "Sort captures automatically" switch lives in the More sheet for now; the full settings screen is M4.
- Two fixture files: `recorded.json` holds real model answers copied from the eval workflow's log (the workspace can't download artifacts), `outputs.json` holds hand-written edge cases that must be tolerated or rejected.
- Dutch clock phrases ("half 4", "kwart voor 6", "kwart over 8") are detected by code and spelled out for the model as hints: the first eval run read "half 4" as 16:30. With the hints the eval set scored 36 of 36 on four consecutive runs (median response about 650 ms).
- The smoke test waits up to a minute for freshly applied Worker secrets before judging: the first deploy with a new secret raced it.
- Evals run through Vitest with their own config (`vitest.eval.config.ts`) so they can import the Worker's real prompt and validation code; they are never part of CI.
- `ANTHROPIC_BASE_URL` exists only so the end-to-end test can point the Worker at a stand-in model.
- Cost: about 2,500 input and 150 output tokens per capture at $0.10 / $0.50 per million tokens is roughly $0.0003 per capture; the 300-per-day cap bounds it at about 10 cents a day.

## M3 follow-up (Jesse's feedback, 27 Nov)

- No visible jump between lists: an unprefixed capture made while online with sorting on is kept out of the list tabs for up to 5 seconds while the model answers; the toast reads "Saved · …" with "Sorting…" and then names the real list. If no answer comes in time it appears under Personal as before. Today always shows it at once, so a reminder is never hidden. Offline, with a prefix, or with sorting off, nothing waits.
- Every item's title starts with a capital: applied by code on the device (`createCapture`), after the model (`settle`, also the grocery display name) and when saving an edit. Links are left alone. The raw capture text is never changed. Existing items were not rewritten.
- Spending is tracked on the server: each model call's token counts (from the API's `usage`) are added to `llm_usage` per local day, including calls whose answer was unusable. `GET /v1/usage` returns today, this month, all time and per day; the More sheet shows it. Cost = tokens × list prices in `shared/src/cost.ts` (US dollars); the Anthropic Console remains the authoritative bill. Eval-workflow calls are not counted: they run in GitHub Actions, not through the Worker.

- Bug fix (27 Nov): renaming a sorted grocery did not change the list, because grocery lines showed the sorter's `displayName` instead of the title. Lines now show the title; renaming also updates `displayName` and the name duplicates are matched on (the lowercased new title), keeps section and quantity, and moving an item off the grocery list drops its grocery details.

## M4

- Fading rules live in one pure function (`shared/src/fading.ts`): an item with a time fades `overdueDays` after that time (the later of reminder and deadline; a date-only deadline lasts to the end of its local day); an item whose time is still ahead never fades; undated Personal/Work items fade after their own period; groceries only if a period is set. The clock always counts from the last touch if that is later.
- Fading is decided in code over all open items, once a night, not in SQL: the rules need the time zone and settings, and a single user's open items are few.
- The nightly clean-up and the digest each claim their day in the `meta` table before running (`fade_day`, `digest_day`): the cron fires every minute, a claim makes each job run exactly once, and a missed minute just means it runs a minute later.
- Clean-up runs at or after 03:00 local; the digest at or after its configured time, for up to 3 hours: a late cron still delivers, but nobody gets a "morning" digest at noon.
- If the digest reaches no device, its claim is released so the next minute retries. With nothing to say, or no subscribed device, the day is simply skipped.
- Digest content: reminders today, due today, overdue, and items fading within 2 days that are not already listed. At most 6 lines; the title carries the counts. Tapping it opens Today.
- "Today" and "overdue" are computed by the same shared function (`shared/src/today.ts`) for the app's Today tab and the digest, so they can't disagree.
- Archive: faded items are listed in the settings screen (latest 100) with one-tap Restore, which reopens the item with a fresh clock. Search in the archive stays in v2.
- "Clean up now" button (`POST /v1/cleanup`) runs the nightly job on demand: makes the fading test possible without waiting for 03:00, and is harmless otherwise.
- Fading periods accept 0 (fade at the next clean-up) and decimals: useful for testing; empty means never.
- Settings screen edits a private copy and saves with one button, after validation with plain-language problems. Stored settings are sanitised field by field on every read (`withDefaults`), on the device and on the server, so a malformed or older settings document can never break either.
- Grocery sections are edited as text, one per line: reordering is cut and paste, no drag-and-drop code.
- The More sheet now holds status (sync, notifications, spending) and a button to the settings screen; the sorting switch and Export moved into settings.
- Frontend grew to about 71 KB gzipped (budget 80). M5 should load the settings and More sheets on demand.

## M5

- Swiping sideways on the list area moves between tabs (asked by Jesse). A swipe must be at least 56 px, under 0.7 s and at most half as tall as it is wide, so scrolling never changes tab; it stops at the first and last tab. The tab buttons remain, so swiping is never the only way.
- The database code (Dexie, about 32 KB gzipped) and the four sheets (edit, snooze, More, settings) are loaded after the first paint instead of before it. What must load before the box appears went from about 71 KB to about 36 KB gzipped; the total is about 74 KB (budget 80). All chunks are precached, so this changes nothing offline.
- Performance, measured in CI on every push: with everything cached and the CPU slowed 4x (standing in for a phone), the capture box is on screen about 240 ms after launch. The test fails above 2.5 s. On the phone itself, the More sheet shows "Ready to type in … ms" for that launch.
- If the browser refuses to store data (private window, storage disabled, disk full) the app shows a red banner and a failed capture puts the text back in the box: it never shows "Saved" for something it could not save.
- Accessibility pass: every button and field has an accessible name (checked by a browser test on the main screen and in each sheet), sheets are native dialogs (focus trap, Esc and back gesture), the toast is a status region, tap targets are at least 44 px, colours meet AA contrast in light and dark, and animations are off under "reduce motion".

## After v1: working in pull requests

- Pull requests into `main` run the Deploy workflow's "Check and build" job (same steps as a push to `main`); the deploy jobs and the Pages upload are skipped for them: a PR is only merged on green, and a PR must never deploy.
- A pull request's run is cancelled by its next push (concurrency group per PR); deploys keep their own queue and are never cancelled.
- In this environment the workspace has no push credentials, so commits go through the GitHub connector (`push_files`); every pushed branch is fetched back and diffed against the workspace before the PR is opened.

## After v1: archive (Jesse's feedback, 30 Nov)

- The archive has its own sheet, opened from the More sheet ("Open archive"), instead of a section at the bottom of the settings screen: it was three taps deep, and ticked-off items seemed to be gone.
- The archive lists ticked-off items as well as faded ones, latest first (by `updatedAt`), at most 100. Ticked groceries are left out: the Groceries tab's Recent row already shows them, and every shop would flood the archive. Restore reopens either kind with a fresh fading clock.
- Ticked-off items come from memory (the app already keeps open and done items loaded); faded ones are read from IndexedDB when the sheet opens: no new index and no Dexie schema change.
- "Clean up now" moved with the archive: it is what fills it.

## After v1: Home (Jesse's feedback, 30 Nov)

- The Today tab became Home: overdue and due-today items pinned on top (only when there are any), then every open item captured in the last 7 local days, all lists except Groceries, grouped by day, newest first, with the list on each row. Today was empty most of the time because most captures have no time; Home is never empty after a capture, and reads like the WhatsApp-to-self chat it replaces.
- Pinned items are not listed again under their day. The day comes from the capture's start (`createdAt`), in the local time zone; a phone clock running ahead counts as today.
- Within a day the newest capture is first, but the items one capture was split into stay together in their written order.
- Pinned headings are "Overdue" and "Due today", so they don't clash with the "Today" day heading below them.
- A capture that is still being sorted shows on Home at once, marked "sorting…" (the list tabs still wait for the sorter): what you just typed is visible straight away. If the sorter turns it into a grocery, it moves to the Groceries tab.
- The tab's count badge (overdue plus due today) and the morning digest are unchanged; tapping the digest opens Home. Internally the tab id changed from `today` to `home`; it is not stored anywhere.

## After v1: Thoughts, server groundwork (30 Nov)

- Thoughts are a fourth list (`thoughts`) plus a nullable `topic` on items (D1 column, migration 0006), not a separate table or tags: a thought syncs, fades, archives and shows on Home like any other item; the topic only groups thoughts.
- The server accepts the `thoughts` list (`ALL_LISTS`) one step before the app shows it (`LISTS`, `VisibleList`): if the Thoughts tab is ever reverted, a phone that holds thoughts can still sync.
- A device that sends an item without a `topic` field (app versions from before Thoughts) keeps the topic the server has. This is decided inside the same upsert statement by reading the current row, so it stays atomic. An explicit null clears the topic.
- Items without a topic are sent to devices without the field, so app versions from before Thoughts see the shape they know.
- Topics are tidied on the server (whitespace collapsed, trimmed, at most 60 characters); an empty topic is no topic.
- Undated thoughts fade `thoughtsDays` (default 30) after they were last touched; a thought with a time follows the overdue rule like everything else. The setting appears in the settings screen together with the Thoughts tab.
- The lists the sorter may answer with are written out explicitly (work, personal, groceries) until the prompt learns about thoughts.

## After v1: Thoughts tab (30 Nov)

- Thoughts is a fifth tab. Open thoughts are grouped by topic: the topic with the newest thought first, thoughts without a topic last, and within a topic the oldest thought first, so it reads as a list of things to bring up. The full text is shown, never cut off.
- Topics compare without regard to case ("anouk" is "Anouk"); a group shows the spelling of its newest thought.
- The device files a thought by itself, as a final item (not provisional, so the server marks the capture sorted without calling the model, and the text never reaches the Anthropic API): with the Thoughts prefix (`t `, a new setting), optionally naming a topic (`t Anouk: …`), or with `Anouk: …` and no prefix when Anouk is already a topic on this device. A new name before a colon goes to the sorter instead, so "Tandarts: bel morgen" keeps its reminder.
- "Topic: text" needs a space after the colon and at most 3 words before it: times ("14:30") and links never match.
- A device-filed thought keeps its words as typed (only the first letter is capitalised, as for every item), and no reminder is read from it: "over 2 uur" inside a thought is rarely a reminder. A time can still be set in the edit sheet.
- "Talked about" on a topic ticks off all its open thoughts at once, saved and synced together, with Undo. Ticked thoughts are in the archive.
- The edit sheet shows a thought in a multi-line box and adds a Topic field with the known topics as suggestions. Moving a thought to another list keeps its topic, so moving it back restores it.
- On Home a thought's row reads "Thoughts › Anouk".
- Settings: the Thoughts prefix joins the others (the prefix fields are now a 2-by-2 grid) and all prefixes must differ; a stored settings document without a Thoughts prefix gets `t`. "Thoughts, no date" joins the fading periods.
- Frontend is about 76 KB gzipped (budget 80).

## After v1: the sorter learns Thoughts (30 Nov)

- The model may answer `thoughts` and gives each thought a topic. Its rule: something Jesse wants to say, ask or remember for a conversation is a thought; something he has to do himself is a to-do, even when it involves a person ("Anouk bellen" is Personal). A name or subject before a colon ("Bram: …", "padel: …") makes a thought, unless the rest is clearly a task or a purchase ("Tandarts: bel morgen", "boodschappen: melk").
- The known topics (on thoughts that are not deleted, most recently used first, at most 30) are sent with every capture, so the model reuses them; a topic it names is stored in the spelling already in use. So topic names (not the text of thoughts) now travel to the Anthropic API with every sorted capture; thoughts filed on the device still never do. Told Jesse.
- A capture that becomes one thought keeps Jesse's words exactly, whatever title the model wrote; a leading "Name:" is dropped only when it is the topic the model chose. When a capture is split into several items, the model's titles are used.
- The reminder the phone computed ("over 2 uur") is not forced onto a thought, as it is onto other single items; a time the model gives a thought is kept and still snapped to the phone's exact time.
- A topic is kept only on a thought: when a prefix forces another list or the model is unsure (to Personal, marked unsorted), the topic is dropped.
- The eval set gained 13 cases (thoughts in Dutch and English, a new topic, a mixed grocery-and-thought capture, to-dos about a person, and a "boodschappen:" list that must stay groceries). Every case is sorted with the known topics Anouk and Padel.
- The Eval workflow can also be started by putting the label `eval` on a pull request; it then posts its report as a comment on that pull request. This lets Claude run it without the Actions API (which its workspace cannot reach). The trigger only reacts to that label; pull requests from forks get no secrets.

## After v1: no keyboard on open (Jesse, 30 Nov)

- The capture box no longer takes focus when the app opens (Jesse's request, replacing the spec's "try to open the keyboard automatically"): now that Home is worth reading, the keyboard would cover it. Tapping the box or any empty space still brings the keyboard up, and after a capture it stays up for the next one.
- Leaving the app with an empty box lets go of it, so returning to the running app (where Android would bring the keyboard back) does not open it either. Half-typed text keeps the box, so you can carry on.

## After v1: short titles for long thoughts, server (Jesse, 30 Nov)

- A thought with more than 10 words (about one line on the phone) gets a short title of 2 to 6 words from Claude Haiku, in the language of the thought. It is stored next to the text (`headline`, migration 0007); the text itself is never changed.
- Jesse chose that every long thought gets a title, including thoughts filed on the device (`t …`, `Anouk: …`). So their text now goes to the Anthropic API too, once per text. Only while "Sort captures automatically" is on; with it off nothing is sent.
- The headline is server-owned, like `notifiedAt`: devices only read it, and the server ignores one sent by a device. When a device changes the text, the server clears the headline in the same upsert (so app versions that know nothing about headlines can't leave a stale one), and a new one is made. Other edits (done, snooze, topic) keep it.
- Writing a headline raises the row's `rev` but not its `updatedAt`: devices pick it up on their next sync (a tie goes to the server copy when nothing is waiting to be sent), and a device's own edit made before it still wins.
- A separate small call per thought (its own prompt and tool, `title_note`), not part of the sorting call: one path for every thought, whether the sorter or the device filed it, and for edited texts.
- Up to 3 thoughts are titled inside the sync request (2.5-second limit, after sorting), so a new long thought usually comes back with its title in the same answer; the cron does up to 5 a minute. Newest first.
- Each thought is claimed before the call (2-minute lease), so the sync request and the cron never title it twice. A failed attempt waits 1, 5, 30, 180, then 720 minutes; after 5 attempts it stays without a title until its text changes. The daily cap is shared with sorting; at the cap a thought waits an hour without using up an attempt.
- Model titles are tidied (quotes, a final full stop, the first letter) and rejected when longer than 8 words or 60 characters.
- Calls and tokens count in the spending overview like sorting calls.
- A title eval set (`evals/titles.ts`, 13 notes in Dutch and English) runs in the same workflow as the sorting eval. A title must have 2 to 6 words and contain a key word of the note (so a translated title fails); the report lists every title, since a good title is partly taste.
- The first eval runs gave English notes Dutch titles ("Weer 's ochtends gaan hardlopen", "Boek dat ik uitleende"), even after the prompt said not to. So the language is now decided by code, by counting common Dutch and English small words ("de", "het", "ik" against "the", "and", "I"), and told to the model in the user message ("Write the title in English."). When it can't tell, the model picks.

## After v1: short titles for long thoughts, app (Jesse, 30 Nov)

- A long thought's row shows its short title; until the title arrives it shows its first 8 words and "…". Short thoughts and the other lists show their text as before. The archive uses the same label.
- Tapping a thought, on the Thoughts tab or on Home, first opens a popup with the topic, the short title, the full text, when it was written and its reminder if it has one. Tapping the popup opens the edit sheet. Every thought opens the popup, long or short, so thoughts always behave the same; other items still go straight to the edit sheet.
- The popup is one big button, so a tap anywhere on it opens the edit sheet; the back gesture closes it.
- Changing a thought's text on the device drops its short title on the device at once (the server clears its copy too and makes a new one), so a stale title never shows. When a local edit wins over the server copy, the server's title is kept as long as the text is the same, like `notifiedAt`.
- Frontend is about 77 KB gzipped (budget 80); the popup is loaded the first time it opens.

## After v1: a short title typed by hand (Jesse, 30 Nov)

- The edit sheet of a thought has a "Short title" field. It shows the title the row shows now (yours, or the one Unforget made). Typing a different title makes it yours: it is stored as its own field (`shortTitle`, migration 0008), next to the model's `headline`, so the two never fight over one value.
- Your title wins everywhere (row, popup, archive), also on a short thought, and while it is set the model is not asked for one. Emptying the field hands the title back to Unforget; leaving Unforget's title as it was keeps it Unforget's, so it is still remade when the text changes. Your title stays when you change the text.
- It syncs like the topic: last write wins, and an app version from before it that leaves the field out keeps the server's value (decided inside the same upsert). Tidied like a topic (whitespace collapsed, at most 60 characters).
- The two health tests now read the expected schema label from the newest migration, so a new migration no longer needs test edits.

## After v1: stars, server groundwork (Jesse, 30 Nov)

- A star is a flag on the item (`starred`, D1 column with default 0, migration 0009), not a list or a tag: a starred item stays on its own list and syncs like any other edit (last write wins).
- It syncs like the topic: an app version from before stars leaves the field out, and the server then keeps the star it has (decided inside the same upsert). The server sends `starred: true` only on starred items, so unstarred items keep the shape older app versions know; `false` from a device clears it.
- A star set on a provisional item before the sorter answered carries over to every item the capture becomes, and to an existing grocery line it is merged into: the sorter must not silently drop it. The sorter never stars anything by itself.

## After v1: stars in the app (Jesse, 30 Nov)

- Every row has a star button at its right end (outline = not starred, filled = starred); one tap stars or unstars it, no toast: tapping again is the undo. Starred rows get a soft yellow background (`--star-bg`, light and dark; text on it keeps AA contrast). Not in the edit sheet or the thought popup.
- Work and Personal: starred items first, in the tab's usual order among themselves, without a heading (the colour marks them). Groceries: a "Starred" group above the store sections, and the line is not repeated in its own section.
- Thoughts: a starred thought stays inside its topic, first within it, and topics holding a starred thought move to the top (no topic still last among them). A separate block would let "Talked about" tick off thoughts shown elsewhere.
- Home: a "Starred" section below Overdue and Due today, above the days, with the list on each row. It includes starred groceries and items of any age, until they are ticked off. An item is listed once: overdue or due today wins over Starred, and Starred wins over its day.
- A starred item never fades (`fadesAt` returns null), so it is also never "fading soon" in the digest. Starring and unstarring count as touching the item: the fading clock restarts, so an old item that is unstarred doesn't vanish the same night.
- Starring is not a fix: a provisional item stays provisional, so the sorter still sorts it and the server carries the star over.
- Ticking off keeps the flag: Undo, Recent (groceries) and restoring from the archive bring the item back starred.
- Frontend grew by about 0.4 KB gzipped (about 77 KB of the 80 KB budget).
- If `git push` from the workspace is refused by the proxy, attaching the repo to the session with push access fixes it; commits then go up with plain `git push` instead of the connector.

## After v1: a message to send is a to-do (Jesse, 1 Dec)

- "Tomorrow 18:00 send Anouk message: "…"" was filed as a thought (word for word, no reminder). The sorter's rule now says that sending someone a message, a text, an app or a mail is a to-do Jesse does himself, also when the words of the message are written out; saying or asking something in a conversation is still a thought.
- Text in quotation marks is copied exactly into a to-do's title, quotation marks included (the prompt says so, with an example). Code checks it: when one Personal or Work item comes out of a capture and its title lacks a quoted passage of the capture (compared without regard to spacing; straight, curly and „Dutch” quotation marks count, apostrophes don't), the capture text is used as typed instead. Nothing of a message gets lost or "corrected", at worst the time words stay in the title.
- The first eval run kept everything except the verb ("Anouk message: …" instead of "send Anouk message: …"), so the title rule now says to always keep the verb that says what to do. The eval checks that the title starts with it, which also shows when the code had to step in. Eval 55 of 55.
- Not done here: a short title for long Personal and Work items (as long thoughts have); proposed to Jesse separately.

## After v1: short titles for long to-dos, server (Jesse, 1 Dec)

- Long Personal and Work items (more than 10 words) get a short title too, made by the same job, prompt and rules as for long thoughts (`headline`, no new column, no migration). Groceries never do: their title is a product name. Jesse asked for it after a long message to send filled a whole row.
- The title prompt now knows two kinds: a thought (topic shown next to it, so left out of the title) and a to-do (starts with the action and keeps the person or thing it is for: "Message Anouk about the weekend"). The user message says which kind; to-dos get no topic. A message to send is summarised, never quoted. The title eval set gained 5 to-do cases: 18 of 18 on the first run (Jesse's message got "Message Anouk about the weekend").
- No new text goes to Anthropic for this: Personal and Work items already pass through the sorter. Only a text edited later is sent again for its new title, as for thoughts.
- Which short title an item shows is decided by one shared function (`shortTitleOf`): one typed by hand wins, otherwise the model's while the text is long. The app (next PR), the reminder and the digest all use it.
- A reminder for an item with a short title shows the short title as the notification's title and the full text as its body, followed by the usual time line ("⏰ 18:00 · Personal", or "Late · …"). Full text first, so the collapsed notification already shows the start of the message. Without a short title (not made yet, or a short text) the notification is unchanged. This applies to long thoughts too.
- The digest names such items by their short title, so each stays one line.
- App versions from before this ignore `headline` on Personal and Work items and keep showing the full text.

## After v1: short titles for long to-dos, app, and Copy message (Jesse, 1 Dec)

- Rows of long Personal and Work items show their short title (or their first 8 words and "…" until it arrives), exactly like long thoughts; the label comes from the shared `shortTitleOf`. Home and the archive use the same label.
- Tapping such a row first opens the popup with the full text (tap it to edit). A to-do opens the popup only when its row does not show all of it: a long text, or a short title typed by hand. Short to-dos still go straight to the edit sheet; every thought still opens the popup. The popup's heading is the list name ("Personal", "Work") instead of the topic, and it shows the deadline and "done" where they apply. `ThoughtView` became `ItemView`.
- The edit sheet gives a long Personal or Work item the multi-line box and the "Short title" field, with the same rules as for thoughts. The box is chosen when the sheet opens, so it never changes shape while typing; the Short title field appears as soon as the text gets long.
- "Copy message" (Jesse's request) copies the words in quotation marks, without the marks; several quoted parts are copied together, a blank line apart. It shows only when the text has a quoted part, and does not depend on the list. It is in the popup and in the snooze sheet, because tapping a reminder opens the snooze sheet: that sheet now also shows the short title on top and the full text below it. The button itself says "Copied ✓" (or "Could not copy"): the toast is hidden behind an open sheet.
- `quotedPassages` moved to `shared/src/text.ts`, so the sorter's check and the app's button find the same quoted parts.
- Toasts ("Saved → …", "Done · …") still name the full text; they are one line and cut off by the screen.
- Frontend: 78.4 KB of the 80 KB budget (+0.7 KB). The next feature that adds to the main bundle should move something out of it first.

## After v1: a closed keyboard stays closed (Jesse, 1 Dec)

- Closing the keyboard with Android's back gesture leaves the box focused, and Chrome on Android then brings the keyboard back on the next tap anywhere on the page. Tabs (and the send and Undo buttons) cancel their pointerdown to keep the box, so every tab tap reopened the keyboard.
- Fix: a touch anywhere outside the box lets go of it while the keyboard is closed. While the keyboard is up, tabs, send and Undo still keep the box, so the keyboard stays up between captures (unchanged). A tap on empty space still opens the keyboard (it lets go and then focuses the box). Mouse clicks are left alone, so the laptop behaves as before.
- Android has no keyboard event, so the app infers it: with `interactive-widget=resizes-content` the view gets shorter while the keyboard is up. The keyboard counts as open when the visible height (pinch zoom ignored) is more than 100 px below the tallest seen at the same width (each width keeps its own tallest, so rotating doesn't look like a keyboard). Kept in `app/src/lib/keyboard.ts` with unit tests; the browser test (`app/test/e2e-keyboard.mjs`) taps tabs with a simulated keyboard.
- Known limits: in split screen the app looks shorter than it was, so it falls back to the old behaviour (the box is kept). A floating keyboard doesn't shrink the view, so a tab tap closes it.

## After v1: the Glow look, step 1 (Jesse, 1 Dec)

- Jesse chose design "2b" (Glow with list colours) from mockups; it ships in two PRs: the look first, the list colours second, so each can be reverted on its own.
- The colour variables keep their names (`--bg`, `--fg`, `--accent`, …), so the sheets get the new colours without changes. New ones (`--panel`, `--g1`–`--g3`, `--glow`, `--chip`, …) carry the glass and the glow.
- No backdrop blur anywhere: nothing scrolls behind the panels or the tabs, so blur would only cost scrolling smoothness.
- The box's focus indicator is its glow getting brighter while you type, instead of an outline.
- Rows show a clock drawn in CSS instead of ⏰, so the icon costs no JavaScript. Toasts, the popup, the snooze sheet and notifications keep ⏰.
- The glow behind the bottom of the screen is wider than the screen. The page clips it (`overflow: clip`); without that the page could scroll sideways (seen when a sheet opened).
- Section headings are sentence case instead of capitals.
- The status bar colour (`theme-color` in index.html) follows the new background. The manifest's colours (splash screen) are unchanged, so Chrome does not need to rebuild the installed app.
- Frontend: 78.67 KB of the 80 KB budget (+12 bytes): the look is CSS, which the budget does not count.

## After v1: the Glow look, step 2: list colours (Jesse, 1 Dec)

- The open tab is written on the page (`data-tab` on the app's outer box); CSS swaps the glow colours for it. Home keeps the blue/purple of step 1; Work is blue/cyan (cyan since 19 Dec, see below), Personal purple/pink, Groceries green/teal, Thoughts amber/orange.
- Everything that uses the glow colours follows the tab: the box's edge and glow, the send button, the light behind the bottom of the screen, the time pills, the open tab in the tab pill, the Home count badge and the "+" on Recent groceries. The pop-up sheets keep the neutral colours.
- Rows on Home show a small dot in their list's colour before the list name. The dot colours are fixed per list (`--c-work`, …), so they don't change with the open tab. An item still being sorted shows no dot.
- Contrast: the coloured text (open tab, time pills) has its own darker shade in light mode, so it stays readable.
- Frontend: 78.71 KB of the 80 KB budget (+38 bytes).

## After v1: speaking a capture (Jesse, 1 Dec)

- Replaces the spec's "voice only via the keyboard's own mic key" (Jesse asked for a mic in the app). The keyboard's mic still works as before.
- Chrome's built-in speech recognition (Web Speech API): no dependency, no server change, no cost. On Android Chrome hands the audio to Google's recogniser; Chrome's on-device mode (`processLocally`) is desktop-only, so it needs a connection. A `network` error says "Speaking needs a connection · Typing works offline." The app does not check for a connection first, in case the phone can recognise offline after all.
- The recogniser hears one language per recording. A tap listens in Dutch (`nl-NL`), a long-press (450 ms; the button shows "EN" and the phone buzzes) in English (`en-US`). The box's placeholder says which ("Listening (Dutch)…"). Plan B if mixed sentences come out badly: Whisper on Cloudflare Workers AI (understands the mix, about $0.0005 per minute within the free allowance, but an architecture change and slower).
- The mic sits where the send arrow is while the box is empty; typing turns it into the send arrow, as in WhatsApp. Without speech recognition (e.g. Firefox on the laptop) the disabled arrow stays.
- Jesse chose "save right away": when Chrome stops after a pause, or when you tap the stop button, what was heard is saved like a typed capture, with the usual toast and Undo. Leaving the app while speaking also saves what was heard. After an error (blocked microphone, no connection) nothing is saved: the words heard go back into the box, so you can send or fix them.
- Listening starts when the finger lifts, not on `click`: a long touch on Android becomes a long-press gesture and never fires a click. Mic and stop are one button element, so the tap that starts listening can't land on a new stop button and stop it at once. Its pointerdown is cancelled like the send button's, so the keyboard stays as it was (closed stays closed).
- Voice captures are sent with source `typed`: the server only accepts `typed` and `share`, and nothing uses the difference. A separate `voice` source would need a server change first. (4 Dec: they carry `spoken: true` instead; see "misheard words" below.)
- If Chrome never reports the end after a stop, the app stops waiting after 3 seconds and saves what was heard, so the button can't stay stuck on "listening".
- Chrome on Android sometimes repeats the earlier words at the start of a later result; such a result replaces what came before instead of being added (`heardText`, unit-tested).
- The microphone permission belongs to the origin, so it also covers Jesse's other app on the same github.io address (that app never asks for the mic). A revert does not take the permission back; it can be removed in Chrome's site settings.
- Tests: `app/test/speech.test.ts` (joining results, every outcome, the stop timeout) and `app/test/e2e-voice.mjs` (real Chrome with a stand-in recogniser: tap = Dutch, real long touch = English, words in the box, saved with Undo, errors explained, keyboard kept).
- Frontend: 79.93 KB of the 80 KB budget (+1.2 KB). The budget is now full: the next change that adds JavaScript must first remove some, or Jesse decides to raise the budget.

## After v1: speaking a longer thought (Jesse, 1 Dec)

- Jesse was cut off mid-sentence while speaking a thought of two or three sentences: with `continuous = false`, Android's recogniser ends at the first short pause.
- Listening now runs `continuous`, which also asks Android for dictation (that allows longer pauses), and the app decides when you are done: 4 seconds without new words (8 before the first word), or a tap on the stop square. Then it saves, as before.
- When Chrome still ends a session by itself, a new one starts at once and its words are added to what was heard; only silence, the stop square, leaving the app or an error end listening. A word spoken in the split second of the restart can be missed.
- In continuous mode Chrome on Android repeats the whole utterance in every result, sometimes with earlier words corrected. A result that holds at least half of the previous one's words replaces it; other results are joined. Two sentences in a row that share half their words could be taken as one corrected sentence; rare, and the item can be fixed.
- The box scrolls along while you speak, so the newest words stay in view.
- The mic and stop icons are now drawn in CSS (a mask in the mic's shape, a rounded square), and Svelte's version marker is left out of the bundle (`discloseVersion: false`): without that the fix did not fit in the JavaScript budget.
- Frontend: 79.85 KB of the 80 KB budget (−0.08 KB).

## After v1: room in the JavaScript budget (Jesse, 2 Dec)

- Dexie is replaced by the app's own plain IndexedDB code (`app/src/lib/storage/idb.ts`, behind the same `Storage` interface), replacing the spec's "IndexedDB via Dexie". Dexie was 32 KB of the 80 KB budget but was used only as a thin layer (about 15 simple reads and writes); the replacement is about 2 KB. JavaScript went from 79.85 to 49.82 KB, so there is room for new features again.
- Lazy-loading code would not have helped: the CI budget counts every chunk, also those loaded later. Svelte's runtime and the app's own code were already lean, so Dexie was the only large saving.
- The database is unchanged: same name (`unforget`), same IndexedDB version (10: Dexie stores its `version(1)` times ten), same stores, key paths and indexes, the same `dirty` 0/1 flag. Nothing is converted or rewritten. A database made by the new code is exactly what Dexie would make, so an older app version still opens it: the revert is clean.
- If the database was raised to a later version (a future app version in another tab), the code opens it as it is instead of failing, and an open connection closes itself when another tab wants to upgrade, then reopens on its next use.
- Every write resolves only after its transaction has committed, as with Dexie, so "Saved" still means saved; a capture and its items are still one transaction, and a sync round is one transaction.
- Tests (`app/test/storage.test.ts`, on fake-indexeddb, a complete IndexedDB in plain JavaScript): the layout equals Dexie's; a database filled by the old Dexie code (kept unchanged as `app/test/old-dexie-storage.ts`, test-only) reads back identically; the old code reads what the new code wrote; and the same series of captures, edits and a sync round gives identical results with both. Dexie and fake-indexeddb are dev dependencies for these tests only. Also checked once by hand in real Chrome: the live build filled a profile, the new build opened it and added to it, the live build (a revert) opened everything.
- The app's test TypeScript config now includes the DOM types, since a test imports the storage code.

## After v1: a single thing is a Personal to-do (Jesse, 2 Dec)

- "schroevendraaier" was filed under Personal marked "unsorted": the prompt told the model a single word is a guess (confidence below 0.6). Jesse chose that a single thing becomes a Personal to-do without the label. The prompt now says a capture of one thing is clear: a supermarket product goes to Groceries, any other thing (a tool, a bike part, a present) is a Personal to-do named after it, confidence 0.8. Below 0.6 is kept for captures with no readable meaning (random letters, "blauw"). Non-supermarket purchases are named under Personal in the list definitions too. The code (`MIN_CONFIDENCE`) is unchanged.
- The prompt's example is "verlengsnoer", not one of the eval words, so the eval checks that the rule generalises. Five eval cases added: schroevendraaier, screwdriver, lampje fiets, boormachine lenen van Bram (Personal, not unsorted) and batterijen (still Groceries). Sorting eval 60 of 60.
- With only the new rule, "dit weekend schuur opruimen" became a deadline instead of a reminder in 3 of 3 runs (on `main` it was a reminder). "dit weekend" is now listed among the remindAt examples; then it passed on every run.
- Items sorted before this keep their label; saving them in the edit sheet clears it, as before.
- The title eval missed once per run on "Call insurer about car door dent" (the check wants the word "insurance"). The title prompt is not part of this change; left alone.

## After v1: learning from Jesse's fixes (Jesse, 2 Dec)

Jesse agreed on 2 Dec, on condition that he can turn it on and off in settings. No list of what was learned in the app: Jesse didn't want the clutter or the kilobytes.

- Step 1 (server only): when the sorter writes an item it also stores what it decided, in `items.sorted_list` and `items.sorted_topic` (migration 0010, nullable). The device never sends these columns, so a later edit changes `list`/`topic` but not them: a difference between the two is a fix. NULL means the sorter didn't write the item (made on the phone, or fixed by hand before sorting). The choice is stored even when a prefix forced the list; whether the list was the sorter's own choice is read from the capture text when the fixes are used. (Correction in step 2: a Thoughts prefix never reaches the sorter, so there is no prefix-and-topic case.) Fixes made before this shipped can't be recovered: the sorter's original answer wasn't kept.
- Step 2: with each capture the sorter gets Jesse's 30 most recent fixes (`worker/src/sort/fixes.ts`), newest first, one per capture and item, as a section of the user message: "\"Jeroen bellen\": you filed it as personal; Jesse changed it to work." The section is left out when there are none or the switch is off, so the message is then exactly as before. It's in the user message, not the system prompt, so the cached system prompt stays the same. It sits right after the known topics: placed just before the capture, between the clock hints and the text, it made the model read "morgen om 9 uur garage bellen" as 07:45 instead of 09:00 (2 of 2 eval runs). Long captures are clipped to 140 characters. About 40 tokens per fix: at most about $0.0001 more per capture.
- What counts as a fix: a different list, or for a thought a different topic (ignoring capitals). Not counted: title and time edits, ticking off, Undo, and moving an item whose list a prefix chose (that was Jesse's choice, not the sorter's). A deleted item's fix is dropped, which is the way to make it forget one without a list in the app. Ticking an item off keeps its fix.
- The switch: `settings.llm.learnFromFixes`, on by default, in Settings → Smart sorting ("Learn from my fixes"). Turning it off stops sending fixes; the server keeps recording what the sorter decided either way, so turning it back on uses fixes made meanwhile. Settings saved by an app version from before the switch don't contain it and read as on; so a not-yet-updated device that saves settings turns it back on. Acceptable: only until that device updates.
- Each sort reads the recent fixes with one query over items (like the known topics). Fine for one person's few thousand items on the D1 free plan.
- Eval: 7 cases with a realistic set of 4 fixes: the same capture, a similar one (the same person, the same kind of idea) and 4 unlike ones that must be filed as usual. Sorting eval 67 of 67.
- Limit: a fix carries over to the same capture, the same person and the same kind of idea, but not from one object to another: after "schroevendraaier" was moved to Groceries, "hamer" still went to Personal (6 of 6 runs; the system prompt names tools as Personal). Adding "for such captures his fixes come before the rules above" didn't change that, so it was left out. Fixing "hamer" too teaches it. A case for it was dropped from the eval.

## After v1: a short title on every Work and Personal item (Jesse, 2 Dec)

- Jesse moved a thought with a short title to Work and it lost the short title; which message it was is not known yet. A long text keeps Unforget's title when it moves (the title depends on the text, not the list); the browser test now checks this on the device and on the server, also after a sync. What Work and Personal did lack was a way to give a short item a short title: they had no Short title field, while every thought has one.
- The edit sheet now shows the Short title field for every thought, Personal and Work item, long or short. A long text still gets one from Unforget when the field is left empty; a short text only gets one you type (placeholder "Optional: a few words to show instead"). Groceries never get the field.
- Nothing else had to change: rows, the popup, reminders and the digest already showed a typed short title on a short to-do, and such a to-do already opened in the popup first.
- The browser test's "Title" field lookups are exact now, since "Short title" also matches "Title".

## After v1: a thought loses its time words (Jesse, 2 Dec)

- "Om 5 uur Demi vragen of het allemaal gelukt is" became a thought with a reminder at 17:00, but kept "Om 5 uur" in its text: for a single thought the server always put back Jesse's exact words, whatever title the model wrote. Jesse wants the time out, as for to-dos.
- The prompt now tells the model to leave the time words it turned into remindAt or dueAt out of a thought's title, and nothing else. It also says when a thought gets a reminder: when the time says when to bring it up ("vanavond Demi vragen …"), not when the time is part of what he wants to ask ("vragen of ze vrijdag kan"). Before, it said "only when he asks to be reminded", which the model did not follow for Jesse's capture anyway. New example: "Bram morgenavond vertellen over de nieuwe baan".
- The examples matter. With "om 5 uur Demi vragen …" in the rule, "morgen om 9 uur garage bellen" became 21:00 (2 of 2 eval runs): no bare clock hours in the examples. With the only full example's time at the start, a time in the middle stayed in the text (2 of 2), so the full example has its time in the middle.
- Code still guards the exact words (`worker/src/sort/timewords.ts`): the model's title is used only when the thought has a reminder or deadline, and the title is the text with some words taken out (compared without capitals and punctuation), every word taken out is a time word (a number, a day, a month, a part of the day, "uur", or a small word like "om", "the", "voor"), and at least one of them says when on its own. Otherwise the text stays as typed. The result is cut from Jesse's own text, so capitals, punctuation and line breaks stay his; a comma or dash left at either end goes too.
- Thoughts filed on the phone itself (`t …`, or "Demi: …" once Demi is a topic) never reach the sorter, so they keep their time words and get no reminder, as before.
- Items sorted before this keep their text.
- Eval: 4 cases (time at the start, in the middle, in English at the start, and a time that is part of the question and must stay). Sorting eval 71 of 71, title eval 18 of 18.

## After v1: Save at the top of the edit sheet (Jesse, 3 Dec)

- Jesse had to scroll to the bottom of the edit sheet to save, with the keyboard in the way. Save moved from the bottom to the sheet's header, next to ✕. Delete stays at the bottom: rarely needed, and away from the thumb.
- Every sheet's header now stays at the top while the sheet scrolls (sticky), so Close is always in reach too. `Sheet` takes an optional `submit` (a form id and a label) for a Save button in its header; only the edit sheet uses it. The settings screen still has "Save settings" at the bottom; it can use the same thing if wanted.
- With `interactive-widget=resizes-content` the sheet sits right above the keyboard, so its header is on screen while typing. The Save button cancels its pointerdown, like the send button and the tabs: the tap doesn't move focus, so the keyboard doesn't start closing and shift the button away before the tap is finished.
- The header button is the form's default button (`form="edit-form"`), so the keyboard's Done key in a one-line field still saves.
- Browser test (`app/test/e2e-keyboard.mjs`): with a simulated keyboard, Save is in view while editing the title and after scrolling to the bottom, a tap saves, and Enter still saves. It fails on the old layout.

## After v1: misheard words in spoken captures (Jesse, 4 Dec)

- (16 Dec: replaced by a call of its own, see "misheard words in short recordings" below. The `spoken` mark is still used.)
- Speech recognition sometimes writes a word that sounds like the right one but makes no sense ("de vaas ophangen"). Jesse suggested the cheapest model put it right. The sorter (Claude Haiku) already reads every capture, so it does this in the same call: no extra call, no extra cost to speak of.
- The app marks a capture made with its mic: `capture.spoken = true` (left out for typed and shared ones). Not a new `source` value: the server only accepts `typed` and `share`, and an older app or a reverted one would then get a value it doesn't know. An optional field is dropped by an older server and ignored by an older app, so the PR reverts cleanly. The server stores it in `captures.spoken` (migration 0011, default 0) and only sends it back when true. Words spoken with the keyboard's own mic look typed to the app, so they aren't marked.
- For a spoken capture only, the request differs in two ways (`worker/src/sort/misheard.ts`): a note in the message (with three examples, none from the eval), and the answer starts with an extra field `misheard`: each word that makes the sentence odd, with the word that sounds alike and fits. A typed capture gets exactly the request it got before (tested): same tool, same message. Tried first (eval, 4 Dec): an instruction alone left "a cable for four" and "the broken heather" alone in about half the runs, with two wordings; asking for the whole sentence again (`said`) mostly got a copy of it.
- Code applies the swaps to the capture text only when they pass: same words otherwise, at most one swap per five words and never more than three, each swap one word spelled alike (edit distance at most half the word, at least 2), and never a word with a capital, anywhere (it may be a name; missing a fix is better than changing a name). The capture is then filed from that text, so a thought keeps the words put right and its time words still come out. Otherwise the words as heard are used, as before.
- The words as heard stay in the capture (`captures.text`), so nothing is lost; the item can be edited as always. Not shown in the app.
- Eval: 9 spoken cases: 5 with a misheard word (Dutch and English, to-dos and a thought: zitten/zetten, mand/maand, bank/band, heather/heater, kink/ging) and 4 where unusual but right words and names must stay (kapel, Kafka, dakgoot, padellen). With the `misheard` list all 9 passed in 3 of 3 runs. Limit: "book a cable for four at the Italian place" was never flagged (3 of 3 runs), so the case was dropped; some misheard words will stay, and can be fixed by hand. "de hond uitladen" was dropped too: it is real Dutch (out of the car).

## After v1: no focus ring on a row after editing (Jesse, 5 Dec)

- Cause: a closed sheet (native `<dialog>`) puts focus back on the button that opened it, such as a row. After typing in the sheet, Chrome counts that as keyboard use and draws its focus ring there; the panel cuts off the top and bottom, so two purple lines stayed beside the row's text.
- Fix in `Sheet.svelte`: on close, a button that got focus back loses it again, unless it had a focus ring when the sheet opened (someone using Tab on a laptop keeps their place). The capture box is never touched, so the keyboard behaves as before. Tested in `e2e-keyboard.mjs` with real key presses (Playwright's `fill` does not count as typing and hid the bug).

## After v1: search (Jesse, 7 Dec)

- Jesse wanted somewhere to keep a parking code, and to find things again. Agreed plan: search first, then Home to the top left, then an Info tab (see PROGRESS.md). Search was on the v2 roadmap ("archive search").
- Search uses the capture box, not a field of its own: the magnifier at the top right (next to the sync dot) or "?" at the start of the box turns the box into the search field (a magnifier inside it, a ✕ instead of the mic or send arrow, placeholder "Search everything"). One box stays the one place to type, and the "?" route needs no reach to the top of the phone.
- The magnifier empties the box for the search; half-typed text in it comes back when search closes. With "?" the rest of the text is the query and the "?" itself disappears.
- Enter in search only closes the keyboard, so the results can be read; nothing is ever saved from search. A capture that starts with "?" can no longer be typed (a prefix set to "?" would also lose to search); rare enough.
- It runs on the device over what it holds: open and ticked-off items in memory, and every faded item read from the database when search opens. So it works offline and nothing is sent anywhere. No server change, no index: each item's text is folded (lower case, no accents) once and kept while the item is unchanged; a search through 10,000 items then takes about 2.5 ms on a laptop, and Jesse has far fewer.
- Matching: every word of the query must occur somewhere in the text, short titles, topic or grocery name; case and accents are ignored ("cafe" finds "Café"), and a word may be part of a longer word ("park" finds "Parkeercode"). No translation or synonyms: "parking" does not find "parkeercode".
- Results: open items as normal rows (tick, star, tap to open), starred first, then newest first; below them "Ticked off and archived" with the full text, the list, "done"/"faded" and when, and a Restore button. A grocery bought many times is listed once (the latest), and not at all while it is on the list. At most 50 per section.
- The back gesture closes search. Each open layer (now only search) gets one history entry (`app/src/lib/back.ts`): opening it adds one, closing it by tap steps back over it, and a back gesture lands on the entry below, which tells the app what to close. Entries are only added in a tap's handler: Chrome skips history entries a page adds without ever being tapped. Sheets (native dialogs) and the keyboard still close first, as before.
- A tab tap while searching closes search and opens that tab in one step (one history change, not a step back and a step forward). Swiping between tabs is off while searching. Escape closes it on the laptop.
- A tap on a row's text no longer opens the keyboard (the empty-space tap ignores list rows): needed for the ticked-off results, whose text is not a button.
- Frontend: 51.6 KB of the 80 KB budget (+1.4 KB).

## After v1: Home to the top left, back goes Home (Jesse, 7 Dec)

- Home left the tab bar for a house button at the top left, so the bar can take Info later without a sixth tab (Jesse's idea). The app opens on Home, so the house is rarely needed; the hard-to-reach corner is acceptable. The title stays next to it ("Home", "Work", …).
- The count of overdue and due-today items moved with it, as a round badge on the house. The house glows in the tab colour while Home is open. Its accessible name includes the count ("Home, 2 overdue or due today").
- Swiping keeps Home first (Home · Work · Personal · Groceries · Thoughts), so a swipe right from Work still reaches it.
- The back gesture (Jesse said yes): with a sheet or the keyboard open, those close first as before; then search closes; then a list tab goes to Home; on Home, back leaves the app as before. All list tabs share one history entry (moving between them replaces nothing and adds nothing), so back from any list tab is one step to Home, however many tabs were visited.
- Every tab change (tab, house, swipe, the back gesture, the digest tap) goes through one function (`app.showTab`), which also closes search and keeps the history entries in step. The slide direction moved from the screen into the app's state for that.
- The browser tests find Home by the house (`/^Home/`), not in the tab bar.
- Frontend: about 51.7 KB of the 80 KB budget.

## After v1: Info, server groundwork (Jesse, 7 Dec)

- Info is a fifth list (`info`), like Thoughts was: an item on a list, not a separate table or a flag. It syncs, shows up in search and can be moved like any other item. No migration: `items.list` is plain text without a check.
- The server and the shared code accept `info` (`ALL_LISTS`) one step before the app offers it (`LISTS`, `VisibleList` leave it out until the Info tab ships): if the tab is ever reverted, a phone holding Info items still syncs. An app version without Info shows such an item on Home only, named "Info"; its edit sheet keeps the list unless another one is picked.
- Info items use the existing `topic` column for their group ("Office"). The topics the sorter is told about stay those of thoughts only.
- Info never fades: not after a period, not after a time it may have, and never "fading soon" in the digest. A code is kept to be looked up, maybe a year later. Moving an item off Info gives it its new list's rule.
- Info items get no short title from the model (not in `TITLED_LISTS`): what is filed under Info with its prefix must never reach the Anthropic API, and codes are short anyway.

## After v1: the Info tab (Jesse, 7 Dec)

- Info is the fifth tab (Work · Personal · Groceries · Thoughts · Info), in rose (the one colour family not used yet), with a rose dot on Home. Its prefix joins the others in Settings.
- The Info prefix is `c` ("code"), not the `i` that was proposed: prefixes match regardless of case and the keyboard capitalises the first letter, so every English capture starting with "I " ("I need to call …") would have been filed under Info. `c` is no word in Dutch or English. Settings saved before Info get `c` added; it can be changed in Settings.
- `c …` is filed on the phone as a final item, like `t …` for thoughts, so it never reaches the sorter or the Anthropic API, and no time is read from it. `c Office: …` names a group (a new one, or a known one in its spelling). Unlike thoughts there is no shortcut without the prefix: "Office: …" alone is still left to the thoughts rule and the sorter. Info topics and thought topics are kept apart (`knownTopics(items, list)`).
- The Info tab groups by topic in alphabetical order (no topic last), and within a topic starred first, then alphabetical with numbers in natural order: it is for looking things up, not a feed.
- Info is never ticked off: rows show a small bookmark mark where other rows have the circle (same width, so rows on Home stay aligned). The row always shows the whole text, never a short title or "…".
- Tapping an Info row opens the popup: the text large, a Copy button and "Not needed anymore". Copy copies the value of "label: value" (at most 4 words before the first colon): "Wifi kantoor: Gast-2026" copies "Gast-2026"; any other text is copied whole. The button says what it copies ("Copy “Gast-2026”") so nothing is a surprise. "Not needed anymore" ticks the item off (it goes to the archive, restorable; the toast has Undo); deleting stays in the edit sheet.
- The edit sheet gives Info the Topic field, with Info's own topics as suggestions.
- Search lists open Info matches first (then starred, then newest), since a search is often a lookup.
- The browser test against a local server checks that an Info capture reaches the server with its list and topic, the laptop sees it, Copy puts the value on the clipboard, and the stand-in model never receives it.
- Frontend: 52.6 KB of the 80 KB budget (+0.9 KB).

## After v1: swiping follows the finger (Jesse, 7 Dec)

- Jesse wanted to see the next tab coming in while swiping. The page now moves with the finger, with the neighbouring tab beside it, like Android's own tabs. This replaces the M5 rule (a quick flick of at least 56 px within 0.7 s, decided only when the finger lifts).
- Built with pointer events and `touch-action: pan-y`, not native horizontal scroll-snap: with scroll-snap every tab would have to be drawn all the time (more work at start-up and on every change, and every list twice in the page, which the browser tests can't tell apart). Now only the open tab is drawn; its neighbours are added when a swipe starts and removed when it ends.
- Who owns a gesture is decided once, when the finger has moved 10 px: mostly sideways is a swipe, otherwise a scroll. That is Chrome's own rule for `pan-y`, so the two agree; when Chrome does take a gesture for scrolling it sends pointercancel, and the page glides back. The 10 px are not added to the page's movement, so it doesn't jump when the swipe is picked up.
- On release it goes over to the next tab when that fills at least 40% of the screen, or after a flick (at least 0.3 px/ms over the last 100 ms, and at least 24 px). A flick back undoes a long drag. Past the first and last tab the page gives a little (a fifth of the finger's distance) and springs back.
- The tab switches the moment the finger lifts (title, glow, tab highlight), and the page glides the rest of the way in 140–300 ms, ease-out. A second swipe during the glide finishes the first at once. With "reduce motion" the page jumps instead of gliding (the drag itself still follows the finger).
- Each tab is its own scrolling page now (`.view`), instead of `main` scrolling. So a swipe shows the neighbour from its top, and a tab opens at its top. The banners (notifications off, storage refused) stay above the tabs and no longer scroll away.
- A swipe opens the tab through `app.showTab` like every other way of changing tab, inside the finger's own event, so the back gesture still goes Home. A tab opened another way during a swipe (the house, a tap, back) ends the swipe at once.
- Tab taps keep their short slide-in; a swipe has none (it would play after the glide). The mouse never swipes, as before.
- The browser test drives real touches through Chrome (CDP `Input.dispatchTouchEvent`), with timestamps set by the test so flick speeds are exact on any machine. It checks the next tab is in view mid-swipe, a third of the way glides back, a slow drag past 40% goes over, a flick, scrolling, the back gesture after swiping, both ends, a tab tap and the house.
- Found while testing: in Chrome's touch input (seen with emulated touches, also on a bare page without any of our code), a tap within about a second after a sideways flick gives no click. The old swipe had the same. Not seen on the phone so far; if Jesse ever notices a missed tap right after swiping, start here.
- Frontend: 53.5 KB of the 80 KB budget (+0.9 KB).

## After v1: the sorter learns Info (Jesse, 7 Dec)

- The model may answer `info` with a group in `topic`. Its rule: a fact to look up later (a code, a Wi-Fi name or password, a number plate, a size, a customer or account number, a phone number or address to keep) is info; something to do with it is a to-do ("garage bellen 020 …", "parkeervergunning verlengen"); asking someone for a code is a thought or a to-do. "Name: …" stays a thought unless the rest is a task, a purchase or a fact to keep.
- The known Info groups (most recently used first, at most 30) go with every capture as a separate line, "Known info groups: …", left out while there are none, so until then the message is exactly as before. Thought topics and Info groups are never mixed.
- Info is kept character for character, enforced by code, because a code with one digit changed is worse than none: a capture that becomes one Info item is the capture as typed (a leading "Group:" moves into the topic, only when it is the topic the model chose); among several items, an Info title that is not literally in the capture (spacing and the first letter aside) is replaced by the whole capture text. Nothing can be "corrected"; at worst an item holds more than it should.
- Info never gets a reminder or a deadline, enforced by code only, and the phone's own reminder ("over 10 min") is not forced onto it: a day in a code ("vanaf maandag") is part of the fact.
- The prompt's two Info examples ("wifi wachtwoord bij oma: Lente#2024" with a new group, "Kantoor: pincode printer 0420" with a known one) are not in the eval set, so the eval checks that the rule generalises.
- Eval: 13 cases (9 Info, in Dutch and English, with symbols, capitals, a number plate, a day inside the code, a mixed grocery-and-Info capture; 4 that must not be Info). Every case is sorted with the known Info group Kantoor. A new check, `titleExact`, compares with capitals and symbols.
- The prompt's Info rules are kept light, because strong wording leaked into thoughts: with "exactly what Jesse wrote, character for character, never corrected, shortened …" for Info, and a line "a day in Info is part of the fact", the thought "Anouk vanavond vertellen over het nieuwe project" kept "vanavond" in its text (3 of 3 runs; on `main` it passed). Moving the rule after the thought rule did not help. The Info title rule now reads "the fact as he wrote it, digits and symbols unchanged", and times on Info are left to code. Then 93 of 93 in 2 of 2 runs (titles 17 and 18 of 18). On `main` the same day: 79 of 80 (the known flaky "morgen om 9 uur garage bellen").

## After v1: split only when it is really obvious (Jesse, 7 Dec)

- (17 Dec: replaced, only groceries are split now; see "only groceries are split" below.)
- "W koppelmaatjes uitzoeken (Mevrouw Jansen bellen)" became two Work items. Jesse wants a capture split only when it is really obvious that it holds more than one task. The split rule now says "only when the capture obviously holds several things" (a grocery list, or tasks that have nothing to do with each other), and that a task with its details or steps in brackets or after a colon or dash is one item, like a task with "en" or "and" already was.
- Kept short on purpose. A longer version (three named cases for splitting, "almost every capture is one item", a line about keeping bracket text in the title, and a line that a number counting things is not a time) passed every new case but made unrelated ones worse: "look at 3 options for a new laptop" got a 15:00 reminder in 4 of 5 runs, "Anouk vanavond vertellen …" kept "vanavond" in 3 of 5, and one colon case still split. Unchanged `main` scored 93 of 93 in 2 of 2 runs the same afternoon. A third wording, with brackets and colons only as examples in the "en"/"and" sentence, split the colon case and gave "look at 3 options" a reminder in 2 of 2 runs.
- Whether to split is left to the prompt, no code guard: whether two parts belong together can't be told from the text by rules, and a wrong merge in code would be worse than a rare extra item.
- The bracket text reaching the title is checked by code, like quoted messages: in one eval run the model made one item but tidied "(Mevrouw Jansen bellen)" away, which loses more than a split did. When a capture becomes one Personal or Work item, every bracket passage whose words are not all in the title is added back as typed, in brackets. Small words ("de", "om", "the") may be missing, and so may time words, only when the item got a reminder or deadline (a phone number never counts as a time). At worst the title says something twice. Thoughts and Info already keep the capture as typed; groceries and split captures are left alone.
- The prompt's examples ("offerte schilder aanvragen (eerst kozijnen opmeten)", "verhuizing regelen: busje huren, dozen halen") are not in the eval set; Jesse's real capture is, so the eval checks that the rule generalises.
- Eval: 8 new cases. 6 must stay one item (brackets in Dutch and English, brackets plus a time, a colon, a dash, "en daarna"); 2 must still split (three unrelated chores in one comma list; two Work tasks with their own days). The existing split cases (slides and standup, milk and a thought, milk and a door code, grocery lists) are unchanged. Result with the short rule: 100, 101 and 100 of 101. Both misses were "Anouk vanavond vertellen over het nieuwe project", a thought that kept "vanavond" in its text next to its 20:00 reminder (nothing lost, just one word too many); it never failed on `main`. Accepted, because every wording tried so far that fixes the split nudges some unrelated case.

## After v1: grocery sections by store (Jesse, 9 Dec)

- The 12 supermarket aisles became 4 sections by where Jesse buys things: Food (everything to eat or drink), Household, Drugstore, Other. Jesse chose this split; he buys all food at the supermarket and wanted it together.
- No data is rewritten. A stored settings list exactly equal to the old default (never edited) is read as the new default (`withDefaults`); a list Jesse edited himself is kept. An item sorted before this keeps its old section in the database and is shown under the new one (`sectionFor`: Dairy, Snacks, Drinks and the other food aisles → Food, Personal care → Drugstore). The sorter's answer goes through the same mapping, so an old name from the model is never lost to Other.
- The prompt explains what each section holds, because the names alone ("Food", "Other") leave room for doubt: batteries and light bulbs are Household, plasters and medicine Drugstore. Eval cases updated to the new names, plus two new ones (frozen pizza, cola and chips all Food; bin bags Household and sunscreen Drugstore).
- Revert: the old code shows items sorted under the new names in "Other" until they are re-sorted, because its default list doesn't have them; settings saved with the new list keep it.

## After v1: private items, server groundwork (Jesse, 9 Dec)

Jesse wants some items kept off the screen for people who glance at his phone: a cover title until he taps it, and a hidden "show all" (long-press the house) that is always off when the app starts or goes to the background. Three PRs: this server step, the app, then show-all. Jesse's choices: the private prefix alone and joined to a list prefix ("xw"), a lock next to Undo, a switch in the edit sheet, cover titles from Claude, no fingerprint; the text going to Anthropic and being stored readable is fine ("it is about people reading along").
- New columns (migration 0012, all nullable or with a default): `private`, `cover` (the model's, server-owned), `own_cover` (typed by Jesse, wins and stops the model), `cover_tries`, `cover_next_at`. They sync like the star and the short title: an app version that leaves `private` or `ownCover` out keeps what the server has; an item that is not private keeps the shape older apps know. A new text clears the cover so a new one is made; ticking off or other edits keep it.
- The private prefix is its own setting, `privatePrefix`, default `x` (no Dutch or English word, and neither are xw, xp, xg, xt, xc). Alone it leaves the list to the sorter; joined to a list prefix, either order, it forces that list. `splitPrivate` takes it off and puts the list prefix back, so the existing prefix code works unchanged. It is checked server-side before the sorter (the model never sees it) and before reading fixes. "x" as the first word of a capture always means private; rare enough.
- Every item of a private capture is private, and a lock set on the phone while the sorter works carries over (`max(private)`), like the star.
- A private grocery is never merged with a line already on the list, and a normal one is never merged into a private line: a merge would show the private one under the other's name, or hide the other under a cover.
- Cover titles work like short titles (same claim, backoff, daily cap, inline in the sync request next to short titles, then the cron), for every private item of Work, Personal, Groceries and Thoughts, short ones included. An item the sorter has not finished waits up to 10 minutes, so no call is spent on text the sorter will rewrite.
- Info never reaches the model, private or not (it holds passwords and codes). A private Info item shows its label and dots ("Wi-Fi: ••••"), or only dots without a label (step 2: "c Group: value" files just the value under its group, which is shown already). A thought's topic stays visible; only the thought is covered.
- The cover prompt asks for 2 to 5 words that jog Jesse's memory and leave out health, relationships, money, job changes, legal matters, gifts and surprises; names become an initial ("A."). Code rejects a cover that repeats every meaningful word of the note (it would hide nothing) and one over 6 words; then it is retried, and until there is one the item shows "Private".
- Reminders and the digest show only the cover: notifications are read on the lock screen. No short title and no full text in the body.
- Eval: 18 cover cases (health, money, work, relationships, gifts, shopping, Dutch and English), each with words that must not appear; the report lists every cover so Jesse's recognisability can be judged too. First run 17 of 18: "Ring ophalen bij de juwelier voor het aanzoek" became "Ophalen bij de juwelier", and the dermatologist case got an invented "voor woensdag". The prompt now also leaves out a shop or place that gives it away, and forbids adding a day, time, person or place that is not in the note; the dermatologist case checks for an invented day.
- Second run 18 of 18, but three covers had a made-up time ("Iets ophalen vandaag", "Afspraak maken volgende week", "Iets ophalen voor vrijdag"), which looks like a real deadline. Code now rejects a cover with a time word (a day, part of the day, month, week, year, number) that is not in the note, and the attempt is retried; the eval reports it as a miss. The prompt says a day only when the note has one, with two examples without one.
- A cover ending in a name's initial keeps its full stop ("Iets bestellen voor A."); the short-title tidying would drop it.

## After v1: private items in the app (Jesse, 9 Dec)

- The phone takes the private prefix off first (`splitPrivate` in `createCapture`), so "xt Anouk: …" and "xc Bank: …" are filed on the phone as before, private. The capture keeps the text as typed. Whether a capture waits for the sorter is decided on the text without the private prefix.
- Every place that names an item shows the cover: rows (with a small lock), Home, search results (open and closed), the archive, toasts (saved, done, snoozed, restored) and the snooze sheet (which gets a "Show text" button). The popup after a tap shows the real text, with "· Private" next to the list; the edit sheet shows it too. A tap on a private row always opens the popup first, also for a short to-do.
- `itemLabel(item, revealed)` and `shownText(item, revealed)` take a `revealed` flag already, for "show all" in step 3.
- A private row's lock stays even when its text is shown (step 3), so you can see what is private.
- Search finds a private item by its real text and by its cover; the result shows the cover.
- The lock in the toast sits left of Undo, only on the toast of a new capture. It locks (or unlocks) everything the capture became. A tap during sorting could get lost (the phone's write can arrive after the sorter's and be older), so the wish is kept in memory and applied again after each sync until every item of the capture is sorted and has it. A hand edit of one of its items ends the wish: the edit is the latest word.
- Server fix bundled here: a device's copy from before sorting (still provisional, while the server already sorted it) no longer undoes the sorting. Its lock, star, tick, delete and timestamps are taken; title, list, times, grocery and topic stay the sorter's. This also fixes a star tapped in the first second.
- Edit sheet: a "Private" switch, and when on, a "Cover title" field (like the short title: typed here it is yours and never replaced; left as Unforget's it stays Unforget's; emptied, Unforget makes one). Turning private off keeps a typed cover for next time.
- Settings: the private prefix sits with the list prefixes, with a line that explains alone and joined use.
- The device now fills in missing settings fields itself (`withDefaults` on load and after sync): a settings document stored before the private prefix existed would otherwise lack it until the settings changed on the server.
- The phone keeps the server's cover when its own newer edit wins and the text is unchanged (`mergeItem`), like the short title.

## After v1: private items, show all (Jesse, 9 Dec)

- A long-press (500 ms) on the house switches "show all" on or off: private rows, toasts, search results, the archive and the snooze sheet show the text instead of the cover. The lock on a private row stays, so you see what is private. A short tap still goes Home; the long-press does not. Android fires `contextmenu` on a long-press, which counts as the long-press too and never opens a menu; with a mouse, a right-click does the same.
- No visible button, as Jesse asked. While it is on, the house takes Info's rose with a glow, so it is easy to notice and switch off; a short toast says "Showing private items" or "Private items hidden", and the house's label for screen readers says so too.
- Never stored: off at every start. Switched off whenever the page is hidden (`visibilitychange` to hidden: minimised, screen locked, another app on top) or left (`pagehide`). A private item open in the popup is closed at that moment too, since the popup shows its text. The edit sheet stays open (closing it would lose what you typed).

## After v1: practical messages are to-dos (Jesse, 10 Dec)

- Letting someone know something practical to arrange is a Personal (or Work) to-do, also when the capture says "zeggen", "vertellen", "laten weten" or "tell": that they should bring, fetch, pick up, buy or do something, a cancellation, being late, a time or place to meet. Jesse's report: "Anouk zeggen dat ze een stekkerdoos meeneemt" kept landing in Thoughts.
- News, stories, feelings, compliments and questions about how someone is stay thoughts ("Anouk vertellen dat ik de baan heb gekregen").
- Cancelling ("tegen Anouk zeggen dat ik volgend weekend niet kan") counts as arranging, so it is now Personal; the eval case that expected Thoughts was changed. Jesse left this open; decided here.
- Questions about plans ("vragen aan Anouk of ze vrijdag kan", "Anouk: vrijdag samen naar de film?") are unchanged and stay thoughts.

## After v1: asking or telling someone is a to-do (Jesse, 11 Dec)

- "Anouk vragen of haar plantenproject goed gaat morgen 12 uur" went to Thoughts, with "morgen 12 uur" still in its text. Jesse: something that is clearly a task is not a thought, and asking someone something is a clear task, with or without a time. A thought would be written as one: "ik vraag me af hoe het met Anouk gaat".
- The sorter's line moved: whatever is written as something to do is a to-do, also asking, telling or saying something to someone, whatever the question or the news (Personal; Work when it is about his job). Thoughts are what he wonders, feels, noticed or would like, ideas, hobby tips, and "Name: …" captures. This replaces the 30 Nov rule (a question to ask a person was a thought) and the 10 Dec rule (news, feelings and questions stayed thoughts).
- Telling someone news or a compliment ("Anouk vertellen dat ik de baan heb gekregen") is now Personal too. Jesse named asking; telling follows from his rule and was decided here. Told Jesse.
- A time before or after the question or news says when to ask: it becomes the reminder and leaves the title ("… goed gaat morgen 12 uur" → reminder tomorrow 12:00). A time inside the question stays in it and is no reminder ("Anouk vragen of ze vrijdag kan"). A to-do's title is written by the model, as before, so no new code; thoughts keep the time-word guard of 2 Dec.
- Unchanged: `t …`, and `Anouk: …` once Anouk is a topic, are filed as thoughts on the phone without the sorter (Jesse's own choice). Thoughts filed before this stay where they are.
- Eval: Jesse's capture, two more with the time at the end, four thoughts written as thoughts (Dutch and English; "Bram leek vandaag echt gestrest" must get no reminder). The existing question and news cases now expect Personal. New check `titleLacks`: words the title must have lost. Jesse's own wordings are only in the eval, not in the prompt. Result: 115 and 114 of 117 in 2 runs; every new and changed case passed both times. The misses are unrelated: "een zak chips" got quantity 1 (both runs), the known "look at 3 options for a new laptop" got a 15:00 reminder (both runs), and "voor vrijdag declaraties indienen" went to Personal instead of Work (once). Cover eval 18 of 18, title eval 18 of 18.

## After v1: Personal first (Jesse, 12 Dec)

- Personal is the first tab and Work the second (Jesse's request): Personal · Work · Groceries · Thoughts · Info. The order lives in one place (`LISTS`), so swiping (Home · Personal · Work · …), the list choice in the edit sheet and the prefix fields in Settings follow it too. Earlier entries that name the old order describe how it was then.
- The server's list order (`ALL_LISTS`, the sorter's lists) is unchanged: order means nothing there. Nothing is stored by position, so a revert is clean.

## After v1: ideas picked (Jesse, 14 Dec)

- The nine picked ideas live in PROGRESS.md ("Ideas Jesse picked"), not here: they are plans, and decisions get logged when each one is built.
- Picked is not "go": the brainstorm chat was ideas only. Small ones wait for Jesse to say which first; the M-sized ones get a short plan first, as usual.
- Type into the notification starts with a test notification on the phone: the text field in a web notification could not be confirmed for Chrome on Android from the docs alone.
- Ask Unforget leaves out Info filed with the `c` prefix by default: that text has never been sent to Anthropic, and a question must not change that silently.
- Photo to items needs an ask before its PR: accepting shared images changes the manifest, which a revert does not undo on the phone straight away.

## After v1: ink that fades (Jesse, 14 Dec)

- Only undated Personal, Work and Thoughts rows pale. A dated item is waiting for its moment and an overdue one already shows red, so paling them would say two things at once; groceries, starred items and Info never fade.
- The palest is 55%, not lower: at half strength the text in the light look gets hard to read. Only the title pales; the circle, the star and the pills keep their strength so the row stays easy to hit.
- Even paling over the whole period (no "last two days" jump): the age of a row is readable at a glance from day one.
- Opening a row that has visibly paled (below 90%) restarts its fading clock. New behaviour: before, only snoozing, editing, starring or re-adding did. Without it the only way to keep an item was a pretend edit. Rows that are still close to full ink are not touched by a tap, so reading a fresh item does not write to the server.
- The rule lives in `shared/src/fading.ts` (`ink`) next to `fadesAt`, so the paleness can never disagree with the night the item really fades. Nothing is stored; a revert is clean.

## After v1: feel pack (Jesse, 14 Dec)

- Vibrations are short (10 to 12 ms) and only on things Jesse does himself (Enter, a tick), never on sync or on arrival of data, with one exception: the second tick when the sorter finds a time in a capture he just made. That one is the point: on the bike it says "the reminder is set" without a look at the screen.
- Two ticks at once when the phone itself already understood the time ("over 10 min"); otherwise one tick now and one when the sorter answers with a reminder. No second tick when the sorter takes too long or finds no time.
- Ticking off now takes 0.3 s before the row leaves (the stroke needs to be seen). With Android's "remove animations" on, the row leaves at once as before and the glow is skipped; the vibration stays.
- (16 Dec, Jesse: the wait may be a bit shorter.) The row now leaves after 0.2 s. The stroke and the paling were sped up with it, to 0.18 s: otherwise the row would go with its words half struck through. Not much shorter still: then the stroke can hardly be seen.
- The glow for an empty list is for the item's own list, also when it is ticked off on Home. Info has no circle, so it never glows.
- No sound: the phone is often on silent and a sound in a meeting is worse than none.

## After v1: next up, big (Jesse, 14 Dec)

- The card is the first reminder still to come today. Deadlines without a time are not "next" (there is no moment to count down to); tomorrow's reminders are not shown, so on a day with nothing timed left there is no card and Home starts as before.
- The item also stays in its row under "Due today": the card has no circle, so ticking off keeps one place. A tap on the card opens the item like a tap on its row.
- The day line counts what is overdue or due today, the same number as the badge on the house. The words follow the count: up to 2 "Quiet day", up to 5 "Steady day", more "Full day". The line is always there (with "Nothing due today"), so Home's first line never jumps.
- "next at", not "first at": later in the day the first thing is already behind you.
- A private item shows its cover on the card, like its row.

## After v1: typed twice means it matters (Jesse, 14 Dec)

- "The same" means the same words after dropping capitals, accents, punctuation and extra spaces. No AI and no "almost the same": a wrong merge hides a capture, which is worse than a double row.
- A capture with a time ("tandarts bellen morgen 9 uur") is never matched: the time is new information and must become a reminder.
- Only open Personal and Work to-dos match, across both lists. Groceries already merge by themselves, thoughts may be repeated on purpose, Info is kept as typed, and private items stay out so a cover never gives away that the same thing was typed again.
- The existing item gets a star and a fresh fading clock, and stays in its list. The second capture is not stored (its text is the same as the first, which is kept forever).
- Undo means "these are two things": the old item goes back to how it was (star and clock) and the capture is saved as its own item. So a wrong match costs one tap and nothing is lost.

## After v1: a Later button that picks the moment (Jesse, 14 Dec)

- "Later" is a choice for the two notification buttons in Settings, not a new default: Jesse's stored buttons are data, and changing them for him would be a rewrite a revert cannot undo. He switches it on once.
- The moments come only from his own settings (morning, afternoon, evening) and the weekday, never from invented times. Personal on a workday goes to the evening (after work); Work never comes back in the evening or at the weekend.
- A moment less than 30 minutes away is skipped: that is no snooze.
- The button carries its moment (`snooze:later@<time>`), so what it says is what it does, also when it is pressed an hour later. Pressed after that moment has passed, the server picks again, by the item's list.
- Compatible both ways: an older service worker passes the action through untouched; an older server or app that does not know `snooze:later` falls back to the default buttons (settings validation), so a revert leaves working buttons.
- The snooze sheet is unchanged: it already offers every choice.

## After v1: buttons that match the verb (Jesse, 14 Dec)

- The buttons sit in the popup and in the sheet a reminder opens, not on the notification: Android allows two notification buttons and those are Done and the snooze.
- Call needs both a calling verb (bel, bellen, call, ...) as a whole word and a phone number. A number is 9 to 13 digits starting with 0 or +, so codes, amounts, years and order numbers never become a Call button.
- No number in the item: the number comes from an open Info item that shares a name word with the to-do ("Tandarts bellen" finds "Tandarts: 020 ..."). The button shows the number it will dial, so a wrong match is visible before the tap. Private Info is never used.
- WhatsApp needs "appen" (or app, appje, whatsapp) and a message in quotation marks; the link is `whatsapp://send?text=...`, which opens WhatsApp with the text ready and lets Jesse pick the chat. No contact matching: the app does not know phone numbers of people. If the phone test shows the link does not open from the installed app, switch to `https://wa.me/?text=`.
- A short to-do with such a button now opens in the popup first (tap again to edit), like long items do: otherwise the button would only be reachable from a notification.
- Private items get no buttons: their text stays covered, and a number on a button would give it away.

## After v1: no real names in the app (Jesse, 14 Dec)

- The app's own texts (the empty Thoughts tab, the topic field's hint) use the made-up name "Sam" instead of a real person's name. Jesse's items are untouched: only texts that ship with the app changed.
- New texts in the app never use a real name from Jesse's life. The docs, tests, eval cases and the prompts' examples were changed in a separate step (next entry).

## After v1: no real name in the repo (Jesse, 14 Dec)

- Jesse: remove the name completely (the repo is public). Every file now uses the made-up name "Anouk" where the real one stood: docs, tests, eval cases and the examples in the sorting, title and cover prompts. Earlier entries in this file that quote Jesse's reports now show the made-up name too.
- "Anouk" starts with the same letter and sorts in the same place, so the cover initial ("A.") and every alphabetical test stay as they were. One plain replacement, no other edits to the prompts; the Eval workflow was run on the pull request to check the sorter does the same.
- Nothing on the phone changes: Jesse's own items and topics are his data and are untouched. The sorter is told his real topics with each capture, as before.
- Not done: the name is still in the git history and in old pull request texts. Removing it there means rewriting history and force-pushing, which a revert cannot undo; only on Jesse's explicit yes.
- Other example names in the repo (Bram, Demi, Sanne, Jeroen, Sam) were left: Jesse named one name. Ask if any of those are real people too.

## After v1: stars by double tap (Jesse, 14 Dec)

- The star button at the end of every row is gone (Jesse: remove them, double tap to favourite). Two quick taps on a row star it or take the star off, with a short vibration. A starred row is recognised by its gold background and its place at the top.
- The price: one tap now opens a row 250 ms later, because the app has to wait to see whether a second tap follows. Capturing is not affected. 250 ms is the shortest wait that still catches a normal double tap.
- The row's text now runs to the edge where the star was. Double-tap zoom is switched off on rows.
- Typed twice still stars by itself. There is no other way to star in the app (no star in the edit sheet); on the laptop a double click does the same.

## After v1: a WhatsApp message written from the to-do (Jesse, 14 Dec)

- The message is written ahead of time on the server and stored with the item (`items.message`), like short titles and cover titles, not at the moment of the tap: the button then works at once and offline, and opening WhatsApp stays a plain link (a link opened after waiting for the network can be blocked by Chrome).
- Only for open, non-private Personal and Work to-dos that say "appen" (app, appje, whatsapp) as a whole word and have no words in quotation marks. Jesse's own quoted words always win. Private items are left out: the message would show their content on a button.
- The model speaks to the person ("je"), adds nothing the to-do does not say, and answers with an empty message when there is nothing to write ("Sanne appen", "nieuwe app installeren"). Code rejects a message that adds a day or time that is not in the to-do: Jesse might send it without reading.
- The message is shown above the button, so he reads what will be sent before WhatsApp opens. It cannot be edited in Unforget; WhatsApp's own text field is the place for that.
- One extra small model call per such to-do, inside the daily cap. The database finds candidates by the letters "app"; code decides, and an item that gets no message is not looked at again until its text changes.
- Revert: the three columns stay (nullable or with a default), the previous Worker ignores them, and an older app ignores the field.

## After v1: the keyboard closes after a capture (Jesse, 14 Dec)

- After Enter or the send arrow the box lets go, so the keyboard closes and the toast and the list are in view (Jesse's request). This replaces "the keyboard stays up between captures" from M1. The next capture costs one tap on the box, or on any empty space.
- Only on a touch screen (`navigator.maxTouchPoints > 0`): with a real keyboard there is nothing to close, and the cursor staying in the box lets the laptop take one capture after another.
- While typing, tabs and the send arrow still keep the box (unchanged), so switching tabs mid-sentence does not close the keyboard. A spoken capture never opened it.

## After v1: type into the notification, step 1: the test (Jesse, 14 Dec)

- Jesse said "go" for the plan on 14 Dec: (1) a test notification, (2) "Later…" on reminders, as a choice for the second button, (3) "Add" on the digest. Steps 2 and 3 only if the test shows a text field on his phone without a Chrome flag.
- The test is a button in the More sheet ("Test typing into a notification"). The page shows the notification itself, no push and no server: the question is what Chrome draws, not delivery. Its one action has `type: 'text'`.
- The answer comes back as a second notification from the service worker: the typed words, or "no text arrived" with whether this Chrome knows about typed replies at all (`'reply' in NotificationEvent.prototype`). Nothing is saved or sent anywhere.
- The answer has its own tag: with the test's tag, closing the tapped notification could take the answer with it.
- Chrome 158 on Linux (the workspace) does have `reply` on the event and passes typed words on when the event carries them; whether Android draws the field is what the phone test shows.
- The service worker stays one file without imports: its half (`texttest-result.ts`) is imported by nothing else, so it is built into `sw.js`. With one shared file the build made a chunk that the service worker had to import. The three shared names are written out twice and a test checks they agree.
- The wording lives in `app/src/lib/texttest.ts` and `texttest-result.ts` with unit tests; the browser test makes up a tap in the service worker (tried up to three times: Chrome sometimes drops the first made-up one).
- Remove the button and this code once steps 2 and 3 are live, or when the idea is dropped.

## After v1: four small sorter fixes (14 Dec)

Found by the eval, not caused by one change; Jesse agreed to fix them. Three of the four are code, because prompt wording has nudged unrelated cases before.
- "look at 3 options for a new laptop" got a 15:00 reminder: the code's own clock hint read "at 3" as a possible time. No hint after "look at" (looks, looked, looking). Any other "at N" keeps its hint.
- "een zak chips" got quantity 1. A quantity of 1 is kept only when the capture says the number ("1", "1x", "één", "eentje", "one"); "een" and "a" are articles. Checked for the capture as a whole, in `settle`. Nothing is lost: a missing quantity already counts as 1 when grocery lines are merged.
- "… morgen 12 uur" got the afternoon time (13:00) once the example name in the prompt changed. "12 uur" without "om" now gets a clock hint ("12:00 (noon)"); with "om" the bare-hour hint already covered it.
- "voor vrijdag declaraties indienen" went to Personal about half the time. The Work definition now names expense claims (declaraties): the one prompt change, three words.
- Eval: 4 new cases (a counting number after "look at", noon without "om", "declareren", two groceries with "een"). Result on the pull request: see PROGRESS.md.

## After v1: a long message stays whole (Jesse, 15 Dec)

Jesse wants to speak very long messages (the recording itself is the next PR). A spoken story of 96 words was tried against the code first: "over een half uur" halfway the story became a reminder and was cut out of the text; the sorter refused a thought copied word for word (a title could hold 300 characters), or a to-do's title of 23 characters replaced the whole message; a reminder on a text over about 3,700 bytes was never delivered; and one text over 10,000 characters stopped all syncing.
- A text of more than 50 words is a long message (`shared/src/long.ts`), however it came in: spoken, typed or shared. Decided by length, not by a flag, so there is no new field or column, and the phone and the server always agree. The longest capture in the eval set was 47 words, so everything up to there is handled exactly as before.
- One long message is one item and keeps every word, on every list. Before, only thoughts and Info did. Its row shows a short title, as for any text over 10 words.
- Only a long message gets an extra note in the sorter's request: write a label instead of copying the text, one item for the whole, and no times from halfway the story. The label is not stored; the short title comes from its own call, as before.
- A long message that is nothing but a list (groceries, separate tasks) is still split. (17 Dec: only a shopping list; a list of tasks is one item now.) Code checks the split: when the titles together hold less than 60% of the words (30% for groceries; small words and times not counted), the message itself is kept as well, whole, as a thought. So neither a word nor a reminder gets lost; at worst there is one item too many.
- On the phone a relative time ("over een uur") in a long message counts only when the message opens with it, or when its first or last 10 words ask to be reminded ("herinner me hier over een uur aan"). It stays in the text. First any time in those words counted; the eval showed a story ending in "over een uur of wat merk ik dat dan pas" getting a reminder.
- Longest text: 50,000 characters (was 10,000), about an hour of talking without a break. The app refuses a longer one with a toast and puts it back in the box, because the server refuses the whole sync that holds it.
- Notifications: the text is cut at 1,000 characters, more than a notification has room for on the screen; the title at 200, a line of the digest at 120. A test checks the size in bytes against the push library's limit (3,993).
- At most 60 items per capture (was 25), with room in the answer to match: a shopping list of 25 products was cut off halfway the model's answer. Cloudflare counts a D1 batch as one query, so the number of rows is no problem on the free plan.
- A misheard word that stands in the text twice is left alone: which of the two was misheard would be a guess.
- Toasts and closed search results name a long message by its short title (or first words), and in the reminder sheet its text scrolls in its own box, so the buttons stay in reach.
- No WhatsApp message and no Call button from an Info number for a long message: it only mentions "app" or a name somewhere.
- Eval: 8 new cases (a project idea, a musing in Dutch and in English, points for a talk with a manager, a phone call with its background and "herinner me hier morgen om 9 uur aan", a long message to send, 28 groceries and 8 chores in one breath). All 121 existing cases stayed right in every run. The first note to the sorter made one item of the chores; naming the two kinds (a list, or anything else) fixed it. Then 129 and 128 of 129; the miss was the English musing filed under Personal once, with every word in it.
- Revert: clean, except for a text over 10,000 characters saved in the meantime: the previous Worker refuses a change to it.

## After v1: speaking a long message (Jesse, 15 Dec)

Jesse wanted to speak a very long message: the 4-second rule leaves no time to think, and after a while the recording just stopped. His idea, agreed and built: an extra button that says beforehand that it will be a long one, with other rules.
- **Long** sits next to the stop square while listening. So the box at rest stays as it was, the language choice (tap or hold) still works, and it can be tapped at the start or halfway. The 4-second rule stays for a normal recording: there it saves a tap.
- Only the stop button ends a long message. Four exceptions: leaving the app, 5 minutes without a word (a forgotten recording), about half a minute of sessions that keep failing, and 48,000 characters. It is always saved, never put back in the box. When it was not your tap or your leaving, the toast says why and the phone gives three long buzzes: you may still be talking.
- Why it stopped "after a while": Chrome on Android ends speech recognition as soon as the page is hidden (seen in Chromium's source), and the screen going off counts. Talking is not touching, so the screen went off. Now the screen stays on while listening (`navigator.wakeLock`), also for a normal recording. Leaving the app still ends it: a web app cannot listen in the background on Android.
- When that happened the words went back into the box instead of being saved, because the app took Chrome's "aborted" for an error. They are now saved, as was meant on 1 Dec.
- Chrome 157 changed speech recognition on Android: it sends finished sentences and marks the words that may still change. Before, every result was called final and repeated the whole utterance. The rule for those (a result with half of the previous one's words replaces it) would drop a finished sentence that looks like the one before it. The app now sees which kind of Chrome it has and keeps every finished sentence. Both kinds are tested.
- A long message carries on when Chrome ends a session, hears nothing, is busy or loses its connection: a new session starts, after 0.25 to 4 seconds when they keep failing. Nothing from Chrome for 30 seconds also starts a new one, because some Android errors never reach the page. A word said in the split second of a restart can be missed, and Android may play its listening sound then; a web app cannot turn that off.
- The box opens up and shows what was said, up to 42% of the screen, with the newest words in view (CSS only) and the time, so you can read back where you were.
- While speaking, the words are also kept in `localStorage` (`unforget-spoken`). After a crash or a reload they are saved at the next start, with a warning in the toast.
- Opening search while listening saves what was said, because search needs the box.
- Not chosen: recording the sound and having the server write it out (Whisper). No restarts, and it understands Dutch and English mixed, but it changes the architecture. Plan B if words get lost in practice.
- Tests: unit tests for every way a recording can end, in both kinds of Chrome; the browser test turns the clock through minutes of silence, a screen that goes off, a reload and search. Once by hand: 2,000 random recordings with pauses, failures and a hanging recogniser (50,000 sentences), none lost or doubled.
- Frontend: 59.3 KB of the 80 KB budget (+1.2 KB). Revert: clean.

## After v1: what was literally heard (Jesse, 15 Dec)

Long recordings work, but the text leaves a lot to be desired: words that the context shows to be wrong stay wrong, and there are no sentences. Agreed plan: a separate tidy step for long recordings (next PRs), and first this button, so that changing his words automatically is never a risk.
- **Show what was heard** in an item's popup: the words exactly as speech recognition wrote them, below the text, hidden again with the same button. Only for something said with the mic, and only when the item says something else by now. So it already works after fixing a word by hand.
- Nothing new is stored: a capture's raw text was always kept, on the phone too. So it works offline, and for everything spoken since 4 Dec.
- Below the card and not in its place, so the two can be compared. Outside the card, because the card is one big button: here a long-press selects and copies a part.
- Not built: a button that puts the literal text back. Fixing the one wrong word is quicker.
- Revert: clean.

## After v1: a long recording is tidied up (Jesse, 15 Dec)

Jesse: long recordings work "perfectly", but words that the context shows to be wrong stay wrong, and nothing makes sentences of it. Why that was: the sorter only proposed swaps of single words, and code took at most three, all or nothing, never a word with a capital; it never touched full stops. Now a separate step writes the whole text out.
- Only a recording of more than 50 words that stays one item on Thoughts, Personal or Work. Short recordings, typed and shared text, Info and shopping lists are left alone, and so are recordings from before this step (a new column that is 0 for them).
- **The words as heard stay `items.title`; the tidied text is a separate server-owned column, `items.tidied`**, like the short title. The app shows it instead (`textOf`). So a star, a move or a tick on a phone that has not seen it yet can never undo it, an older app just shows the words as heard, and a revert does too.
- A text he changes by hand is his: the tidied one is dropped and not made again. Saving the edit sheet without touching the text changes nothing.
- After the sorter, not together with it: the sorter decides whether it stays one item at all. Right after the sync request is answered (`waitUntil`, 30 seconds at most), else on the cron. The phone asks again after 7, 10, 14, 19, 26 and 40 seconds instead of once a minute. The short title is made again from the tidied text and stored in the same write, because the first one may hold a misheard word.
- **Claude Sonnet 5.5, low effort**, tested against Haiku 5.5 on 18 made-up messages full of the mistakes speech recognition makes (94 spots): Sonnet put 85 to 89 right, Haiku 81 to 84. The difference is in the sentences that need the context: in the message most like a real one Haiku left 3 of 12 in every run ("het veel moet lijker vind"), Sonnet one at most, and Haiku said things in its own words about three times as often. More effort did not find more, for either. Sonnet costs about $0.008 a minute of talking, Haiku $0.0004. Both take about 3 seconds for a minute of talking.
- **Code checks every change** (`worker/src/tidy/check.ts`), because a model that writes a text out can also drop, add or rephrase. It lays the two texts next to each other word by word. A change stays when the new words sound like what was heard (also two words for one, or one for two). "Niet", "geen", numbers, days, "ik" for "je", "moet" for "mocht" and one name for another never change. Little words may be added only when they say nothing ("de", "er", "in"; not "ik", "wel" or "ook"), and a word is left out only when it is there twice. What is not accepted goes back to the words as heard, with the model's full stops around it: a skipped sentence comes back, an invented one goes. When more than 15% would have to go back, nothing of it is used. Missing a fix is better than changing what he said: in the eval "anders kan de buurvrouw de sleutel geven" became "anders kan ik de buurvrouw …" every time.
- Changes close together count as one: half of "daar moet in staan" → "daarin moet staan" makes no sense.
- Longer than 750 words (about 5 minutes) goes in parts of 600, one after the other: without full stops nobody knows where to cut, so the last sentence of a part goes along with the next one. A part that fails twice stays as heard. The cron now waits for its own work (up to 15 minutes) instead of handing it to `waitUntil` (30 seconds).
- At most 40 calls a day to this model, inside the daily cap for all calls, so a leaked token can't run up a bill. What they cost is stored in dollars (`llm_usage.tidy_usd`) and counts in Spending.
- Sonnet can't be forced to call a tool (the API refuses it): an answer without one is asked again.
- What he said is never in a log, and no real message is in the tests or evals.
- The sorter's own word swaps stay for short recordings; for a long one they are no longer used.
- Quotation marks in a tidied text are the model's, so they make no Copy message or WhatsApp button; those still look at the words as heard.
- Not built: a button to tidy up an older recording, a switch to turn it off.
- Revert: clean, every recording shows the words as heard again. Put back after a revert, first clear `tidied` on items whose text was changed in between.

## After v1: long recordings know his names and words (Jesse, 15 Dec)

The last step of tidying up: a name spelled wrong can't be put right from the context alone, and the same mistake should not come back every time.
- With each long recording go (`worker/src/tidy/words.ts`): the topics of his thoughts, the names in his last 300 typed captures (a word with a capital that does not start a sentence), and the words he put right by hand in the last 50 spoken items he changed. At most 60 names and 25 pairs; one spelling per name, his own correction first, then topics, then what he typed most.
- What he put right is worked out, not stored as a list: the app's own text is kept once when he changes it (`items.edited_from`, migration 0015), and the difference with his text is the lesson. Same idea as learning from fixes: deleting the item forgets it, and the switch "Learn from my fixes" turns it off. Short spoken items teach too.
- A changed word is only a lesson when the two sound alike. Another name, day or number is another choice; another ending ("gaat", "gaan") or one little word for another ("die", "de") is about that one sentence.
- Code lets one name become another only when the app knows the new one and it is the same name spelled another way ("Anoek", "Anouk"; not "Tim", "Tom" or "Anna", "Anouk"). Exactly the words he put right before are always accepted.
- The topic of the recording itself does not count: the sorter may have made it from the misheard name.
- Nothing from Info, whose texts never go to the model.
- Only for long recordings. The sorter's own swaps in short ones still leave names alone.
- Also: the text box in the edit sheet is as tall as its text now, up to half the screen. It showed four lines, so finding one wrong word in a long message was a search.
- A leftover from 14 Dec is gone too: a misspelled form of the real name in an older test.
- Eval: two messages with misheard names and with words put right before: all 10 spots right, and two people whose names look like known ones stayed who they were. All sets: tidy 98 of 104, sorting 128 of 129 (the known flaky English musing), titles, covers and messages all correct.
- Revert: clean. The column stays, the previous Worker ignores it.

## After v1: Codes on Info, the app (Jesse, 16 Dec)

Jesse wants a topic Codes on Info where all codes look nice and alike; not private by default. He picked the tiles from three looks (a window per character like a bike lock, rows, tiles): https://claude.ai/artifact/Hn4geFSvLpnmoNozhPbh6C.
- **Codes is a normal Info topic**, with its own look: no new column, no migration, nothing rewritten. An older app shows it as a normal group. It always stands above the other groups, also while it is empty, with a line that says how to add one. "Code", typed by hand, is the same group.
- **The name and the code are told apart on the screen only** (`splitCode` in `shared/src/codes.ts`); the text stays as typed. The code is the one word with a digit in it and at least three letters or digits, or digits in equal groups ("48 21"). After a colon it can be anything ("Wifi oma: zomer"). With several numbers it only chooses when a word says which ("appartement 301 code 2580"). Otherwise nothing is guessed and the item is a normal row below the tiles. A test makes up 20,000 texts and checks that the code shown is always literally in the text.
- A full stop or comma after a number belongs to the sentence; at the end of a password it may be part of it, so there it stays.
- Two tiles next to each other, all the same height. A code of more than 8 characters or a name of more than 30 gets a whole row: that solves the drawback Jesse was told about this look (one long name making every tile taller). Small ones come before wide ones; a small one left over fills its row. The size of the code follows the width of its tile.
- A code with a reminder or deadline set by hand is a row: that shows the time and the "not scheduled" warning.
- **`c …` without a group goes to Codes when there is a code in it.** Not a number plate, a customer number, a size, a phone number, an address or a date (by word lists and shapes): those stay as they were. In "c Fietsslot: 4821" the words before the colon are the name of the code, unless Info already has a group by that name; before this it made a group "Fietsslot" that held "4821". A wrong guess shows in the toast ("Saved → Info › Codes") and is one tap to fix.
- A tap shows the code very large (to read from a distance while keying it in), and Copy takes only the code. Other groups on Info copy what they did before.
- Private: under Codes the name stays next to the dots when the code is a plain number or stands after "label:", or you can't tell which code it is. With a password without a colon there are only dots: another word may be the secret.
- Found along the way and fixed: the capital first letter changed a code that starts the text ("c Codes: lente#2024" became "Lente#2024"). An Info title that starts with the code now stays as typed, also when you edit it.
- One tap opens, two quick taps star: that code moved to `tap.ts`, so rows and tiles do the same.
- Left out: moving the codes that are already on Info (Jesse sets their topic himself; a revert could not undo it), a new code replacing the old one with the same name, tiles on Home and in search (normal rows there).
- Frontend: 62.3 KB of the 80 KB budget (+2.2 KB). Revert: clean; codes filed meanwhile show as a normal group "Codes".

## After v1: the sorter files codes under Codes (Jesse, 16 Dec)

- Codes typed or said without `c` go to Codes too. Before, the model put them under a place: "parkeercode kantoor 4821#" under Kantoor.
- **Code decides this, not the prompt** (`settle` in `worker/src/sort/apply.ts`): an Info item goes to Codes when its words say it is a code (`saysCode`: code, pin, password, lock, locker, safe, alarm, Wi-Fi) and there is one in it. The prompt is unchanged, because new wording there has upset unrelated cases before. The model does see Codes among the known Info groups once it is in use; that choice counts only when there is a code in the text, so a customer number it would put there keeps no group instead.
- A group Jesse names in front still wins ("Kantoor: pincode printer 0420"). In "Fietsslot: 4821" the words in front are the code's name and the whole text is kept, unless Info has a group by that name: the same rule as on the phone.
- A code whose words don't give it away ("schuurtje 1975") keeps the group the model chose. Typing `c` in front settles it.
- No capital in a code that starts the text, as on the phone.
- Eval: 6 new cases (short codes in Dutch and English, a name in front, two codes in one capture, and "nieuw fietsslot kopen", which stays a to-do). Every case now starts with the Info groups Codes and Kantoor, as on Jesse's phone, and a new check, `topicNot`, says which group an item must not get. Result: sorting 134 of 135, every code right; the miss is the known flaky English musing. Covers 18 of 18, messages 18 of 18, titles 20 of 21 (the known "Call insurer"), tidy 98 of 104 as before.
- Revert: clean; what was filed under Codes stays there.

## After v1: the every-minute job reads only what waits (Jesse, 16 Dec)

- The cron looks every minute for items that still need a short title, a cover title or a message. Those three searches read the whole items table (done, archived and deleted items too). D1's free plan allows 5 million rows read a day and refuses everything after that until midnight UTC: no sync, no reminders. At about 1,150 items the three searches alone used that up (measured: 4,988,160 rows a day).
- **One partial index per search** (migration 0016), which holds only the items that still wait. Measured with the real job and the real migrations on a local D1: 14 rows a minute instead of 3,464 at 1,150 items and instead of 30,014 at 10,000, so about 20,000 a day at both sizes.
- Not chosen: running the searches less often (titles and messages would come later, and the limit would still be reached one day), a column or table "still to do" (has to be kept right by every write; an index keeps itself right), the paid plan (a monthly cost for something the free one can do).
- SQLite uses such an index only when the search has the same conditions, so the numbers in them (10 words, 5 attempts) are written out in the query instead of passed along. Changing one needs a new index.
- The test `worker/test/cron-reads.test.ts` runs the whole every-minute job and asks SQLite how it looks up every query; one that reads a whole table fails the build. So it also guards searches that are added later.
- Revert: clean. The indexes stay, change nothing for the previous Worker and even help it.

## After v1: Copy message, also for a message Unforget wrote (Jesse, 16 Dec)

- Jesse: the written message works really well, but he could only open it in WhatsApp, not easily copy it. The Copy message button, until now only for words in quotation marks, now also shows for the message the server wrote: under the WhatsApp button, in the popup and in the sheet a reminder opens.
- It copies exactly what the popup shows between the quotation marks, and shows only when that message does: not on a private item, and not when the to-do no longer says "appen".

## After v1: at most 50 database questions at a time (16 Dec)

- Found while measuring: Cloudflare's free plan lets one request or cron run ask the database 50 things, after which every question fails (https://developers.cloudflare.com/d1/platform/limits/). One capture took 15 to 25, but several at once, after a while offline, took 53 to 75, and the every-minute job up to 102. The sync then answers with an error and the phone has to try again; nothing is lost, but it takes longer and looks broken.
- **Reads that belong together go in one batch**, which counts as one: what the sorter needs to know (topics, Info groups, fixes), and the names and words for a recording.
- **The more captures are sorted at once, the fewer titles, covers and messages are made along with them** (`EXTRAS_NEXT_TO` in `worker/src/index.ts`): 2 of each next to nothing, 1 next to one or two captures, none next to three. The cron does the rest, a minute later. With one capture nothing changes: its title and message still come with the same answer.
- A long recording is tidied up right after the sync only when it came alone; else by the cron, one a minute.
- The test database counts the way Cloudflare does, and `worker/test/questions.test.ts` runs syncs and cron minutes with a full backlog: at most 34 for a sync and 43 for a cron run now. It fails when something new goes over 50.
- Not chosen: the paid plan (1,000 a request, a monthly cost for something the free one can do).
- Revert: clean.

## After v1: misheard words in short recordings (Jesse, 16 Dec)

- Jesse: a short recording came in with "zoetegene" where he said "zodat degene". Since 4 Dec the sorter put such words right on the side, one word for one word. On made-up short recordings that found 28 of 56 spots, and in a to-do, where nothing checked its title, it sometimes made things worse ("zoetekoe").
- **A call of its own writes a short recording out again before it is filed** (`worker/src/sort/misheard.ts`), with only the misheard spots put right, also when one word was two or the other way round. The sorter no longer looks for them.
- Compared with the real models (16 Dec, 56 spots, in two runs): the sorter as it was 28 right; the sorter told that a word can be two 33; a separate call to Haiku 41 to 45; the same with a little thinking 48, and 45 of 52 on recordings the request was not tuned on, with none of 78 right texts changed. Claude Sonnet, as for long recordings: 27 of 28 in one run, but $0.0044 a recording instead of $0.0003 (at ten a day $1.30 a month instead of $0.09). More thinking found no more and took longer. So Haiku with little thinking. If wrong words keep slipping through, Sonnet is the next step: ask Jesse, it costs money.
- **Code checks every change** the way it does for a long recording (`checked`) and takes over only the words (`onlyWords`): a spoken to-do gets no full stops, so it looks like a typed one.
- New in that check, also for long recordings: a name the app knows (a topic, or a name he typed) was heard right and never changes, and neither does a word made from one. In the eval the topic Padel turned "padellen" into "padel".
- His names and the words he put right by hand go along, as for long recordings. So a word that slips through and that he fixes is understood the next time.
- Most recordings wait no longer than the check itself (half 1.4 s, nine in ten 2.5 s): the sorter is asked at the same time with the words as heard, and only asked again when something was put right. At most 8.5 seconds in all; after 5 the phone stops saying "Sorting…" and shows the item under Personal until the answer is there.
- When the check fails or takes too long the item is filed as it was heard: an item in its list now is worth more than a perfect one later. One or two words are not checked: nothing there shows that one is wrong.
- The sorter still hears that something was spoken, in one line: without it a long list of tasks said in one breath stayed one item (0 of 6 split; with it 6 of 6). (17 Dec: that is now what Jesse wants; the line names groceries instead of tasks.) That line is shorter than the old one, and the English musing that was filed wrong for weeks now goes right.
- Found along the way: something he fixed or ticked off while the background job was waiting for the model could be overwritten on the server. The sorter now looks again right before it writes.
- A recording reads about 9,200 rows of the database at 1,150 items (something typed 5,600), so over 500 a day fit in the free plan. It asks the database at most three things more than something typed: three recordings at once take 39 of the 50 questions a request may ask. What all calls for a capture used is stored once.
- Eval: new set `evals/heard.ts` (104 recordings, 62 with a misheard spot): 53 put right, no right text changed. Sorting 141 of 141, with new cases for several things in one breath. Titles, covers, messages and long recordings as before.
- Not done: recordings that are already in the app, and full stops in short ones.
- Revert: clean. Titles that were put right stay; the words as heard are still in the capture.

## After v1: tests with the real AI cost a few cents (Jesse, 16 Dec)

- Jesse: tests may not cost more than a few cents. The work of that morning took six runs and $1.20: every run did all sets, and 20 of its 25 cents went to the long recordings, also when nothing about those had changed.
- The standard tests never use the real AI: the key is not even there. Only the Eval workflow does.
- **A lock in code, not a promise.** Every request of an eval goes through `evals/budget.ts`, which adds up what the answers cost and sends nothing more once the limit would be passed, counting the ones underway. It sits around `fetch` (`evals/setup.ts`), so it also holds for a quick experiment in that folder. A model without a known price is refused.
- **5 cents a run, 10 cents in 24 hours** for runs started with a label, which is how Claude starts them. What a run cost is in the name of its stored results, so the next one can add it up. When GitHub does not say what earlier runs cost, nothing runs.
- A run does only the sets named in the label ("eval sorting"): about 4 cents for sorting, 3 for misheard words, under half a cent each for titles, covers and messages. Long recordings: 5 of the 20 messages (4 cents).
- More than that only by Jesse: he starts it by hand in the Actions tab and fills in the limit. Claude asks first, with the amount.
- Not chosen: fewer cases in the sorting set (it fits), and Anthropic's batch processing (half the price, but a run could take up to a day).
- Revert: clean, and the limits are gone.

## After v1: "vanavond half 12" is 23:30 tonight (Jesse, 16 Dec)

- Jesse said "vanavond half 12" and got a reminder at 11:30 in the morning once, and at 20:00 the next day once. Played back with the real sorter: written as "half 12" it was right 54 times out of 54, but speech recognition can also write "11:30", and then 7 of 22 were wrong: 11:30 in the morning (5) or the usual evening time, 20:00 (2). "Vanavond 11 uur" became 20:00, 22:00 or 22:59 (4 of 10), and "vanavond 12 uur" always noon. How his own two recordings were written can't be seen from here.
- Why: for a clock time on its own the prompt says "the nearest one between 07:00 and 22:59", so 23:30 could not be the answer (22:59 is that rule taken literally). On top of that came the code's own hint for "om 11:30": "11:30 tomorrow", meant for a note without a part of the day.
- **Code works it out, not the model** (`worker/src/sort/daypart.ts`): a part of the day (vanavond, morgenochtend, zaterdagavond, 's nachts, tonight) and a clock time, in Dutch and English, also as "11:30", "kwart voor 12", "om een uur of 11". An evening and a night run on after midnight: "vanavond 12 uur" is the midnight that ends today, and as a deadline it falls on today, because there the app has to show it.
- It is used twice. The model gets it as a hint, in place of the old ones for that clock time. And its answer is held to it: when that is all the note says about time, a reminder for any other moment is put right. No reminder is made where the model made none.
- The prompt itself is unchanged: new wording there has upset unrelated cases before. Of the 245 captures that were in the eval sets already, 243 get exactly the message they got before.
- Standing apart ("vanavond de oven uit om half 12") the two mostly belong together, but not always. Then the hint starts with "if", and only an answer outside that evening is put right.
- Where the clock time is about something else, inside a question or news or after "over", the model gets the message it got before. A first version told it there too: "morgenochtend Bram bellen over de borrel om 6 uur" got a reminder at 06:00, and "Anouk vragen of ze vanavond om 11 uur nog wakker is" lost its time from the text. "Herinner me eraan dat ik vanavond om 11 uur …" is no news but the to-do itself, and does get the hint.
- Left to the model, as before: "vanavond 2 uur sporten" (how long), a moment that is over, and the day of "vrijdagavond", which it reads off the calendar.
- Not changed: "half 12" without "vanavond", said late in the evening, is still 11:30 the next morning. Asked Jesse.
- Not on the phone: its quick parser still only knows "over 10 minuten" and the like. There the settings and the day would be needed too, and this way it works without a new app version.
- Eval: 15 new cases, and a case can now have its own moment of capture (`at`), because much of this only goes wrong late in the evening. Result: 154 of 156, with every late and early time right in the model's own answer, before code looked at it. The misses: the known flaky English musing, and the question about Anouk above, which then went back to its old message. All of it together cost 7.5 cents, four short runs included.
- Revert: clean.

## After v1: snooze by one day (Jesse, 16 Dec)

- Jesse often snoozes by one day. **+1 day** is now in the snooze sheet (the lowest of the options, nearest the thumb), among the snooze options in Settings, and a choice for the two notification buttons ("Snooze 1 day"). The buttons stay Done and Snooze 1h until he changes them: those are his settings, as with Later (14 Dec).
- **It keeps the reminder's own time**: 18:00 comes back tomorrow at 18:00, also when it is pressed at 18:25 or at 23:00. Counting from the press, as "+1 hour" does, would make a reminder that is put off every day creep later and later. It also makes pressing twice harmless: when the answer to a notification button gets lost, the reminder is shown again and can be pressed again.
- It counts from the day it is pressed, so a reminder from last week also comes back tomorrow. That day runs until 04:00: a reminder of 23:30, put off at 00:10, comes back that same evening, not two nights later. And it is never within four hours: one of 00:30, put off at 23:00, skips the coming night. "Tonight" and "Tomorrow morning" still go by the calendar date.
- Settings saved before this don't hold the new option, and their list alone can't tell "never seen" from "switched off". So settings now also say that "+1 day" was on offer (`oneDayOffered`); where that is missing it is added to whatever options were saved. Nothing stored is rewritten. An older app that saves the settings brings the option back once: acceptable.
- One more option pushed Done off the screen for a long message, whose text had a fixed share of the screen. Now the text takes what the buttons leave.
- Along the way: the big browser test went offline before the app was stored, and then failed, when the machine was busy (the version before this too, 3 of 3 times). It now waits for that.
- Frontend: 62.5 KB of the 80 KB budget (+0.1 KB).
- Revert: clean. The option disappears, reminders that were snoozed keep their time, and buttons of which one was set to "Snooze 1 day" are Done and Snooze 1h again.

## After v1: snoozing from the app itself (Jesse, 17 Dec)

- The snooze options only opened from a notification. For a reminder he had swiped away, Jesse had to open the item and set a new time by hand. He said yes to having the same options in the app.
- **Tapping an item with a reminder opens the popup first**, with the options under its text. Until now a short to-do went straight to the edit sheet; that is now one tap further (tap the text), as it already was for long items and for items with a Call or WhatsApp button, and for the same reason: otherwise the options would only be within reach from a notification. The toast after a capture still goes straight to the edit sheet, and so does an item with only a deadline.
- Every open item with a reminder has them, from any list, also while its time is still ahead: "that won't happen today" is often clear before the reminder goes off.
- **Snoozing only makes a reminder later.** Before its time has come, "+1 hour" and "+1 day" count from the reminder and not from now: one for next Wednesday goes to Thursday, not to tomorrow. "Tonight" and "Tomorrow morning" are left out when the reminder is already later than that. "Pick a time" then starts at the reminder's own time, so a wrong time is quickly put right. It can also make a reminder earlier. The same holds in the sheet of an old notification whose reminder was already moved, for example on the laptop.
- The buttons on the notification keep counting from the moment they are pressed (`resolveSnooze`, on the server): there, pressing twice must stay one day.
- A button now gives exactly the time it shows. Before, the time was worked out again at the tap.
- In the popup the options stand two by two and stay in view at the bottom, with a long text scrolling behind them. The sheet of a notification looks the same as before (compared pixel by pixel); both use `SnoozeOptions.svelte`.
- No Done button in the popup: the circle is on the row.
- Frontend: 62.6 KB of the 80 KB budget.
- Revert: clean.

## After v1: a new item vanished for a moment (found by a test, 17 Dec)

- A change is on the screen at once and in the phone's database a moment later. After a sync the app read its list from the database again, also when something had just been typed that was not in there yet. That item then disappeared until the next sync, about a second later, with the toast "already on the list, quantity raised". Nothing was lost: it was being saved all along. The same could bring back a row that was ticked off at that very moment, or an old setting.
- Every change on the device is counted now. When one came in while the database was being read, the app waits until it is stored and reads again (`store` and `reload` in `app.svelte.ts`). Typing doesn't wait for anything.
- The browser test now types something at exactly that moment; before, it happened by chance in one run out of six.
- The browser test of PRs #77 and #78 only passed between midnight and a quarter to eight: later in the day "+1 day" is later than "Tomorrow morning", which is then rightly left out. It now uses a reminder of its own. Checked as if it were eight different hours, by moving the app to other time zones.
- Revert: clean.

## After v1: the app takes a notification away by itself (Jesse, 17 Dec)

- A reminder that was ticked off or snoozed in the app kept its notification until Jesse swiped it away. He said yes to the app doing that.
- The notification goes when the item is ticked off, deleted or faded, or when its reminder is taken off or moved to later (`isAnswered` in `shared/src/notify.ts`). Only looking at it, or changing its text, list or star, is no answer. The digest, the test notification and items this device doesn't know yet stay.
- It happens after every successful sync, so usually within a second. Not before: until the server knows, the notification is the only thing that still reminds. Without a connection it therefore stays, just like after a failed "Done" on the notification itself (M2).
- Because it looks at the items and not at the tap, it also clears what was dealt with on the other device, the next time the app is open here. A closed app doesn't do it: the server would have to send a push for that, and Chrome wants every push to show a notification.
- The server's `notifiedAt` counts too, not only the time: on a phone whose clock runs behind, a reminder that only just went off would otherwise look like one that is still ahead, and go.
- Undo after ticking off does not bring the notification back; the item is open again in the list. Waiting for the Undo message to go first was considered: then nothing would be cleared when he ticks something off and leaves the app at once, which is the usual way.
- Tested with real notifications in Chrome; CI does that on every pull request.
- Frontend: 62.9 KB of the 80 KB budget.
- Revert: clean.

## After v1: a Snooze… button that asks 1 hour or 1 day (Jesse, 17 Dec)

- Jesse asked for three buttons on a reminder: Done, Snooze 1 hour and Snooze 1 day. Chrome shows no more than two on a notification from a web app and drops the third (`Notification.maxActions` is 2, measured in Chrome 158). Only a native app can have three (SPEC.md section 7).
- He said yes to the closest thing: a **Snooze…** button that turns the two buttons of the same notification into **1 hour** and **1 day**. Done stays one tap, a snooze takes two, and the app stays closed.
- It is a choice in Settings, for the first or the second button. Done and Snooze 1h stay the default.
- The server sends the choices along with the button (`choices` in the push message) and the service worker only shows them. So it asks at once, also without a connection. What they do is not new: `snooze:1h` and `snooze:1d`, so "1 day" keeps the reminder's own time.
- The notification is replaced, not closed first, so it stays where it is in the panel: on the phone without a second buzz and with its old time. On a computer a press takes a notification off the screen, so there it comes up again (`ask` in `app/src/sw.ts`).
- A choice that can't be saved brings the notification back with the reason and its first two buttons, like the other buttons do.
- No way back from 1 hour / 1 day to the first two buttons, for lack of room. Tapping the notification itself opens the sheet, which has Done.
- A device that still runs an older version sends the question itself to the server, which refuses it: the notification then says "Not saved" and a tap opens the app. Guessing 1 hour would be worse.
- In Settings the two choices now stand below each other: side by side, the new name was cut off after "1 hour".
- Only his phone can tell: does the notification panel stay open after the first tap (in Chrome on Android it should), and does the pop-up at the top of the screen stay long enough for the second one?
- Frontend: 62.9 KB of the 80 KB budget.
- Revert: clean. The version before this one reads the new choice as its default, Done and Snooze 1h (tried).

## After v1: only groceries are split (Jesse, 17 Dec)

Jesse typed a message for a friend: a time in front, her name, and two sentences of what he wanted to say to her. It became two items. He never wants that: only groceries may be split, and this message is a thought. His message stays out of the repo and the eval (the eval's logs are public); the cases are made up.
- Why it split: the rule allowed a split for "tasks that have nothing to do with each other", and saying something to someone was a to-do (11 Dec). So the model most likely made a to-do with the reminder of the first sentence and a thought of the second. Which two items it were can't be seen from here.
- **Only groceries are split**, each product its own item. Everything else in a capture is one item, however many sentences, tasks or subjects it holds. Groceries next to something else: an item for each grocery and one item for the rest. This replaces "split only when it is really obvious" (7 Dec), the split of several tasks said in one breath (16 Dec) and of a long list of tasks (15 Dec).
- **Code makes sure** (`worker/src/sort/one.ts`, the first step of `settle`): when the model still gives more than one item that is not a grocery, they become one. It gets the first one's list and topic, the earliest reminder and the earliest deadline, and the capture as typed as its title; next to groceries the model's titles one after the other instead, because the capture holds the groceries too. On 7 Dec a guard in code was turned down because whether two parts belong together can't be told by rules; now the rule itself is that simple. The eval report says how often code had to step in.
- A prefix decides what counts as a grocery: after `g` everything is a grocery and split as before, after `w` or `p` nothing is. A grocery the model is unsure of (confidence below 0.6) goes to Personal, so it joins the rest.
- One item with several tasks names all of them. Its earliest time becomes the reminder (or the deadline), the other times stay in the title. The prompt's example with two items ("vanavond de was ophangen en remind me zaterdag to call oma") is now one; the other split example is now a single task with a deadline.
- **Words written to someone are a thought for that person**, when there is no verb that makes it a task: "Bram sorry voor gisteren, …", like "Bram: …". A time in front is its reminder and leaves the text (2 Dec). With a verb (vragen, zeggen, vertellen, appen, bellen …) it is a to-do, as decided on 11 Dec. New example in the prompt, not in the eval: "17:30 Bram sorry voor gisteren, …".
- Long messages: a shopping list is split; a list of tasks is one item that keeps every word. When the titles next to groceries would leave out too many words, the one other item holds the whole message; only when everything is a grocery is the message added as a thought, as before.
- The note for spoken captures now says "where one sentence or grocery ends" instead of "sentence or task".
- Left as it was: a bracket or quotation-mark passage next to groceries is not added back to the other item (it may belong to a grocery: "melk (halfvol)").
- A capture the model splits into an Info fact and a to-do becomes Info when the fact came first, which drops the to-do's reminder (Info never has one). Rare, and the model is told to make one item.
- Eval: 6 new cases (three messages written to someone, two of them with a time; a thought about two people; a to-do of two sentences; groceries next to two tasks) and 7 changed (every capture of several tasks is now one item). The report now also says which captures the model split and code made one. Result: 161 and 159 of 162; every new and changed case was right in both runs. The misses: the known English musing (Personal once), "send" written as "sturen" once, and the last case of the set, which the 5-cent limit did not ask in either run (the set now costs 4 cents).
- The three messages written to someone were one thought every time, by the model itself. But the model still split 8 captures in both runs: every capture of several tasks, the thought about two people and the to-do of two sentences. Also after the tool's own description, which still said "one entry per separate thing", was changed to match. So for those it is code that makes one item, and their title is the capture as typed, time words included (a long one gets a short title on its row, as usual).
- Revert: clean. What was sorted meanwhile stays as it is.

## After v1: picking a grocery's section (Jesse, 18 Dec)

Jesse had "Schwarzwalder schinken" on the grocery list outside Food and no way to put it there: the edit sheet had no section, and an item moved to Groceries by hand (it then has no grocery details) always shows under Other.

- The edit sheet of a grocery has a **Section** choice, chips like the List choice, with the sections from Settings (Food · Household · Drugstore · Other). It shows the section the row is under now; moving an item to Groceries in the same sheet shows it too.
- Only a section that was picked is stored. One left as shown keeps the stored name, so an item with an old name ("Dairy & eggs", shown under Food) is not rewritten by a save that changed something else.
- An item moved to Groceries by hand gets grocery details of its own once a section is picked: its title as name and as what duplicates are matched on (like a rename), no quantity. Without a pick it stays without details, as before.
- The server already took the section from the phone (`grocery_section` follows the phone's copy unless that copy is from before sorting); nothing changed there, no migration.
- Left out: the sorter learning from a section fix (it only learns lists and topics, from `sorted_list` and `sorted_topic`; a section would need a new column). Suggest it if the same product keeps landing in the wrong section.
- Revert: clean. Sections picked meanwhile stay stored and keep showing where they were put.

## After v1: answers and test results (Jesse, 18 Dec)

- "Half 12" without "vanavond", said late in the evening, stays 11:30 the next morning. Only "vanavond half 12" is tonight (PR #76).
- The long recordings from before the tidy step (PR #65) are not tidied afterwards. They stay as they are.
- The real name may stay in the repo's history; nothing is rewritten. Bram, Demi, Sanne and Jeroen are made-up names and stay in tests and evals.
- Snooze… (PR #81): on his Samsung, Chrome closes the notification panel at the first tap, so picking 1 hour or 1 day means pulling the panel down again. Too many steps; he would rather snooze in the app. (The decision for PR #81 expected the panel to stay open.)
- Typing into a notification works on his phone (the test in More). The notification he typed into must go away once the text is sent; leaving it with only a second notification that says what arrived is not what he wants. This holds for steps 2 and 3 of idea 7.
- Snooze… gives way to "Later…" (idea 7, step 2) as his second button: he types how long. Snooze… is taken out when that ships.
- No thin lines between rows: he saw both looks and likes it better without. The rule for the line never showed (the build dropped it as unused), so it is removed; nothing changes on screen.

## After v1: Later…, typing how long into a reminder (idea 7, step 2; Jesse, 18 Dec)

Jesse's second button becomes "Later…": he types into the notification when the reminder should come back. Two PRs; the first is the server.
- The setting keeps its stored value `snooze:ask`, the one Snooze… had. His setting carries over by itself, every older version still reads it, and a revert brings Snooze… back without touching data.
- The action endpoint takes `{ action: "snooze:ask", text }`. No text is 400 (`nothing_typed`), words that are no moment 422 (`not_understood`), and when the model can't be asked 503 (`model_unavailable`). The reminder is then left as it was. On success the answer also holds `when` ("19:30", "tomorrow 07:45"), so the phone can say where it went without its own time code.
- **Code first** (`shared/src/typed-snooze.ts`), instantly and for free: an amount ("2 uur", "30 min", "een kwartier", "1 dag", "2 weken"), a clock time ("om 4 uur", "14:30", "half 9") or clock words ("kwart over 7", "tien voor half 6", "quarter past 7"). The clock words were the model's at first, but the eval showed it put "tien over half 6" at 18:35. In this box "2 uur" is two hours, not 14:00: he types how long. A clock time needs "om", "at" or a colon. Minutes and hours count from now; whole days and weeks keep the reminder's own clock time, like "+1 day". A clock time of 1 to 12 without a leading zero is the first of the two halves of the day still to come, skipping 00:00 to 05:59 ("om 3" at 22:00 is 15:00 tomorrow); with a leading zero or from 13 on it is as written.
- **The model for the rest** ("morgen", "na het eten", "zaterdagavond 8 uur"): Haiku, inside the daily cap that sorting uses, and only while "Sort captures automatically" is on. It gets the moment, the reminder's time, his morning, afternoon, evening and weekend times and the next eight days with their weekdays, never the reminder's text (private items stay private). A day without a time is that day at the reminder's own time; "na het eten" is his evening time; a part of today that has passed ("vanavond" at 22:00) is not understood rather than guessed.
- Code checks the answer: a real date and time in his time zone, at least a minute ahead and less than 400 days off; anything else counts as not understood.
- Text over 120 characters is no moment and is not sent anywhere.
- Eval set `later` (`evals/later.ts`): words at three moments (a Friday afternoon, the same Friday late, a Sunday morning). First run (18 Dec): 35 of 36, median 0.9 s, 0.4 cents; the miss was "tien over half 6", now read by code and out of the set.
- Revert: clean. The phone does not use any of this until the second PR.
- **The app part** (second PR): the button goes out as `{ action: "snooze:ask", title: "Later…", type: "text", placeholder }`, so the Snooze… choices are gone (`ASK_CHOICES`, `choices` on a button, `ask` in the service worker), and so is the typing test in More.
- After typing, the same notification (same tag, no buzz, its old time) says "Snoozed to 19:30 ✓" and the service worker closes it after 4 seconds. Android may keep it in the panel until the panel closes (it keeps a notification that someone just typed a reply into); a web app can't change that. The confirmation has its own kind (`snoozed`), because the app takes away notifications of reminders it sees dealt with (`closeReminders`) and would otherwise close it before it can be read.
- Not understood, no model, no connection: the notification stays with the reason on top of its own text and keeps the field, so he can type again. Typed again, the reason is replaced, not stacked (the original text is kept in its data).
- No words (a Chrome with a plain button, or a Snooze… notification from before the update): the app opens with the snooze sheet, like a tap on the notification.
- A phone that still runs the old service worker and gets the new button: the field shows (Chrome draws what it is sent), but the old worker sends no words, so the server answers 400 and the notification says "Not saved". It goes once the app has updated.
- Revert of the app part: the server sends Snooze… with its choices again; his setting is untouched.

## After v1: Add on the digest, typing a capture into the notification (idea 7, step 3; Jesse, 18 Dec)

Jesse tested Later… ("works perfectly") and said to go on with step 3. Two PRs; the first is the server.
- `POST /v1/capture { id, text }` saves the words as a capture, exactly as the app would: `createCapture` with his prefixes, the private prefix, "over 10 min" read on the spot, and "Anouk: …" filed straight into a topic that exists (up to 200 topics of each kind, like the app knows them). Then it is sorted at once, inside the same request, like a sync sorts a new capture; with "Sort captures automatically" off or no key it stays as typed.
- The phone makes up the capture id, so the same words sent twice are saved once and sorted once.
- The source is `typed`: he typed it. A new source value would be one that older app versions don't know.
- The answer is one line, like the toast in the app: "Saved → Personal · ⏰ 18:00 · Bel de garage", "Saved → 2 items · Melk · Brood", "Saved → Thoughts › Anouk · …". A private item is named by its cover title, never by its words (the lock screen). Still waiting for the sorter: "Saved · …" without a list.
- A short title, a cover title or a WhatsApp message comes with the cron, within a minute, not in this request: the notification needs only the line.
- Database questions: under 25 for one capture with everything else waiting (the free plan allows 50).
- Revert: clean. Captures saved this way are ordinary captures and stay.
- **The app part** (second PR): the digest goes out with one button, "Add", a text field (`ADD_BUTTON` in `shared/src/digest.ts`). The digest had no buttons before; a tap on it still opens Home.
- After typing, the digest itself says "Saved → Personal · Fietsband plakken ✓" for 4 seconds and goes, like Later…, quietly and with its own kind so the app doesn't take it away first. The digest is gone then; Home has the same.
- When the server can't take the words (no connection, an error, the device not connected), Unforget opens with them as if they were shared to it (`?share_text=`), and saves them on the phone, which syncs later. A capture is never lost; that is worth the app opening now and then. The digest stays as it was. If Chrome does not let the app open, the words stay in the notification ("Not saved: No connection. “…”") with the field.
- No words (a Chrome with a plain button): the app opens, where the box is.
- A phone that still runs the old service worker gets the field but its tap is treated as a plain button press without an item: "Not saved: This device is not connected." It goes once the app has updated.
- Revert of the app part: the digest goes out without buttons again.

## After v1: Ask Unforget, the server (idea 8; Jesse, 19 Dec)

A question typed in search gets a short answer from Claude, with the item it came from. Jesse said "build it" for the plan on 19 Dec. Two PRs; the first is the server.
- `POST /v1/ask { question, items }` answers `{ found, answer, itemIds }`. **The phone picks the items** (its 50 best matches) and sends their text along; the server looks nothing up. So what goes to Anthropic is decided in one place, on the phone, where "show all" and the Info switch live, and the server needs no search of its own.
- **Nothing is stored or logged**: not the question, not the items, not the answer. Only the call and its tokens are counted, like every other call. A test reads every table after a question.
- One Haiku call per question, inside the daily cap of all calls, and only while "Sort captures automatically" is on. About 2,000 tokens in: about $0.0003, up to $0.001 with 50 long items. At the cap the phone hears `daily_cap` (429), without a key or on a failure `model_unavailable` (503).
- No items sent (nothing matched on the phone): "not found" at once, without a call.
- The model sees the items numbered and answers with numbers, not ids: fewer tokens and no id to mistype. Each item goes as one line (list, topic, done or archived, the day it was added, reminder, deadline) and its text, at most 800 characters; of a long recording the phone sends the part around the match.
- **Code checks the answer** (`parseAskOutput`, `numbersHold` in `shared/src/ask.ts`). It may only point to items that were sent, five at most; an answer that points to none is the model's own knowledge or a guess and counts as not found. Every number in it has to stand in an item it points to, as written there or spaced another way ("48 21", "020-555 01 23"); a code keeps its zeros ("420" is not "0420"), a time or day need not ("9 uur" for 09:00). One number may be how many items it points to ("3 dingen"). An answer that fails this, or runs over 240 characters, is dropped and only the items are shown: a code with a digit wrong is worse than none.
- Letters are not checked (a password with one letter off passes). That is why the item itself is always shown under the answer.
- The model is told not to work out "3 days ago" or "in 2 weeks": such a number would not be in the item and the answer would be dropped anyway.
- Two items that disagree (an old code and a new one): the one added last, with both shown.
- Items and question are data between tags; his own words can't close a tag, and a password keeps its characters.
- Eval set `ask` (`evals/ask.ts`): 22 made-up questions over 26 made-up items, in Dutch and English: codes, a phone number, dates, "what did I want to tell …", yes/no from a ticked-off item, and five that his items don't answer (one of them general knowledge).
- Revert: clean. The app does not use any of this until the second PR.

## After v1: Ask Unforget, the app (idea 8; Jesse, 19 Dec)

- **Enter asks** (Jesse's choice over a button only), when the text in search reads as a question: three words or more, or a question mark at the end. One or two words stay a plain search and send nothing anywhere. A small **Ask Unforget** button above the results does the same, for when the keyboard is already closed, and shows that asking exists.
- **The phone picks what goes along** (`app/src/lib/ask.ts`): the 50 best matches from open, ticked-off and faded items. Looser than search, because no item has every word of a question: small words are left out ("wat", "het", "my"), a word found whole counts in full, a stretch of four letters shared with the item for less ("slotnummer" finds "Fietsslot"), and a word few items have counts for more than a common one. A number only matches whole.
- **Private items stay on the phone unless "show all" is on.** Then they go with their real text, and the answer goes away with "show all" (the app to the background), like the popup of a private item.
- **Info stays on the phone unless he switches it on**: "Answer questions from Info too" in Settings → Smart sorting, off by default (Jesse agreed, 19 Dec). It covers all of Info, not only what was typed with `c`: the phone can't tell cheaply which Info item the sorter filed, and one rule ("Info never goes along") is easier to trust than two. With it off a question about a code gets "Nothing about that in Unforget", and the code still shows in the results under it. Stored as `settings.llm.askInfo`; settings saved before it, or by an older app, read as off.
- Short thoughts typed with `t` go along when they match (told Jesse in the plan): until now only long ones reached Anthropic, for their short title.
- Nothing matches on the phone: "Nothing about that in Unforget" at once, without a call.
- Of a text over 800 characters (a long recording) the part around the first word of the question goes along.
- The answer shows above the results in its own card: large when it is short (a code), smaller for a sentence, with the items it came from as normal rows under it (tick, open, Restore). When code turned the answer down, the card says "Have a look at:" and shows the items only. Typing on takes the answer away: it belonged to the other question. Nothing is kept: no history of questions.
- **Closest matches**: when no item has every word of the query, search now shows the 20 closest items instead of only "Nothing found". Needed for questions (the code has to be visible under the answer, also with the Info switch off), and it helps a plain search with a word too many. On the phone, nothing sent, so Info and private items (as their cover) are in it.
- A question mark at the end of a word is no longer searched for ("kantoor?" finds "kantoor").
- Asking needs a connection, a connected device and "Sort captures automatically" on; the card says which is missing. At the daily cap: "Today's limit for Claude is reached."
- Frontend: 65.0 KB of the 80 KB budget (+2.1 KB).
- Revert: clean. The switch stays in the stored settings and is ignored; the server's `/v1/ask` stays until PR #89 is reverted too.

## After v1: Work in cyan (Jesse, 19 Dec)

- Work was blue, like Home, so the two looked the same (Jesse's report). Work is now cyan (`#06b6d4`, gradient cyan → teal); Home keeps blue/purple. Measured as OKLCH hue, cyan (about 215°) sits in the middle of the widest gap left between the list colours: Groceries' green (162°) and Home's blue (265°). The other free spots were too close to a list already: lime to Groceries, orange to Thoughts, red to Info, magenta to Personal.
- Text in Work's colour keeps AA contrast: the time pills use a dark cyan `#0b6b80` in light mode (5.3:1 on the pill) and a light cyan `#67e8f9` in dark mode (9.8:1).
- Only Work's colours changed; the other lists' colours are as they were.

## After v1: Snooze all overdue (Jesse, 20 Dec)

- A **Snooze all** button next to the Overdue heading on Home (only while something is red; see the next line), like **Talked about** on a topic. It opens a sheet with his snooze options and Pick a time; each option says where they go ("20:00", "tomorrow, each at its own time").
- ~~"Overdue" is exactly what Home lists under Overdue; a reminder that went off earlier today is left alone.~~ Changed the same day (Jesse's report: his red 13:00 reminders under Due today had no button): Snooze all covers **everything Home shows in red** (`lateItems` in `shared/src/today.ts`): all of Overdue, and reminders under Due today that have gone off. The button sits next to Overdue; with nothing under Overdue, next to Due today, as soon as a reminder there has gone off. A deadline for today is not red and stays.
- **Each reminder moves as it would on its own** (`snoozeAll` in `shared/src/snooze.ts`, built on `snoozeOptions`): "+1 day" keeps each one's own time; an option that would not make a reminder later (one already set for Tuesday, with "Tonight") leaves it as it is. Pick a time puts every reminder at that moment, and can't be a moment that has passed.
- **A deadline that has passed moves to the day the item comes back**, with its own clock time if it has one. Otherwise an item with a reminder and an old deadline would stay under Overdue after Snooze all.
- **An item with only a deadline gets no reminder**: its deadline moves to the day of the choice ("+1 hour" and "Tonight": today, so it shows under Due today). Snoozing doesn't invent a notification; the digest still lists it.
- **No Undo**, as with a single snooze: the sheet is the step that asks, and putting the reminders back would arm them again, so the server would send a second, late notification for any less than a day late (M1: an edit never causes a second notification).
- The sheet works out the new times at the tap; the app saves them together (`changeMany` now also takes a change per item) and syncs once. The toast says "Snoozed 3 → ⏰ tomorrow, each at its own time".
- The sheet is loaded when it first opens. Frontend: 66.4 KB of the 80 KB budget (+1.3 KB).
- Revert: clean. Reminders and deadlines that were moved keep their new times.

## After v1: a clock time stays in the title (known issue; Jesse, 20 Dec)

- A clock time in the capture ("om 10 uur", "half 12", "17:30") that is not the item's reminder or deadline (same time on the 12-hour clock) and is missing from a Personal, Work or Thought title is put back by code, as typed, after the last title word that came before it in the text (else at the end). Why: the model dropped it in about half of the eval runs; a time that is part of the message must not get lost.
- Uses the clock finder of `daypart.ts` (only times it is sure of); "over 6 uur"-style durations and quoted words are skipped.
- Revert: clean.

## After v1: Undo after a grocery merge (known issue; Jesse, 20 Dec)

- The sorter stores on the capture which grocery lines it raised and by how much (`captures.merged`, JSON, nullable; migration 0017 only adds the column). A sync that brings the capture back deleted, newer than the server's copy, takes that amount off again and clears `merged` in the same transaction, so a repeated sync changes nothing. Why on the server: the phone never sees which line a capture was merged into.
- At 1 or less the line gets no number (null), as before the merge; a ticked-off or deleted line is left alone.
- It runs before the sync's own batch, so the phone gets the lowered line in the same answer.
- Captures merged before this change have no `merged`: their Undo still leaves the quantity as it is.
- Revert: the code goes back; the column stays (unused).

## After v1: Photo to items, the server (idea 9; Jesse said "go" and "ship both" on 20 Dec)

- `POST /v1/photo` takes `{ id, image (base64), mediaType, caption }`. One Haiku call reads the photo into notes, as Jesse would have typed them, at most 5; each note is then saved and sorted exactly like words typed into the digest (`quickCapture`), so every check of the sorter (times, brackets, quotes, Info kept as typed, grocery merging) applies. Why two steps instead of letting the vision call file items: one sorter, one set of guards, and the notes are a capture text that can be sorted again later.
- One note per appointment or task, and a shopping list as one note: only groceries are split by the sorter (PR #82), so two appointments in one note would share one reminder.
- The photo is never stored or logged; the notes are kept as the captures' text (the spec keeps every raw capture). Source `share`, not a new `photo`: the app and older Workers know that word.
- Capture ids: the first is the phone's id, the rest are derived from it, so a photo sent twice is read once and the second answer is the first one's.
- No model (no key, sorting off, a failed call): 503; past the daily cap: 429. The phone keeps the photo and tries again later. With sorting temporarily without a sorter the notes are still saved, for the cron.
- A heading such as "Boodschappen:" in front of a note is taken off by code: a word and a colon at the start file a capture under a topic, and the model kept copying it from the paper despite the prompt.
- Haiku, not Sonnet: it reads printed text and screenshots well, and costs about $0.0003 a photo at 1568 px (the phone shrinks it first). Eval: `evals/photos.ts`, made-up photos drawn by code.
- Revert: clean (nothing in the database changes).

## After v1: Photo to items, the app (idea 9; Jesse, 20 Dec: "ship both")

- The share target is now a POST with a form (`/unforget/share`, multipart), because only that carries files. The service worker answers it: a photo goes into a cache of its own (`unforget-shared-photos`, not under `unforget-shell-`, so a new version never clears it) and the app opens with `?shared_photo=<id>`; text opens the app with `?share_text=…` exactly as before, so shared text and links behave as they did.
- Changes the manifest (Jesse agreed, 20 Dec). A revert does not undo this on the phone straight away: Chrome keeps posting shares to `/unforget/share` until it picks up the old manifest, and without this service worker GitHub Pages answers that with an error.
- The app sends the photo, not the service worker: it shrinks it first (long side 1568 px, JPEG 0.85, EXIF rotation applied) with OffscreenCanvas, and the toast is where the answer shows. `photo.ts` is loaded only when a photo waits; start-up is unchanged.
- A photo stays on the phone until the server answers: offline, no model, or past the daily cap, it is sent when the app is opened, comes back to the front, or goes back online. It is dropped only once saved, or when it can never be read (a format Chrome can't open, such as HEIC, or a 400/413/422).
- The photo's id is the first capture's id, so a retry never reads it twice.
- Undo takes back every capture the photo became. Those were made on the server, so Undo syncs first when they are not on the phone yet.
- Left out: a camera button in the app, several photos at once (only the first is read), PDFs.

## After v1: "high rocks" is Hyrox (Jesse, 23 Dec)

- Whenever the app's mic hears "high rocks", Jesse means Hyrox, always. A fixed rule in the app (`hyrox` in `speech.ts`), not the sorter or a learned word: it is right every time, shows in the box while he speaks, works for short and long recordings, and costs nothing.
- Also for "high-rocks", "highrocks", "high rox" and "hyrocks"; not for "high rock" or other words. Typed and shared text, including the keyboard's own mic, is untouched.
- "Show what was heard" shows Hyrox too: the words are put right before the capture is stored.
- One word, so no list in Settings. If more fixed words come up, make it a list.
- Revert: clean.

## After v1: Keep reminding (Jesse said "build it" on 23 Dec)

His question: something so he does not forget his medication, that keeps bugging him until he marks it as taken, and useful for other things too. So two general switches on a reminder, Keep reminding and Repeat, not a medication feature. Three PRs: this one, Repeat, and the sorter understanding both.
- Every 10 minutes, quiet from 23:00 to 07:00 (he agreed to both). Fixed, no setting: add one when he asks. A reminder set between 23:00 and 07:00 may come back that same night (8 hours), not the nights after.
- Off by default and per item: if everything keeps coming back, nothing is noticed.
- `notified_at` keeps its meaning (the first time it was sent, which guards against sending twice). The repeats have their own server-only column `nagged_at`, claimed the same way. It is not synced: a phone has no use for it, and it would mean a change every 10 minutes.
- A snooze already clears `notified_at`, so it pauses the repeats without any code of its own (since 29 Dec not with Snooze all, see below). Turning the switch on for a reminder that went off long ago starts them within a minute.
- The repeats carry a time to live of 10 minutes (the first reminder keeps 12 hours), so a phone that was away gets the first and the latest, not a pile of buzzes.
- At most 5 repeats a minute, the oldest first, to stay below 50 database questions per run; 50 such reminders at once would still all come back in time.
- It never fades: archiving it after 7 days would silently stop something that promised to go on until it is done. Without a reminder time the switch means nothing and is stored off.
- The body says "Still open · since 08:00". The buttons are his usual two.
- A web notification can't be made unswipeable or sound like an alarm, and needs a connection; told Jesse to keep a phone alarm as backup for a dose he can't miss.
- Revert: clean. The columns stay unused, and reminders go out once again.

## After v1: Repeat (step 2 of Jesse's idea of 23 Dec)

- One item that moves, not a new item each time: nothing piles up, and a title, star or cover stays with it.
- The rule is one text column (`daily@08:00`, `weekly:1,5@20:00`, `monthly:15@09:00`) with its own local clock time, so a snooze or a late tick never shifts the days after. A rule a version does not know counts as none and never blocks a sync.
- **Ticking off must never skip a time** (a missed dose is worse than one reminder too many). After its time, or snoozed: the first time after now. Its time still ahead: it is skipped only when it is later today and nothing was ticked off today yet. So a double tap, or Done pressed again after a lost answer, changes nothing.
- `last_done_at` is the last time only; no history (see Later).
- Not ticked off when its next time comes: the cron moves it there first, then sends it as usual. The run raises `updated_at`, so a phone takes it over.
- An app from before Repeat marks it `done`; the cron turns that into "done for this time" within a minute.
- Undo puts the old time back; the server may then remind again at once, which is right: it is open again.
- The 31st is the last day in a shorter month. "Every week" starts with the weekday of the reminder; when the days picked don't include its date, it starts on the first day that is.
- A time typed that has passed today starts at the next one, instead of a "Late" notification at once.
- Personal, Work and Thoughts only: a ticked grocery moves to Recent, and Info is not ticked off.
- To stop: Repeat → Never, or delete. No "stop repeating" button.
- Two devices: as everywhere, the last change to an item wins whole. Editing it on a laptop that has not synced since it was ticked off on the phone puts the old time back.
- Revert: clean. The columns stay; a repeating item is then an ordinary reminder for its next time.

## After v1: typing or saying it (step 3 of Jesse's idea of 23 Dec)

- "Elke ochtend 8 uur …, blijf herinneren" is read by **code**, not by the sorter. Two earlier entries here tell why: every rule added to the prompt made unrelated captures worse, and a rule that is off by a day shows only when a dose was missed. The prompt is unchanged, and so is every capture without these words.
- The phrase is swapped for one time ("morgenochtend") before the model sees it, so it reads the clock time, the list and the title as it always does. Code then makes the rule from the days it read and the clock time the model found; no clock time is his usual one for that part of the day, or the morning. The swapped-in word never stays in a title.
- **When in doubt it does not repeat**: inside a question or a story ("vragen of ze elke dinsdag traint"), in quotation marks, in a message over 50 words, or when it says something Repeat can't do ("elke 2 weken", "elke ochtend en avond", "elke eerste maandag", "elke dag behalve zondag"). The words then stay in the title, and the toast shows no "every …".
- It only applies to Personal and Work. A thought ("elke dinsdag traint Anouk") is filed as typed, without a time made up for it. (24 Dec: a grocery that repeats is a to-do now, see below.)
- "Elke week" and "elke maand" without a day count from the day of the capture. "Elk weekend" is Saturday at his weekend time.
- "Blijf herinneren", "blijf zeuren", "keep reminding me", "keep bugging me until it's done" turn Keep reminding on. Without a time there is nothing to repeat, so then the words stay in the title.
- **A bare hour is read by code** for something that repeats: 7 to 11 is the morning, 12 to 6 the afternoon, unless a part of the day, am/pm or 24-hour clock says otherwise. The first eval run (13 of 15) made "elke dag om 8 uur", typed in the afternoon, 20:00: right for something once, wrong for a daily dose.
- Eval set `repeats` (the label `eval repeats`), through the same code as the app.
- Revert: clean. Items made this way keep repeating.

## After v1: something with a time is never a grocery (Jesse, 24 Dec)

"8:30 folie kopen" landed on the grocery list. With a time he wants to be told at that moment, so it is a to-do.

- A product with a time becomes a **Personal to-do** with its reminder, in his own words without the time ("Folie kopen"). A time is anything that becomes a reminder or a deadline: a clock time, "over een uur", but also only a day ("morgen melk halen") and "elke zaterdag". Without any of those, a product is a grocery as before.
- Several products with one time are **one** to-do ("18:00 melk en brood halen"), also when the model gave the time to only one of them.
- Next to something else, the time is mostly that of the other thing: "melk, en morgen Bram bellen" still puts milk on the list. Only a grocery that got a time itself joins the to-do.
- The Groceries prefix (`g`) still wins: then he says himself where it goes.
- Done by code (`worker/src/sort/timed.ts`); the prompt is unchanged, for the reason given above under typing or saying it. A clock time the model made no reminder of stays in the title. With two times or two days in it, the title is the capture as typed.
- Items already on the list are not moved.
- Revert: clean. To-dos made this way stay to-dos.

## After v1: Home, Coming up (Jesse, 24 Dec)

- Home got a "Coming up" section below Starred: everything dated in the next 7 local days, soonest first, whenever it was added. Before, something added weeks ago and due tomorrow was not on Home at all until the day itself.
- Not everything is sorted by date: most captures have none, and what was just typed has to stay easy to see. So undated items keep the order by day added, below Coming up.
- Something dated further away stays under the day it was added (for the usual 7 days) and comes back in Coming up when it gets close: a fresh capture never disappears from Home.
- An item is still listed once: overdue or due today wins, then Starred, then Coming up, then its day.
- A repeating item is on Home only when it is due today or overdue; a monthly one from 3 days before (Jesse: "a few days"). Also when it is starred. Its own tab always shows it, and reminders and the digest are unchanged.
- Revert: clean. Only what Home shows changed.

## After v1: Groceries is called Shopping (Jesse, 28 Dec)

He finds that the name fits what the list is for better.

- Only the name on screen changed: the tab, the list choice, rows, toasts, notifications and Settings ("Shopping sections"). `LIST_NAMES` in `shared/src/types.ts` holds it.
- In the data, the API and the code the list is still `groceries`. Renaming it there means rewriting every item, and an older app on the phone would not know the new name.
- What goes on the list is unchanged: supermarket and drugstore products. Other things to buy ("schroevendraaier") stay Personal to-dos, as he chose on 2 Dec. The sorting prompt is untouched.
- The prefix stays `g`: his fingers know it, and it can be changed in Settings.
- Earlier entries that say Groceries mean this list.
- Revert: clean.

## After v1: Snooze all leaves alone what keeps reminding (Jesse, 29 Dec)

He snoozed everything for a couple of hours, and with it the one reminder that came back every 10 minutes. The switch was still on, but the repeats were silent until the new time, and he almost forgot the thing they were for.

- **Snooze all never moves an item that keeps reminding** (`keepsReminding` in `shared/src/nag.ts`, applied in `snoozeAll`). Keep reminding promises to go on until it is done; one tap meant for the rest should not break that.
- The sheet says what stays, so it is not a silent exception. With only such items in red, there is no Snooze all button.
- **A snooze on the item itself still pauses it**, from the notification or the app: then he chooses it for that item. Its repeats start again at the new time.
- Its deadline stays too, also one that has passed.
- Revert: clean.

## After v1: the edit sheet opened before the sorter answered (Jesse, 30 Dec)

He sent a screenshot of the edit sheet of something for every evening at 11, without a reminder. The likely cause was another one (Anthropic refused the API key, so nothing was sorted), but looking into it showed this one. "Tap to fix" can be tapped while the toast still says "Sorting…", and the sheet kept showing what was there when it opened. Save then stored that: an item fixed by hand, which the sorter leaves alone, so the reminder never came. Saved just after the answer, it lost its Repeat.

- **The open sheet follows the sorter's answer**: every field he did not touch is filled in, what he typed stays.
- **Save without a change, before the answer, only closes the sheet.** The sorter still does its work.
- A change saved before the answer still counts as fixed by hand, as before: the sorter leaves it alone. The sheet says so while it waits.
- Only for an answer of the sorter, not for changes from another device while the sheet is open.
- App only; nothing changed in the sorting.
- Revert: clean.

## After v1: a refused API key uses up no attempts (30 Dec)

The Eval run of 30 Dec got 401 "invalid x-api-key" on every question. The live Worker gets its key from the same GitHub secret, so sorting there was most likely down too: nothing got its list, title or reminder, except what the phone reads itself ("over 10 minuten"). After 6 attempts, about 80 minutes, a capture was given up for good, so a new key would not have brought those back.

- **A refused key (401, 403) or an account without credit is no attempt of the capture.** It waits 10 minutes and is tried again, for as long as it takes. It does not count for the daily cap either: it cost nothing.
- One refusal ends that cron run: the next capture would get the same answer.
- Sorting only. Short titles, covers, messages and tidying still give up after their own attempts.
- Captures given up before this stay as they are. Trying them again changes items, and may send reminders whose time has passed: ask Jesse.
- Telling Jesse in the app that sorting is down: see the next section.
- Revert: clean.

## After v1: a warning when sorting is down (Jesse, 30 Dec)

Sorting stopped without a word, and a reminder for every evening was never made. He asked for a clear warning in the app.

- **A banner on every tab**: why, that new items may get no reminder, and how many are not sorted yet. The toast of a new capture says "Not sorted, no reminder set". The edit sheet says to set the time by hand.
- **Four causes**: the key is refused (401), no credit left, today's own limit is reached, or Anthropic gives errors. The first three show at once, in the answer to the capture itself. Errors only after 3 in a row over at least 10 minutes: one slow answer is no outage. An answer that makes no sense is about that capture, so it does not count.
- A 403 counts as an error, not as the key: Anthropic can also refuse a request because of where it came from.
- "Fix" leads to the steps in SETUP.md (key) or the billing page (credit). The other two need nothing from him.
- **It ends by itself.** Any answer of the model ends it. While it is down, the cron also asks the smallest possible question every 5 minutes (free when refused, about $0.00001 for the one that gets through; not in the Spending count). What waited is then sorted in the same run. Raising the daily limit does the same for what waited for tomorrow.
- One row in the existing `meta` table, so no migration. The sync answer got one optional field; older apps ignore it.
- No notification, only the banner: he sees it while typing, which is when it matters.
- Not shown when "Sort captures automatically" is off.
- Revert: clean. A row `sorting_down` may stay in `meta`; nothing reads it then.

## Later

Ideas Jesse wants to keep. Nothing here is planned or built; give a short plan first and wait for his go.

- **Google Calendar link** (Jesse's idea, 21 Dec 2026). Unforget knows what is in his Google Calendar and sends a reminder of his own around an event. His example: always, 5 minutes before a padel match, "start Garmin". So a standing rule (a word in the event's title, how long before, the text), not a reminder he makes each time.
  - Fits what is there: the Worker's cron runs every minute and could turn a matching event into a normal reminder.
  - To settle in the plan: how the Worker reads the calendar (not looked into yet; reading only is enough for this idea), how he makes a rule (typed in the box, like "altijd 5 min voor padel Garmin starten", or in Settings), and what happens when a match moves or is cancelled (the reminder has to follow).
  - Needs a one-time setup step from Jesse and a new secret. The repo is public: no calendar address or event texts in it.
- **More for Repeat and Keep reminding** (left out of the first version, 23 Dec 2026; Jesse asked why, and they are not off the table): a history of when something was done (streaks were outside the original brief; "Last done" answers "did I take it?"), "every 3 days", and counting stock ("12 pills left").

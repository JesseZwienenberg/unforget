import { applyAction } from './actions';
import { isAuthorized } from './auth';
import type { Env } from './env';
import { corsHeaders, json, withHeaders } from './http';
import { digestIfDue, nightlyIfDue, runFading } from './maintenance';
import { coverPending, createCoverer } from './cover/apply';
import { createMessenger, messagePending } from './message/apply';
import { createTitler, titlePending } from './headline/apply';
import { createSender, deleteSubscription, listSubscriptions, pushConfigured, saveSubscription, sendToAll } from './push';
import { deliverDueReminders } from './reminders';
import { loadSettings } from './settings';
import { sortCapture, sortPending } from './sort/apply';
import { createListener } from './sort/misheard';
import { createSorter } from './sort/llm';
import { sync } from './sync';
import { createTidier, tidyPending } from './tidy/apply';
import { usageReport } from './usage';
import { testPayload } from '../../shared/src/notify';
import type { Settings } from '../../shared/src/settings';
import { parseSyncRequest } from '../../shared/src/validate';

const MAX_BODY_BYTES = 2_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = Record<string, unknown>;

async function readJson(request: Request): Promise<Body | Response> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: 'too_large' }, 413);
  try {
    const body: unknown = text ? JSON.parse(text) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'invalid body' }, 400);
    return body as Body;
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
}

async function health(env: Env): Promise<Response> {
  let schema: string | null = null;
  try {
    const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'schema'").first<{ value: string }>();
    schema = row?.value ?? null;
  } catch (err) {
    console.error('health: database check failed', err);
  }
  const db = schema ? 'ok' : 'error';
  return json({
    ok: db === 'ok',
    service: 'unforget',
    version: env.VERSION ?? 'dev',
    time: new Date().toISOString(),
    db,
    schema,
    tokenConfigured: Boolean(env.APP_TOKEN),
    pushConfigured: pushConfigured(env),
    llmConfigured: Boolean(env.ANTHROPIC_API_KEY),
  });
}

/**
 * How long a sync request waits for the sorter before answering with provisional items. At most
 * 8.5 seconds for a short recording with a misheard word in it: its words are checked first.
 */
const INLINE_SORT_MS = 3500;
const INLINE_SORT_MAX = 3;
const CRON_SORT_MS = 20_000;
const CRON_SORT_MAX = 3;
/** Titles for long thoughts: a few inside the sync request, the rest on the cron. */
const INLINE_TITLE_MS = 2500;
const INLINE_TITLE_MAX = 3;
const CRON_TITLE_MS = 15_000;
const CRON_TITLE_MAX = 5;
/** Cover titles for private items: the same, alongside the short titles. */
const INLINE_COVER_MS = 2500;
const INLINE_COVER_MAX = 3;
const CRON_COVER_MS = 15_000;
const CRON_COVER_MAX = 5;
const INLINE_MESSAGE_MS = 2500;
const INLINE_MESSAGE_MAX = 3;
const CRON_MESSAGE_MS = 15_000;
const CRON_MESSAGE_MAX = 5;
/** Long recordings. Once a sync request has been answered, Cloudflare gives what is left 30 seconds. */
const AFTER_SYNC_TIDY_MS = 20_000;
const CRON_TIDY_MS = 60_000;
const CRON_TIDY_MAX = 2;

/** The settings, when the model may be used at all ("Sort captures automatically" on, key set). */
async function modelSettings(env: Env): Promise<Settings | null> {
  if (!env.ANTHROPIC_API_KEY) return null;
  const settings = await loadSettings(env.DB);
  return settings.llm.enabled ? settings : null;
}

async function handleSync(request: Request, env: Env, ctx: ExecutionContext | undefined): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const now = new Date();
  const parsed = parseSyncRequest(body, now);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  let response = await sync(env.DB, parsed.value, now);

  // Only a request that brought changes can have anything to sort or title.
  const settings = parsed.value.captures.length || parsed.value.items.length ? await modelSettings(env) : null;
  let changed = false;
  // Sort brand-new captures now, so the answer already holds the real items. If the
  // model is slow the request answers with the provisional ones and the cron finishes the job.
  const fresh = parsed.value.captures.filter((c) => !c.deletedAt).slice(0, INLINE_SORT_MAX);
  if (settings && fresh.length) {
    const deps = { db: env.DB, sorter: createSorter(env), listener: createListener(env), settings, now };
    const outcomes = await Promise.all(
      fresh.map((c) =>
        sortCapture(deps, c.id, INLINE_SORT_MS).catch((err) => {
          console.error('inline sort', err);
          return 'failed' as const;
        }),
      ),
    );
    changed ||= outcomes.includes('sorted');
  }
  // Then give a new long thought its short title and a new private item its cover title, at
  // the same time, so they arrive in the same answer.
  if (settings) {
    const [titles, covers, messages] = await Promise.all([
      titlePending({ db: env.DB, titler: createTitler(env), settings, now }, INLINE_TITLE_MAX, INLINE_TITLE_MS).catch((err) => {
        console.error('inline titles', err);
        return null;
      }),
      coverPending({ db: env.DB, coverer: createCoverer(env), settings, now }, INLINE_COVER_MAX, INLINE_COVER_MS).catch((err) => {
        console.error('inline covers', err);
        return null;
      }),
      messagePending({ db: env.DB, messenger: createMessenger(env), settings, now }, INLINE_MESSAGE_MAX, INLINE_MESSAGE_MS).catch((err) => {
        console.error('inline messages', err);
        return null;
      }),
    ]);
    changed ||= Boolean(titles?.titled) || Boolean(covers?.covered) || Boolean(messages?.written);
  }
  // A long recording is tidied up once the phone has its answer; the phone asks again for it.
  if (settings && ctx && fresh.some((c) => c.spoken)) {
    ctx.waitUntil(
      tidyPending({ db: env.DB, tidier: createTidier(env), titler: createTitler(env), settings, now: new Date() }, 1, AFTER_SYNC_TIDY_MS, true).catch((err) => console.error('tidy after sync', err)),
    );
  }
  if (changed) response = await sync(env.DB, { since: parsed.value.since, captures: [], items: [], settings: null }, now);
  // A reminder that was already due when it arrived (the phone was offline) goes
  // out right away instead of waiting for the next cron minute.
  const stamp = now.toISOString();
  if (ctx && pushConfigured(env) && parsed.value.items.some((i) => i.remindAt && i.remindAt <= stamp && i.status === 'open')) {
    ctx.waitUntil(deliverDueReminders(env.DB, createSender(env), now).catch((err) => console.error('deliver after sync', err)));
  }
  return json(response);
}

function validSubscription(body: Body): { endpoint: string; p256dh: string; auth: string } | null {
  const keys = body.keys as Body | undefined;
  const { endpoint } = body;
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 2000) return null;
  if (!keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  if (keys.p256dh.length > 200 || keys.auth.length > 100) return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

async function handleSubscribe(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const sub = validSubscription(body);
  if (!sub) return json({ error: 'invalid subscription' }, 400);
  const label = typeof body.label === 'string' ? body.label.slice(0, 60) : null;
  await saveSubscription(env.DB, sub, label, new Date());
  return json({ ok: true });
}

async function handleUnsubscribe(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  if (typeof body.endpoint !== 'string') return json({ error: 'invalid endpoint' }, 400);
  await deleteSubscription(env.DB, body.endpoint);
  return json({ ok: true });
}

async function handleTestPush(env: Env): Promise<Response> {
  if (!pushConfigured(env)) return json({ error: 'push_not_configured' }, 503);
  const now = new Date();
  const subs = await listSubscriptions(env.DB);
  const results = await sendToAll(env.DB, createSender(env), subs, testPayload(now, await loadSettings(env.DB)), now);
  return json({
    devices: subs.length,
    delivered: results.filter((r) => r.ok).length,
    errors: results.filter((r) => !r.ok).map((r) => r.error ?? 'failed'),
  });
}

async function handleAction(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  if (typeof body.action !== 'string') return json({ error: 'invalid action' }, 400);
  const result = await applyAction(env.DB, id.toLowerCase(), body.action, new Date(), await loadSettings(env.DB));
  return result.ok ? json({ ok: true, item: result.item }) : json({ error: result.error }, result.status);
}

async function route(request: Request, env: Env, ctx: ExecutionContext | undefined): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const { method } = request;

  if (method === 'OPTIONS') return new Response(null, { status: 204 });

  // Public: no secrets, used by the smoke test and uptime checks.
  if (pathname === '/health' && method === 'GET') return health(env);

  // Everything else requires the bearer token.
  if (!(await isAuthorized(request, env))) return json({ error: 'unauthorized' }, 401);

  if (pathname === '/v1/ping' && method === 'GET') return json({ ok: true });
  if (pathname === '/v1/sync' && method === 'POST') return handleSync(request, env, ctx);

  // "Clean up now" in the settings screen: the nightly job, on demand.
  if (pathname === '/v1/cleanup' && method === 'POST') return json({ archived: await runFading(env.DB, await loadSettings(env.DB), new Date()) });
  if (pathname === '/v1/usage' && method === 'GET') return json(await usageReport(env.DB, await loadSettings(env.DB), new Date()));

  if (pathname === '/v1/push/key' && method === 'GET') {
    return env.VAPID_PUBLIC_KEY ? json({ publicKey: env.VAPID_PUBLIC_KEY }) : json({ error: 'push_not_configured' }, 503);
  }
  if (pathname === '/v1/push/subscribe' && method === 'POST') return handleSubscribe(request, env);
  if (pathname === '/v1/push/unsubscribe' && method === 'POST') return handleUnsubscribe(request, env);
  if (pathname === '/v1/push/test' && method === 'POST') return handleTestPush(env);

  const action = /^\/v1\/items\/([^/]+)\/action$/.exec(pathname);
  if (action?.[1] && method === 'POST') {
    return UUID.test(action[1]) ? handleAction(request, env, action[1]) : json({ error: 'not_found' }, 404);
  }

  return json({ error: 'not_found' }, 404);
}

/** Everything that runs on the per-minute cron. */
export async function runCron(env: Env, now: Date): Promise<void> {
  // Reminders first: they are time-critical, sorting is not.
  if (pushConfigured(env)) {
    const report = await deliverDueReminders(env.DB, createSender(env), now);
    if (report.due) console.log('reminders', JSON.stringify(report));
  }
  const ai = await modelSettings(env);
  if (ai) {
    const tally = await sortPending({ db: env.DB, sorter: createSorter(env), listener: createListener(env), settings: ai, now }, CRON_SORT_MAX, CRON_SORT_MS);
    if (tally.sorted || tally.failed || tally.capped) console.log('sorting', JSON.stringify(tally));
    const titles = await titlePending({ db: env.DB, titler: createTitler(env), settings: ai, now }, CRON_TITLE_MAX, CRON_TITLE_MS);
    if (titles.titled || titles.failed || titles.capped) console.log('titles', JSON.stringify(titles));
    const covers = await coverPending({ db: env.DB, coverer: createCoverer(env), settings: ai, now }, CRON_COVER_MAX, CRON_COVER_MS);
    if (covers.covered || covers.failed || covers.capped) console.log('covers', JSON.stringify(covers));
    const messages = await messagePending({ db: env.DB, messenger: createMessenger(env), settings: ai, now }, CRON_MESSAGE_MAX, CRON_MESSAGE_MS);
    if (messages.written || messages.failed || messages.capped) console.log('messages', JSON.stringify(messages));
  }
  // The two once-a-day jobs. Each is one cheap lookup on every other minute.
  const settings = await loadSettings(env.DB);
  if (pushConfigured(env)) {
    const digest = await digestIfDue(env.DB, createSender(env), settings, now);
    if (digest !== 'not-due' && digest !== 'already-sent') console.log('digest', digest);
  }
  const archived = await nightlyIfDue(env.DB, settings, now);
  if (archived !== null) console.log('nightly clean-up archived', archived);
  // Last, because a very long recording takes a few minutes.
  if (ai) {
    const tidied = await tidyPending({ db: env.DB, tidier: createTidier(env), titler: createTitler(env), settings: ai, now }, CRON_TIDY_MAX, CRON_TIDY_MS);
    if (tidied.tidied || tidied.failed || tidied.capped) console.log('tidying', JSON.stringify(tidied));
  }
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env, ctx);
    } catch (err) {
      console.error('unhandled', err);
      response = json({ error: 'internal' }, 500);
    }
    return withHeaders(response, corsHeaders(request, env));
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const run = runCron(env, new Date(controller.scheduledTime));
    ctx.waitUntil(run); // a failure shows in Cloudflare's list of past runs
    await run; // keeps the run alive for up to 15 minutes, not just 30 seconds
  },
} satisfies ExportedHandler<Env>;

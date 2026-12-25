// Which sets a run with the real AI does, and what it may cost. Used by .github/workflows/eval.yml;
// evals/budget.ts holds the run to it.
//
// A run started with a label ("eval sorting" on a pull request, which is how Claude does it) stops
// at 5 cents, and all of those together at 10 cents in 24 hours. Only a run that Jesse starts by
// hand in the Actions tab can cost more, if he fills in more.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SETS = ['sorting', 'heard', 'titles', 'covers', 'messages', 'tidy', 'later', 'ask', 'photos', 'repeats', 'sentences'];
export const RUN_CENTS = 5;
export const DAY_CENTS = 10;
/** Too little to find anything out with. */
const LEAST_CENTS = 0.5;

/** The sets named in a label ("eval titles covers") or filled in by hand. */
export function setsIn(text) {
  const words = text.toLowerCase().split(/[\s,]+/).filter((w) => w && w !== 'eval');
  const unknown = words.filter((w) => !SETS.includes(w));
  if (unknown.length) throw new Error(`There is no set called ${unknown.join(' or ')}. The sets are: ${SETS.join(', ')}.`);
  if (!words.length) throw new Error(`Say which sets to run, for example with the label "eval sorting". The sets are: ${SETS.join(', ')}.`);
  return [...new Set(words)];
}

/** The results of a run are kept under a name that says what it cost, so the next run can add it up. */
export const resultsName = (cents, byHand) => `eval-${byHand ? 'by-hand-' : ''}${cents.toFixed(2)}-cents`;

/** What the runs started with a label cost in the 24 hours before `now`, in cents. */
export function spentBefore(artifacts, now) {
  const since = now.getTime() - 24 * 3_600_000;
  return artifacts
    .filter((a) => Date.parse(a.created_at) > since)
    .reduce((sum, a) => sum + Number(/^eval-(\d+\.\d+)-cents$/.exec(a.name)?.[1] ?? 0), 0);
}

/** What a run may cost, in cents. Throws when there is too little left for today. */
export function limitFor({ byHand, asked, spent }) {
  if (byHand) {
    const cents = Number(asked);
    if (!(cents > 0 && cents <= 100)) throw new Error('Fill in a number of cents between 0 and 100.');
    return cents;
  }
  const left = Math.min(RUN_CENTS, DAY_CENTS - spent);
  if (left < LEAST_CENTS) throw new Error(`Tests with the real AI cost ${spent.toFixed(1)} cents in the last 24 hours, and ${DAY_CENTS} is the limit. Wait, or ask Jesse.`);
  return left;
}

async function plan(env) {
  const byHand = env.BY_HAND === 'true';
  const sets = setsIn(env.ASKED ?? '');
  const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/artifacts?per_page=100`, { headers: { authorization: `Bearer ${env.GH_TOKEN}` } });
  // When nobody knows what was spent, nothing more is.
  if (!response.ok) throw new Error(`Could not see what earlier runs cost: GitHub answered ${response.status}.`);
  const spent = spentBefore((await response.json()).artifacts, new Date());
  const limit = limitFor({ byHand, asked: env.CENTS, spent });
  console.log(`Sets: ${sets.join(', ')}. At most ${limit.toFixed(2)} cents; earlier runs cost ${spent.toFixed(2)} in the last 24 hours.`);
  appendFileSync(env.GITHUB_ENV, [`EVAL_FILES=${sets.map((s) => `evals/${s}.eval.ts`).join(' ')}`, `EVAL_LIMIT_CENTS=${limit}`, `EVAL_SPENT_CENTS=${spent}`, ''].join('\n'));
}

function done(env) {
  if (!existsSync('evals/out/cost.json')) return; // nothing was asked
  const cost = JSON.parse(readFileSync('evals/out/cost.json', 'utf8'));
  const byHand = env.BY_HAND === 'true';
  const cents = cost.usd * 100;
  const day = byHand ? '' : ` Today ${(Number(env.EVAL_SPENT_CENTS) + cents).toFixed(1)} of ${DAY_CENTS}.`;
  const line = `This run cost ${cents.toFixed(1)} cents (at most ${Number(env.EVAL_LIMIT_CENTS).toFixed(1)}), for ${cost.calls} questions to the AI.${day}`;
  console.log(line);
  writeFileSync('evals/out/zz-cost.md', `\n${line}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `\n${line}\n`);
  appendFileSync(env.GITHUB_OUTPUT, `name=${resultsName(cents, byHand)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    if (process.argv[2] === 'plan') await plan(process.env);
    else done(process.env);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

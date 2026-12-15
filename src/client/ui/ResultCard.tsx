import type { District } from '../../shared/districts.ts';
import { DISTRICTS, DISTRICT_INFO } from '../../shared/districts.ts';
import { msUntilNextNight } from '../../shared/dates.ts';
import type { NightResult, Session } from '../../shared/api.ts';
import type { Night } from './useNight.ts';
import { Button, Icon, Sparks, StreakChip } from './Chrome.tsx';

type ActionState = 'idle' | 'busy' | 'done' | 'failed';

type Bucket = {
  readonly label: string;
  readonly count: number;
  readonly mine: boolean;
  readonly par: boolean;
};

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** A one-line verdict in the keeper's voice. The sparks already carry the score. */
function headline(result: NightResult): string {
  if (result.sparks === 3) return 'Right on par. The keeper tips his hat.';
  if (result.sparks === 2) return 'A steady hand. A few extra turns.';
  return result.hints > 0
    ? 'Lit with a little help. Tomorrow, trust your own eye.'
    : 'Lit at last. Every lamp counts.';
}

/** What the sparks mean, in one line, so the score explains itself. */
function legend(result: NightResult): string {
  if (result.sparks === 3)
    return 'Three sparks: solved at par, no restart, no hint.';
  if (result.sparks === 2)
    return 'Two sparks: solved within three turns of par.';
  return result.hints > 0
    ? 'One spark: a hint was used.'
    : 'One spark: more than three turns over par.';
}

/** Hints and restarts used, for the small print. */
function notes(result: NightResult): string {
  return [
    result.hints > 0
      ? `${result.hints} ${result.hints === 1 ? 'hint' : 'hints'}`
      : '',
    result.resets > 0
      ? `${result.resets} ${result.resets === 1 ? 'restart' : 'restarts'}`
      : '',
  ]
    .filter(Boolean)
    .join(' and ');
}

/** How many turns the crowd needed. At most ten counts, always keeping this player's own and par. */
function turnBuckets(
  taps: Readonly<Record<string, number>>,
  mine: number,
  par: number
): Bucket[] {
  const counts = [...new Set([...Object.keys(taps).map(Number), mine, par])]
    .filter((value) => Number.isInteger(value) && value > 0)
    .sort((a, b) => a - b);
  const shown = counts.slice(0, 10);
  if (!shown.includes(mine)) shown[shown.length - 1] = mine;
  return shown
    .sort((a, b) => a - b)
    .map((value) => ({
      label: String(value),
      count: taps[String(value)] ?? 0,
      mine: value === mine,
      par: value === par,
    }));
}

/**
 * The single card a night ends on: the result, how the community did, and the
 * next thing to do. There is deliberately no second end screen.
 */
export function ResultCard({
  session,
  night,
  state,
  onShare,
  onSubscribe,
  onSignIn,
  onVote,
}: {
  readonly session: Session;
  readonly night: Night;
  readonly state: Readonly<Record<'share' | 'subscribe' | 'vote', ActionState>>;
  readonly onShare: () => void;
  readonly onSubscribe: () => void;
  readonly onSignIn: () => void;
  readonly onVote: (district: District) => void;
}) {
  const result = night.result;
  if (!result) return null;
  const info = DISTRICT_INFO[session.district];
  const loggedIn = session.viewer.loggedIn;
  const shared = session.player?.shared ?? false;
  const myVote = session.player?.vote ?? null;
  const streak = session.player?.streak ?? 0;
  const keepers = session.community.lit;
  const buckets = turnBuckets(session.community.taps, result.taps, result.par);
  const tallest = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const counted = buckets.filter((bucket) => bucket.count > 0);
  const smallPrint = notes(result);

  return (
    <section
      className="dp-panel dp-rise mx-auto flex w-full max-w-md flex-col gap-4 p-5"
      aria-labelledby="dp_result-title"
      data-testid="dp_result-card"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-mist-500">
            Night {session.night} · {info.label}
          </p>
          <h2
            id="dp_result-title"
            className="font-display text-2xl font-bold text-cream-100"
          >
            {info.blurb}
          </h2>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Sparks count={result.sparks} />
          <p
            className="max-w-48 text-right text-xs leading-snug text-mist-500"
            data-testid="dp_result-legend"
          >
            {legend(result)}
          </p>
        </div>
      </header>

      <p
        className="font-display text-lg text-cream-100"
        data-testid="dp_result-headline"
      >
        {headline(result)}
      </p>

      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-night-800 p-3">
          <dt className="text-xs text-mist-500">Turns</dt>
          <dd
            className="font-display text-2xl font-bold text-cream-100"
            data-testid="dp_result-taps"
          >
            {result.taps}
          </dd>
        </div>
        <div className="rounded-2xl bg-night-800 p-3">
          <dt className="text-xs text-mist-500">Par</dt>
          <dd
            className="font-display text-2xl font-bold text-lamp-300"
            data-testid="dp_result-par"
          >
            {result.par}
          </dd>
        </div>
        <div className="rounded-2xl bg-night-800 p-3">
          <dt className="text-xs text-mist-500">Streak</dt>
          <dd className="flex h-9 items-center justify-center">
            {loggedIn ? (
              <StreakChip streak={streak} testId="dp_result-streak" />
            ) : (
              <span className="text-xs text-mist-500">sign in</span>
            )}
          </dd>
        </div>
      </dl>

      {(result.lastStop > 0 || smallPrint) && (
        <p
          className="rounded-2xl bg-night-800 px-4 py-3 text-sm text-mist-300"
          data-testid="dp_result-notes"
        >
          {result.lastStop > 0 && (
            <>
              Your last stop was the{' '}
              <span className="font-semibold text-cream-100">
                {DISTRICT_INFO[session.district].stops[result.lastStop - 1] ??
                  `stop ${result.lastStop}`}
              </span>
              .
            </>
          )}
          {result.lastStop > 0 && smallPrint && ' '}
          {smallPrint && <span className="text-mist-500">({smallPrint})</span>}
        </p>
      )}

      <div
        className="rounded-2xl bg-night-800 p-4"
        data-testid="dp_result-community"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-widest text-mist-500">
            Tonight in {session.townName}
          </h3>
          <span
            className="text-xs text-mist-500"
            data-testid="dp_result-keepers"
          >
            {keepers} {keepers === 1 ? 'keeper' : 'keepers'} lit
          </span>
        </div>
        <div
          className="mt-3 flex h-24 items-end gap-1.5"
          role="img"
          aria-label={
            counted.length === 0
              ? 'No other results yet tonight'
              : `Turns needed tonight: ${counted.map((bucket) => `${bucket.count} ${bucket.count === 1 ? 'player' : 'players'} in ${bucket.label}`).join(', ')}`
          }
        >
          {buckets.map((bucket) => (
            <div
              key={bucket.label}
              className="flex min-w-0 flex-1 flex-col items-center gap-1"
              data-testid={`dp_result-bucket-${bucket.label}`}
            >
              <span className="text-xs font-semibold text-mist-300">
                {bucket.count > 0 ? bucket.count : ''}
              </span>
              <div
                className="w-full rounded-t-md"
                style={{
                  height: `${Math.max(0.5, (bucket.count / tallest) * 3.5)}rem`,
                  background: bucket.mine
                    ? 'var(--color-lamp-400)'
                    : 'var(--color-night-700)',
                }}
              />
              <span
                className={`text-xs leading-tight ${bucket.mine ? 'font-bold text-lamp-300' : 'text-mist-500'}`}
              >
                {bucket.label}
                {bucket.par ? ' par' : ''}
              </span>
            </div>
          ))}
        </div>
        {counted.length === 0 && (
          <p className="mt-2 text-xs text-mist-500">
            First result tonight. The chart fills in as others light the town.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {night.unsaved && (
          <Button
            testId="dp_result-retry-click"
            variant="primary"
            onClick={night.retrySave}
          >
            Save my result
          </Button>
        )}
        {loggedIn ? (
          <Button
            testId="dp_result-share-click"
            variant="primary"
            onClick={onShare}
            disabled={
              shared || state.share === 'busy' || state.share === 'done'
            }
          >
            <Icon name="share" />
            {shared || state.share === 'done'
              ? 'Shared to the thread'
              : 'Post my result to the thread'}
          </Button>
        ) : (
          <>
            <Button
              testId="dp_result-signin-click"
              variant="primary"
              onClick={onSignIn}
            >
              Sign in to save this result
            </Button>
            <p className="text-center text-xs text-mist-500">
              It is kept on this device until you sign in, and starts a streak
              once saved.
            </p>
          </>
        )}
        {state.share === 'failed' && (
          <p className="text-center text-xs text-flame-500" role="alert">
            That did not post. Try again in a moment.
          </p>
        )}
      </div>

      <section
        className="rounded-2xl bg-night-800 p-4"
        aria-labelledby="dp_result-vote-title"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h3
            id="dp_result-vote-title"
            className="text-xs font-semibold uppercase tracking-widest text-mist-500"
          >
            Light tomorrow
          </h3>
          <span
            className="text-xs text-mist-500"
            data-testid="dp_result-countdown"
          >
            Next night in {clock(msUntilNextNight(new Date()))}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {DISTRICTS.map((district) => {
            const picked = myVote === district;
            const votes = session.community.votes[district];
            return (
              <button
                key={district}
                type="button"
                data-testid={`dp_result-vote-${district}-click`}
                aria-pressed={picked}
                disabled={!loggedIn || myVote !== null || state.vote === 'busy'}
                onClick={() => onVote(district)}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-center transition-colors disabled:cursor-default ${
                  picked
                    ? 'bg-lamp-400 text-night-950'
                    : 'bg-night-900 text-cream-100'
                } ${myVote !== null && !picked ? 'opacity-60' : ''}`}
              >
                <span className="text-lg" aria-hidden="true">
                  {district === 'harbor'
                    ? '⚓'
                    : district === 'oldtown'
                      ? '🕰'
                      : '🔭'}
                </span>
                <span className="text-xs font-bold leading-tight">
                  {DISTRICT_INFO[district].label.replace('The ', '')}
                </span>
                <span
                  className={`text-xs ${picked ? 'text-night-900' : 'text-mist-500'}`}
                >
                  {votes} {votes === 1 ? 'vote' : 'votes'}
                </span>
              </button>
            );
          })}
        </div>
        {!loggedIn && (
          <p className="mt-2 text-xs text-mist-500">Sign in to cast a vote.</p>
        )}
      </section>

      {loggedIn && (
        <div className="flex justify-center">
          <Button
            testId="dp_result-subscribe-click"
            onClick={onSubscribe}
            disabled={state.subscribe === 'busy' || state.subscribe === 'done'}
          >
            <Icon name="join" />
            {state.subscribe === 'done' ? 'Joined' : 'Join the community'}
          </Button>
        </div>
      )}
    </section>
  );
}

// Runs before every other import: proof that this entry point was downloaded
// and started at all. Must stay first.
import { beacon } from './ui/beacon.ts';
import './index.css';

beacon('game');

import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { District } from '../shared/districts.ts';
import { DISTRICT_INFO } from '../shared/districts.ts';
import type { Session } from '../shared/api.ts';
import { api } from './ui/api.ts';
import { Board } from './ui/Board.tsx';
import {
  Button,
  Icon,
  SoundToggle,
  StreakChip,
  Wordmark,
} from './ui/Chrome.tsx';
import { platform, report, watchPage } from './ui/platform.ts';
import { ResultCard } from './ui/ResultCard.tsx';
import { sound } from './ui/sound.ts';
import { Town } from './ui/Town.tsx';
import { useNight } from './ui/useNight.ts';

type ActionState = 'idle' | 'busy' | 'done' | 'failed';
type Screen =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly session: Session };

/** The "how to play" line grows as the player needs it. */
const INTRO_STEPS = [
  'Tap a loose mirror to turn the beam.',
  'Light every lamp. The numbers show the route the light wants to take.',
  'Beat par if you can. Locked mirrors never move.',
];

function Loading() {
  return (
    <main
      className="flex min-h-full flex-col items-center justify-center gap-4 p-6"
      data-testid="dp_game-loading"
    >
      <Wordmark className="text-2xl" />
      <p className="text-sm text-mist-500">Lighting the lantern…</p>
    </main>
  );
}

function Failure({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <main
      className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center"
      data-testid="dp_game-error"
    >
      <Wordmark className="text-2xl" />
      <p className="max-w-sm text-sm text-mist-300">{message}</p>
      <Button testId="dp_game-error-retry" variant="primary" onClick={onRetry}>
        Try again
      </Button>
    </main>
  );
}

function Game({ session: initial }: { readonly session: Session }) {
  // The board starts from the first session; community numbers refresh after a solve.
  const [latest, setLatest] = useState<Session>(initial);
  const refresh = useCallback(() => {
    api.session().then(setLatest, () => undefined);
  }, []);
  const night = useNight(initial, refresh);
  const [muted, setMuted] = useState(sound.muted);
  const [introStep, setIntroStep] = useState(0);
  const [actions, setActions] = useState<
    Readonly<Record<'share' | 'subscribe' | 'vote', ActionState>>
  >({ share: 'idle', subscribe: 'idle', vote: 'idle' });
  const info = DISTRICT_INFO[latest.district];
  const toggleSound = useCallback(
    () => setMuted(sound.setMuted(!muted)),
    [muted]
  );

  const act = useCallback(
    async (
      key: 'share' | 'subscribe' | 'vote',
      work: () => Promise<void>,
      after?: () => void
    ) => {
      setActions((current) => ({ ...current, [key]: 'busy' }));
      void report(`action-${key}-start`);
      try {
        await work();
        setActions((current) => ({ ...current, [key]: 'done' }));
        void report(`action-${key}-done`);
        after?.();
      } catch (error) {
        setActions((current) => ({ ...current, [key]: 'failed' }));
        void report(`action-${key}-failed`, {
          detail: error instanceof Error ? error.message : String(error),
        });
        platform.toast(
          error instanceof Error ? error.message : 'That did not work just now'
        );
      }
    },
    []
  );

  const onShare = useCallback(() => {
    if (actions.share === 'idle' || actions.share === 'failed') {
      void act('share', () => api.share(), refresh);
    }
  }, [actions.share, act, refresh]);

  const onSubscribe = useCallback(() => {
    if (actions.subscribe === 'idle' || actions.subscribe === 'failed') {
      void act('subscribe', () => api.subscribe());
    }
  }, [actions.subscribe, act]);

  const onVote = useCallback(
    (district: District) => {
      if (actions.vote === 'idle' || actions.vote === 'failed') {
        void act(
          'vote',
          async () => {
            await api.vote(district);
          },
          refresh
        );
      }
    },
    [actions.vote, act, refresh]
  );

  // After a night is recorded only the result holds the player's real turn count.
  const turns = night.result?.taps ?? night.moves.length;
  const { tap } = night;

  // Once the board is on screen, its real size is reported: this is what tells
  // a board that rendered too small or got covered apart from a logic bug.
  const boardReported = useRef(false);
  useEffect(() => {
    if (boardReported.current) return;
    const frame = requestAnimationFrame(() => {
      boardReported.current = true;
      void report('board-rendered', {
        detail: `night ${latest.night}, turns ${turns}, lamps ${night.lit.length}/${night.lamps}, solved ${night.solved}`,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [latest.night, turns, night.lit.length, night.lamps, night.solved]);

  const lampsLit = night.lit.length;
  const lampsTotal = night.lamps;
  const moveCount = night.moves.length;
  const onMirrorTap = useCallback(
    (index: number) => {
      if (introStep === 0) setIntroStep(1);
      tap(index);
      void report('mirror-tap', {
        detail: `cell ${index}, loose ${night.board.cells[index]?.t === 'mirror'}, lamps ${lampsLit}/${lampsTotal}, turns ${moveCount}`,
      });
    },
    [introStep, tap, night.board.cells, lampsLit, lampsTotal, moveCount]
  );

  // Phones and tablets stack the result under the board. Wide screens get two
  // columns, so the result is visible beside the board without scrolling.
  const wide =
    night.result !== null
      ? 'lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,28rem)_minmax(0,24rem)] lg:items-start lg:justify-center lg:gap-x-10'
      : '';
  const column = night.result !== null ? 'lg:col-start-1' : '';
  const spanning = night.result !== null ? 'lg:col-span-2' : '';

  return (
    <main
      className={`relative mx-auto flex min-h-full w-full max-w-lg flex-col gap-3 px-4 pb-6 pt-3 ${wide}`}
      data-testid="dp_game-screen"
    >
      <header className={`flex items-center justify-between gap-2 ${spanning}`}>
        <div className="flex min-w-0 flex-col">
          <Wordmark className="text-lg" />
          <p
            className="text-xs text-mist-500"
            data-testid="dp_game-night-label"
          >
            Night {latest.night} · {info.label}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {latest.viewer.loggedIn && (
            <StreakChip
              streak={latest.player?.streak ?? 0}
              testId="dp_game-streak"
            />
          )}
          <SoundToggle
            muted={muted}
            onToggle={toggleSound}
            testId="dp_game-sound-toggle"
          />
        </div>
      </header>

      <section
        className={`relative overflow-hidden rounded-3xl border border-[color-mix(in_srgb,var(--color-mist-300)_16%,transparent)] ${column}`}
        aria-label="Tonight's puzzle"
        data-testid="dp_game-stage"
      >
        <Town
          district={latest.district}
          lit={night.lit.length}
          lamps={night.lamps}
          className="absolute inset-0 h-full w-full"
          testId="dp_game-town"
        />
        {/* Little side padding on phones: every pixel of width makes the mirrors easier to tap. */}
        <div className="relative px-1 pb-3 pt-[22%] sm:px-3 sm:pb-4 lg:pt-10">
          <div className="relative mx-auto w-full max-w-[26rem]">
            {/* The mirror count and par sit above the board like a shop sign. */}
            <div className="mb-2 flex items-center justify-between rounded-full bg-night-950/70 px-3 py-1.5 backdrop-blur-sm">
              <span className="text-xs font-semibold text-mist-300">
                <span
                  className="font-display text-base font-bold text-cream-100"
                  data-testid="dp_game-turns"
                >
                  {turns}
                </span>{' '}
                {turns === 1 ? 'turn' : 'turns'}
              </span>
              <span className="text-xs font-semibold text-mist-300">
                par{' '}
                <span
                  className="font-display text-base font-bold text-lamp-300"
                  data-testid="dp_game-par"
                >
                  {night.par}
                </span>
              </span>
              <span className="text-xs font-semibold text-mist-300">
                <span
                  className="font-display text-base font-bold text-cream-100"
                  data-testid="dp_game-lamps"
                >
                  {night.lit.length}/{night.lamps}
                </span>{' '}
                lamps
              </span>
            </div>
            <Board
              board={night.board}
              district={latest.district}
              flips={night.flips}
              beam={night.beam}
              lit={night.lit}
              hinted={night.hinted}
              onMirrorTap={onMirrorTap}
            />
          </div>
        </div>
      </section>

      <p
        className={`min-h-10 text-center text-sm text-mist-300 ${column}`}
        data-testid="dp_game-intro"
      >
        {night.solved
          ? 'Every lamp is lit.'
          : INTRO_STEPS[Math.min(introStep, INTRO_STEPS.length - 1)]}
      </p>

      {!night.solved && (
        <div className="flex items-center justify-center gap-2">
          <Button
            testId="dp_game-hint-click"
            onClick={night.hint}
            className="min-w-28"
          >
            <Icon name="hint" />
            Hint
          </Button>
          <Button
            testId="dp_game-reset-click"
            onClick={night.reset}
            className="min-w-28"
            disabled={night.moves.length === 0}
          >
            <Icon name="reset" />
            Start over
          </Button>
        </div>
      )}

      {night.result && (
        <div className="lg:col-start-2 lg:row-start-2 lg:row-span-2">
          <ResultCard
            session={latest}
            night={night}
            state={actions}
            onShare={onShare}
            onSubscribe={onSubscribe}
            onSignIn={() => platform.login()}
            onVote={onVote}
          />
        </div>
      )}

      {night.unsaved && !night.result && (
        <p className="text-center text-xs text-flame-500" role="alert">
          The town is lit, but the result could not be saved yet.
        </p>
      )}

      <footer
        className={`mt-auto flex flex-wrap items-center justify-center gap-x-3 px-2 pt-2 text-center text-xs leading-snug text-mist-500 ${spanning}`}
      >
        <span>One night, one town, everyone gets the same board.</span>
        {latest.supportUrl !== null && (
          <button
            type="button"
            data-testid="dp_game-report-click"
            className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-cream-100"
            onClick={() => {
              if (latest.supportUrl !== null)
                platform.openLink(latest.supportUrl);
            }}
          >
            Report a problem
          </button>
        )}
      </footer>
    </main>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });

  // Errors and page geometry end up in the server log, so a broken session on
  // Reddit can be read there instead of guessed at.
  useEffect(() => {
    watchPage('game');
    void report('game-loaded');
  }, []);

  // Fetches the night; state only changes when the request answers.
  const fetchNight = useCallback(() => {
    api
      .session()
      .then((session) => {
        setScreen({ kind: 'ready', session });
        void report('game-session-ok', {
          entry: 'game',
          detail: `district ${session.district}, board ${session.puzzle.board.size}, par ${session.puzzle.par}`,
        });
      })
      .catch((error: unknown) => {
        void report('game-session-failed', {
          entry: 'game',
          detail: error instanceof Error ? error.message : String(error),
        });
        setScreen({
          kind: 'error',
          message:
            error instanceof Error
              ? error.message
              : 'The night could not be loaded.',
        });
      });
  }, []);

  // "Try again" is a player action, so resetting to the loading screen belongs to it.
  const retry = useCallback(() => {
    setScreen({ kind: 'loading' });
    fetchNight();
  }, [fetchNight]);

  useEffect(() => {
    fetchNight();
  }, [fetchNight]);

  if (screen.kind === 'loading') return <Loading />;
  if (screen.kind === 'error')
    return <Failure message={screen.message} onRetry={retry} />;
  return (
    <Game
      key={screen.session.postId ?? screen.session.date}
      session={screen.session}
    />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

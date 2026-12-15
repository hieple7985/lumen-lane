// Runs before every other import: proof that this entry point was downloaded
// and started at all. Must stay first.
import { beacon } from './ui/beacon.ts';
import './index.css';

beacon('splash');

import { StrictMode, useCallback, useEffect, useState } from 'react';
import type { MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from '../shared/api.ts';
import { DISTRICT_INFO } from '../shared/districts.ts';
import { api } from './ui/api.ts';
import { StreakChip, Wordmark } from './ui/Chrome.tsx';
import { platform, report, watchPage } from './ui/platform.ts';
import { Town } from './ui/Town.tsx';

type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'ready'; readonly session: Session };

/**
 * The inline view shown in the feed. It only has one job: look inviting and
 * hand the tap over to the expanded game. It never scrolls and never traps a
 * swipe, so the feed keeps moving under the thumb.
 */
export function Splash() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    watchPage('splash');
    void report('splash-loaded');
  }, []);

  useEffect(() => {
    let active = true;
    api
      .session()
      .then((session) => {
        if (!active) return;
        setState({ kind: 'ready', session });
        void report('splash-ready', {
          detail: `embedded ${platform.embedded}`,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        void report('splash-session-failed', {
          detail: error instanceof Error ? error.message : String(error),
        });
        setState({ kind: 'missing' });
      });
    return () => {
      active = false;
    };
  }, []);

  // Must run inside the tap: expanding needs a trusted user gesture, so it is
  // the very first thing the handler does. Nothing that touches the network
  // may come before it, or Reddit can treat the gesture as no longer trusted.
  const play = useCallback((event: MouseEvent<HTMLElement>) => {
    const opened = platform.expand(event, 'game', 'Lumen Lane');
    if (!opened) window.location.assign('./game.html');
    // Reporting happens after the gesture was used, never before.
    void report(opened ? 'splash-expanded' : 'splash-fell-back', {
      detail: `embedded ${platform.embedded}`,
    });
  }, []);

  const session = state.kind === 'ready' ? state.session : undefined;
  const info = session ? DISTRICT_INFO[session.district] : undefined;
  const lamps = session
    ? session.puzzle.board.cells
        .split('')
        .filter((code) => code >= '1' && code <= '9').length
    : 0;
  // A returning player sees the town they already lit; everyone else sees it dark.
  const litFraction = session?.player?.result ? 1 : 0;
  const intro =
    'Every night a town goes dark. Turn the mirrors, light every lamp in stop order.';

  return (
    <main
      className="relative flex h-full min-h-56 w-full flex-col overflow-hidden"
      data-testid="dp_splash-screen"
    >
      <Town
        district={session?.district ?? 'harbor'}
        lit={litFraction === 1 ? lamps : 0}
        lamps={lamps || 1}
        litFraction={litFraction}
        className="absolute inset-0 h-full w-full"
        testId="dp_splash-town"
      />
      <div className="relative flex flex-1 flex-col justify-between gap-3 p-4">
        <header className="flex items-start justify-between gap-2">
          <Wordmark className="text-xl" />
          {session?.viewer.loggedIn && (
            <StreakChip
              streak={session.player?.streak ?? 0}
              testId="dp_splash-streak"
            />
          )}
        </header>

        <p
          className="max-w-xs text-sm text-mist-300"
          data-testid="dp_splash-tagline"
        >
          {info
            ? `Night ${session?.night} in ${session?.townName}: ${info.blurb}.`
            : intro}
        </p>

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-mist-500" data-testid="dp_splash-meta">
            {state.kind === 'loading' && 'Lighting the lantern…'}
            {state.kind === 'missing' && intro}
            {state.kind === 'ready' &&
              `${session?.community.lit ?? 0} ${session?.community.lit === 1 ? 'keeper' : 'keepers'} lit tonight · par ${session?.puzzle.par ?? 0}`}
          </p>
          <button
            type="button"
            data-testid="dp_splash-play-click"
            className="dp-button dp-button-primary shrink-0"
            onClick={play}
            disabled={!session}
          >
            {session?.player?.result ? 'See my result' : 'Play'}
          </button>
          <span className="sr-only" data-testid="dp_splash-state">
            {state.kind}
          </span>
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);

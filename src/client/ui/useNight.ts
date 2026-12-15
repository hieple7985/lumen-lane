import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NightResult, Run, Session } from '../../shared/api.ts';
import type { Board, Trace } from '../../shared/engine.ts';
import {
  isSolved,
  lampIndices,
  litLamps,
  nextHint,
  replay,
  solutionFlips,
  sparksFor,
  trace,
} from '../../shared/engine.ts';
import { decodeBoard } from '../../shared/serialize.ts';
import { api } from './api.ts';
import { journeys } from './journeys.ts';
import { sound } from './sound.ts';
import { storage } from './storage.ts';

/** Everything derived from the player's moves, recomputed on every change. */
type View = {
  readonly moves: readonly number[];
  /** Loose mirrors currently turned away from their starting orientation. */
  readonly flips: ReadonlySet<number>;
  readonly beam: Trace;
  readonly lit: readonly number[];
  readonly solved: boolean;
};

export type Night = View & {
  readonly board: Board;
  readonly par: number;
  readonly lamps: number;
  readonly resets: number;
  readonly hints: number;
  /** Loose mirror a hint is pointing at right now. */
  readonly hinted: number | null;
  readonly result: NightResult | null;
  /** The result is only on this device because it could not be saved. */
  readonly unsaved: boolean;
  readonly tap: (index: number) => void;
  readonly reset: () => void;
  readonly hint: () => void;
  readonly retrySave: () => void;
};

type State = Omit<Night, 'tap' | 'reset' | 'hint' | 'retrySave'>;

function view(board: Board, moves: readonly number[], lamps: number): View {
  const flips = new Set<number>();
  for (const move of moves) {
    if (flips.has(move)) flips.delete(move);
    else flips.add(move);
  }
  const beam = trace(board, flips);
  const lit = litLamps(board, beam);
  return { moves, flips, beam, lit, solved: lit.length === lamps };
}

/** The whole state of a night for the given moves, counters and (optional) result. */
function stateOf(
  board: Board,
  par: number,
  moves: readonly number[],
  counters: { readonly resets: number; readonly hints: number },
  result: NightResult | null
): State {
  const lamps = lampIndices(board).length;
  return {
    board,
    par,
    lamps,
    ...view(board, moves, lamps),
    resets: counters.resets,
    hints: counters.hints,
    hinted: null,
    result,
    unsaved: false,
  };
}

/** The stop number of the last lamp the beam lit, or 0 when none is lit. */
function lastStopOf(board: Board, flips: ReadonlySet<number>): number {
  const last = litLamps(board, trace(board, flips)).at(-1);
  const piece = last === undefined ? undefined : board.cells[last];
  return piece?.t === 'lamp' ? piece.n : 0;
}

/** Where the player paused last time: on the server when signed in, on this device otherwise. */
function pausedRun(session: Session): Run | null {
  if (session.player?.result) return null;
  if (session.viewer.loggedIn) {
    const progress = session.player?.progress;
    return progress
      ? {
          date: session.date,
          moves: progress.moves,
          resets: progress.resets,
          hints: progress.hints,
        }
      : null;
  }
  return storage.readRun(session.postId, 'paused');
}

/** A paused run only comes back for this night and when it still plays on its board. */
function restorable(session: Session, board: Board): Run | null {
  const saved = pausedRun(session);
  if (!saved || saved.date !== session.date) return null;
  try {
    replay(board, saved.moves);
    return saved;
  } catch {
    return null;
  }
}

/** A night a guest solved on this device. It only counts while it still solves tonight's board. */
function solvedOnDevice(session: Session, board: Board): Run | null {
  const saved = storage.readRun(session.postId, 'solved');
  if (!saved || saved.date !== session.date) return null;
  try {
    return isSolved(replay(board, saved.moves)) ? saved : null;
  } catch {
    return null;
  }
}

function start(session: Session): State {
  const board = decodeBoard(session.puzzle.board);
  const par = session.puzzle.par;
  const recorded = session.player?.result ?? null;
  if (recorded)
    return stateOf(board, par, solutionFlips(board) ?? [], recorded, recorded);

  if (!session.viewer.loggedIn) {
    // Back on a night they solved as a guest: show it finished and offer to save it.
    const guestSolve = solvedOnDevice(session, board);
    if (guestSolve) {
      const state = stateOf(board, par, guestSolve.moves, guestSolve, null);
      return { ...state, result: localResult(state, session) };
    }
  }

  const saved = restorable(session, board);
  return stateOf(
    board,
    par,
    saved?.moves ?? [],
    saved ?? { resets: 0, hints: 0 },
    null
  );
}

/** The result a solved run earns. The server recomputes all of this and has the final word. */
function localResult(state: State, session: Session): NightResult {
  return {
    date: session.date,
    taps: state.moves.length,
    par: state.par,
    sparks: sparksFor(
      state.moves.length,
      state.par,
      state.resets,
      state.hints > 0
    ),
    resets: state.resets,
    hints: state.hints,
    lastStop: lastStopOf(state.board, state.flips),
  };
}

/** All the rules of one night on screen: moves, beam, hints, saving and telemetry. */
export function useNight(initial: Session, onRecorded: () => void): Night {
  // `initial` is captured once; later session refreshes only update community numbers.
  const [first] = useState(initial);
  const [night, setNight] = useState<State>(() => start(first));
  const litCount = useRef(night.lit.length);
  const settled = useRef(night.result !== null);
  const mounted = useRef(false);

  useEffect(() => {
    journeys.ready();
    if (mounted.current) return;
    mounted.current = true;
    if (settled.current) {
      // A signed-in player's night is on the server, so a copy left by a guest
      // session is stale. A guest's copy is the only one: it stays until sign-in.
      if (first.viewer.loggedIn) storage.clearRun(first.postId, 'solved');
      return;
    }
    const guestSolve = first.viewer.loggedIn
      ? solvedOnDevice(first, night.board)
      : null;
    if (!guestSolve) {
      journeys.start();
      return;
    }
    // A guest solved this night and has now signed in. Hand the run over: the
    // server replays it and, if it still holds, records it under the account.
    api.complete(guestSolve).then(
      (outcome) => {
        storage.clearRun(first.postId, 'solved');
        settled.current = true;
        setNight((latest) =>
          stateOf(
            latest.board,
            latest.par,
            solutionFlips(latest.board) ?? [],
            outcome.result,
            outcome.result
          )
        );
        onRecorded();
      },
      () => {
        storage.clearRun(first.postId, 'solved');
        journeys.start();
      }
    );
  }, [first, night.board, onRecorded]);

  /**
   * Applies one change to the night, inside the player's own action. When that
   * change is the one that lights the last lamp the result is settled at once:
   * the state updater stays pure and the side effects run after it.
   */
  const commit = useCallback(
    (change: (current: State) => State) => {
      if (settled.current || night.solved) {
        setNight(change);
        return;
      }
      const next = change(night);
      setNight(next);
      if (!next.solved) return;
      settled.current = true;
      const run: Run = {
        date: first.date,
        moves: [...next.moves],
        resets: next.resets,
        hints: next.hints,
      };
      const result = localResult(next, first);
      sound.solve();
      journeys.finish(result.sparks);
      storage.clearRun(first.postId, 'paused');
      if (!first.viewer.loggedIn) {
        // Kept on the device until the player signs in; the server then takes it over.
        storage.writeRun(first.postId, run, 'solved');
        setNight((latest) =>
          latest === next ? { ...latest, result } : latest
        );
        return;
      }
      api.complete(run).then(
        (outcome) => {
          setNight((latest) => ({
            ...latest,
            result: outcome.result,
            unsaved: false,
          }));
          onRecorded();
        },
        () => setNight((latest) => ({ ...latest, result, unsaved: true }))
      );
    },
    [first, night, onRecorded]
  );

  // Sounds and telemetry follow what changed on screen, never the click itself.
  // The move that lights the last lamp is reported by the end event only: a
  // progress call after the journey has ended would start a stray new journey.
  useEffect(() => {
    if (night.lit.length > litCount.current) {
      sound.lamp(night.lit.length - 1);
      if (!night.solved) journeys.progress(night.lit.length, night.lamps);
    }
    litCount.current = night.lit.length;
  }, [night.lamps, night.lit.length, night.solved]);

  // Save the run so a reload continues where the player stopped.
  const { moves, resets, hints, result, solved } = night;
  useEffect(() => {
    if (result || solved || (moves.length === 0 && resets === 0 && hints === 0))
      return;
    const current: Run = { date: first.date, moves: [...moves], resets, hints };
    if (first.viewer.loggedIn) {
      const timer = window.setTimeout(() => {
        api.saveProgress(current).catch(() => undefined);
      }, 350);
      return () => window.clearTimeout(timer);
    }
    storage.writeRun(first.postId, current, 'paused');
    return undefined;
  }, [
    first.date,
    first.postId,
    first.viewer.loggedIn,
    hints,
    moves,
    resets,
    result,
    solved,
  ]);

  const tap = useCallback(
    (index: number) => {
      const piece = night.board.cells[index];
      if (!piece || piece.t !== 'mirror' || piece.locked || night.solved)
        return;
      sound.tap();
      commit((current) => ({
        ...current,
        hinted: null,
        ...view(current.board, [...current.moves, index], current.lamps),
      }));
    },
    [commit, night.board, night.solved]
  );

  const reset = useCallback(() => {
    if (night.solved) return;
    journeys.reset();
    commit((current) => ({
      ...current,
      resets: current.resets + 1,
      hinted: null,
      ...view(current.board, [], current.lamps),
    }));
  }, [commit, night.solved]);

  const hint = useCallback(() => {
    if (night.solved) return;
    const index = nextHint(replay(night.board, [...night.flips]));
    if (index === null) return;
    journeys.hint();
    commit((current) => ({
      ...current,
      hints: current.hints + 1,
      hinted: index,
    }));
  }, [commit, night.board, night.flips, night.solved]);

  // A hint fades after a few seconds so the board stays calm.
  useEffect(() => {
    if (night.hinted === null) return;
    const timer = window.setTimeout(
      () => setNight((current) => ({ ...current, hinted: null })),
      4500
    );
    return () => window.clearTimeout(timer);
  }, [night.hinted]);

  const retrySave = useCallback(() => {
    api
      .complete({
        date: first.date,
        moves: [...night.moves],
        resets: night.resets,
        hints: night.hints,
      })
      .then(
        (outcome) => {
          setNight((current) => ({
            ...current,
            result: outcome.result,
            unsaved: false,
          }));
          onRecorded();
        },
        () => undefined
      );
  }, [first.date, night.hints, night.moves, night.resets, onRecorded]);

  return useMemo(
    () => ({ ...night, tap, reset, hint, retrySave }),
    [hint, night, reset, retrySave, tap]
  );
}

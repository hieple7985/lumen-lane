/**
 * Lumen Lane puzzle engine. Pure functions, shared by the client (live beam,
 * hints) and the server (night generation, solve verification).
 *
 * Board: square grid, row-major. One emitter fires a beam. Loose mirrors can be
 * toggled between `/` and `\`; locked mirrors never move. A lamp lights as soon
 * as the beam passes through it; the night is solved when every lamp is lit.
 *
 * Each lamp carries a stop number. Stops are numbered along the solution beam,
 * so the numbers quietly trace the intended route: a player who has lit 1 and 2
 * knows the beam should travel on towards 3.
 */

export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

/** 0 = up, 1 = right, 2 = down, 3 = left (screen coordinates, y grows downward). */
export type Dir = 0 | 1 | 2 | 3;

export type Piece =
  | { readonly t: 'empty' }
  | { readonly t: 'wall' }
  | { readonly t: 'lamp'; readonly n: number }
  | { readonly t: 'mirror'; readonly slash: boolean; readonly locked: boolean };

export type Board = {
  readonly size: number;
  /** Cell index of the emitter. */
  readonly emitter: number;
  /** Direction the beam leaves the emitter. */
  readonly dir: Dir;
  readonly cells: readonly Piece[];
};

/** `/` turns the beam: up<->right, down<->left. */
const SLASH_TURN = [1, 0, 3, 2] as const satisfies readonly Dir[];
/** `\` turns the beam: up<->left, right<->down. */
const BACKSLASH_TURN = [3, 2, 1, 0] as const satisfies readonly Dir[];

export function reflect(dir: Dir, slash: boolean): Dir {
  return slash ? SLASH_TURN[dir] : BACKSLASH_TURN[dir];
}

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined)
    throw new RangeError(`index ${index} is out of range`);
  return value;
}

export function lampIndices(board: Board): number[] {
  const lamps: number[] = [];
  board.cells.forEach((piece, index) => {
    if (piece.t === 'lamp') lamps.push(index);
  });
  return lamps;
}

/** Indices of mirrors the player may toggle. */
export function rotatable(board: Board): number[] {
  const loose: number[] = [];
  board.cells.forEach((piece, index) => {
    if (piece.t === 'mirror' && !piece.locked) loose.push(index);
  });
  return loose;
}

export type Trace = {
  /** Beam polyline in grid units; cell centres sit at x + 0.5, y + 0.5. */
  readonly points: ReadonlyArray<readonly [number, number]>;
  /** Cell indices of the lamps the beam passes through, in the order it reaches them. */
  readonly lamps: readonly number[];
  readonly stop: 'edge' | 'wall' | 'emitter' | 'loop';
};

/**
 * Follow the beam from the emitter. `flipped` lists loose mirrors whose
 * orientation is inverted for this trace, so searches need no board copies.
 */
export function trace(
  board: Board,
  flipped: ReadonlySet<number> = new Set()
): Trace {
  const { size, cells } = board;
  let x = board.emitter % size;
  let y = Math.floor(board.emitter / size);
  let dir = board.dir;
  const points: [number, number][] = [[x + 0.5, y + 0.5]];
  const lamps: number[] = [];
  const seen = new Set<number>();
  let stop: Trace['stop'] = 'edge';

  // The step cap is a safety net for future piece types; a beam cannot loop
  // forever among 45-degree mirrors alone.
  for (let steps = 0; steps <= size * size * 4; steps++) {
    x += DX[dir];
    y += DY[dir];
    if (x < 0 || y < 0 || x >= size || y >= size) {
      // Half a cell past the border, so the beam visibly leaves the town.
      points.push([x + 0.5, y + 0.5]);
      stop = 'edge';
      break;
    }
    const index = y * size + x;
    const piece = at(cells, index);
    if (index === board.emitter || piece.t === 'wall') {
      // Stop at the face of the blocking cell instead of its centre.
      const last = at(points, points.length - 1);
      points.push([(last[0] + x + 0.5) / 2, (last[1] + y + 0.5) / 2]);
      stop = index === board.emitter ? 'emitter' : 'wall';
      break;
    }
    const state = index * 4 + dir;
    points.push([x + 0.5, y + 0.5]);
    if (seen.has(state)) {
      stop = 'loop';
      break;
    }
    seen.add(state);
    if (piece.t === 'lamp') lamps.push(index);
    if (piece.t === 'mirror') {
      dir = reflect(dir, flipped.has(index) ? !piece.slash : piece.slash);
    }
  }
  return { points, lamps, stop };
}

/**
 * Lamps that light for this beam: every lamp the beam passes through lights.
 * Each lamp appears once, at its first touch, so a beam that crosses the same
 * lamp cell twice cannot make a second lamp look lit.
 *
 * The stop number on each lamp is a reading aid, not a rule. Stops are numbered
 * along the solution beam, so "3" sits after "2" on the intended route.
 */
export function litLamps(board: Board, beam: Trace = trace(board)): number[] {
  const lit = new Set<number>();
  for (const index of beam.lamps) {
    if (at(board.cells, index).t === 'lamp') lit.add(index);
  }
  return [...lit];
}

export function isSolved(
  board: Board,
  flipped: ReadonlySet<number> = new Set()
): boolean {
  return (
    litLamps(board, trace(board, flipped)).length === lampIndices(board).length
  );
}

/**
 * True when the beam enters any lamp cell more than once. Such a board is
 * rejected by the generator: a lamp sitting on a crossing of its own beam is
 * hard to read, and it breaks the "stops number the route" promise.
 */
export function beamRevisitsLamp(
  board: Board,
  flipped: ReadonlySet<number> = new Set()
): boolean {
  const seen = new Set<number>();
  for (const index of trace(board, flipped).lamps) {
    if (seen.has(index)) return true;
    seen.add(index);
  }
  return false;
}

/** A copy of the board with one loose mirror inverted. Throws for anything else. */
export function toggled(board: Board, index: number): Board {
  const piece = at(board.cells, index);
  if (piece.t !== 'mirror' || piece.locked) {
    throw new Error(`cell ${index} is not a loose mirror`);
  }
  const cells = board.cells.slice();
  cells[index] = { t: 'mirror', slash: !piece.slash, locked: false };
  return { ...board, cells };
}

/** Replay a move list on top of a board (server-side verification uses this). */
export function replay(board: Board, moves: readonly number[]): Board {
  return moves.reduce((current, index) => toggled(current, index), board);
}

function* combinations(n: number, k: number): Generator<number[]> {
  const pick: number[] = [];
  const walk = function* (start: number): Generator<number[]> {
    if (pick.length === k) {
      yield [...pick];
      return;
    }
    for (let i = start; i <= n - (k - pick.length); i++) {
      pick.push(i);
      yield* walk(i + 1);
      pick.pop();
    }
  };
  yield* walk(0);
}

/** One smallest set of loose mirrors to flip so every lamp lights in order; null when unsolvable. */
export function solutionFlips(board: Board): number[] | null {
  if (isSolved(board)) return [];
  const loose = rotatable(board);
  for (let k = 1; k <= loose.length; k++) {
    for (const combo of combinations(loose.length, k)) {
      const flipped = combo.map((i) => at(loose, i));
      if (isSolved(board, new Set(flipped))) return flipped;
    }
  }
  return null;
}

/** Fewest mirror flips that light every lamp; Infinity when unsolvable. */
export function minFlipsToSolve(board: Board): number {
  return solutionFlips(board)?.length ?? Number.POSITIVE_INFINITY;
}

/** One loose mirror to flip that brings the board closer to a solved state. */
export function nextHint(board: Board): number | null {
  let best: number | null = null;
  let bestDistance = minFlipsToSolve(board);
  if (bestDistance === 0) return null;
  for (const index of rotatable(board)) {
    const distance = minFlipsToSolve(toggled(board, index));
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/** 3 = solved at par without a reset, 2 = close, 1 = lit in the end. A hint caps the night at 1. */
export function sparksFor(
  taps: number,
  par: number,
  resets: number,
  hinted: boolean
): 1 | 2 | 3 {
  if (hinted) return 1;
  if (taps === par && resets === 0) return 3;
  return taps <= par + 3 ? 2 : 1;
}

/**
 * Night generation. A night is grown from a date seed: a beam is walked across
 * an empty grid, dressed with mirrors, lamps and a scramble, then checked so that
 * every promise the game makes about a night holds. Everything here is
 * deterministic, so a date gives the same night everywhere.
 */
import {
  DX,
  DY,
  beamRevisitsLamp,
  isSolved,
  litLamps,
  minFlipsToSolve,
  reflect,
  rotatable,
  trace,
} from './engine.ts';
import type { Board, Dir, Piece } from './engine.ts';

// ponytail: `at` and `combinations` are copied from engine.ts (about 25 lines)
// instead of exported, so engine.ts stays a surface of pure game rules.
function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined)
    throw new RangeError(`index ${index} is out of range`);
  return value;
}

function* combinations(n: number, k: number): Generator<number[]> {
  const pick: number[] = [];
  const walk = function* (from: number): Generator<number[]> {
    if (pick.length === k) {
      yield [...pick];
      return;
    }
    for (let i = from; i <= n - (k - pick.length); i++) {
      pick.push(i);
      yield* walk(i + 1);
      pick.pop();
    }
  };
  yield* walk(0);
}

// ---------------------------------------------------------------------------
// Night generation
// ---------------------------------------------------------------------------

export type Difficulty = {
  readonly size: number;
  readonly lamps: readonly [number, number];
  readonly loose: readonly [number, number];
  readonly decoys: number;
  readonly par: readonly [number, number];
};

/** Tier 0 is the gentlest. Monday and Tuesday are tier 0, the weekend is tier 2. */
const TIERS: readonly Difficulty[] = [
  { size: 5, lamps: [2, 3], loose: [3, 4], decoys: 0, par: [2, 3] },
  { size: 6, lamps: [3, 3], loose: [4, 5], decoys: 1, par: [3, 4] },
  { size: 7, lamps: [3, 4], loose: [5, 7], decoys: 2, par: [3, 5] },
];
/** Indexed by `Date.getUTCDay()`: Sunday first. */
const TIER_BY_WEEKDAY = [2, 0, 0, 1, 1, 2, 2] as const;

export function difficultyForDate(date: string): Difficulty {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return at(TIERS, at(TIER_BY_WEEKDAY, day));
}

export type Night = {
  readonly board: Board;
  /** Fewest flips needed from the scrambled start. */
  readonly par: number;
};

function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: tiny deterministic PRNG, same output on every platform. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [at(copy, j), at(copy, i)];
  }
  return copy;
}

function between(rng: () => number, range: readonly [number, number]): number {
  return range[0] + Math.floor(rng() * (range[1] - range[0] + 1));
}

/**
 * Lay a beam through an empty grid, then dress it: mirrors on its corners,
 * lamps along it, a scramble of flips. Returns null when the walk comes out
 * too short or the scramble misses the difficulty window; the caller retries
 * with a new seed.
 *
 * Invariants of every accepted night:
 * - the first corner the beam meets is loose and starts flipped, so the town
 *   is completely dark when the player arrives and no lamp is ever free;
 * - the night is solvable and its par (fewest flips to solve) is inside the
 *   difficulty window.
 */
function tryNight(rng: () => number, difficulty: Difficulty): Night | null {
  const { size } = difficulty;
  const cells: Piece[] = Array.from({ length: size * size }, () => ({
    t: 'empty',
  }));

  // Emitter on an edge, away from the corners, firing inward.
  const side = Math.floor(rng() * 4);
  const offset = 1 + Math.floor(rng() * (size - 2));
  const starts: readonly { readonly index: number; readonly dir: Dir }[] = [
    { index: offset, dir: 2 },
    { index: offset * size + (size - 1), dir: 3 },
    { index: (size - 1) * size + offset, dir: 0 },
    { index: offset * size, dir: 1 },
  ];
  const start = at(starts, side);
  const emitter = start.index;
  let x = emitter % size;
  let y = Math.floor(emitter / size);
  let dir = start.dir;

  // Walk the beam; each corner becomes a mirror in its solution orientation.
  const path: number[] = [];
  const corners: [number, boolean][] = [];
  for (let step = 0; step < size * size; step++) {
    x += DX[dir];
    y += DY[dir];
    if (x < 0 || y < 0 || x >= size || y >= size) break;
    const index = y * size + x;
    if (index === emitter) break;
    const existing = at(cells, index);
    if (existing.t === 'mirror') {
      // Crossing an earlier corner again: it simply reflects once more.
      dir = reflect(dir, existing.slash);
      continue;
    }
    path.push(index);
    // Keep the first stretch straight so the emitter reads clearly, then turn often.
    if (step >= 1 && rng() < 0.42) {
      const slash = rng() < 0.5;
      corners.push([index, slash]);
      cells[index] = { t: 'mirror', slash, locked: true };
      dir = reflect(dir, slash);
    }
  }

  // The first corner is always loose; pick the rest at random, keeping at
  // least one locked corner so the town keeps its shape.
  const first = corners[0];
  if (!first || corners.length < 2) return null;
  const looseTarget = Math.min(
    between(rng, difficulty.loose),
    corners.length - 1
  );
  if (looseTarget < difficulty.loose[0]) return null;
  const rest = corners.slice(1);
  const restLoose = new Set(
    shuffled(rest, rng)
      .slice(0, looseTarget - 1)
      .map(([index]) => index)
  );
  for (const [index, slash] of corners) {
    cells[index] = {
      t: 'mirror',
      slash,
      locked: index !== first[0] && !restLoose.has(index),
    };
  }

  // Lamps sit on the beam after the first corner: anything before it would
  // glow no matter how the mirrors are set.
  const lampSpots = path
    .slice(path.indexOf(first[0]) + 1)
    .filter((i) => at(cells, i).t === 'empty');
  const lampTarget = between(rng, difficulty.lamps);
  const lamps: number[] = [];
  for (const gap of [2, 1]) {
    for (const index of shuffled(lampSpots, rng)) {
      const spaced = lamps.every((other) => {
        const dx = Math.abs((other % size) - (index % size));
        const dy = Math.abs(
          Math.floor(other / size) - Math.floor(index / size)
        );
        return Math.max(dx, dy) >= gap;
      });
      if (spaced && !lamps.includes(index)) lamps.push(index);
      if (lamps.length === lampTarget) break;
    }
    if (lamps.length === lampTarget) break;
  }
  if (lamps.length < difficulty.lamps[0]) return null;
  // Number the lamps along the beam: the lamplighter reaches stop 1 first, then
  // stop 2, and so on. Walk the solution beam (mirrors are still in their
  // solution orientation here) and note the order it enters each chosen cell.
  // `path` cannot be used for this because it lists a revisited cell twice.
  const lampCells = new Set(lamps);
  const orderOnRoute = new Map<number, number>();
  for (const [px, py] of trace({ size, emitter, dir: start.dir, cells })
    .points) {
    const cx = Math.floor(px);
    const cy = Math.floor(py);
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) continue;
    const index = cy * size + cx;
    if (lampCells.has(index) && !orderOnRoute.has(index))
      orderOnRoute.set(index, orderOnRoute.size);
  }
  // Every chosen lamp must lie on the solution beam; otherwise the night has a
  // lamp that can never light, so start over with another layout.
  if (orderOnRoute.size !== lamps.length) return null;
  lamps.sort((a, b) => (orderOnRoute.get(a) ?? 0) - (orderOnRoute.get(b) ?? 0));
  lamps.forEach((index, stop) => {
    cells[index] = { t: 'lamp', n: stop + 1 };
  });
  // A beam that crosses one of its own lamps twice makes a second lamp look lit
  // and breaks the numbering above, so such a layout is simply not a night.
  if (beamRevisitsLamp({ size, emitter, dir: start.dir, cells })) return null;

  // Decoys are loose mirrors the solution never uses.
  const decoySpots = cells
    .map((_, index) => index)
    .filter(
      (index) =>
        index !== emitter &&
        at(cells, index).t === 'empty' &&
        !path.includes(index)
    );
  for (const index of shuffled(decoySpots, rng).slice(0, difficulty.decoys)) {
    cells[index] = { t: 'mirror', slash: rng() < 0.5, locked: false };
  }

  // Scramble: the first corner always starts wrong, plus a few more. Every
  // scramble rewrites all corners from their solution orientation.
  const restOnPath = corners.filter(([index]) => restLoose.has(index));
  for (let scramble = 0; scramble < 24; scramble++) {
    const extra = Math.min(between(rng, difficulty.par) - 1, restOnPath.length);
    const flipped = new Set([
      first[0],
      ...shuffled(restOnPath, rng)
        .slice(0, extra)
        .map(([index]) => index),
    ]);
    for (const [index, slash] of corners) {
      cells[index] = {
        t: 'mirror',
        slash: slash !== flipped.has(index),
        locked: index !== first[0] && !restLoose.has(index),
      };
    }
    const board: Board = { size, emitter, dir: start.dir, cells };
    const par = minFlipsToSolve(board);
    // Every shortest solution must behave: no lamp may sit where two of its
    // own beam segments cross, and every shortest solution must reach the
    // lamps in stop order, so the numbers always read as the route.
    if (
      par >= difficulty.par[0] &&
      par <= difficulty.par[1] &&
      litLamps(board).length === 0 &&
      allSolutionsClean(board, par)
    ) {
      return { board, par };
    }
  }
  return null;
}

/** True when every shortest solution is fair to read: no lamp visited twice, lamps reached in stop order. */
function allSolutionsClean(board: Board, par: number): boolean {
  if (par === 0) return readsClean(board, new Set());
  const loose = rotatable(board);
  for (const combo of combinations(loose.length, par)) {
    const flipped = new Set(combo.map((i) => at(loose, i)));
    if (isSolved(board, flipped) && !readsClean(board, flipped)) return false;
  }
  return true;
}

/** A solved beam that visits no lamp twice and meets the lamps as 1, 2, 3... */
function readsClean(board: Board, flipped: ReadonlySet<number>): boolean {
  if (beamRevisitsLamp(board, flipped)) return false;
  let expected = 1;
  for (const index of litLamps(board, trace(board, flipped))) {
    const piece = at(board.cells, index);
    if (piece.t !== 'lamp' || piece.n !== expected) return false;
    expected++;
  }
  return true;
}

/** Deterministic: the same date gives every subreddit the same night. */
export function generate(seed: string, difficulty: Difficulty): Night {
  for (let attempt = 0; attempt < 200; attempt++) {
    const night = tryNight(
      mulberry32(hashSeed(`${seed}#${attempt}`)),
      difficulty
    );
    if (night) return night;
  }
  throw new Error(`no night could be generated for seed "${seed}"`);
}

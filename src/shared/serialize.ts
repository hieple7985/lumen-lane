/**
 * Wire format: one character per cell keeps a nightly board small enough to
 * carry in a session response and a Redis value.
 * `.` empty, `#` wall, `1`-`9` lamp stop numbers, `/` and `|` locked mirrors,
 * `s` and `z` loose mirrors (slash and backslash).
 */
import type { Board, Dir, Piece } from './engine.ts';

/** ponytail: copied from engine.ts rather than exported, to keep the rules surface small. */
function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined)
    throw new RangeError(`index ${index} is out of range`);
  return value;
}

const CODES: Readonly<Record<string, Piece>> = {
  '.': { t: 'empty' },
  '#': { t: 'wall' },
  '/': { t: 'mirror', slash: true, locked: true },
  '|': { t: 'mirror', slash: false, locked: true },
  s: { t: 'mirror', slash: true, locked: false },
  z: { t: 'mirror', slash: false, locked: false },
  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [
      String(i + 1),
      { t: 'lamp', n: i + 1 } satisfies Piece,
    ])
  ),
};

function codeFor(piece: Piece): string {
  if (piece.t === 'mirror') {
    if (piece.locked) return piece.slash ? '/' : '|';
    return piece.slash ? 's' : 'z';
  }
  return piece.t === 'empty' ? '.' : piece.t === 'wall' ? '#' : String(piece.n);
}

export type BoardJson = {
  readonly size: number;
  readonly emitter: number;
  readonly dir: Dir;
  readonly cells: string;
};

export function encodeBoard(board: Board): BoardJson {
  return {
    size: board.size,
    emitter: board.emitter,
    dir: board.dir,
    cells: board.cells.map(codeFor).join(''),
  };
}

/** Parses untrusted JSON (Redis, request bodies) and rejects anything malformed. */
export function decodeBoard(input: { readonly [key: string]: unknown }): Board {
  const { size, emitter, dir, cells } = input;
  if (
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size < 2 ||
    size > 12
  ) {
    throw new Error('board size must be an integer between 2 and 12');
  }
  if (typeof cells !== 'string' || cells.length !== size * size) {
    throw new Error('board cells length does not match its size');
  }
  if (
    typeof emitter !== 'number' ||
    !Number.isInteger(emitter) ||
    emitter < 0 ||
    emitter >= size * size
  ) {
    throw new Error('emitter index is out of range');
  }
  if (dir !== 0 && dir !== 1 && dir !== 2 && dir !== 3) {
    throw new Error('emitter direction is invalid');
  }
  const board: Board = {
    size,
    emitter,
    dir,
    cells: [...cells].map((char) => {
      const piece = CODES[char];
      if (!piece) throw new Error(`unknown cell code "${char}"`);
      return piece;
    }),
  };
  const stops = board.cells
    .flatMap((piece) => (piece.t === 'lamp' ? [piece.n] : []))
    .sort();
  if (stops.length === 0 || stops.some((n, i) => n !== i + 1)) {
    throw new Error('lamp stop numbers must be 1..N with no gaps or repeats');
  }
  if (at(board.cells, emitter).t !== 'empty') {
    throw new Error('the emitter cell must be empty');
  }
  return board;
}

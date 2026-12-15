import type { Run } from './api.ts';

/** Far more moves than any night needs; longer lists are treated as junk. */
export const MAX_MOVES = 400;
const MAX_COUNTER = 500;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

/**
 * Narrows an untrusted JSON body to a run for one night. Returns an error
 * message instead of throwing, so route handlers can answer 400 directly.
 * Move indices are only range-checked here; the engine rejects anything that is
 * not a loose mirror when it replays the list.
 */
export function parseRun(value: unknown, expectedDate: string): Run | string {
  if (!isRecord(value)) return 'the request body must be an object';
  const { date, moves, resets, hints } = value;
  if (date !== expectedDate) return 'this run belongs to a different night';
  if (!Array.isArray(moves) || moves.length > MAX_MOVES) {
    return `moves must be an array of at most ${MAX_MOVES} mirror turns`;
  }
  if (!moves.every((move) => isCount(move, 10_000)))
    return 'every move must be a cell index';
  if (!isCount(resets, MAX_COUNTER) || !isCount(hints, MAX_COUNTER)) {
    return 'resets and hints must be whole numbers';
  }
  return { date, moves: [...moves], resets, hints };
}

/** Parses a JSON body, returning undefined for anything that is not valid JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

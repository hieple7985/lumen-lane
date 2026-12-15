import { isUtcDate } from '../../shared/dates.ts';
import { isNightResult, isProgress } from '../../shared/guards.ts';

// The JSON guards live in shared code so the client can use the same ones.
export { isNightResult, isProgress };

/** A player's lifetime record. `solved` keeps only the most recent dates. */
export type PlayerStats = {
  readonly solved: readonly string[];
  readonly nights: number;
  readonly perfect: number;
  readonly best: number;
};

const SOLVED_KEEP = 400;

export const EMPTY_STATS: PlayerStats = {
  solved: [],
  nights: 0,
  perfect: 0,
  best: 0,
};

function count(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

/** Reads the Redis hash of a player; anything missing or malformed reads as zero. */
export function parseStats(raw: Readonly<Record<string, string>>): PlayerStats {
  const solved = (raw.solved ?? '')
    .split(',')
    .filter(isUtcDate)
    .slice(-SOLVED_KEEP);
  return {
    solved,
    nights: count(raw.nights),
    perfect: count(raw.perfect),
    best: count(raw.best),
  };
}

export function statsFields(stats: PlayerStats): Record<string, string> {
  return {
    solved: stats.solved.join(','),
    nights: String(stats.nights),
    perfect: String(stats.perfect),
    best: String(stats.best),
  };
}

/** Parses one stored JSON value; missing or malformed values come back as null. */
export function parseGuarded<T>(
  raw: string | undefined,
  guard: (value: unknown) => value is T
): T | null {
  if (raw === undefined) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return guard(value) ? value : null;
  } catch {
    return null;
  }
}

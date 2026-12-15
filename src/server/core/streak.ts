import { shiftUtcDate } from '../../shared/dates.ts';
import {
  EMPTY_STATS,
  parseStats,
  statsFields,
  type PlayerStats,
} from './records.ts';

/**
 * Streak rules, following the pattern Reddit documents for Syllo:
 * a day only counts when the server records a solve for that night, the day is
 * the night's UTC date (never the device clock), and old nights do not patch a
 * broken chain.
 */

/** Longest run of consecutive UTC days ending at the most recently solved day. */
export function chainLength(solved: readonly string[]): number {
  const days = [...new Set(solved)].sort();
  let chain = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const date = days[i];
    const next = days[i + 1];
    if (date === undefined) break;
    if (next === undefined || shiftUtcDate(date, 1) === next) chain++;
    else break;
  }
  return chain;
}

/** The streak a player sees: the chain counts while it reaches yesterday or today. */
export function currentStreak(
  solved: readonly string[],
  today: string
): number {
  const latest = [...solved].sort().at(-1);
  if (latest === undefined) return 0;
  return latest >= shiftUtcDate(today, -1) ? chainLength(solved) : 0;
}

/**
 * Applies one recorded solve. Nights older than yesterday are archive nights:
 * they add to the lifetime counters but never touch the chain.
 */
export function withSolve(
  stats: PlayerStats,
  date: string,
  today: string,
  sparks: number
): PlayerStats {
  const countsForChain =
    date >= shiftUtcDate(today, -1) && !stats.solved.includes(date);
  const solved = countsForChain
    ? [...stats.solved, date].sort().slice(-400)
    : [...stats.solved];
  return {
    solved,
    nights: stats.nights + 1,
    perfect: stats.perfect + (sparks === 3 ? 1 : 0),
    best: Math.max(stats.best, chainLength(solved)),
  };
}

/** Reads a player's hash, or a fresh record when nothing is stored yet. */
export function statsFrom(raw: Readonly<Record<string, string>>): PlayerStats {
  return Object.keys(raw).length === 0 ? EMPTY_STATS : parseStats(raw);
}

export { statsFields, EMPTY_STATS };
export type { PlayerStats };

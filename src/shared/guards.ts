/**
 * Type guards for every shape that crosses a boundary: Redis values the server
 * reads back and JSON responses the client receives. A value that fails a guard
 * is treated as missing instead of crashing a screen.
 */
import type {
  CompleteResponse,
  NightResult,
  Progress,
  Session,
  VoteResponse,
} from './api.ts';
import { DISTRICTS, isDistrict } from './districts.ts';
import type { District } from './districts.ts';
import { isUtcDate } from './dates.ts';
import { decodeBoard } from './serialize.ts';
import type { BoardJson } from './serialize.ts';
import { isRecord } from './validate.ts';

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isTally(
  value: unknown
): value is Readonly<Record<District, number>> {
  return (
    isRecord(value) && DISTRICTS.every((district) => isCount(value[district]))
  );
}

export function isProgress(value: unknown): value is Progress {
  return (
    isRecord(value) &&
    Array.isArray(value.moves) &&
    value.moves.every((move) => isCount(move)) &&
    isCount(value.resets) &&
    isCount(value.hints)
  );
}

export function isNightResult(value: unknown): value is NightResult {
  return (
    isRecord(value) &&
    isUtcDate(value.date) &&
    isCount(value.taps) &&
    isCount(value.par) &&
    (value.sparks === 1 || value.sparks === 2 || value.sparks === 3) &&
    isCount(value.resets) &&
    isCount(value.hints) &&
    isCount(value.lastStop)
  );
}

/**
 * A board the engine can actually decode. Anything else would throw in the
 * first render, so it must be refused here and shown as a failed load instead.
 */
function isBoard(value: unknown): value is BoardJson {
  if (!isRecord(value)) return false;
  try {
    decodeBoard(value);
    return true;
  } catch {
    return false;
  }
}

function isViewer(value: unknown): value is Session['viewer'] {
  if (!isRecord(value)) return false;
  if (value.loggedIn === false) return true;
  return (
    value.loggedIn === true &&
    typeof value.username === 'string' &&
    typeof value.snoovatar === 'string'
  );
}

function isPlayer(value: unknown): value is NonNullable<Session['player']> {
  return (
    isRecord(value) &&
    (value.result === null || isNightResult(value.result)) &&
    (value.progress === null || isProgress(value.progress)) &&
    isCount(value.streak) &&
    isCount(value.bestStreak) &&
    isCount(value.nights) &&
    isCount(value.perfect) &&
    typeof value.shared === 'boolean' &&
    (value.vote === null || isDistrict(value.vote))
  );
}

function isCommunity(value: unknown): value is Session['community'] {
  return (
    isRecord(value) &&
    isCount(value.lit) &&
    isCount(value.onPar) &&
    isRecord(value.taps) &&
    Object.values(value.taps).every(isCount) &&
    isTally(value.votes)
  );
}

export function isSession(value: unknown): value is Session {
  if (!isRecord(value)) return false;
  const { puzzle, districtVotes } = value;
  return (
    isUtcDate(value.today) &&
    (value.postId === null || typeof value.postId === 'string') &&
    isUtcDate(value.date) &&
    isCount(value.night) &&
    typeof value.isTonight === 'boolean' &&
    typeof value.townName === 'string' &&
    (value.supportUrl === null || typeof value.supportUrl === 'string') &&
    isDistrict(value.district) &&
    isTally(districtVotes) &&
    isRecord(puzzle) &&
    isBoard(puzzle.board) &&
    isCount(puzzle.par) &&
    puzzle.par > 0 &&
    isViewer(value.viewer) &&
    (value.player === null || isPlayer(value.player)) &&
    isCommunity(value.community)
  );
}

export function isCompleteResponse(value: unknown): value is CompleteResponse {
  return (
    isRecord(value) &&
    isNightResult(value.result) &&
    typeof value.recorded === 'boolean' &&
    isCount(value.streak) &&
    isCount(value.bestStreak)
  );
}

export function isVoteResponse(value: unknown): value is VoteResponse {
  return isRecord(value) && isTally(value.votes) && isDistrict(value.vote);
}

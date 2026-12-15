import {
  defaultDistrict,
  DISTRICTS,
  emptyTally,
  isDistrict,
  pickDistrict,
} from '../../shared/districts.ts';
import type { District } from '../../shared/districts.ts';
import { shiftUtcDate } from '../../shared/dates.ts';
import { difficultyForDate, generate } from '../../shared/generate.ts';
import { decodeBoard, encodeBoard } from '../../shared/serialize.ts';
import type { BoardJson } from '../../shared/serialize.ts';
import { isRecord } from '../../shared/validate.ts';
import type { Store } from './deps.ts';
import { BOARD_DAYS, keys, retentionDate } from './keys.ts';

export type NightRecord = {
  readonly board: BoardJson;
  /** Fewest mirror turns that light the whole town, fixed by the engine. */
  readonly par: number;
  readonly district: District;
};

function parseNight(raw: string): NightRecord | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (
      !isRecord(value) ||
      !isRecord(value.board) ||
      !isDistrict(value.district)
    )
      return null;
    const par = value.par;
    if (typeof par !== 'number' || !Number.isInteger(par) || par < 1)
      return null;
    // decodeBoard validates every cell, so a record written by an older engine is discarded.
    return {
      board: encodeBoard(decodeBoard(value.board)),
      par,
      district: value.district,
    };
  } catch {
    return null;
  }
}

/** The district a night is set in: whichever the players voted for the night before. */
export async function districtFor(
  store: Store,
  date: string
): Promise<District> {
  const raw = await store.hGetAll(keys.votes(shiftUtcDate(date, -1)));
  const tally = emptyTally();
  for (const district of DISTRICTS) {
    tally[district] = Math.max(0, Math.floor(Number(raw[district] ?? 0)) || 0);
  }
  return pickDistrict(tally) ?? defaultDistrict(date);
}

/**
 * The night for a date: generated once from the date alone and then pinned in
 * storage, so every subreddit and every later request serve the same board.
 */
export async function nightFor(
  store: Store,
  date: string
): Promise<NightRecord> {
  const key = keys.night(date);
  const cached = await store.get(key);
  const record = cached === undefined ? null : parseNight(cached);
  if (record) return record;

  const { board, par } = generate(
    `lumen-lane:${date}`,
    difficultyForDate(date)
  );
  const fresh: NightRecord = {
    board: encodeBoard(board),
    par,
    district: await districtFor(store, date),
  };
  await store.set(key, JSON.stringify(fresh), {
    expiration: retentionDate(new Date(), BOARD_DAYS),
  });
  return fresh;
}

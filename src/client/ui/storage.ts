/**
 * Browser storage for what only matters on this device: a logged-out player's
 * runs and the sound preference. Reddit clears this storage when the app is
 * updated, so nothing here is the only copy of something important.
 */
import type { Run } from '../../shared/api.ts';
import { isRecord } from '../../shared/validate.ts';

/**
 * `paused` is a run in progress. `solved` is a night a guest finished; it waits
 * here until they sign in and the server takes it over.
 */
export type SavedRun = 'paused' | 'solved';

const PREFIX = 'dp_lumen_lane';
const key = (postId: string | null | undefined, kind: string): string =>
  `${PREFIX}:${postId ?? 'post'}:${kind}`;

function read(name: string): string | null {
  try {
    return window.localStorage.getItem(name);
  } catch {
    return null;
  }
}

/** A rejected write is expected in private mode or a locked-down frame, so the answer is simply "not saved". */
function write(name: string, value: string | null): boolean {
  try {
    if (value === null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}

function parseRun(value: string | null): Run | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      !isRecord(parsed) ||
      typeof parsed.date !== 'string' ||
      !Array.isArray(parsed.moves) ||
      !parsed.moves.every(
        (move) =>
          typeof move === 'number' && Number.isInteger(move) && move >= 0
      ) ||
      typeof parsed.resets !== 'number' ||
      typeof parsed.hints !== 'number'
    ) {
      return null;
    }
    return {
      date: parsed.date,
      moves: [...parsed.moves],
      resets: parsed.resets,
      hints: parsed.hints,
    };
  } catch {
    return null;
  }
}

export const storage = {
  readRun(
    postId: string | null | undefined,
    kind: SavedRun = 'paused'
  ): Run | null {
    return parseRun(read(key(postId, kind)));
  },
  /** True when the run is on the device; false when storage is unavailable. */
  writeRun(
    postId: string | null | undefined,
    run: Run,
    kind: SavedRun = 'paused'
  ): boolean {
    return write(key(postId, kind), JSON.stringify(run));
  },
  clearRun(postId: string | null | undefined, kind: SavedRun = 'paused'): void {
    write(key(postId, kind), null);
  },
  get muted(): boolean {
    return read(key(undefined, 'muted')) === '1';
  },
  setMuted(value: boolean): void {
    write(key(undefined, 'muted'), value ? '1' : '0');
  },
};

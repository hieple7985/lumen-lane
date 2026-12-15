import type {
  CompleteResponse,
  NightResult,
  Progress,
  VoteResponse,
} from '../../shared/api.ts';
import { DISTRICTS, emptyTally, isDistrict } from '../../shared/districts.ts';
import type { District } from '../../shared/districts.ts';
import { nightNumber, toUtcDate } from '../../shared/dates.ts';
import {
  isSolved,
  litLamps,
  replay,
  sparksFor,
  trace,
} from '../../shared/engine.ts';
import { decodeBoard } from '../../shared/serialize.ts';
import type { Board } from '../../shared/engine.ts';
import { shareText } from '../../shared/share.ts';
import { isRecord, parseRun } from '../../shared/validate.ts';
import {
  fail,
  isCommentId,
  isFailure,
  type CommentId,
  type Deps,
  type Failure,
  type Store,
  type UserId,
  type Viewer,
} from './deps.ts';
import { keys, retentionDate, RECORD_SECONDS } from './keys.ts';
import { nightFor, type NightRecord } from './night.ts';
import { isNightResult, parseGuarded, statsFields } from './records.ts';
import { currentStreak, statsFrom, withSolve } from './streak.ts';
import { postDate } from './session.ts';

const SIGN_IN: Failure['status'] = 401;

function requireUser(viewer: Viewer): UserId | Failure {
  return (
    viewer.userId ??
    fail(SIGN_IN, 'sign in to keep your progress on this night')
  );
}

/** The night a request is about, plus the validated run the client sent for it. */
async function openNight(
  deps: Deps,
  viewer: Viewer,
  today: string,
  body: unknown
): Promise<
  | {
      date: string;
      night: NightRecord;
      moves: readonly number[];
      resets: number;
      hints: number;
    }
  | Failure
> {
  const date = await postDate(deps, viewer, today);
  const run = parseRun(body, date);
  if (typeof run === 'string') return fail(400, run);
  return {
    date,
    night: await nightFor(deps.store, date),
    moves: run.moves,
    resets: run.resets,
    hints: run.hints,
  };
}

/** Saves the run so a reload or another device can continue where the player stopped. */
export async function saveProgress(
  deps: Deps,
  viewer: Viewer,
  body: unknown,
  now: Date = new Date()
): Promise<{ ok: true } | Failure> {
  const userId = requireUser(viewer);
  if (isFailure(userId)) return userId;
  const night = await openNight(deps, viewer, toUtcDate(now), body);
  if (isFailure(night)) return night;
  const progress: Progress = {
    moves: night.moves,
    resets: night.resets,
    hints: night.hints,
  };
  const key = keys.progress(night.date);
  try {
    // Only a playable move list is worth keeping.
    replay(decodeBoard(night.night.board), night.moves);
    await deps.store.hSet(key, { [userId]: JSON.stringify(progress) });
    await deps.store.expire(key, RECORD_SECONDS);
  } catch {
    return fail(400, 'that move list cannot be played on this board');
  }
  return { ok: true };
}

/**
 * Verifies a finished run and records it. The server replays the moves, checks
 * the town is fully lit and computes turns, par, sparks and the last stop
 * itself. Only the first valid result of a night is kept.
 */
export async function complete(
  deps: Deps,
  viewer: Viewer,
  body: unknown,
  now: Date = new Date()
): Promise<CompleteResponse | Failure> {
  const userId = requireUser(viewer);
  if (isFailure(userId)) return userId;
  const today = toUtcDate(now);
  const night = await openNight(deps, viewer, today, body);
  if (isFailure(night)) return night;
  const { store } = deps;

  let endBoard: Board;
  try {
    endBoard = replay(decodeBoard(night.night.board), night.moves);
  } catch {
    return fail(400, 'that move list cannot be played on this board');
  }
  if (!isSolved(endBoard)) return fail(400, 'the town is not fully lit yet');
  // The last stop is read from the final beam, never taken from the client.
  const last = litLamps(endBoard, trace(endBoard)).at(-1);
  const piece = last === undefined ? undefined : endBoard.cells[last];
  const lastStop = piece?.t === 'lamp' ? piece.n : 0;

  const taps = night.moves.length;
  const par = night.night.par;
  const result: NightResult = {
    date: night.date,
    taps,
    par,
    sparks: sparksFor(taps, par, night.resets, night.hints > 0),
    resets: night.resets,
    hints: night.hints,
    lastStop,
  };

  const resultsKey = keys.results(night.date);
  const recorded =
    (await store.hSetNX(resultsKey, userId, JSON.stringify(result))) === 1;
  let recordedResult: NightResult = result;
  if (recorded) {
    await store.expire(resultsKey, RECORD_SECONDS);
    const stats = withSolve(
      statsFrom(await store.hGetAll(keys.player(userId))),
      night.date,
      today,
      result.sparks
    );
    await store.hSet(keys.player(userId), statsFields(stats));
    await store.hDel(keys.progress(night.date), [userId]);
  } else {
    recordedResult =
      parseGuarded(await store.hGet(resultsKey, userId), isNightResult) ??
      result;
  }
  const stats = statsFrom(await store.hGetAll(keys.player(userId)));
  return {
    result: recordedResult,
    recorded,
    streak: currentStreak(stats.solved, today),
    bestStreak: stats.best,
  };
}

async function tallyOf(
  store: Store,
  date: string
): Promise<Record<District, number>> {
  const raw = await store.hGetAll(keys.votes(date));
  const votes = emptyTally();
  for (const district of DISTRICTS) {
    votes[district] = Math.max(0, Math.floor(Number(raw[district] ?? 0)) || 0);
  }
  return votes;
}

/** One vote per player per day for tomorrow's district; the first vote stands. */
export async function vote(
  deps: Deps,
  viewer: Viewer,
  body: unknown,
  now: Date = new Date()
): Promise<VoteResponse | Failure> {
  const userId = requireUser(viewer);
  if (typeof userId !== 'string') return userId;
  const district =
    isRecord(body) && isDistrict(body.district) ? body.district : null;
  if (!district) return fail(400, 'pick a district to vote for');
  const { store } = deps;
  const today = toUtcDate(now);
  if ((await store.hSetNX(keys.voter(today), userId, district)) === 1) {
    await store.hIncrBy(keys.votes(today), district, 1);
    await store.expire(keys.voter(today), RECORD_SECONDS);
    await store.expire(keys.votes(today), RECORD_SECONDS);
  }
  const stored = await store.hGet(keys.voter(today), userId);
  return {
    votes: await tallyOf(store, today),
    vote: isDistrict(stored) ? stored : district,
  };
}

/** Claims the player's one share of the night so repeated clicks never double-post. */
async function claimShare(
  store: Store,
  date: string,
  userId: string,
  now: number
): Promise<'claimed' | 'already' | Failure> {
  const key = keys.shared(date);
  const existing = await store.hGet(key, userId);
  if (existing !== undefined && !existing.startsWith('pending:'))
    return 'already';
  if (existing !== undefined && now - Number(existing.slice(8)) < 60_000) {
    return fail(409, 'your result is already being shared');
  }
  await store.hSet(key, { [userId]: `pending:${now}` });
  await store.expire(key, RECORD_SECONDS);
  return 'claimed';
}

/** Posts the player's result as their own reply under the night's pinned prompt. */
export async function share(
  deps: Deps,
  viewer: Viewer,
  now: Date = new Date()
): Promise<{ shared: true } | Failure> {
  const userId = requireUser(viewer);
  if (typeof userId !== 'string') return userId;
  const { store } = deps;
  const today = toUtcDate(now);
  const date = await postDate(deps, viewer, today);
  const result = parseGuarded(
    await store.hGet(keys.results(date), userId),
    isNightResult
  );
  if (!result) return fail(404, 'finish this night before sharing it');

  const claim = await claimShare(store, date, userId, now.getTime());
  if (claim === 'already') return { shared: true };
  if (isFailure(claim)) return claim;

  const night = await nightFor(store, date);
  const root = await store.hGet(keys.nightpost(date), 'root');
  if (!isCommentId(root)) {
    await store.hDel(keys.shared(date), [userId]);
    return fail(404, 'the pinned prompt for this night is missing');
  }
  const stats = statsFrom(await store.hGetAll(keys.player(userId)));
  try {
    const comment: { readonly id: CommentId } = await deps.reddit.replyAsUser(
      root,
      shareText({
        night: nightNumber(date),
        district: night.district,
        result,
        streak: currentStreak(stats.solved, today),
      })
    );
    await store.hSet(keys.shared(date), { [userId]: comment.id });
    await store.set(keys.sharedby(comment.id), `${date}:${userId}`, {
      expiration: retentionDate(now),
    });
  } catch (error) {
    console.error(
      `[dp_lumen_lane] could not share the result of ${userId} for ${date}`,
      error
    );
    await store.hDel(keys.shared(date), [userId]);
    return fail(502, 'your comment could not be posted');
  }
  return { shared: true };
}

/** Subscribes the player to the current subreddit. Always a separate, explicit button. */
export async function subscribe(
  deps: Deps,
  viewer: Viewer
): Promise<{ ok: true } | Failure> {
  const userId = requireUser(viewer);
  if (typeof userId !== 'string') return userId;
  try {
    await deps.reddit.subscribeCurrentUser();
  } catch (error) {
    console.error(`[dp_lumen_lane] could not subscribe ${userId}`, error);
    return fail(502, 'could not join the subreddit just now');
  }
  return { ok: true };
}

/** Removes the share marker of a comment its author deleted. */
export async function forgetSharedComment(
  store: Store,
  commentId: string
): Promise<void> {
  const marker = await store.get(keys.sharedby(commentId));
  if (!marker) return;
  const separator = marker.indexOf(':');
  const date = marker.slice(0, separator);
  const userId = marker.slice(separator + 1);
  if (date && userId) await store.hDel(keys.shared(date), [userId]);
  await store.del(keys.sharedby(commentId));
}

/** Removes what the app remembers about a deleted post. */
export async function forgetPost(store: Store, postId: string): Promise<void> {
  const date = await store.get(keys.postdate(postId));
  if (!date) return;
  const key = keys.nightpost(date);
  if ((await store.hGet(key, 'post')) === postId)
    await store.hDel(key, ['post', 'root']);
  await store.del(keys.postdate(postId));
}

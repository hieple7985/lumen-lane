import type { NightResult, Progress, Session } from '../../shared/api.ts';
import { DISTRICTS, emptyTally, isDistrict } from '../../shared/districts.ts';
import type { District } from '../../shared/districts.ts';
import {
  isUtcDate,
  nightNumber,
  shiftUtcDate,
  toUtcDate,
} from '../../shared/dates.ts';
import type { Deps, Store, UserId, Viewer } from './deps.ts';
import { BOARD_DAYS, keys, retentionDate } from './keys.ts';
import { nightFor } from './night.ts';
import {
  isNightResult,
  isProgress,
  parseGuarded,
  type PlayerStats,
} from './records.ts';
import { currentStreak, statsFrom } from './streak.ts';

/** Where a player reports a problem: a message to the moderators of this subreddit. */
function supportUrl(subreddit: string | undefined): string | null {
  if (!subreddit) return null;
  const to = encodeURIComponent(`/r/${subreddit}`);
  const subject = encodeURIComponent('Lumen Lane');
  return `https://www.reddit.com/message/compose/?to=${to}&subject=${subject}`;
}

/**
 * The UTC date of the post the player is on. Post data carries it; older posts
 * fall back to a stored date, then to the post's creation time.
 */
export async function postDate(
  deps: Deps,
  viewer: Viewer,
  today: string
): Promise<string> {
  if (isUtcDate(viewer.postData?.date)) return viewer.postData.date;
  if (!viewer.postId) return today;
  const cached = await deps.store.get(keys.postdate(viewer.postId));
  if (isUtcDate(cached)) return cached;
  const created = await deps.reddit.postDate(viewer.postId);
  if (created === null) return today;
  await deps.store.set(keys.postdate(viewer.postId), created, {
    expiration: retentionDate(new Date(), BOARD_DAYS),
  });
  return created;
}

type Mine = {
  readonly result: NightResult | null;
  readonly progress: Progress | null;
  readonly stats: PlayerStats;
  readonly shared: boolean;
  readonly vote: District | null;
};

async function readMine(
  store: Store,
  userId: UserId,
  date: string
): Promise<Mine> {
  const [result, progress, rawStats, shared, vote] = await Promise.all([
    store.hGet(keys.results(date), userId),
    store.hGet(keys.progress(date), userId),
    store.hGetAll(keys.player(userId)),
    store.hGet(keys.shared(date), userId),
    store.hGet(keys.voter(date), userId),
  ]);
  return {
    result: parseGuarded(result, isNightResult),
    progress: parseGuarded(progress, isProgress),
    stats: statsFrom(rawStats),
    shared: shared !== undefined,
    vote: isDistrict(vote) ? vote : null,
  };
}

function tally(
  raw: Readonly<Record<string, string>>
): Record<District, number> {
  const votes = emptyTally();
  for (const district of DISTRICTS) {
    votes[district] = Math.max(0, Math.floor(Number(raw[district] ?? 0)) || 0);
  }
  return votes;
}

/** Everything the client needs to draw one screen of the game, in one request. */
export async function buildSession(
  deps: Deps,
  viewer: Viewer,
  now: Date = new Date()
): Promise<Session> {
  const { store } = deps;
  const today = toUtcDate(now);
  const date = await postDate(deps, viewer, today);
  const night = await nightFor(store, date);

  const [rawResults, rawVotes, rawPreviousVotes, townName, mine] =
    await Promise.all([
      store.hGetAll(keys.results(date)),
      store.hGetAll(keys.votes(date)),
      store.hGetAll(keys.votes(shiftUtcDate(date, -1))),
      deps.townName(),
      viewer.userId ? readMine(store, viewer.userId, date) : null,
    ]);

  const results = Object.values(rawResults).flatMap((raw) => {
    const result = parseGuarded(raw, isNightResult);
    return result ? [result] : [];
  });
  const taps: Record<string, number> = {};
  for (const result of results) {
    const key = String(result.taps);
    taps[key] = (taps[key] ?? 0) + 1;
  }

  return {
    today,
    postId: viewer.postId ?? null,
    date,
    night: nightNumber(date),
    isTonight: date === today,
    townName,
    supportUrl: supportUrl(viewer.subredditName),
    district: night.district,
    // How many players asked for tonight's district; zero means the default rotation.
    districtVotes: {
      ...emptyTally(),
      [night.district]: tally(rawPreviousVotes)[night.district],
    },
    puzzle: { board: night.board, par: night.par },
    viewer:
      viewer.userId !== undefined
        ? {
            loggedIn: true,
            username: viewer.username ?? '',
            snoovatar: viewer.snoovatar ?? '',
          }
        : { loggedIn: false },
    player:
      mine && viewer.userId !== undefined
        ? {
            result: mine.result,
            progress: mine.progress,
            streak: currentStreak(mine.stats.solved, today),
            bestStreak: mine.stats.best,
            nights: mine.stats.nights,
            perfect: mine.stats.perfect,
            shared: mine.shared,
            vote: mine.vote,
          }
        : null,
    community: {
      lit: results.length,
      onPar: results.filter((result) => result.taps === night.par).length,
      taps,
      votes: tally(rawVotes),
    },
  };
}

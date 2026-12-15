/**
 * Every Redis key the app uses. All keys carry the project prefix `dp_`.
 *
 * Devvit scopes Redis per subreddit installation and cannot list keys, so each
 * key must be derivable from a date, a post, a comment or a player.
 */

const PREFIX = 'dp_';
const DAY_SECONDS = 86_400;

/**
 * How long each kind of record lives. Records tied to a player (results,
 * votes, saved runs, share markers) go after a month, in line with Reddit's
 * advice to delete stored user data within 30 days. Boards and post indexes
 * hold no player data and stay longer, so old nights can still be opened.
 */
export const RECORD_DAYS = 30;
export const BOARD_DAYS = 400;
export const RECORD_SECONDS = RECORD_DAYS * DAY_SECONDS;
export const BOARD_SECONDS = BOARD_DAYS * DAY_SECONDS;

/** A moment `days` from `now`, for keys that are written with their expiry. */
export function retentionDate(
  now: Date = new Date(),
  days: number = RECORD_DAYS
): Date {
  return new Date(now.getTime() + days * DAY_SECONDS * 1000);
}

export const keys = {
  /** JSON { board, par, district } of a night. */
  night: (date: string): string => `${PREFIX}night:${date}`,
  /** Hash: post, root (pinned prompt), claim (post creation lock). */
  nightpost: (date: string): string => `${PREFIX}nightpost:${date}`,
  /** UTC date of a post, for posts whose post data carries no date. */
  postdate: (postId: string): string => `${PREFIX}postdate:${postId}`,
  /** Hash userId -> NightResult JSON. */
  results: (date: string): string => `${PREFIX}results:${date}`,
  /** Hash userId -> Progress JSON. */
  progress: (date: string): string => `${PREFIX}progress:${date}`,
  /** Hash userId -> id of the player's shared comment. */
  shared: (date: string): string => `${PREFIX}shared:${date}`,
  /** UTC date and player of a shared comment, so deletions can be cleaned up. */
  sharedby: (commentId: string): string => `${PREFIX}sharedby:${commentId}`,
  /** Hash district -> votes cast on that date for the next night. */
  votes: (date: string): string => `${PREFIX}votes:${date}`,
  /** Hash userId -> district the player voted for on that date. */
  voter: (date: string): string => `${PREFIX}voter:${date}`,
  /** Hash: solved, nights, perfect, best. */
  player: (userId: string): string => `${PREFIX}player:${userId}`,
} as const;

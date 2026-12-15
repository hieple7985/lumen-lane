/**
 * What the game logic is allowed to touch. Production wires Redis and the
 * Reddit API from `@devvit/web/server`; tests and the local preview pass an
 * in-memory store and a scripted gateway, so every rule below can be exercised
 * without Reddit.
 *
 * This file must only use `import type`: Node's type stripping removes those
 * imports, so plain Node can load the game logic.
 */
import type { Context, RedisClient } from '@devvit/web/server';

export type Store = Pick<
  RedisClient,
  | 'get'
  | 'set'
  | 'del'
  | 'expire'
  | 'hGet'
  | 'hGetAll'
  | 'hSet'
  | 'hSetNX'
  | 'hIncrBy'
  | 'hDel'
>;

/** The part of the Devvit request context the game reads. */
export type Viewer = Pick<
  Context,
  'userId' | 'username' | 'snoovatar' | 'postId' | 'subredditName' | 'postData'
>;

export type UserId = NonNullable<Context['userId']>;
export type PostId = NonNullable<Context['postId']>;
export type CommentId = NonNullable<Context['commentId']>;
export type PostData = NonNullable<Context['postData']>;

export function isUserId(value: unknown): value is UserId {
  return typeof value === 'string' && value.startsWith('t2_');
}
export function isPostId(value: unknown): value is PostId {
  return typeof value === 'string' && value.startsWith('t3_');
}
export function isCommentId(value: unknown): value is CommentId {
  return typeof value === 'string' && value.startsWith('t1_');
}

/** The few Reddit actions the game needs, behind one interface. */
export type RedditGateway = {
  /** Creates the interactive post for one night in the current subreddit. */
  submitNightPost(input: {
    readonly title: string;
    readonly text: string;
    readonly postData: PostData;
  }): Promise<{
    readonly id: PostId;
  }>;
  /** Adds the pinned prompt under a night post and returns its id. */
  pinPrompt(postId: PostId, text: string): Promise<{ readonly id: CommentId }>;
  /** Replies to a comment as the logged-in player. */
  replyAsUser(
    parentId: CommentId,
    text: string
  ): Promise<{ readonly id: CommentId }>;
  subscribeCurrentUser(): Promise<void>;
  /** UTC date a post was created, or null when it cannot be read. */
  postDate(postId: PostId): Promise<string | null>;
};

export type Deps = {
  readonly store: Store;
  readonly reddit: RedditGateway;
  /** Name the moderators gave this subreddit's town. */
  readonly townName: () => Promise<string>;
};

/** A request the game refuses, with the HTTP status the route should answer. */
export type Failure = {
  readonly status: 400 | 401 | 404 | 409 | 502;
  readonly error: string;
};

export function fail(status: Failure['status'], error: string): Failure {
  return { status, error };
}

export function isFailure<T>(value: T | Failure): value is Failure {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    'error' in value
  );
}

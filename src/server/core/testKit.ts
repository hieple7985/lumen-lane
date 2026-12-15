/**
 * Stand-ins shared by the server tests: a scripted Reddit and a request
 * context. Nothing here talks to Reddit or Redis, and nothing here is part of
 * the deployed server (only test files import it).
 */
import { rotatable, solutionFlips } from '../../shared/engine.ts';
import { difficultyForDate, generate } from '../../shared/generate.ts';
import type { Deps, Failure, RedditGateway, Viewer } from './deps.ts';
import { isFailure } from './deps.ts';
import { MemoryStore } from './memoryStore.ts';

export const NIGHT = '2026-12-08';
export const NIGHT_POST = 't3_post_2026-12-08';
export const ALICE = 't2_alice';
export const BOB = 't2_bob';
export const TOWN = 'Saltmere';

/** A clock fixed to the evening of the given night, UTC. */
export const at = (date: string): Date => new Date(`${date}T19:00:00Z`);

/** A request context. Logged out by default, like a visitor who has not signed in. */
export function viewer(overrides: Partial<Viewer> = {}): Viewer {
  return {
    userId: undefined,
    username: undefined,
    snoovatar: undefined,
    postId: NIGHT_POST,
    subredditName: 'lanternhill',
    postData: { date: NIGHT },
    ...overrides,
  };
}

/** Signed in as Alice on the post of the given night. */
export function alice(date: string = NIGHT): Viewer {
  return viewer({
    userId: ALICE,
    username: 'alice',
    snoovatar: '',
    postData: { date },
  });
}

/**
 * A Reddit that records every call it receives instead of touching the site.
 * ids are numbered in creation order (`t3_1`, `t1_2`, ...), so tests can tell
 * posts from comments and assert on ordering.
 */
export function fakeReddit(script: Partial<RedditGateway> = {}): {
  gateway: RedditGateway;
  calls: string[];
} {
  const calls: string[] = [];
  let counter = 0;
  const gateway: RedditGateway = {
    async submitNightPost({ title }) {
      calls.push(`submit:${title}`);
      return { id: `t3_${String(++counter)}` };
    },
    async pinPrompt(postId) {
      calls.push(`pin:${postId}`);
      return { id: `t1_${String(++counter)}` };
    },
    async replyAsUser(parentId, text) {
      calls.push(`reply:${parentId}:${text.split('\n')[0] ?? ''}`);
      return { id: `t1_${String(++counter)}` };
    },
    async subscribeCurrentUser() {
      calls.push('subscribe');
    },
    async postDate() {
      return null;
    },
    ...script,
  };
  return { gateway, calls };
}

/** Game logic wired to the scripted Reddit and the given store. */
export function depsWith(
  gateway: RedditGateway,
  store: MemoryStore = new MemoryStore()
): Deps {
  return { store, reddit: gateway, townName: async () => TOWN };
}

/**
 * A run that solves the given night. `pad` adds pairs of taps on one mirror,
 * which leave the beam untouched, so the run stays solved with more turns.
 */
export function solvedRun(
  date: string,
  extra: { resets?: number; hints?: number; pad?: number } = {}
) {
  const { board } = generate(`lumen-lane:${date}`, difficultyForDate(date));
  const moves = [...(solutionFlips(board) ?? [])];
  const filler = rotatable(board)[0] ?? 0;
  for (let i = 0; i < (extra.pad ?? 0); i += 2) moves.push(filler, filler);
  return { date, moves, resets: extra.resets ?? 0, hints: extra.hints ?? 0 };
}

/** The refusal inside a result, or undefined when the call succeeded. */
export function refusal(outcome: unknown): Failure | undefined {
  return isFailure(outcome) ? outcome : undefined;
}

import { DISTRICT_INFO } from '../../shared/districts.ts';
import { nightNumber } from '../../shared/dates.ts';
import { promptComment } from '../../shared/share.ts';
import {
  fail,
  isCommentId,
  isPostId,
  type Deps,
  type Failure,
  type PostId,
} from './deps.ts';
import { BOARD_DAYS, BOARD_SECONDS, keys, retentionDate } from './keys.ts';
import { nightFor } from './night.ts';

export type NightPost = { readonly postId: PostId; readonly created: boolean };

/** A post claim older than this belongs to a request that died; it may be taken over. */
const CLAIM_MS = 5 * 60_000;

/**
 * Makes sure exactly one post exists for the night, with its pinned prompt.
 * Safe to call from the scheduler, the install trigger and a moderator menu at
 * the same time: a short-lived claim lets only one of them create the post.
 */
export async function ensureNightPost(
  deps: Deps,
  date: string,
  now: number = Date.now()
): Promise<NightPost | Failure> {
  const { store, reddit } = deps;
  const key = keys.nightpost(date);
  const stored = await store.hGet(key, 'post');
  let postId = isPostId(stored) ? stored : null;
  let created = false;

  if (!postId) {
    const claimed = await store.hSetNX(key, 'claim', String(now));
    const claim = Number(await store.hGet(key, 'claim'));
    if (!claimed && now - claim <= CLAIM_MS)
      return fail(409, "tonight's post is already being created");
    if (!claimed) await store.hSet(key, { claim: String(now) });

    const night = await nightFor(store, date);
    const number = nightNumber(date);
    try {
      const post = await reddit.submitNightPost({
        title: `Lumen Lane \u2014 Night ${number}: ${DISTRICT_INFO[night.district].label}`,
        text: `Night ${number} of Lumen Lane in ${await deps.townName()}. Turn the mirrors and light every lamp.`,
        postData: { date, district: night.district, night: String(number) },
      });
      postId = post.id;
      created = true;
      await store.hSet(key, { post: post.id });
      await store.expire(key, BOARD_SECONDS);
      await store.set(keys.postdate(post.id), date, {
        expiration: retentionDate(new Date(), BOARD_DAYS),
      });
    } catch (error) {
      console.error(
        `[dp_lumen_lane] could not create the night post for ${date}`,
        error
      );
      return fail(502, 'the night post could not be created');
    } finally {
      await store.hDel(key, ['claim']);
    }
  }

  // The prompt is pinned once. If pinning failed earlier, a later call retries it.
  const root = await store.hGet(key, 'root');
  if (!isCommentId(root) && postId) {
    const night = await nightFor(store, date);
    try {
      const comment = await reddit.pinPrompt(
        postId,
        promptComment({
          night: nightNumber(date),
          district: night.district,
          townName: await deps.townName(),
        })
      );
      await store.hSet(key, { root: comment.id });
    } catch (error) {
      console.error(
        `[dp_lumen_lane] could not pin the prompt under the night post for ${date}`,
        error
      );
    }
  }
  return postId
    ? { postId, created }
    : fail(502, 'the night post could not be created');
}

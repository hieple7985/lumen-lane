import type { UiResponse } from '@devvit/web/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { forgetPost, forgetSharedComment } from '../core/actions.ts';
import type { Deps, Viewer } from '../core/deps.ts';
import { isFailure } from '../core/deps.ts';
import { ensureNightPost } from '../core/post.ts';
import { toUtcDate } from '../../shared/dates.ts';
import { isRecord, parseJson } from '../../shared/validate.ts';

type Options = {
  readonly deps: Deps;
  readonly current: () => Viewer;
  readonly now?: () => Date;
};

/**
 * `/internal/*`: called by Reddit (scheduler, triggers, moderator menu), never
 * by the web view. Every endpoint is registered in `devvit.json`.
 */
export function internalRouter(options: Options): Hono {
  const { deps, current } = options;
  const now = options.now ?? (() => new Date());
  const internal = new Hono();

  const publish = async (c: Context) => {
    const outcome = await ensureNightPost(deps, toUtcDate(now()));
    if (isFailure(outcome))
      return c.json({ status: 'error', error: outcome.error }, 500);
    return c.json({ status: 'success', postId: outcome.postId });
  };

  // Just after the UTC day changes, so a fresh town is waiting in every timezone's evening.
  internal.post('/scheduler/night-post', publish);
  // Installing the app gives the subreddit a playable night right away.
  internal.post('/triggers/on-app-install', publish);

  internal.post('/triggers/on-post-delete', async (c) => {
    const body: unknown = parseJson(await c.req.text());
    if (isRecord(body) && typeof body.postId === 'string')
      await forgetPost(deps.store, body.postId);
    return c.json({ status: 'ok' });
  });

  internal.post('/triggers/on-comment-delete', async (c) => {
    const body: unknown = parseJson(await c.req.text());
    if (isRecord(body) && typeof body.commentId === 'string') {
      await forgetSharedComment(deps.store, body.commentId);
    }
    return c.json({ status: 'ok' });
  });

  // Moderator escape hatch: open tonight's post, creating it when the scheduler missed.
  internal.post('/menu/night-post', async (c) => {
    const outcome = await ensureNightPost(deps, toUtcDate(now()));
    if (isFailure(outcome))
      return c.json<UiResponse>({ showToast: { text: outcome.error } });
    const subreddit = current().subredditName ?? '';
    return c.json<UiResponse>({
      navigateTo: `https://www.reddit.com/r/${subreddit}/comments/${outcome.postId.replace(/^t3_/, '')}/`,
    });
  });

  internal.onError((error, c) => {
    console.error('[dp_lumen_lane] internal error', error);
    return c.json(
      { status: 'error', error: 'something went wrong on our side' },
      500
    );
  });

  return internal;
}

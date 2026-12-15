import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetPost } from './actions.ts';
import type { RedditGateway } from './deps.ts';
import { isFailure } from './deps.ts';
import { keys } from './keys.ts';
import { ensureNightPost, type NightPost } from './post.ts';
import { at, depsWith, fakeReddit, NIGHT } from './testKit.ts';

test('a night post is created once, even when the scheduler, trigger and menu race', async () => {
  const { gateway: base, calls } = fakeReddit();
  const slow: RedditGateway = {
    ...base,
    async submitNightPost(input) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return base.submitNightPost(input);
    },
  };
  const deps = depsWith(slow);
  const now = at(NIGHT).getTime();
  const outcomes = await Promise.all([
    ensureNightPost(deps, NIGHT, now),
    ensureNightPost(deps, NIGHT, now),
    ensureNightPost(deps, NIGHT, now),
  ]);
  const posts = outcomes.filter(
    (outcome): outcome is NightPost => !isFailure(outcome)
  );
  assert.equal(calls.filter((call) => call.startsWith('submit:')).length, 1);
  assert.ok(posts.length >= 1);
  const first = posts[0];
  if (!first || isFailure(first)) assert.fail('the night post was not created');
  assert.equal(first.created, true);
  for (const outcome of posts) assert.equal(outcome.postId, first.postId);

  const later = await ensureNightPost(deps, NIGHT, now + 1_000);
  assert.deepEqual(later, { postId: first.postId, created: false });
  assert.equal(
    calls.filter((call) => call.startsWith('pin:')).length,
    1,
    'the prompt is pinned once'
  );

  // A claim left behind by a crashed request may be taken over after five minutes.
  const key = keys.nightpost(NIGHT);
  await deps.store.hDel(key, ['post']);
  await deps.store.hSet(key, { claim: String(now + 60_000) });
  assert.equal(
    isFailure(await ensureNightPost(deps, NIGHT, now + 60_000 + 1_000)),
    true,
    'a fresh claim blocks'
  );
  const takeover = await ensureNightPost(
    deps,
    NIGHT,
    now + 60_000 + 6 * 60_000
  );
  if (isFailure(takeover)) assert.fail('a stale claim must be taken over');
  assert.equal(calls.filter((call) => call.startsWith('submit:')).length, 2);

  await forgetPost(deps.store, takeover.postId);
  assert.equal(await deps.store.hGet(key, 'post'), undefined);
});

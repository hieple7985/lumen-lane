import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeBoard } from '../../shared/serialize.ts';
import {
  complete,
  forgetSharedComment,
  saveProgress,
  share,
  subscribe,
  vote,
} from './actions.ts';
import type { RedditGateway, Viewer } from './deps.ts';
import { isFailure } from './deps.ts';
import { BOARD_SECONDS, keys, RECORD_SECONDS } from './keys.ts';
import { MemoryStore } from './memoryStore.ts';
import { nightFor } from './night.ts';
import { ensureNightPost } from './post.ts';
import { buildSession } from './session.ts';
import {
  ALICE,
  BOB,
  alice,
  at,
  depsWith,
  fakeReddit,
  NIGHT,
  refusal,
  solvedRun,
  viewer,
} from './testKit.ts';

test('completing a night records the first result only, with server-computed turns and par', async () => {
  const { gateway } = fakeReddit();
  const deps = depsWith(gateway);
  const run = solvedRun(NIGHT);

  assert.equal(
    refusal(await complete(deps, viewer(), run, at(NIGHT)))?.status,
    401
  );
  assert.equal(
    refusal(await complete(deps, alice(), { ...run, moves: [] }, at(NIGHT)))
      ?.error,
    'the town is not fully lit yet'
  );
  assert.equal(
    refusal(
      await complete(
        deps,
        alice(),
        { ...run, moves: [0, 1, 2, 3, 4] },
        at(NIGHT)
      )
    )?.status,
    400
  );
  assert.equal(
    refusal(
      await complete(deps, alice(), { ...run, date: '2026-12-07' }, at(NIGHT))
    )?.status,
    400
  );
  assert.equal(
    refusal(
      await complete(deps, alice(), { ...run, resets: 'never' }, at(NIGHT))
    )?.status,
    400
  );

  const first = await complete(deps, alice(), run, at(NIGHT));
  if (isFailure(first)) assert.fail(first.error);
  const night = await nightFor(deps.store, NIGHT);
  assert.equal(first.recorded, true);
  assert.equal(first.result.taps, first.result.par);
  assert.equal(first.result.par, night.par);
  assert.equal(first.result.sparks, 3);
  // Nothing beyond the account id identifies the player in what is stored.
  assert.equal(
    (await deps.store.hGet(keys.results(NIGHT), ALICE))?.includes('alice'),
    false
  );
  assert.equal(first.streak, 1);
  assert.equal(first.bestStreak, 1);
  const lamps = decodeBoard(night.board).cells.flatMap((piece) =>
    piece.t === 'lamp' ? [piece.n] : []
  );
  assert.equal(
    first.result.lastStop,
    lamps.length,
    'the last stop is read from the final beam'
  );

  const again = await complete(
    deps,
    alice(),
    { ...run, resets: 2, pad: 4 },
    at(NIGHT)
  );
  if (isFailure(again)) assert.fail(again.error);
  assert.equal(again.recorded, false);
  assert.deepEqual(
    again.result,
    first.result,
    'a later run never replaces the recorded result'
  );
});

test('sparks follow par, resets and hints', async () => {
  const { gateway } = fakeReddit();
  const deps = depsWith(gateway);
  const cases: [string, Viewer, ReturnType<typeof solvedRun>, 1 | 2 | 3][] = [
    ['par after a reset', alice(), { ...solvedRun(NIGHT), resets: 1 }, 2],
    [
      'two turns over par',
      viewer({ userId: `t2_carol` }),
      solvedRun(NIGHT, { pad: 2 }),
      2,
    ],
    [
      'four turns over par',
      viewer({ userId: `t2_dave` }),
      solvedRun(NIGHT, { pad: 4 }),
      1,
    ],
    [
      'par with a hint',
      viewer({ userId: `t2_erin` }),
      solvedRun(NIGHT, { hints: 1 }),
      1,
    ],
  ];
  for (const [what, who, run, expected] of cases) {
    const outcome = await complete(deps, who, run, at(NIGHT));
    if (isFailure(outcome)) assert.fail(`${what}: ${outcome.error}`);
    assert.equal(outcome.result.sparks, expected, what);
  }
});

test('a logged-out player cannot save progress, vote, share or subscribe', async () => {
  const { gateway, calls } = fakeReddit();
  const deps = depsWith(gateway);
  assert.equal(
    refusal(await saveProgress(deps, viewer(), solvedRun(NIGHT), at(NIGHT)))
      ?.status,
    401
  );
  assert.equal(
    refusal(await vote(deps, viewer(), { district: 'harbor' }, at(NIGHT)))
      ?.status,
    401
  );
  assert.equal(refusal(await share(deps, viewer(), at(NIGHT)))?.status, 401);
  assert.equal(refusal(await subscribe(deps, viewer()))?.status, 401);
  assert.deepEqual(calls, []);
});

test('votes are refused when malformed', async () => {
  const { gateway } = fakeReddit();
  const deps = depsWith(gateway);
  assert.equal(refusal(await vote(deps, alice(), {}, at(NIGHT)))?.status, 400);
  assert.equal(
    refusal(await vote(deps, alice(), { district: 'atlantis' }, at(NIGHT)))
      ?.status,
    400
  );
  assert.deepEqual(await deps.store.hGetAll(keys.voter(NIGHT)), {});
});

test('sharing posts one reply as the player under the pinned prompt', async () => {
  const { gateway, calls } = fakeReddit();
  let broken = false;
  const flaky: RedditGateway = {
    ...gateway,
    async replyAsUser(parentId, text) {
      if (broken) throw new Error('reddit said no');
      return gateway.replyAsUser(parentId, text);
    },
  };
  const deps = depsWith(flaky);
  const post = await ensureNightPost(deps, NIGHT, at(NIGHT).getTime());
  if (isFailure(post)) assert.fail(post.error);
  const root = (await deps.store.hGet(keys.nightpost(NIGHT), 'root')) ?? '';
  assert.match(root, /^t1_/);
  assert.match(calls[0] ?? '', /^submit:Lumen Lane \u2014 Night 3: /);
  assert.equal(calls.filter((call) => call.startsWith('pin:')).length, 1);

  assert.equal(
    refusal(await share(deps, alice(), at(NIGHT)))?.status,
    404,
    'nothing to share before a result'
  );
  const done = await complete(deps, alice(), solvedRun(NIGHT), at(NIGHT));
  if (isFailure(done)) assert.fail(done.error);

  broken = true;
  assert.equal(refusal(await share(deps, alice(), at(NIGHT)))?.status, 502);
  assert.equal(
    await deps.store.hGet(keys.shared(NIGHT), ALICE),
    undefined,
    'a failed share releases its claim'
  );

  broken = false;
  assert.deepEqual(await share(deps, alice(), at(NIGHT)), { shared: true });
  assert.deepEqual(await share(deps, alice(), at(NIGHT)), { shared: true });
  const replies = calls.filter((call) => call.startsWith('reply:'));
  assert.equal(
    replies.length,
    1,
    'a second click never posts a second comment'
  );
  assert.ok(
    replies[0]?.startsWith(`reply:${root}:`),
    'the reply goes under the pinned prompt'
  );
  assert.match(
    replies[0] ?? '',
    /:Lumen Lane \u2014 Night 3 \u00b7 /,
    'the comment starts with the night'
  );

  // Deleting the comment removes the marker, which lets the player share again.
  const commentId = await deps.store.hGet(keys.shared(NIGHT), ALICE);
  assert.ok(commentId);
  await forgetSharedComment(deps.store, commentId);
  assert.equal(await deps.store.hGet(keys.shared(NIGHT), ALICE), undefined);

  assert.deepEqual(await subscribe(deps, alice()), { ok: true });
  assert.equal(calls.at(-1), 'subscribe');
});

test('a streak grows night after night and an archive night leaves it alone', async () => {
  const { gateway } = fakeReddit();
  const deps = depsWith(gateway);
  const days = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'];
  for (const [index, date] of days.entries()) {
    const outcome = await complete(
      deps,
      alice(date),
      solvedRun(date),
      at(date)
    );
    if (isFailure(outcome)) assert.fail(outcome.error);
    assert.equal(outcome.streak, index + 1, date);
    assert.equal(outcome.bestStreak, index + 1, date);
  }

  const archive = await complete(
    deps,
    alice('2026-11-20'),
    solvedRun('2026-11-20'),
    at('2026-12-08')
  );
  if (isFailure(archive)) assert.fail(archive.error);
  assert.equal(
    archive.streak,
    4,
    'an archive night neither extends nor resets the chain'
  );
  assert.equal(archive.bestStreak, 4);

  // Two days without playing: the chain is still in storage, but it reads as broken.
  const later = await buildSession(deps, alice(), at('2026-12-10'));
  assert.equal(later.player?.streak, 0);
  assert.equal(later.player?.nights, 5);
  assert.equal(later.player?.bestStreak, 4);
  assert.equal(
    later.player?.perfect,
    5,
    'lifetime counters include archive nights'
  );
});

test('player records expire after a month, boards and indexes after over a year', async () => {
  const store = new MemoryStore();
  const deps = depsWith(fakeReddit().gateway, store);
  const post = await ensureNightPost(deps, NIGHT, at(NIGHT).getTime());
  if (isFailure(post)) assert.fail(post.error);
  await complete(deps, alice(), solvedRun(NIGHT), at(NIGHT));
  await vote(deps, alice(), { district: 'harbor' }, at(NIGHT));
  // The real clock: the share index is told to expire relative to "now", as in production.
  await share(deps, alice());
  await saveProgress(
    deps,
    viewer({ userId: BOB }),
    solvedRun(NIGHT, { pad: 2 }),
    at(NIGHT)
  );

  const day = 86_400;
  assert.equal(RECORD_SECONDS, 30 * day);
  assert.equal(BOARD_SECONDS, 400 * day);
  const lives = (seconds: number | undefined, forDays: number): boolean =>
    seconds !== undefined && Math.abs(seconds - forDays * day) < 60;
  // Records tied to a player go after a month, whichever way each key is written.
  for (const key of [
    keys.results(NIGHT),
    keys.progress(NIGHT),
    keys.shared(NIGHT),
    keys.votes(NIGHT),
    keys.voter(NIGHT),
  ]) {
    assert.ok(
      lives(store.expirations.get(key), 30),
      `${key} should expire after 30 days`
    );
  }
  // Boards and the post indexes hold no player data and stay for over a year.
  for (const key of [keys.night(NIGHT), keys.nightpost(NIGHT)]) {
    assert.ok(
      lives(store.expirations.get(key), 400),
      `${key} should expire after 400 days`
    );
  }
  for (const key of store.expirations.keys()) {
    if (key.startsWith('dp_sharedby:'))
      assert.ok(lives(store.expirations.get(key), 30), `${key} names a player`);
    if (key.startsWith('dp_postdate:'))
      assert.ok(lives(store.expirations.get(key), 400), key);
  }
  assert.ok(
    [...store.expirations.keys()].some((key) => key.startsWith('dp_sharedby:')),
    'the comment-to-player index expires'
  );
  assert.ok(
    [...store.expirations.keys()].some((key) => key.startsWith('dp_postdate:')),
    'the post-to-date index expires'
  );
  // A player's streak is a list of dates with no name attached, and it is kept.
  assert.equal(store.expirations.has(keys.player(ALICE)), false);
  assert.equal((await store.hGetAll(keys.player(ALICE))).solved, NIGHT);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { shiftUtcDate } from '../../shared/dates.ts';
import { rotatable } from '../../shared/engine.ts';
import { decodeBoard } from '../../shared/serialize.ts';
import { complete, saveProgress, vote } from './actions.ts';
import { keys } from './keys.ts';
import { MemoryStore } from './memoryStore.ts';
import { nightFor } from './night.ts';
import { buildSession } from './session.ts';
import {
  BOB,
  alice,
  at,
  depsWith,
  fakeReddit,
  NIGHT,
  solvedRun,
  viewer,
} from './testKit.ts';

test('a logged-out visitor gets the night but no player record', async () => {
  const { gateway } = fakeReddit();
  const store = new MemoryStore();
  const session = await buildSession(
    depsWith(gateway, store),
    viewer(),
    at(NIGHT)
  );
  assert.equal(session.viewer.loggedIn, false);
  assert.equal(session.player, null);
  assert.equal(session.date, NIGHT);
  assert.equal(session.isTonight, true);
  assert.equal(session.night, 3);
  assert.equal(session.townName, 'Saltmere');
  assert.equal(decodeBoard(session.puzzle.board).cells.length, 25);
  assert.deepEqual(session.community, {
    lit: 0,
    onPar: 0,
    taps: {},
    votes: { harbor: 0, oldtown: 0, observatory: 0 },
  });
  assert.deepEqual(await store.hGetAll(keys.results(NIGHT)), {});
});

test('the session reports results, saved progress, community counts and votes', async () => {
  const { gateway } = fakeReddit();
  const store = new MemoryStore();
  const deps = depsWith(gateway, store);

  await complete(deps, alice(), solvedRun(NIGHT), at(NIGHT));
  await complete(
    deps,
    viewer({ userId: BOB, username: 'bob' }),
    solvedRun(NIGHT, { pad: 2 }),
    at(NIGHT)
  );
  await vote(deps, alice(), { district: 'harbor' }, at(NIGHT));
  await vote(deps, viewer({ userId: BOB }), { district: 'harbor' }, at(NIGHT));
  await vote(deps, viewer({ userId: BOB }), { district: 'oldtown' }, at(NIGHT));

  const looseMirror =
    rotatable(decodeBoard((await nightFor(store, NIGHT)).board))[0] ?? 0;
  const partial = { date: NIGHT, moves: [looseMirror], resets: 0, hints: 0 };
  const saved = await saveProgress(
    deps,
    viewer({ userId: `t2_fay` }),
    partial,
    at(NIGHT)
  );
  assert.deepEqual(saved, { ok: true });

  const session = await buildSession(
    deps,
    viewer({ userId: `t2_fay` }),
    at(NIGHT)
  );
  assert.deepEqual(session.player?.progress, {
    moves: partial.moves,
    resets: 0,
    hints: 0,
  });
  assert.deepEqual(session.community.votes, {
    harbor: 2,
    oldtown: 0,
    observatory: 0,
  });
  assert.equal(session.community.lit, 2);
  assert.equal(session.community.onPar, 1);
  const par = session.puzzle.par;
  assert.deepEqual(session.community.taps, {
    [String(par)]: 1,
    [String(par + 2)]: 1,
  });

  const mine = await buildSession(deps, alice(), at(NIGHT));
  assert.equal(mine.player?.result?.sparks, 3);
  assert.equal(
    mine.player?.progress,
    null,
    'progress is dropped once the night is recorded'
  );
  assert.equal(mine.player?.shared, false);
  assert.equal(mine.player?.vote, 'harbor');
  assert.equal(mine.viewer.loggedIn, true);
  if (mine.viewer.loggedIn) assert.equal(mine.viewer.username, 'alice');

  const bobs = await buildSession(deps, viewer({ userId: BOB }), at(NIGHT));
  assert.equal(bobs.player?.vote, 'harbor', 'the first vote stands');
  assert.equal(
    (await nightFor(store, shiftUtcDate(NIGHT, 1))).district,
    'harbor',
    'tomorrow takes the most voted district'
  );
});

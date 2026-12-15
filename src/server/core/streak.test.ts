import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStats, statsFields, type PlayerStats } from './records.ts';
import { chainLength, currentStreak, withSolve } from './streak.ts';

const fresh: PlayerStats = { solved: [], nights: 0, perfect: 0, best: 0 };

test('a streak counts consecutive solved days and survives an unfinished today', () => {
  const solved = ['2026-12-05', '2026-12-06', '2026-12-07'];
  assert.equal(chainLength(solved), 3);
  assert.equal(currentStreak(solved, '2026-12-07'), 3);
  assert.equal(
    currentStreak(solved, '2026-12-08'),
    3,
    'yesterday still counts today'
  );
  assert.equal(
    currentStreak(solved, '2026-12-09'),
    0,
    'a missed day breaks the streak'
  );
  assert.equal(chainLength(['2026-12-01', '2026-12-05']), 1);
  assert.equal(
    chainLength(['2026-12-05', '2026-12-07', '2026-12-06']),
    3,
    'order in storage does not matter'
  );
  assert.equal(chainLength([]), 0);
  assert.equal(
    currentStreak([], '2026-12-08'),
    0,
    'a new player has no streak'
  );
  assert.equal(
    currentStreak(['2026-12-31', '2027-01-01'], '2027-01-02'),
    2,
    'chains cross the year'
  );
});

test('solving four nights in a row makes a streak of four and raises the best', () => {
  let stats = fresh;
  const days = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'];
  for (const [index, date] of days.entries()) {
    stats = withSolve(stats, date, date, 2);
    assert.equal(currentStreak(stats.solved, date), index + 1);
  }
  assert.equal(stats.nights, 4);
  assert.equal(stats.best, 4);
  assert.equal(stats.perfect, 0);

  // Solving the same night twice counts once.
  const again = withSolve(stats, '2026-12-08', '2026-12-08', 3);
  assert.equal(again.solved.length, 4);
  assert.equal(
    again.nights,
    5,
    'lifetime nights come from recorded results, so this never happens twice'
  );
  assert.equal(again.perfect, 1);
});

test('an archive night adds to lifetime numbers but never patches the chain', () => {
  const stats: PlayerStats = {
    solved: ['2026-12-01'],
    nights: 1,
    perfect: 0,
    best: 1,
  };
  const after = withSolve(stats, '2026-12-03', '2026-12-08', 3);
  assert.deepEqual(
    after.solved,
    ['2026-12-01'],
    'a three-day-old night does not touch the chain'
  );
  assert.equal(after.nights, 2);
  assert.equal(after.perfect, 1);
  assert.equal(after.best, 1);
  // Last night still counts tonight.
  assert.deepEqual(withSolve(stats, '2026-12-07', '2026-12-08', 2).solved, [
    '2026-12-01',
    '2026-12-07',
  ]);
});

test('player stats round-trip through a Redis hash and ignore junk', () => {
  const stats: PlayerStats = {
    solved: ['2026-12-07', '2026-12-08'],
    nights: 9,
    perfect: 4,
    best: 5,
  };
  assert.deepEqual(statsFields(stats), {
    solved: '2026-12-07,2026-12-08',
    nights: '9',
    perfect: '4',
    best: '5',
  });
  assert.deepEqual(parseStats(statsFields(stats)), stats);
  assert.deepEqual(
    parseStats({
      solved: 'not-a-date,2026-02-30,2026-12-08',
      nights: '-3',
      perfect: 'x',
    }),
    {
      solved: ['2026-12-08'],
      nights: 0,
      perfect: 0,
      best: 0,
    }
  );
  assert.deepEqual(parseStats({}), fresh);
});

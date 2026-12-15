import assert from 'node:assert/strict';
import test from 'node:test';
import type { NightResult } from './api.ts';
import {
  defaultDistrict,
  DISTRICTS,
  emptyTally,
  pickDistrict,
  stopName,
} from './districts.ts';
import {
  isUtcDate,
  msUntilNextNight,
  nightNumber,
  shiftUtcDate,
  toUtcDate,
} from './dates.ts';
import { promptComment, shareText, sparksGlyph } from './share.ts';
import { MAX_MOVES, parseJson, parseRun } from './validate.ts';

const NIGHT = '2026-12-08';

test('run validation accepts a real run and copies its moves', () => {
  const moves = [3, 7];
  const run = parseRun({ date: NIGHT, moves, resets: 1, hints: 0 }, NIGHT);
  assert.deepEqual(run, { date: NIGHT, moves: [3, 7], resets: 1, hints: 0 });
  if (typeof run !== 'string') assert.notEqual(run.moves, moves);
});

test('run validation rejects everything a tampered client could send', () => {
  const ok = { date: NIGHT, moves: [1], resets: 0, hints: 0 };
  const bad: unknown[] = [
    null,
    [],
    'run',
    { ...ok, date: '2026-12-07' },
    { ...ok, date: undefined },
    { ...ok, moves: '1,2' },
    { ...ok, moves: [1.5] },
    { ...ok, moves: [-1] },
    { ...ok, moves: Array.from({ length: MAX_MOVES + 1 }, () => 1) },
    { ...ok, resets: -1 },
    { ...ok, resets: 1.2 },
    { ...ok, hints: Number.NaN },
  ];
  for (const value of bad)
    assert.equal(
      typeof parseRun(value, NIGHT),
      'string',
      JSON.stringify(value)
    );
  assert.equal(parseJson('{'), undefined);
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
});

test('UTC dates validate strictly and nights count from launch', () => {
  assert.equal(isUtcDate(NIGHT), true);
  for (const value of [
    '2026-13-01',
    '2026-02-30',
    '2026-2-08',
    'abc',
    20261208,
    null,
  ]) {
    assert.equal(isUtcDate(value), false, String(value));
  }
  assert.equal(toUtcDate(new Date('2026-12-08T23:59:59Z')), NIGHT);
  assert.equal(shiftUtcDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftUtcDate('2028-02-28', 1), '2028-02-29');
  assert.equal(shiftUtcDate('2026-03-01', -1), '2026-02-28');
  assert.equal(nightNumber('2026-12-06'), 1);
  assert.equal(nightNumber('2026-12-05'), 1);
  assert.equal(nightNumber('2026-12-08'), 3);
  assert.equal(msUntilNextNight(new Date('2026-12-08T23:00:00Z')), 3_600_000);
  assert.equal(msUntilNextNight(new Date('2026-12-08T00:00:00Z')), 86_400_000);
});

test('district tallies pick a winner with stable tie-breaks', () => {
  assert.equal(
    pickDistrict({ ...emptyTally(), harbor: 3, oldtown: 5 }),
    'oldtown'
  );
  assert.equal(
    pickDistrict({ ...emptyTally(), harbor: 5, oldtown: 5 }),
    'harbor'
  );
  assert.equal(
    pickDistrict({ ...emptyTally(), observatory: 5, oldtown: 5 }),
    'oldtown'
  );
  assert.equal(pickDistrict(emptyTally()), null);
  for (const date of ['2026-12-06', '2027-03-15', '2030-07-04']) {
    assert.ok(DISTRICTS.includes(defaultDistrict(date)));
    assert.equal(defaultDistrict(date), defaultDistrict(date));
  }
  assert.equal(stopName('harbor', 1), 'Lighthouse');
  assert.equal(stopName('oldtown', 9), 'Stop 9');
});

test('share text never reveals the board', () => {
  const result: NightResult = {
    date: NIGHT,
    taps: 6,
    par: 4,
    sparks: 2,
    resets: 0,
    hints: 0,
    lastStop: 2,
  };
  const text = shareText({ night: 14, district: 'oldtown', result, streak: 5 });
  const lines = text.split('\n');
  assert.equal(lines[0], 'Lumen Lane \u2014 Night 14 \u00b7 Old Town');
  assert.equal(
    lines[1],
    'Lit in 6 turns \u00b7 par 4 \u00b7 \u25cf\u25cf\u25cb'
  );
  assert.equal(lines[2], 'Last stop: Chapel');
  assert.equal(lines[3], '5-night streak');
  assert.match(lines.at(-1) ?? '', /How many turns did you need/);
  assert.ok(text.length < 400);
  // No mirror orientation or cell code sneaks into a comment.
  assert.doesNotMatch(text, /[/|#]/);
  // A first night has no streak line, and an unknown last stop is omitted.
  const first = shareText({
    night: 1,
    district: 'harbor',
    result: { ...result, lastStop: 0 },
    streak: 1,
  });
  assert.doesNotMatch(first, /streak|Last stop/);
});

test('prompt comment explains the game and asks for spoiler-free replies', () => {
  const text = promptComment({
    night: 14,
    district: 'harbor',
    townName: 'Saltmere',
  });
  assert.match(text, /Night 14 in Saltmere: The Harbor/);
  assert.match(text, /lights every lamp/);
  assert.match(text, /numbers on the lamps trace the route/);
  assert.doesNotMatch(
    text,
    /stop order|only lights once/,
    'the ordered-lamp rule is gone'
  );
  assert.match(text, /reply to this comment/);
  assert.match(text, /keep mirror positions out of the comments/);
  assert.equal(sparksGlyph(3), '\u25cf\u25cf\u25cf');
  assert.equal(sparksGlyph(1), '\u25cf\u25cb\u25cb');
});

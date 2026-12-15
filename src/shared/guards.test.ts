import assert from 'node:assert/strict';
import test from 'node:test';
import type { NightResult, Session } from './api.ts';
import {
  isCompleteResponse,
  isNightResult,
  isProgress,
  isSession,
  isTally,
  isVoteResponse,
} from './guards.ts';
import { generate } from './generate.ts';
import { encodeBoard } from './serialize.ts';

const NIGHT = '2026-12-08';
const RESULT: NightResult = {
  date: NIGHT,
  taps: 4,
  par: 4,
  sparks: 3,
  resets: 0,
  hints: 0,
  lastStop: 4,
};
const VOTES = { harbor: 0, oldtown: 0, observatory: 0 };

/** A session as the server sends it to a visitor who has not signed in. */
const SESSION: Session = {
  today: NIGHT,
  postId: 't3_post',
  date: NIGHT,
  night: 3,
  isTonight: true,
  townName: 'Saltmere',
  supportUrl: null,
  district: 'oldtown',
  districtVotes: { ...VOTES, oldtown: 2 },
  puzzle: {
    board: encodeBoard(
      generate(`lumen-lane:${NIGHT}`, {
        size: 5,
        lamps: [2, 3],
        loose: [3, 4],
        decoys: 0,
        par: [2, 3],
      }).board
    ),
    par: 2,
  },
  viewer: { loggedIn: false },
  player: null,
  community: { lit: 0, onPar: 0, taps: {}, votes: VOTES },
};

test('the validators accept what the server sends', () => {
  assert.equal(isSession(SESSION), true);
  assert.equal(
    isSession({
      ...SESSION,
      supportUrl:
        'https://www.reddit.com/message/compose/?to=%2Fr%2Flanternhill',
      viewer: { loggedIn: true, username: 'alice', snoovatar: '' },
      player: {
        result: RESULT,
        progress: { moves: [3], resets: 0, hints: 1 },
        streak: 1,
        bestStreak: 2,
        nights: 3,
        perfect: 1,
        shared: false,
        vote: 'harbor',
      },
      community: {
        lit: 1,
        onPar: 1,
        taps: { 4: 1 },
        votes: { harbor: 1, oldtown: 0, observatory: 0 },
      },
    }),
    true
  );
  assert.equal(isNightResult(RESULT), true);
  assert.equal(
    isCompleteResponse({
      result: RESULT,
      recorded: true,
      streak: 1,
      bestStreak: 1,
    }),
    true
  );
  assert.equal(
    isVoteResponse({ votes: { ...VOTES, harbor: 1 }, vote: 'harbor' }),
    true
  );
  assert.equal(isProgress({ moves: [], resets: 0, hints: 0 }), true);
});

test('the validators reject anything the client must not trust', () => {
  // Built from JSON.parse, as a real response would be, so unknown keys are kept.
  const parse = (text: string): unknown => JSON.parse(text);
  const broken: unknown[] = [
    null,
    [],
    'session',
    {},
    parse('{ "today": "2026-13-40" }'),
    { ...SESSION, supportUrl: undefined },
    { ...SESSION, supportUrl: 42 },
    { ...SESSION, district: 'atlantis' },
    { ...SESSION, districtVotes: { harbor: 0, oldtown: 2 } },
    { ...SESSION, puzzle: { board: { size: 3 }, par: 2 } },
    { ...SESSION, puzzle: { board: SESSION.puzzle.board, par: 0 } },
    { ...SESSION, viewer: { loggedIn: true } },
    { ...SESSION, viewer: { loggedIn: true, username: 'alice' } },
    {
      ...SESSION,
      player: {
        result: { ...RESULT, sparks: 4 },
        progress: null,
        streak: 0,
        bestStreak: 0,
        nights: 0,
        perfect: 0,
        shared: false,
        vote: null,
      },
    },
    {
      ...SESSION,
      player: {
        result: null,
        progress: null,
        streak: 0,
        bestStreak: 0,
        nights: 0,
        perfect: 0,
        shared: false,
        vote: 'atlantis',
      },
    },
    {
      ...SESSION,
      community: { lit: 0, onPar: 0, taps: { 4: 'many' }, votes: VOTES },
    },
  ];
  for (const value of broken)
    assert.equal(isSession(value), false, JSON.stringify(value)?.slice(0, 90));

  assert.equal(isNightResult({ ...RESULT, lastStop: -1 }), false);
  assert.equal(isNightResult({ ...RESULT, sparks: 0 }), false);
  assert.equal(isNightResult({ ...RESULT, date: 'yesterday' }), false);
  assert.equal(
    isCompleteResponse({
      result: RESULT,
      recorded: 'yes',
      streak: 1,
      bestStreak: 1,
    }),
    false
  );
  assert.equal(isVoteResponse({ votes: VOTES, vote: 'atlantis' }), false);
  assert.equal(isProgress({ moves: [1, 'two'], resets: 0, hints: 0 }), false);
  assert.equal(isTally({ harbor: 1, oldtown: 1 }), false);
});

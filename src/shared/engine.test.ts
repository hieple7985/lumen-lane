import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beamRevisitsLamp,
  isSolved,
  lampIndices,
  litLamps,
  minFlipsToSolve,
  nextHint,
  reflect,
  replay,
  rotatable,
  solutionFlips,
  sparksFor,
  toggled,
  trace,
} from './engine.ts';
import type { Board, Piece } from './engine.ts';
import { difficultyForDate, generate } from './generate.ts';
import type { Difficulty } from './generate.ts';
import { decodeBoard, encodeBoard } from './serialize.ts';

const EMPTY: Piece = { t: 'empty' };
const mirror = (slash: boolean, locked = true): Piece => ({
  t: 'mirror',
  slash,
  locked,
});
const lamp = (n: number): Piece => ({ t: 'lamp', n });

function board(
  size: number,
  cells: readonly Piece[],
  emitter: number,
  dir: 0 | 1 | 2 | 3
): Board {
  return { size, emitter, dir, cells };
}

function utcDate(daysFromEpoch: number): string {
  return new Date(Date.UTC(2026, 11, 6) + daysFromEpoch * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** The stop number painted on a lamp cell, or 0 for any other cell. */
function stopNumber(b: Board, index: number): number {
  const piece = b.cells[index];
  return piece?.t === 'lamp' ? piece.n : 0;
}

function assertValidNight(
  date: string,
  difficulty: Difficulty,
  b: Board,
  par: number
): void {
  const where = `${date} (size ${difficulty.size})`;
  assert.equal(b.size, difficulty.size, `${where}: board size`);
  const lamps = lampIndices(b).length;
  assert.ok(
    lamps >= difficulty.lamps[0] && lamps <= difficulty.lamps[1],
    `${where}: ${lamps} lamps`
  );
  const stops = b.cells
    .flatMap((piece) => (piece.t === 'lamp' ? [piece.n] : []))
    .sort((x, y) => x - y);
  assert.deepEqual(
    stops,
    Array.from({ length: lamps }, (_, i) => i + 1),
    `${where}: lamp stops must be 1..N`
  );
  const loose = rotatable(b).length;
  assert.ok(
    loose >= difficulty.loose[0] + difficulty.decoys &&
      loose <= difficulty.loose[1] + difficulty.decoys,
    `${where}: ${loose} loose mirrors`
  );
  assert.equal(
    litLamps(b).length,
    0,
    `${where}: the town must start completely dark`
  );
  assert.ok(
    par >= difficulty.par[0] && par <= difficulty.par[1],
    `${where}: par ${par} outside window`
  );
  const flips = solutionFlips(b);
  assert.ok(flips, `${where}: must be solvable`);
  assert.equal(flips.length, par, `${where}: par must be the true minimum`);
  assert.ok(
    isSolved(replay(b, flips)),
    `${where}: the minimal flip set must solve the night`
  );
  assert.equal(
    litLamps(b, trace(b, new Set(flips))).length,
    lamps,
    `${where}: every lamp lights in the solution`
  );
  const solved = replay(b, flips);
  assert.equal(
    beamRevisitsLamp(solved),
    false,
    `${where}: the solution beam must not cross a lamp twice`
  );
  assert.deepEqual(
    litLamps(solved).map((index) => stopNumber(solved, index)),
    Array.from({ length: lamps }, (_, i) => i + 1),
    `${where}: stops must number the route`
  );

  // Hints must make strict progress and never dead-end.
  let current = b;
  let distance = par;
  while (distance > 0) {
    const hint = nextHint(current);
    assert.notEqual(hint, null, `${where}: hint expected while unsolved`);
    current = toggled(current, hint ?? -1);
    const next = minFlipsToSolve(current);
    assert.ok(
      next < distance,
      `${where}: hint must reduce the distance to a solution`
    );
    distance = next;
  }
  assert.ok(
    isSolved(current),
    `${where}: following hints must solve the night`
  );
}

test('mirrors reflect the beam like real mirrors', () => {
  // `/`: up<->right, down<->left.  `\`: up<->left, right<->down.
  assert.deepEqual(
    [0, 1, 2, 3].map((dir) => reflect(dir as 0 | 1 | 2 | 3, true)),
    [1, 0, 3, 2]
  );
  assert.deepEqual(
    [0, 1, 2, 3].map((dir) => reflect(dir as 0 | 1 | 2 | 3, false)),
    [3, 2, 1, 0]
  );
});

test('trace follows mirrors, reaches lamps in order and leaves the grid', () => {
  // Emitter top-middle firing down, a locked `/` in the centre, a lamp on the left.
  const b = board(
    3,
    [EMPTY, EMPTY, EMPTY, lamp(1), mirror(true), EMPTY, EMPTY, EMPTY, EMPTY],
    1,
    2
  );
  const result = trace(b);
  assert.deepEqual(result.lamps, [3]);
  assert.equal(result.stop, 'edge');
  assert.deepEqual(result.points, [
    [1.5, 0.5],
    [1.5, 1.5],
    [0.5, 1.5],
    [-0.5, 1.5],
  ]);
  assert.deepEqual(litLamps(b, result), [3]);
  assert.equal(isSolved(b), true);
});

test('every lamp the beam reaches lights, whatever its stop number', () => {
  // Emitter top-left firing right along a row of lamps.
  const row = (first: number, second: number, third: number) =>
    board(
      4,
      [
        EMPTY,
        lamp(first),
        lamp(second),
        lamp(third),
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
        EMPTY,
      ],
      0,
      1
    );

  // In stop order: all three light.
  assert.deepEqual(litLamps(row(1, 2, 3)), [1, 2, 3]);
  assert.equal(isSolved(row(1, 2, 3)), true);

  // Out of stop order: all three still light, in the order the beam meets them.
  // The numbers are a reading aid, not a rule.
  assert.deepEqual(litLamps(row(2, 1, 3)), [1, 2, 3]);
  assert.equal(isSolved(row(2, 1, 3)), true);
  assert.equal(isSolved(row(3, 2, 1)), true);
});

test('a lamp the beam passes twice only counts once, so it cannot hide a dark lamp', () => {
  // Emitter top-left firing right. The beam goes right through lamp 1, turns
  // down the right column, left along the bottom row and back up column 1,
  // crossing lamp 1 a second time before leaving the grid.
  //
  //   E  1  .  \        beam: (0,0) (1,0) (2,0) (3,0) (3,1) (3,2) (3,3)
  //   .  .  .  .                    (2,3) (1,3) (1,2) (1,1) (1,0) (1,-1)
  //   .  .  .  .
  //   .  \  .  / Grid (row-major, 4x4): row 0 `E 1 . \`, row 3 `. \ . /`.
  // `/` is `mirror(true)` and `\` is `mirror(false)`.
  const b = board(
    4,
    [
      EMPTY,
      lamp(1),
      EMPTY,
      mirror(false),
      EMPTY,
      EMPTY,
      EMPTY,
      EMPTY,
      EMPTY,
      EMPTY,
      EMPTY,
      EMPTY,
      EMPTY,
      mirror(false),
      EMPTY,
      mirror(true),
    ],
    0,
    1
  );
  const beam = trace(b);
  assert.deepEqual(
    beam.lamps,
    [1, 1],
    `the beam passes lamp 1 going out and coming back (points ${JSON.stringify(beam.points)})`
  );
  assert.equal(beamRevisitsLamp(b), true);
  assert.deepEqual(
    litLamps(b, beam),
    [1],
    'a lamp is reported once, at its first touch'
  );

  // Add a second lamp on a street the beam never reaches: cell 6 is (2,1), and
  // the beam only uses row 0, column 3, row 3 and column 1. Counting visits
  // would make 2 == 2 and call the night solved while lamp 2 is dark.
  const dark = withPiece(b, 6, lamp(2));
  assert.deepEqual(litLamps(dark), [1]);
  assert.equal(
    isSolved(dark),
    false,
    'lamp 2 is dark, so the night is not solved'
  );
});

/** A copy of a board with one cell replaced; for building fixtures only. */
function withPiece(b: Board, index: number, piece: Piece): Board {
  const cells = b.cells.slice();
  cells[index] = piece;
  return { ...b, cells };
}

test('stop numbers trace the solution route of every generated night', () => {
  // Along every shortest solution the lamps come out as 1, 2, 3, ... in that order.
  for (let day = 0; day < 56; day++) {
    const date = utcDate(day);
    const { board: b, par } = generate(
      `lumen-lane:${date}`,
      difficultyForDate(date)
    );
    for (const combo of combinations(rotatable(b).length, par)) {
      const flipped = new Set(combo.map((i) => rotatable(b)[i] ?? -1));
      if (!isSolved(b, flipped)) continue;
      const solved = replay(b, [...flipped]);
      const stops = litLamps(solved).map((index) => stopNumber(solved, index));
      assert.deepEqual(
        stops,
        Array.from({ length: stops.length }, (_, i) => i + 1),
        `${date}: a shortest solution must read as the route`
      );
      assert.equal(
        beamRevisitsLamp(solved),
        false,
        `${date}: the beam must not cross its own lamp twice`
      );
    }
  }
});

/** Index combinations of size k, in the order the engine's own search uses. */
function* combinations(n: number, k: number): Generator<number[]> {
  const pick: number[] = [];
  const walk = function* (from: number): Generator<number[]> {
    if (pick.length === k) {
      yield [...pick];
      return;
    }
    for (let i = from; i <= n - (k - pick.length); i++) {
      pick.push(i);
      yield* walk(i + 1);
      pick.pop();
    }
  };
  yield* walk(0);
}

test('trace stops at the face of a wall', () => {
  const wall = board(
    3,
    [EMPTY, EMPTY, EMPTY, EMPTY, { t: 'wall' }, EMPTY, EMPTY, EMPTY, EMPTY],
    1,
    2
  );
  const hit = trace(wall);
  assert.equal(hit.stop, 'wall');
  // The wall (centre) has its top face at y = 1: the beam must stop there.
  assert.deepEqual(hit.points, [
    [1.5, 0.5],
    [1.5, 1],
  ]);
});

test('toggled only accepts loose mirrors', () => {
  const loose: Piece = { t: 'mirror', slash: true, locked: false };
  const b = board(
    3,
    [EMPTY, mirror(true), loose, lamp(1), EMPTY, EMPTY, EMPTY, EMPTY, EMPTY],
    0,
    1
  );
  const flipped = toggled(b, 2);
  assert.deepEqual(b.cells[2], { t: 'mirror', slash: true, locked: false });
  assert.deepEqual(flipped.cells[2], {
    t: 'mirror',
    slash: false,
    locked: false,
  });
  assert.throws(() => toggled(b, 1), /not a loose mirror/);
  assert.throws(() => toggled(b, 3), /not a loose mirror/);
  assert.throws(() => toggled(b, 99), /out of range/);
  assert.throws(() => replay(b, [2, 1]), /not a loose mirror/);
});

test('wire format round-trips and rejects bad input', () => {
  const { board: b } = generate('wire-test', difficultyForDate('2026-12-07'));
  const json = encodeBoard(b);
  assert.deepEqual(decodeBoard(json), b);
  assert.throws(
    () => decodeBoard({ ...json, cells: json.cells.slice(1) }),
    /length/
  );
  assert.throws(() => decodeBoard({ ...json, emitter: 999 }), /out of range/);
  assert.throws(() => decodeBoard({ ...json, dir: 4 }), /direction/);
  assert.throws(
    () => decodeBoard({ ...json, cells: `x${json.cells.slice(1)}` }),
    /unknown cell code/
  );
  // Two stops numbered 2 and no stop 1 is not a round.
  assert.throws(
    () => decodeBoard({ ...json, cells: json.cells.replaceAll('1', '2') }),
    /lamp stop numbers/
  );
  const blocked = [...json.cells];
  blocked[json.emitter] = '#';
  assert.throws(
    () => decodeBoard({ ...json, cells: blocked.join('') }),
    /emitter cell must be empty/
  );
});

test('sparks reward a clean par run and cap hinted nights', () => {
  assert.equal(sparksFor(4, 4, 0, false), 3);
  assert.equal(sparksFor(4, 4, 2, false), 2);
  assert.equal(sparksFor(7, 4, 0, false), 2);
  assert.equal(sparksFor(8, 4, 0, false), 1);
  assert.equal(sparksFor(4, 4, 0, true), 1);
});

test('difficulty ramps from Monday to the weekend', () => {
  // 2026-12-07 is a Monday.
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map(
      (day) => difficultyForDate(utcDate(day + 1)).size
    ),
    [5, 5, 6, 6, 7, 7, 7]
  );
});

test('every night is dark, numbered, solvable at its par, inside its window, and hintable', () => {
  for (let day = 0; day < 56; day++) {
    const date = utcDate(day);
    const difficulty = difficultyForDate(date);
    const { board: b, par } = generate(`lumen-lane:${date}`, difficulty);
    assertValidNight(date, difficulty, b, par);
  }
});

test('a night is the same for everyone and different every day', () => {
  const difficulty = difficultyForDate('2026-12-08');
  const first = generate('lumen-lane:2026-12-08', difficulty);
  const second = generate('lumen-lane:2026-12-08', difficulty);
  assert.deepEqual(encodeBoard(first.board), encodeBoard(second.board));
  assert.equal(first.par, second.par);

  const layouts = new Set<string>();
  for (let day = 0; day < 84; day++) {
    layouts.add(
      encodeBoard(
        generate(`lumen-lane:${utcDate(day)}`, difficultyForDate(utcDate(day)))
          .board
      ).cells
    );
  }
  assert.equal(layouts.size, 84, '84 dates should give 84 different layouts');
});

test('calibration report and generation speed across two years', async (t) => {
  const started = performance.now();
  const tiers = [0, 0, 0].map(() => ({
    nights: 0,
    par: 0,
    minPar: Number.POSITIVE_INFINITY,
    maxPar: 0,
  }));
  for (let day = 0; day < 730; day++) {
    const date = utcDate(day);
    const difficulty = difficultyForDate(date);
    const { board: b, par } = generate(`lumen-lane:${date}`, difficulty);
    assertValidNight(date, difficulty, b, par);
    const tier =
      tiers[
        [2, 0, 0, 1, 1, 2, 2][new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 0
      ];
    if (tier) {
      tier.nights++;
      tier.par += par;
      tier.minPar = Math.min(tier.minPar, par);
      tier.maxPar = Math.max(tier.maxPar, par);
    }
  }
  const ms = performance.now() - started;
  t.diagnostic(
    `730 nights in ${ms.toFixed(0)} ms (${(ms / 730).toFixed(2)} ms/night); ` +
      tiers
        .map(
          (tier, index) =>
            `tier ${index}: avg par ${(tier.par / tier.nights).toFixed(2)} (min ${tier.minPar}, max ${tier.maxPar})`
        )
        .join('; ')
  );
  assert.ok(ms / 730 < 50, 'a night must generate in well under one request');
});

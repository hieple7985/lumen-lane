import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TelemetryJourneyEventResponse,
  TelemetryJourneyStartResponse,
} from '@devvit/analytics/shared/reddit';
import { Hono } from 'hono';
import { isRecord } from '../../shared/validate.ts';
import { telemetryRouter, type TelemetrySender } from './telemetry.ts';

const ACCEPTED: TelemetryJourneyEventResponse = {
  receipt: { status: 'JOURNEY_RECEIPT_VALID', message: 'accepted' },
};
const STARTED: TelemetryJourneyStartResponse = {
  journeyId: 'j_1',
  ...ACCEPTED,
};

type Behaviour = 'accepts' | 'throws' | 'rejects';

/** A stand-in for the platform: it records every event and either accepts it or fails. */
function fakePlatform(behaviour: Behaviour): {
  sender: TelemetrySender;
  events: { event: string; payload: object }[];
} {
  const events: { event: string; payload: object }[] = [];
  const answer = <T>(event: string, payload: object, ok: T): Promise<T> => {
    events.push({ event, payload });
    if (behaviour === 'throws') throw new Error('not allow-listed');
    if (behaviour === 'rejects')
      return Promise.reject(new Error('not allow-listed'));
    return Promise.resolve(ok);
  };
  return {
    events,
    sender: {
      startJourney: () => answer('start', {}, STARTED),
      appReady: () => answer('app ready', {}, ACCEPTED),
      journeyProgress: (request) => answer('progress', request, ACCEPTED),
      journeyInteraction: (request) => answer('interaction', request, ACCEPTED),
      endJourney: (request) => answer('end', request, ACCEPTED),
    },
  };
}

function post(
  app: Hono,
  path: string,
  body: unknown = undefined
): Promise<Response> {
  return Promise.resolve(
    app.request(`/api/telemetry/journey/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json();
  if (!isRecord(value)) assert.fail('expected a JSON object');
  return value;
}

test('the telemetry transport forwards allow-listed fields only, in the shape the SDK expects', async () => {
  const { sender, events } = fakePlatform('accepts');
  const app = new Hono().route('/api/telemetry', telemetryRouter(sender));

  const start = await post(app, 'start');
  assert.equal(start.status, 200);
  assert.deepEqual(await start.json(), {
    journeyId: 'j_1',
    receipt: ACCEPTED.receipt,
  });

  assert.equal((await post(app, 'app-ready')).status, 200);

  // A tampered client may add anything; only the agreed fields move on.
  const progress = await post(app, 'progress', {
    journeyId: 'j_1',
    progress: 0.5,
    action: 'lamp_lit',
    username: 'someone',
    mirrorPositions: [3, 7],
  });
  assert.equal(progress.status, 200);
  assert.deepEqual(events.at(-1), {
    event: 'progress',
    payload: { journeyId: 'j_1', progress: 0.5, action: 'lamp_lit' },
  });

  const hint = await post(app, 'interaction', {
    action: 'hint_used',
    userId: 't2_x',
  });
  assert.equal(hint.status, 200);
  assert.deepEqual(events.at(-1)?.payload, {
    journeyId: '',
    action: 'hint_used',
    actionDetails: '',
  });

  const end = await post(app, 'end', {
    journeyId: 'j_1',
    complete: true,
    game: { win: true, score: 3 },
    notes: 'free text',
  });
  assert.equal(end.status, 200);
  assert.deepEqual(events.at(-1)?.payload, {
    journeyId: 'j_1',
    complete: true,
    game: { win: true, score: 3 },
  });

  // A malformed result is left out instead of being passed on half-formed.
  await post(app, 'end', { journeyId: 'j_1', game: { win: 'yes', score: 3 } });
  assert.deepEqual(events.at(-1)?.payload, {
    journeyId: 'j_1',
    complete: false,
  });

  assert.deepEqual(
    events.map((entry) => entry.event),
    ['start', 'app ready', 'progress', 'interaction', 'end', 'end']
  );
});

test('the telemetry transport refuses malformed requests before touching the platform', async () => {
  const { sender, events } = fakePlatform('accepts');
  const app = new Hono().route('/api/telemetry', telemetryRouter(sender));

  const refused: [string, unknown][] = [
    ['progress', '{'],
    ['progress', {}],
    ['progress', { journeyId: 'j_1' }],
    ['progress', { journeyId: 'j_1', progress: 1.5 }],
    ['progress', { journeyId: 'j_1', progress: 'half' }],
    ['interaction', { journeyId: 'j_1' }],
    ['interaction', { action: '   ' }],
    ['end', { complete: true }],
  ];
  for (const [path, body] of refused) {
    const response = await post(app, path, body);
    assert.equal(response.status, 400, `${path} ${JSON.stringify(body)}`);
    assert.match(
      String((await jsonOf(response)).error),
      /required|between 0 and 1/
    );
  }
  assert.deepEqual(events, [], 'nothing reaches the platform');
});

test('a platform that throws, rejects or is missing never turns into a game error', async () => {
  const warnings: unknown[][] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  try {
    for (const behaviour of ['throws', 'rejects'] as const) {
      const { sender } = fakePlatform(behaviour);
      const app = new Hono().route('/api/telemetry', telemetryRouter(sender));
      const started = await post(app, 'start');
      assert.equal(started.status, 200, behaviour);
      assert.deepEqual(await started.json(), {
        journeyId: '',
        receipt: {
          status: 'JOURNEY_RECEIPT_DENIED_DISABLED',
          message: 'telemetry unavailable',
        },
      });
      for (const [path, body] of [
        ['app-ready', undefined],
        ['progress', { journeyId: 'j_1', progress: 0.2 }],
        ['interaction', { action: 'hint_used' }],
        ['end', { journeyId: 'j_1', complete: true }],
      ] satisfies [string, unknown][]) {
        const response = await post(app, path, body);
        assert.equal(response.status, 200, `${behaviour} ${path}`);
        assert.equal((await jsonOf(response)).receipt !== undefined, true);
      }
    }
    assert.equal(
      warnings.length,
      10,
      'each refused event is reported once for the developer'
    );
  } finally {
    console.warn = original;
  }
});

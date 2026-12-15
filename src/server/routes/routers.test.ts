import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { isSession } from '../../shared/guards.ts';
import { isRecord } from '../../shared/validate.ts';
import type { Deps } from '../core/deps.ts';
import { keys } from '../core/keys.ts';
import { MemoryStore } from '../core/memoryStore.ts';
import { ALICE, fakeReddit, NIGHT, viewer } from '../core/testKit.ts';
import { createApp } from '../app.ts';
import type { TelemetrySender } from './telemetry.ts';

const ACCEPTED = {
  receipt: { status: 'JOURNEY_RECEIPT_VALID' as const, message: 'accepted' },
};

/** Devvit's Journeys client as far as the routes are concerned: it records and accepts. */
function recordingTelemetry(): { sender: TelemetrySender; events: string[] } {
  const events: string[] = [];
  const sender: TelemetrySender = {
    async startJourney() {
      events.push('start');
      return { journeyId: 'j_1', ...ACCEPTED };
    },
    async appReady() {
      events.push('app-ready');
      return ACCEPTED;
    },
    async journeyProgress() {
      events.push('progress');
      return ACCEPTED;
    },
    async journeyInteraction() {
      events.push('interaction');
      return ACCEPTED;
    },
    async endJourney() {
      events.push('end');
      return ACCEPTED;
    },
  };
  return { sender, events };
}

/**
 * The server built by `createApp`, the same function the real entry point hands
 * to the Devvit runtime, answered through Hono's in-process request method. This
 * is the wiring Reddit and the web view depend on, exercised without a port.
 */
function server() {
  const store = new MemoryStore();
  const { gateway, calls } = fakeReddit();
  const deps: Deps = {
    store,
    reddit: gateway,
    townName: async () => 'Saltmere',
  };
  let who = viewer();
  const telemetry = recordingTelemetry();
  const app = createApp({
    deps,
    current: () => who,
    telemetry: telemetry.sender,
    now: () => new Date(`${NIGHT}T19:00:00Z`),
  });
  const signIn = (): void => {
    who = viewer({ userId: ALICE, username: 'alice' });
  };
  return { app, store, calls, signIn, telemetry: telemetry.events };
}

/** Sends a JSON request straight into the app, the way a real request would arrive. */
const send = (
  app: Hono,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  body?: unknown
): Promise<Response> =>
  Promise.resolve(
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );

const post = (app: Hono, path: string, body?: unknown): Promise<Response> =>
  send(app, 'POST', path, body);

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json();
  if (!isRecord(value)) assert.fail('expected a JSON object');
  return value;
}

test('the scheduler, the install trigger and the moderator menu all lead to one night post', async () => {
  const { app, store, calls } = server();

  const scheduled = await post(app, '/internal/scheduler/night-post');
  assert.equal(scheduled.status, 200);
  const postId = (await jsonOf(scheduled)).postId;
  assert.equal(typeof postId, 'string');

  const installed = await jsonOf(
    await post(app, '/internal/triggers/on-app-install')
  );
  assert.equal(installed.status, 'success');
  assert.equal(
    installed.postId,
    postId,
    'installing the app must not create a second post'
  );

  const menu = await jsonOf(await post(app, '/internal/menu/night-post'));
  assert.equal(
    menu.navigateTo,
    `https://www.reddit.com/r/lanternhill/comments/${String(postId).replace(/^t3_/, '')}/`,
    'the menu takes the moderator to the existing post'
  );
  assert.equal(calls.filter((call) => call.startsWith('submit:')).length, 1);
  assert.equal(
    calls.filter((call) => call.startsWith('pin:')).length,
    1,
    'the prompt is pinned exactly once'
  );

  assert.deepEqual(
    await jsonOf(
      await post(app, '/internal/triggers/on-comment-delete', {
        commentId: 't1_x',
      })
    ),
    { status: 'ok' }
  );
  assert.deepEqual(
    await jsonOf(
      await post(app, '/internal/triggers/on-post-delete', { postId })
    ),
    { status: 'ok' }
  );
  assert.equal(
    await store.hGet(keys.nightpost(NIGHT), 'post'),
    undefined,
    'a deleted post is forgotten'
  );
});

test('the web view routes answer in the shapes the client validates', async () => {
  const { app, signIn } = server();

  const session = await send(app, 'GET', '/api/session');
  assert.equal(session.status, 200);
  const payload: unknown = await session.json();
  assert.ok(isSession(payload), 'the session passes the client-side guard');
  if (isSession(payload)) {
    // Where a player reports a problem: a message to the moderators of this subreddit.
    assert.equal(
      payload.supportUrl,
      'https://www.reddit.com/message/compose/?to=%2Fr%2Flanternhill&subject=Lumen%20Lane'
    );
  }

  const anonymous = await post(app, '/api/complete', {
    date: NIGHT,
    moves: [],
    resets: 0,
    hints: 0,
  });
  assert.equal(anonymous.status, 401);
  assert.match(String((await jsonOf(anonymous)).error), /sign in/);

  signIn();
  for (const [path, body] of [
    ['/api/complete', 'not json'],
    ['/api/complete', { date: '2020-01-01', moves: [], resets: 0, hints: 0 }],
    ['/api/vote', { district: 'atlantis' }],
  ] satisfies [string, unknown][]) {
    const response = await post(app, path, body);
    assert.equal(response.status, 400, `${path} ${JSON.stringify(body)}`);
    assert.equal(typeof (await jsonOf(response)).error, 'string');
  }
  // Progress is saved with PUT; a move that is not a cell index is refused before it is stored.
  assert.equal(
    (
      await send(app, 'PUT', '/api/progress', {
        date: NIGHT,
        moves: ['a'],
        resets: 0,
        hints: 0,
      })
    ).status,
    400
  );
  assert.equal(
    (
      await send(app, 'PUT', '/api/progress', {
        date: NIGHT,
        moves: 999,
        resets: 0,
        hints: 0,
      })
    ).status,
    400,
    'a cell off the board is rejected when replayed'
  );

  assert.equal(
    (await post(app, '/api/share')).status,
    404,
    'nothing to share before a result'
  );
  assert.equal(
    (await post(app, '/api/vote', { district: 'harbor' })).status,
    200
  );
});

test('the Journeys transport is reachable beside the game routes, in production order', async () => {
  const { app, telemetry } = server();

  // The game router is mounted at /api first and has no telemetry route: the
  // request must fall through to the router mounted at /api/telemetry.
  const started = await post(app, '/api/telemetry/journey/start');
  assert.equal(started.status, 200);
  assert.deepEqual(await started.json(), {
    journeyId: 'j_1',
    receipt: ACCEPTED.receipt,
  });
  const ended = await post(app, '/api/telemetry/journey/end', {
    journeyId: 'j_1',
    complete: true,
    game: { win: true, score: 3 },
  });
  assert.equal(ended.status, 200);
  assert.deepEqual(telemetry, ['start', 'end']);

  // The game routes keep their own paths, and nothing else answers under /api.
  assert.equal((await app.request('/api/session')).status, 200);
  assert.equal((await app.request('/api/telemetry/session')).status, 404);
  assert.equal((await app.request('/api/nothing')).status, 404);
});

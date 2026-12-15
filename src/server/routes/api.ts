import { Hono } from 'hono';
import {
  complete,
  saveProgress,
  share,
  subscribe,
  vote,
} from '../core/actions.ts';
import type { Deps, Viewer } from '../core/deps.ts';
import { isFailure } from '../core/deps.ts';
import { buildSession } from '../core/session.ts';
import { parseJson } from '../../shared/validate.ts';

/**
 * `/api/*`: everything the web view calls. The router is built from injected
 * dependencies so the very same handlers run on Reddit and in the local preview.
 */
export function apiRouter(deps: Deps, current: () => Viewer): Hono {
  const api = new Hono();

  // Every request is logged, so a play session on Reddit can be followed in
  // `devvit logs` without access to the player's screen.
  api.use('*', async (c, next) => {
    const started = Date.now();
    await next();
    const viewer = current();
    console.log(
      `[dp_lumen_lane] ${c.req.method} ${c.req.path} -> ${c.res.status} in ${Date.now() - started} ms` +
        ` (user: ${viewer.userId ? 'signed in' : 'guest'}, post: ${viewer.postId ?? 'none'})`
    );
  });

  /**
   * Lets the web view report what it observes (page geometry, a script error, a
   * failed request). The body is treated as untrusted text: only a handful of
   * short fields is ever logged, never stored.
   */
  api.post('/client-log', async (c) => {
    const body = parseJson(await c.req.text());
    const text = (value: unknown, max: number): string =>
      typeof value === 'string' ? value.slice(0, max) : '-';
    if (typeof body !== 'object' || body === null) {
      return c.json({ ok: false }, 400);
    }
    const {
      event,
      detail,
      stack,
      path,
      status,
      userAgent,
      screen,
      board,
      entry,
    } = body as Record<string, unknown>;
    console.log(
      JSON.stringify({
        source: 'dp_lumen_lane client',
        event: text(event, 40),
        detail: text(detail, 300),
        stack: text(stack, 400),
        path: text(path, 120),
        status: typeof status === 'number' ? status : null,
        userAgent: text(userAgent, 120),
        screen: typeof screen === 'object' && screen !== null ? screen : null,
        board: typeof board === 'object' && board !== null ? board : null,
        entry: text(entry, 20),
      })
    );
    return c.json({ ok: true });
  });

  api.get('/session', async (c) => {
    const session = await buildSession(deps, current());
    return c.json(session);
  });

  api.put('/progress', async (c) => {
    const outcome = await saveProgress(
      deps,
      current(),
      parseJson(await c.req.text())
    );
    return isFailure(outcome)
      ? c.json({ error: outcome.error }, outcome.status)
      : c.json(outcome);
  });

  api.post('/complete', async (c) => {
    const outcome = await complete(
      deps,
      current(),
      parseJson(await c.req.text())
    );
    return isFailure(outcome)
      ? c.json({ error: outcome.error }, outcome.status)
      : c.json(outcome);
  });

  api.post('/vote', async (c) => {
    const outcome = await vote(deps, current(), parseJson(await c.req.text()));
    return isFailure(outcome)
      ? c.json({ error: outcome.error }, outcome.status)
      : c.json(outcome);
  });

  // Each of these stays a separate endpoint because each is a separate player choice.
  api.post('/share', async (c) => {
    const outcome = await share(deps, current());
    return isFailure(outcome)
      ? c.json({ error: outcome.error }, outcome.status)
      : c.json(outcome);
  });

  api.post('/subscribe', async (c) => {
    const outcome = await subscribe(deps, current());
    return isFailure(outcome)
      ? c.json({ error: outcome.error }, outcome.status)
      : c.json(outcome);
  });

  api.onError((error, c) => {
    console.error('[dp_lumen_lane] api error', error);
    return c.json({ error: 'something went wrong on our side' }, 500);
  });

  return api;
}

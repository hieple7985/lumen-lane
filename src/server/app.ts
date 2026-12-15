import { Hono } from 'hono';
import type { Deps, Viewer } from './core/deps.ts';
import { apiRouter } from './routes/api.ts';
import { internalRouter } from './routes/internal.ts';
import { telemetryRouter, type TelemetrySender } from './routes/telemetry.ts';

export type AppInputs = {
  /** Redis and Reddit in production; an in-memory store and a scripted Reddit in tests and the local preview. */
  readonly deps: Deps;
  /** The viewer of the current request. Devvit fills it in production; tests and the preview supply their own. */
  readonly current: () => Viewer;
  /** Devvit's Journeys client in production; a scripted one in tests and the local preview. */
  readonly telemetry: TelemetrySender;
  /** Clock for "tonight", so tests can pin it. Defaults to the real time. */
  readonly now?: () => Date;
};

/**
 * The server, assembled. This is the one place the routes are put together, and
 * the real entry point (`index.ts`), the local preview and the route tests all
 * use it, so what is tested is what runs on Reddit.
 *
 * The web view gets its game routes under `/api` and the Journeys transport
 * under `/api/telemetry`: a telemetry request misses the game routes and then
 * matches its own router. Reddit's own calls (scheduler, triggers and the
 * moderator menu) arrive under `/internal`.
 */
export function createApp(inputs: AppInputs): Hono {
  const app = new Hono();
  app.route('/api', apiRouter(inputs.deps, inputs.current));
  app.route('/api/telemetry', telemetryRouter(inputs.telemetry));
  app.route(
    '/internal',
    internalRouter({
      deps: inputs.deps,
      current: inputs.current,
      now: inputs.now,
    })
  );
  return app;
}

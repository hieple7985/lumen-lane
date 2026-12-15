import type { TelemetryClient } from '@devvit/analytics/server/reddit';
import { Hono } from 'hono';
import { isRecord, parseJson } from '../../shared/validate.ts';

/** The slice of the Devvit telemetry client this transport uses. Injected so it can run without Reddit. */
export type TelemetrySender = Pick<
  TelemetryClient,
  | 'appReady'
  | 'endJourney'
  | 'journeyInteraction'
  | 'journeyProgress'
  | 'startJourney'
>;

/** Answered with when the platform cannot take the event. The client SDK only logs this. */
const UNAVAILABLE = {
  receipt: {
    status: 'JOURNEY_RECEIPT_DENIED_DISABLED',
    message: 'telemetry unavailable',
  },
};

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Runs one telemetry call and answers with `fallback` when the platform refuses
 * or is unavailable (expected until the app is allow-listed). Telemetry is
 * optional by design: the refusal is logged for the developer and never shown
 * to the player. The work arrives as a function so a call that throws before
 * returning a promise is caught as well.
 */
async function best<T>(
  work: () => Promise<T>,
  fallback: T,
  what: string
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    console.warn(
      `[dp_lumen_lane] telemetry "${what}" was not accepted`,
      error instanceof Error ? error.message : error
    );
    return fallback;
  }
}

/**
 * `/api/telemetry/*`: transport for the Devvit Journeys browser SDK. Only
 * allow-listed fields are forwarded, so no game data or personal data can leak
 * whatever the browser sends.
 */
export function telemetryRouter(sender: TelemetrySender): Hono {
  const router = new Hono();

  router.post('/journey/start', async (c) =>
    c.json(
      await best(
        () => sender.startJourney(),
        { journeyId: '', ...UNAVAILABLE },
        'start'
      )
    )
  );

  router.post('/journey/app-ready', async (c) =>
    c.json(await best(() => sender.appReady(), UNAVAILABLE, 'app ready'))
  );

  router.post('/journey/progress', async (c) => {
    const body: unknown = parseJson(await c.req.text());
    if (!isRecord(body)) return c.json({ error: 'journeyId is required' }, 400);
    // Bound to constants: their narrowing survives into the callback below.
    const journeyId = body.journeyId;
    const { progress } = body;
    if (!text(journeyId))
      return c.json({ error: 'journeyId is required' }, 400);
    if (
      typeof progress !== 'number' ||
      !Number.isFinite(progress) ||
      progress < 0 ||
      progress > 1
    ) {
      return c.json({ error: 'progress must be between 0 and 1' }, 400);
    }
    return c.json(
      await best(
        () =>
          sender.journeyProgress({
            journeyId,
            progress,
            ...(text(body.action) ? { action: body.action } : {}),
            ...(text(body.actionDetails)
              ? { actionDetails: body.actionDetails }
              : {}),
          }),
        UNAVAILABLE,
        'progress'
      )
    );
  });

  router.post('/journey/interaction', async (c) => {
    const body: unknown = parseJson(await c.req.text());
    if (!isRecord(body)) return c.json({ error: 'action is required' }, 400);
    const action = body.action;
    if (!text(action)) return c.json({ error: 'action is required' }, 400);
    const journeyId = body.journeyId;
    const actionDetails = body.actionDetails;
    return c.json(
      await best(
        () =>
          sender.journeyInteraction({
            journeyId: text(journeyId) ? journeyId : '',
            action,
            actionDetails: text(actionDetails) ? actionDetails : '',
          }),
        UNAVAILABLE,
        'interaction'
      )
    );
  });

  router.post('/journey/end', async (c) => {
    const body: unknown = parseJson(await c.req.text());
    if (!isRecord(body)) return c.json({ error: 'journeyId is required' }, 400);
    const journeyId = body.journeyId;
    if (!text(journeyId))
      return c.json({ error: 'journeyId is required' }, 400);
    const game = isRecord(body.game) ? body.game : undefined;
    const win = game?.win;
    const score = game?.score;
    return c.json(
      await best(
        () =>
          sender.endJourney({
            journeyId,
            complete: body.complete === true,
            ...(typeof win === 'boolean' && typeof score === 'number'
              ? { game: { win, score } }
              : {}),
          }),
        UNAVAILABLE,
        'end'
      )
    );
  });

  // Anything unexpected still answers with a receipt: telemetry must never surface as a game error.
  router.onError((error, c) => {
    console.error('[dp_lumen_lane] telemetry request failed', error);
    return c.json(UNAVAILABLE, 200);
  });

  return router;
}

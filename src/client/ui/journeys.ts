/**
 * Devvit Journeys: best-effort telemetry. Nothing here waits for a receipt or
 * affects play, and only counts are sent: no usernames, no mirror positions.
 *
 * Until the app is allow-listed, Reddit answers every journey event with a
 * "denied" receipt. That is expected during a hackathon, so a refusal is noted
 * once in the console for the developer and never shown to the player.
 */
import { telemetry } from '@devvit/analytics/client/reddit';

const PREFIX = '[dp_lumen_lane]';

/** Reports a refused telemetry call without letting it reach the player. */
function report(what: string): (error: unknown) => void {
  return (error: unknown) => {
    console.warn(
      `${PREFIX} journeys: ${what} was not accepted`,
      error instanceof Error ? error.message : error
    );
  };
}

export const journeys = {
  /** The game is rendered and ready for input. */
  ready(): void {
    void telemetry.appReady().catch(report('app ready'));
  },
  /** An unfinished night is on screen for the player. */
  start(): void {
    void telemetry.startJourney().catch(report('start'));
  },
  /** Another lamp joined the round. */
  progress(lit: number, total: number): void {
    void telemetry
      .progress({
        progress: total === 0 ? 0 : Math.min(lit / total, 0.95),
        action: 'lamp_lit',
      })
      .catch(report('progress'));
  },
  hint(): void {
    void telemetry.interaction({ action: 'hint_used' }).catch(report('hint'));
  },
  reset(): void {
    void telemetry
      .interaction({ action: 'board_reset' })
      .catch(report('reset'));
  },
  /** The town is lit; the score is the number of sparks earned. */
  finish(sparks: number): void {
    void telemetry
      .endJourney({ complete: true, game: { win: true, score: sparks } })
      .catch(report('finish'));
  },
};

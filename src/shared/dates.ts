/** UTC calendar dates as `YYYY-MM-DD`: the game's day is the UTC day everywhere. */

const DAY_MS = 86_400_000;

export function toUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseUtcDate(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

export function shiftUtcDate(date: string, days: number): string {
  return new Date(parseUtcDate(date) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function isUtcDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(parseUtcDate(value)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

/** Night 1. Earlier dates simply read as night 1 so the counter never shows zero or negative. */
export const LAUNCH_DATE = '2026-12-06';

export function nightNumber(date: string): number {
  return Math.max(
    1,
    Math.round((parseUtcDate(date) - parseUtcDate(LAUNCH_DATE)) / DAY_MS) + 1
  );
}

/** Milliseconds until the next UTC midnight, the moment the next night is published. */
export function msUntilNextNight(now: Date): number {
  return DAY_MS - (now.getTime() % DAY_MS);
}
